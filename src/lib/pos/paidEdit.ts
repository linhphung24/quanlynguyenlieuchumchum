/**
 * Sửa đơn POS ĐÃ THANH TOÁN (nhân viên bấm nhầm tiền mặt / chuyển khoản, chọn nhầm món, nhầm chiết khấu).
 *
 * - Bắt buộc lý do. Mỗi lần sửa ghi PosOrderEdits (trước / sau dạng JSON + tóm tắt) + AuditLog; PosOrders.EditCount++.
 * - Quyền: CHỈ Quản lý / Kế toán / Thủ kho (+ admin) — `canReviewSales` (lib/constants.ts), kiểm tra ở route.
 *   Sửa đơn của ca đã chốt → số tiền ca đã lưu được tính lại (`refreshClosedShiftTotals`) → chênh lệch két / chuyển khoản
 *   của ca đó hiện đúng sau khi sửa.
 * - Đơn đã có hóa đơn điện tử (đang/đã phát hành) → KHÔNG được đổi món / số tiền (chỉ đổi hình thức thanh toán). Muốn
 *   đổi thì lập hóa đơn thay thế ở trang Hóa đơn điện tử.
 * - Giá: món đã có trong đơn giữ đơn giá cũ; món mới lấy đơn giá Menu bán (không cho nhập tay giá).
 * - Giảm giá cả đơn (điểm tích luỹ, giảm giá kiểu cũ) giữ nguyên; tổng = Σ thành tiền dòng − giảm giá đơn + VAT.
 * - Sau khi lưu: điều chỉnh điểm + tổng chi tiêu của khách theo chênh lệch, làm lại phát sinh kho thành phẩm của đơn.
 */
import { executeQuery, getDbPool, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { calcLine } from '@/lib/pos/orderLines';
import { ensurePosOrderSchema } from '@/lib/pos/orderSchema';
import { refreshClosedShiftTotals } from '@/lib/pos/shifts';
import { deductFgForPosOrder, reverseFgForPosOrder } from '@/lib/pos/fgSale';
import { ceilMoney } from '@/lib/utils';

export const PAY_METHODS = ['cash', 'qr_transfer', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABELS: Record<string, string> = {
  cash: 'Tiền mặt',
  qr_transfer: 'Chuyển khoản',
  card: 'Thẻ',
};

export class PaidEditError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface PaidEditItemInput {
  menuItemId?: number | null;
  productName?: string;
  quantity: number;
  discountPercent?: number | null;
  note?: string | null;
}

export interface PaidEditInput {
  orderId: number;
  reason: string;
  paymentMethod?: string;
  cashReceived?: number | null;
  items?: PaidEditItemInput[]; // không gửi = giữ nguyên món
  user: string;
  canEditClosedShift: boolean;
}

const vnd = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;

/** Đơn + dòng món + lịch sử sửa + thông tin ca / hóa đơn điện tử (cho hộp thoại sửa). */
export async function getPaidOrderForEdit(orderId: number) {
  await ensurePosOrderSchema();
  const P = { Id: { type: sql.Int, value: orderId } };
  const [order] = await executeQuery<any>(
    `SELECT o.*, s.ShiftCode, s.Status AS ShiftStatus FROM PosOrders o LEFT JOIN PosShifts s ON s.Id = o.ShiftId WHERE o.Id = @Id`,
    P
  );
  if (!order) return null;
  const [details, edits, einvoice] = await Promise.all([
    executeQuery<any>(`SELECT * FROM PosOrderDetails WHERE OrderId = @Id AND ISNULL(Status, '') <> 'cancelled' ORDER BY Id`, P),
    executeQuery<any>(
      `SELECT Id, Reason, Summary, OldAmount, NewAmount, OldMethod, NewMethod, EditedBy, EditedAt FROM PosOrderEdits WHERE OrderId = @Id ORDER BY Id DESC`,
      P
    ),
    getActiveEInvoice(orderId),
  ]);
  return { order: { ...order, Details: details }, edits, einvoice };
}

async function getActiveEInvoice(orderId: number): Promise<{ Id: number; Status: string; InvNo: string | null } | null> {
  try {
    const rows = await executeQuery<any>(
      `IF OBJECT_ID('EInvoices') IS NOT NULL
         SELECT TOP 1 Id, Status, InvNo FROM EInvoices
         WHERE SourceType = 'pos' AND SourceId = @Id AND ReplacedById IS NULL AND Status IN ('pending', 'publishing', 'published')
         ORDER BY Id DESC`,
      { Id: { type: sql.Int, value: orderId } }
    );
    return rows[0] || null;
  } catch {
    return null;
  }
}

export async function editPaidOrder(input: PaidEditInput) {
  await ensurePosOrderSchema();
  const reason = String(input.reason || '').trim();
  if (reason.length < 3) throw new PaidEditError('Ghi lý do sửa đơn (ít nhất 3 ký tự)');

  const loaded = await getPaidOrderForEdit(input.orderId);
  if (!loaded) throw new PaidEditError('Không tìm thấy đơn hàng', 404);
  const { order, einvoice } = loaded;
  const oldDetails: any[] = order.Details;
  if (order.PaymentStatus !== 'paid' || order.OrderStatus !== 'completed') {
    throw new PaidEditError('Chỉ sửa được đơn đã thanh toán');
  }
  if (order.ShiftId && order.ShiftStatus === 'closed' && !input.canEditClosedShift) {
    throw new PaidEditError(`Đơn thuộc ca ${order.ShiftCode} đã chốt — cần quản lý (quyền Sửa ở Chốt ca) sửa`, 403);
  }

  // ---------- Hình thức thanh toán ----------
  const method = (input.paymentMethod || order.PaymentMethod || 'cash') as string;
  if (!(PAY_METHODS as readonly string[]).includes(method)) throw new PaidEditError('Hình thức thanh toán không hợp lệ');

  // ---------- Dòng món ----------
  type NewLine = {
    menuItemId: number | null;
    productId: number | null;
    code: string | null;
    name: string;
    unit: string;
    qty: number;
    price: number;
    percent: number | null;
    discount: number;
    subtotal: number;
    note: string | null;
  };
  let lines: NewLine[];
  if (input.items) {
    if (!input.items.length) throw new PaidEditError('Đơn phải còn ít nhất 1 món');
    const ids = Array.from(new Set(input.items.map((i) => Number(i.menuItemId)).filter((n) => n > 0)));
    const menu = ids.length
      ? await executeQuery<any>(`SELECT Id, Code, Name, Unit, Price FROM PosMenuItems WHERE Id IN (${ids.map((n) => Number(n)).join(',')})`)
      : [];
    const menuById = new Map(menu.map((m) => [Number(m.Id), m]));
    const oldByItem = new Map<number, any>();
    for (const d of oldDetails) if (d.MenuItemId && !oldByItem.has(Number(d.MenuItemId))) oldByItem.set(Number(d.MenuItemId), d);

    lines = input.items.map((it) => {
      const qty = Number(it.quantity);
      if (!Number.isFinite(qty) || qty <= 0) throw new PaidEditError('Số lượng món phải lớn hơn 0');
      const id = Number(it.menuItemId) || 0;
      const old = id ? oldByItem.get(id) : null;
      const m = id ? menuById.get(id) : null;
      if (!old && !m) throw new PaidEditError(`Món "${it.productName || id}" không có trong Menu bán`);
      const price = old ? Number(old.Price) : Number(m.Price) || 0;
      const c = calcLine({ Quantity: qty, Price: price, DiscountPercent: it.discountPercent ?? null });
      return {
        menuItemId: id || null,
        productId: old?.ProductId ?? id ?? null,
        code: old?.ProductCode ?? m?.Code ?? null,
        name: old?.ProductName ?? m?.Name,
        unit: old?.Unit ?? m?.Unit ?? 'cái',
        qty,
        price,
        percent: c.percent,
        discount: c.discount,
        subtotal: c.subtotal,
        note: it.note ? String(it.note).slice(0, 255) : null,
      };
    });
  } else {
    lines = oldDetails.map((d) => ({
      menuItemId: d.MenuItemId ?? null,
      productId: d.ProductId ?? null,
      code: d.ProductCode ?? null,
      name: d.ProductName,
      unit: d.Unit,
      qty: Number(d.Quantity),
      price: Number(d.Price),
      percent: d.DiscountPercent === null || d.DiscountPercent === undefined ? null : Number(d.DiscountPercent),
      discount: Number(d.Discount) || 0,
      subtotal: Number(d.Subtotal) || 0,
      note: d.Note ?? null,
    }));
  }

  const subtotal = lines.reduce((a, l) => a + l.subtotal, 0);
  const orderDiscount = Number(order.DiscountAmount) || 0;
  const vat = Number(order.VatAmount) || 0;
  const finalAmount = Math.max(0, subtotal - orderDiscount + vat);
  const oldFinal = Number(order.FinalAmount) || 0;
  const itemsChanged = !!input.items && lineSignature(lines) !== lineSignature(oldDetails.map(detailToLine));
  const amountChanged = Math.abs(finalAmount - oldFinal) >= 1;

  if ((itemsChanged || amountChanged) && einvoice) {
    throw new PaidEditError(
      `Đơn đã có hóa đơn điện tử (${einvoice.InvNo ? 'số ' + einvoice.InvNo : einvoice.Status}) — không đổi món / số tiền được. Lập hóa đơn thay thế ở trang Hóa đơn điện tử.`
    );
  }

  let cashReceived: number;
  let cashChange: number;
  if (method === 'cash') {
    const given = input.cashReceived === undefined || input.cashReceived === null ? null : Math.round(Number(input.cashReceived));
    cashReceived = given !== null && Number.isFinite(given) && given >= finalAmount ? given : order.PaymentMethod === 'cash' && Number(order.CashReceived) >= finalAmount ? Number(order.CashReceived) : finalAmount;
    cashChange = cashReceived - finalAmount;
  } else {
    cashReceived = finalAmount;
    cashChange = 0;
  }
  let transactionRef: string | null = order.TransactionRef || null;
  if (method !== order.PaymentMethod) {
    transactionRef = method === 'qr_transfer' ? 'Sửa đơn: đổi sang chuyển khoản' : null;
  }

  const methodChanged = method !== order.PaymentMethod;
  const cashChanged = method === 'cash' && Number(order.CashReceived) !== cashReceived;
  if (!itemsChanged && !amountChanged && !methodChanged && !cashChanged) {
    throw new PaidEditError('Không có thay đổi nào');
  }

  const pointsEarned = order.CustomerId ? Math.max(0, Math.floor(finalAmount / 10000)) : Number(order.PointsEarned) || 0;
  const summary = describeChanges({ order, oldDetails, lines, method, finalAmount, oldFinal, cashReceived, cashChanged });

  // ---------- Ghi trong 1 transaction ----------
  const pool = await getDbPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const r = () => new sql.Request(tx);
    const upd = await r()
      .input('Id', sql.Int, order.Id)
      .input('Subtotal', sql.Decimal(18, 2), subtotal)
      .input('Final', sql.Decimal(18, 2), finalAmount)
      .input('Method', sql.NVarChar(20), method)
      .input('Received', sql.Decimal(18, 2), cashReceived)
      .input('Change', sql.Decimal(18, 2), cashChange)
      .input('Ref', sql.NVarChar(100), transactionRef)
      .input('Points', sql.Int, pointsEarned)
      .input('User', sql.NVarChar(100), input.user.slice(0, 100))
      .query(`UPDATE PosOrders SET Subtotal = @Subtotal, FinalAmount = @Final, PaymentMethod = @Method,
                CashReceived = @Received, CashChange = @Change, TransactionRef = @Ref, PointsEarned = @Points,
                EditCount = ISNULL(EditCount, 0) + 1, LastEditedBy = @User, LastEditedAt = GETDATE(), UpdatedAt = GETDATE()
              WHERE Id = @Id AND PaymentStatus = 'paid'`);
    if (!upd.rowsAffected[0]) throw new PaidEditError('Đơn vừa thay đổi trạng thái, tải lại rồi thử lại', 409);

    if (input.items) {
      await r().input('Id', sql.Int, order.Id).query(`DELETE FROM PosOrderDetails WHERE OrderId = @Id`);
      for (const l of lines) {
        await r()
          .input('OrderId', sql.Int, order.Id)
          .input('MenuItemId', sql.Int, l.menuItemId)
          .input('ProductId', sql.Int, l.productId)
          .input('Code', sql.NVarChar(50), l.code)
          .input('Name', sql.NVarChar(255), String(l.name || 'Món').slice(0, 255))
          .input('Unit', sql.NVarChar(20), String(l.unit || 'cái').slice(0, 20))
          .input('Qty', sql.Decimal(18, 2), l.qty)
          .input('Price', sql.Decimal(18, 2), l.price)
          .input('Discount', sql.Decimal(18, 2), l.discount)
          .input('Pct', sql.Decimal(5, 2), l.percent)
          .input('Subtotal', sql.Decimal(18, 2), l.subtotal)
          .input('Note', sql.NVarChar(255), l.note)
          .query(`INSERT INTO PosOrderDetails (OrderId, MenuItemId, ProductId, ProductCode, ProductName, Unit,
                    Quantity, Price, Discount, DiscountPercent, Subtotal, Note, Status)
                  VALUES (@OrderId, @MenuItemId, @ProductId, @Code, @Name, @Unit, @Qty, @Price, @Discount, @Pct, @Subtotal, @Note, 'served')`);
      }
    }

    await r()
      .input('OrderId', sql.Int, order.Id)
      .input('Code', sql.NVarChar(50), order.OrderCode)
      .input('ShiftId', sql.Int, order.ShiftId ?? null)
      .input('Reason', sql.NVarChar(500), reason.slice(0, 500))
      .input('Summary', sql.NVarChar(sql.MAX), summary)
      .input('Before', sql.NVarChar(sql.MAX), JSON.stringify(snapshot(order, oldDetails.map(detailToLine))))
      .input('After', sql.NVarChar(sql.MAX), JSON.stringify({ PaymentMethod: method, FinalAmount: finalAmount, CashReceived: cashReceived, Items: lines }))
      .input('OldAmount', sql.Decimal(18, 2), oldFinal)
      .input('NewAmount', sql.Decimal(18, 2), finalAmount)
      .input('OldMethod', sql.NVarChar(20), order.PaymentMethod || null)
      .input('NewMethod', sql.NVarChar(20), method)
      .input('User', sql.NVarChar(100), input.user.slice(0, 100))
      .query(`INSERT INTO PosOrderEdits (OrderId, OrderCode, ShiftId, Reason, Summary, BeforeJson, AfterJson, OldAmount, NewAmount, OldMethod, NewMethod, EditedBy)
              VALUES (@OrderId, @Code, @ShiftId, @Reason, @Summary, @Before, @After, @OldAmount, @NewAmount, @OldMethod, @NewMethod, @User)`);

    await tx.commit();
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }

  // ---------- Việc phụ sau khi lưu (lỗi không làm hỏng lần sửa) ----------
  const warnings: string[] = [];
  if (order.CustomerId && (amountChanged || pointsEarned !== Number(order.PointsEarned))) {
    try {
      await adjustCustomer(order, finalAmount - oldFinal, pointsEarned - (Number(order.PointsEarned) || 0), input.user);
    } catch (e) {
      warnings.push('Không cập nhật được điểm khách: ' + (e as Error).message);
    }
  }
  if (input.items && itemsChanged) {
    try {
      await reverseFgForPosOrder(order.Id);
      await deductFgForPosOrder(order.Id, input.user, { skipUnits: true });
    } catch (e) {
      warnings.push('Không cập nhật được kho thành phẩm: ' + (e as Error).message);
    }
  }
  if (order.ShiftId && order.ShiftStatus === 'closed') {
    try {
      await refreshClosedShiftTotals(order.ShiftId);
    } catch (e) {
      warnings.push('Không tính lại được số liệu ca đã chốt: ' + (e as Error).message);
    }
  }

  await logAudit(input.user, input.user, 'UPDATE', 'PosOrders', String(order.Id), `Sửa đơn đã thanh toán ${order.OrderCode}: ${summary} — Lý do: ${reason}`);
  return { summary, finalAmount, warnings };
}

function detailToLine(d: any) {
  return {
    menuItemId: d.MenuItemId ?? null,
    name: d.ProductName,
    qty: Number(d.Quantity),
    price: Number(d.Price),
    percent: d.DiscountPercent === null || d.DiscountPercent === undefined ? null : Number(d.DiscountPercent),
    discount: Number(d.Discount) || 0,
    subtotal: Number(d.Subtotal) || 0,
    note: d.Note ?? null,
  };
}

function lineSignature(lines: { menuItemId: number | null; name: string; qty: number; price: number; discount: number; note?: string | null }[]) {
  return lines
    .map((l) => `${l.menuItemId || l.name}|${l.qty}|${l.price}|${l.discount}|${l.note || ''}`)
    .sort()
    .join(';');
}

function snapshot(order: any, lines: any[]) {
  return {
    PaymentMethod: order.PaymentMethod,
    FinalAmount: Number(order.FinalAmount),
    CashReceived: Number(order.CashReceived),
    TransactionRef: order.TransactionRef,
    Items: lines,
  };
}

function describeChanges(a: {
  order: any;
  oldDetails: any[];
  lines: { menuItemId: number | null; name: string; qty: number; discount: number; percent: number | null }[];
  method: string;
  finalAmount: number;
  oldFinal: number;
  cashReceived: number;
  cashChanged: boolean;
}) {
  const parts: string[] = [];
  if (a.method !== a.order.PaymentMethod) {
    parts.push(`Thanh toán: ${PAY_METHOD_LABELS[a.order.PaymentMethod] || a.order.PaymentMethod} → ${PAY_METHOD_LABELS[a.method] || a.method}`);
  }
  const key = (l: { menuItemId: number | null; name: string }) => String(l.menuItemId || l.name);
  const oldQ = new Map<string, { name: string; qty: number; discount: number }>();
  for (const d of a.oldDetails) {
    const k = key({ menuItemId: d.MenuItemId, name: d.ProductName });
    const v = oldQ.get(k) || { name: d.ProductName, qty: 0, discount: 0 };
    v.qty += Number(d.Quantity);
    v.discount += Number(d.Discount) || 0;
    oldQ.set(k, v);
  }
  const newQ = new Map<string, { name: string; qty: number; discount: number }>();
  for (const l of a.lines) {
    const k = key(l);
    const v = newQ.get(k) || { name: l.name, qty: 0, discount: 0 };
    v.qty += l.qty;
    v.discount += l.discount;
    newQ.set(k, v);
  }
  const itemParts: string[] = [];
  for (const k of Array.from(new Set([...Array.from(oldQ.keys()), ...Array.from(newQ.keys())]))) {
    const o = oldQ.get(k);
    const n = newQ.get(k);
    if (!o && n) itemParts.push(`+${n.qty} ${n.name}`);
    else if (o && !n) itemParts.push(`bỏ ${o.qty} ${o.name}`);
    else if (o && n && o.qty !== n.qty) itemParts.push(`${n.name} ${o.qty} → ${n.qty}`);
    else if (o && n && Math.round(o.discount) !== Math.round(n.discount)) itemParts.push(`CK ${n.name} ${vnd(o.discount)} → ${vnd(n.discount)}`);
  }
  if (itemParts.length) parts.push(`Món: ${itemParts.join(', ')}`);
  if (Math.abs(a.finalAmount - a.oldFinal) >= 1) parts.push(`Tổng: ${vnd(a.oldFinal)} → ${vnd(a.finalAmount)}`);
  if (a.cashChanged) parts.push(`Khách đưa: ${vnd(Number(a.order.CashReceived))} → ${vnd(a.cashReceived)}`);
  return parts.join('; ') || 'Không đổi';
}

async function adjustCustomer(order: any, spentDelta: number, pointsDelta: number, user: string) {
  const pool = await getDbPool();
  const [cust] = (
    await pool.request().input('Id', sql.Int, order.CustomerId).query(`SELECT Id, Points, TotalSpent FROM Customers WHERE Id = @Id`)
  ).recordset;
  if (!cust) return;
  const newPoints = Math.max(0, (Number(cust.Points) || 0) + pointsDelta);
  await pool
    .request()
    .input('Id', sql.Int, cust.Id)
    .input('Points', sql.Int, newPoints)
    .input('Spent', sql.Decimal(18, 2), Math.max(0, (Number(cust.TotalSpent) || 0) + spentDelta))
    .query(`UPDATE Customers SET Points = @Points, TotalSpent = @Spent, UpdatedAt = GETDATE() WHERE Id = @Id`);
  if (pointsDelta !== 0) {
    await pool
      .request()
      .input('CustomerId', sql.Int, cust.Id)
      .input('OrderId', sql.Int, order.Id)
      .input('Delta', sql.Int, pointsDelta)
      .input('Current', sql.Int, newPoints)
      .input('Reason', sql.NVarChar(255), `Điều chỉnh do sửa đơn #${order.OrderCode}`)
      .input('By', sql.NVarChar(100), user.slice(0, 100))
      .query(`INSERT INTO CustomerPointsLog (CustomerId, OrderId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt)
              VALUES (@CustomerId, @OrderId, @Delta, @Current, @Reason, @By, GETDATE())`);
  }
}
