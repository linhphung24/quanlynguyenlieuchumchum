/**
 * Bán OFFLINE trên app máy POS (Tauri, `desktop/pos/`):
 *  - `buildOfflineCache` : dữ liệu app lưu sẵn để bán khi mất mạng (menu, tồn còn bán, mẫu bill, ca đang mở, thu ngân)
 *  - `importOfflineOrders`: app có mạng lại → gửi các đơn đã bán offline lên. Chống trùng bằng `PosOrders.OfflineId`
 *    (unique) → gửi lại bao nhiêu lần cũng chỉ ghi 1 lần.
 *
 * Đơn offline luôn là MANG VỀ, TIỀN MẶT, không khách hàng / điểm. Giờ bán = giờ trên máy POS (giờ VN, như GETDATE()).
 * Gán ca: ca của cửa hàng có khoảng [mở ca, chốt ca] chứa giờ bán; không có → ca đang mở; vẫn không có → ngoài ca.
 * Ca đã chốt → tính lại doanh thu đã lưu của ca (`refreshClosedShiftTotals`).
 * Sau khi ghi: trừ kho thành phẩm (có thể âm — tiền đã thu) + phát hành hóa đơn máy tính tiền nền (như thanh toán thường).
 */
import { executeNonQuery, executeQuery, getDbPool, sql } from '@/lib/db';
import { ensurePosOrderSchema } from '@/lib/pos/orderSchema';
import { ensureShiftSchema, getOpenShift, refreshClosedShiftTotals } from '@/lib/pos/shifts';
import { getPosStock } from '@/lib/pos/sellCheck';
import { deductFgForPosOrder } from '@/lib/pos/fgSale';
import { autoIssueForPosOrder } from '@/lib/einvoice/store';
import { getStore } from '@/lib/stores';
import { logAudit } from '@/lib/audit';
import { ceilMoney } from '@/lib/utils';

/** Số đơn tối đa 1 lần gửi */
export const OFFLINE_BATCH_MAX = 50;

let ready: Promise<void> | null = null;
function ensureOfflineSchema(): Promise<void> {
  if (!ready) {
    ready = ensurePosOrderSchema()
      .then(() => ensureShiftSchema())
      .then(() =>
        executeNonQuery(`
          IF COL_LENGTH('PosOrders', 'OfflineId') IS NULL
            ALTER TABLE PosOrders ADD OfflineId NVARCHAR(64) NULL;`)
      )
      .then(() =>
        executeNonQuery(`
          IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PosOrders_OfflineId')
            CREATE UNIQUE INDEX UX_PosOrders_OfflineId ON PosOrders (OfflineId) WHERE OfflineId IS NOT NULL;`)
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

// ───────────────────────────── Dữ liệu lưu sẵn cho app ─────────────────────────────

export interface OfflineCache {
  version: 1;
  generatedAt: string;
  storeId: number;
  storeName: string;
  cashier: string;
  shift: { id: number; code: string; openedAt: string | null } | null;
  menu: {
    id: number;
    code: string;
    barcode: string;
    name: string;
    category: string;
    unit: string;
    price: number;
    sortOrder: number;
  }[];
  /** Tồn còn bán được của món đang theo dõi tồn (key = id món). Món không có trong đây = bán tự do */
  stock: Record<string, number>;
  template: Record<string, unknown>;
}

const wall = (d: Date | null | undefined) => {
  if (!d) return null;
  // Cột giờ POS lưu bằng GETDATE() (giờ VN) → driver trả như UTC; đọc lại theo UTC để giữ nguyên giờ tường
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${x.getUTCFullYear()}-${p(x.getUTCMonth() + 1)}-${p(x.getUTCDate())} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}:${p(x.getUTCSeconds())}`;
};

export async function buildOfflineCache(storeId: number, cashier: string): Promise<OfflineCache> {
  const [store, shift, menuRows, stock, tplRows] = await Promise.all([
    getStore(storeId),
    getOpenShift(storeId),
    executeQuery<any>(
      `SELECT Id, Code, Barcode, Name, Category, Unit, Price, SortOrder
         FROM PosMenuItems WHERE IsActive = 1 AND Price > 0
        ORDER BY Category, SortOrder, Name`
    ),
    getPosStock(storeId),
    executeQuery<any>(`SELECT TOP 1 * FROM PosReceiptTemplates WHERE IsDefault = 1 ORDER BY Id DESC`).catch(() => []),
  ]);
  const t = tplRows[0] || {};
  const stockOut: Record<string, number> = {};
  for (const [id, s] of Object.entries(stock)) stockOut[id] = Math.max(0, Number(s.available) || 0);
  const now = new Date();
  return {
    version: 1,
    generatedAt: now.toISOString(),
    storeId,
    storeName: store?.Name || 'Cửa hàng',
    cashier,
    shift: shift ? { id: Number(shift.Id), code: String(shift.ShiftCode || ''), openedAt: wall(shift.OpenedAt) } : null,
    menu: menuRows.map((m) => ({
      id: Number(m.Id),
      code: String(m.Code || ''),
      barcode: String(m.Barcode || ''),
      name: String(m.Name || ''),
      category: String(m.Category || 'Khác'),
      unit: String(m.Unit || 'cái'),
      price: Number(m.Price) || 0,
      sortOrder: Number(m.SortOrder) || 0,
    })),
    stock: stockOut,
    template: {
      ShopName: t.ShopName || 'CHUM CHUM BAKERY',
      ShopAddress: t.ShopAddress || '',
      ShopPhone: t.ShopPhone || '',
      HeaderTitle: t.HeaderTitle || 'PHIẾU THANH TOÁN',
      FooterMessage: t.FooterMessage || 'Cảm ơn Quý khách & Hẹn gặp lại!',
      WifiInfo: t.WifiInfo || '',
      PaperSize: t.PaperSize || 'k80',
      ShowCashier: t.ShowCashier !== false && t.ShowCashier !== 0,
      ShowItemNote: t.ShowItemNote !== false && t.ShowItemNote !== 0,
    },
  };
}

// ───────────────────────────── Nhận đơn offline ─────────────────────────────

export interface OfflineOrderInput {
  offlineId: string;
  code: string;
  storeId: number;
  createdBy?: string;
  /** 'YYYY-MM-DD HH:mm:ss' giờ máy POS */
  paidAt: string;
  items: { menuItemId: number; code?: string; name: string; unit?: string; qty: number; price: number; note?: string }[];
  cashReceived?: number;
  cashChange?: number;
  note?: string;
  voided?: boolean;
  voidReason?: string;
}

export interface OfflineImportResult {
  offlineId: string;
  status: 'created' | 'duplicate' | 'error';
  orderId?: number;
  orderCode?: string;
  error?: string;
}

const TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function validate(o: OfflineOrderInput): string | null {
  if (!o || typeof o !== 'object') return 'Dữ liệu đơn không hợp lệ';
  if (!o.offlineId || !/^[A-Za-z0-9_-]{8,64}$/.test(String(o.offlineId))) return 'Mã đơn offline không hợp lệ';
  if (!o.code || String(o.code).length > 50) return 'Số đơn không hợp lệ';
  if (!TIME_RE.test(String(o.paidAt || ''))) return 'Giờ bán không hợp lệ';
  if (!Array.isArray(o.items) || !o.items.length || o.items.length > 200) return 'Đơn không có món';
  for (const it of o.items) {
    if (!Number.isInteger(Number(it.menuItemId)) || Number(it.menuItemId) <= 0) return 'Món không hợp lệ';
    if (!(Number(it.qty) > 0) || Number(it.qty) > 10000) return `Số lượng món "${it.name}" không hợp lệ`;
    if (!(Number(it.price) >= 0) || Number(it.price) > 1e9) return `Giá món "${it.name}" không hợp lệ`;
  }
  return null;
}

/** Ca chứa giờ bán (theo giờ tường VN) của cửa hàng */
async function shiftForTime(storeId: number, paidAt: string): Promise<{ id: number; closed: boolean } | null> {
  const rows = await executeQuery<any>(
    `SELECT TOP 1 Id, Status FROM PosShifts
      WHERE StoreId = @St AND OpenedAt <= CONVERT(DATETIME2, @T, 120)
        AND (Status = 'open' OR ClosedAt >= CONVERT(DATETIME2, @T, 120))
      ORDER BY OpenedAt DESC`,
    { St: { type: sql.Int, value: storeId }, T: { type: sql.VarChar(19), value: paidAt } }
  );
  if (rows[0]) return { id: Number(rows[0].Id), closed: rows[0].Status !== 'open' };
  const open = await getOpenShift(storeId);
  return open ? { id: Number(open.Id), closed: false } : null;
}

async function importOne(o: OfflineOrderInput, user: { id: string; name: string }): Promise<OfflineImportResult> {
  const err = validate(o);
  if (err) return { offlineId: String(o?.offlineId || ''), status: 'error', error: err };

  const dup = await executeQuery<any>(`SELECT Id, OrderCode FROM PosOrders WHERE OfflineId = @Oid`, {
    Oid: { type: sql.NVarChar(64), value: o.offlineId },
  });
  if (dup[0]) return { offlineId: o.offlineId, status: 'duplicate', orderId: Number(dup[0].Id), orderCode: dup[0].OrderCode };

  const storeId = Number(o.storeId) || 1;
  const store = await getStore(storeId);
  if (!store) return { offlineId: o.offlineId, status: 'error', error: `Không có cửa hàng #${storeId}` };

  // Món phải còn trong Menu bán (không bắt buộc đang bán — có thể vừa tắt sau khi bán offline)
  const ids = Array.from(new Set(o.items.map((i) => Number(i.menuItemId))));
  const menu = await executeQuery<any>(
    `SELECT Id, Code, Name, Unit FROM PosMenuItems WHERE Id IN (${ids.map((_, i) => `@M${i}`).join(',')})`,
    Object.fromEntries(ids.map((id, i) => [`M${i}`, { type: sql.Int, value: id }]))
  );
  const byId = new Map(menu.map((m) => [Number(m.Id), m]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) return { offlineId: o.offlineId, status: 'error', error: `Món #${missing.join(', #')} không còn trong Menu bán` };

  const lines = o.items.map((it) => {
    const m = byId.get(Number(it.menuItemId));
    const qty = Math.round(Number(it.qty) * 100) / 100;
    const price = Math.round(Number(it.price));
    return {
      menuItemId: Number(it.menuItemId),
      code: String(m.Code || it.code || '').slice(0, 50),
      name: String(it.name || m.Name || 'Món').slice(0, 255),
      unit: String(it.unit || m.Unit || 'cái').slice(0, 20),
      qty,
      price,
      subtotal: Math.round(qty * price),
      note: it.note ? String(it.note).slice(0, 255) : null,
    };
  });
  const subtotal = lines.reduce((s, l) => s + l.subtotal, 0);
  const voided = !!o.voided;

  // Giờ bán sau thời điểm hiện tại (đồng hồ máy POS chạy nhanh) → lấy giờ server
  const shift = voided ? null : await shiftForTime(storeId, o.paidAt);
  const cashier = String(o.createdBy || user.name || 'Thu ngân POS').slice(0, 100);
  const noteParts = ['Bán offline (máy POS mất mạng)'];
  if (o.note) noteParts.push(String(o.note));
  if (voided) noteParts.push(`Huỷ trên máy POS: ${String(o.voidReason || '').slice(0, 300)}`);

  let orderCode = String(o.code).slice(0, 50);
  const codeTaken = await executeQuery<any>(`SELECT TOP 1 Id FROM PosOrders WHERE OrderCode = @C`, {
    C: { type: sql.NVarChar(50), value: orderCode },
  });
  if (codeTaken[0]) orderCode = `${orderCode.slice(0, 44)}-${o.offlineId.slice(-5)}`;

  const pool = await getDbPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let orderId: number;
  try {
    const ins = await new sql.Request(tx)
      .input('OfflineId', sql.NVarChar(64), o.offlineId)
      .input('OrderCode', sql.NVarChar(50), orderCode)
      .input('ShiftId', sql.Int, shift?.id ?? null)
      .input('Note', sql.NVarChar(sql.MAX), noteParts.join(' · '))
      .input('Subtotal', sql.Decimal(18, 2), subtotal)
      .input('Final', sql.Decimal(18, 2), subtotal)
      .input('PayStatus', sql.NVarChar(20), voided ? 'cancelled' : 'paid')
      .input('OrderStatus', sql.NVarChar(20), voided ? 'cancelled' : 'completed')
      .input('CashReceived', sql.Decimal(18, 2), voided ? 0 : Math.max(0, Number(o.cashReceived) || subtotal))
      .input('CashChange', sql.Decimal(18, 2), voided ? 0 : Math.max(0, Number(o.cashChange) || 0))
      .input('CreatedBy', sql.NVarChar(100), cashier)
      .input('T', sql.VarChar(19), o.paidAt)
      .input('StoreId', sql.Int, storeId)
      .query(`
        DECLARE @At DATETIME2 = CONVERT(DATETIME2, @T, 120);
        IF @At > DATEADD(MINUTE, 10, GETDATE()) SET @At = GETDATE();
        INSERT INTO PosOrders (
          OrderCode, ShiftId, TableId, TableName, OrderType, CustomerName, CustomerPhone,
          PointsEarned, PointsUsed, PointsDiscount, Note,
          Subtotal, DiscountAmount, VatAmount, FinalAmount, PaymentMethod, PaymentStatus, OrderStatus,
          CashReceived, CashChange, CreatedBy, CreatedAt, PaidAt, UpdatedAt, StoreId, OfflineId
        )
        OUTPUT INSERTED.Id
        VALUES (
          @OrderCode, @ShiftId, NULL, NULL, 'takeaway', '', '',
          0, 0, 0, @Note,
          @Subtotal, 0, 0, @Final, 'cash', @PayStatus, @OrderStatus,
          @CashReceived, @CashChange, @CreatedBy, @At, CASE WHEN @PayStatus = 'paid' THEN @At ELSE NULL END, GETDATE(), @StoreId, @OfflineId
        )`);
    orderId = Number(ins.recordset[0].Id);
    for (const l of lines) {
      await new sql.Request(tx)
        .input('OrderId', sql.Int, orderId)
        .input('MenuItemId', sql.Int, l.menuItemId)
        .input('ProductCode', sql.NVarChar(50), l.code || null)
        .input('ProductName', sql.NVarChar(255), l.name)
        .input('Unit', sql.NVarChar(20), l.unit)
        .input('Quantity', sql.Decimal(18, 2), l.qty)
        .input('Price', sql.Decimal(18, 2), l.price)
        .input('Subtotal', sql.Decimal(18, 2), l.subtotal)
        .input('Note', sql.NVarChar(255), l.note)
        .input('Status', sql.NVarChar(20), voided ? 'cancelled' : 'served')
        .query(`
          INSERT INTO PosOrderDetails (OrderId, MenuItemId, ProductId, ProductCode, ProductName, Unit,
            Quantity, Price, Discount, DiscountPercent, Subtotal, Note, Status)
          VALUES (@OrderId, @MenuItemId, NULL, @ProductCode, @ProductName, @Unit,
            @Quantity, @Price, 0, NULL, @Subtotal, @Note, @Status)`);
    }
    await tx.commit();
  } catch (e: any) {
    await tx.rollback().catch(() => undefined);
    // 2 lần gửi chạy cùng lúc: lần sau đụng unique index → coi là trùng
    if (/UX_PosOrders_OfflineId|duplicate key/i.test(String(e?.message))) {
      const again = await executeQuery<any>(`SELECT Id, OrderCode FROM PosOrders WHERE OfflineId = @Oid`, {
        Oid: { type: sql.NVarChar(64), value: o.offlineId },
      });
      if (again[0]) return { offlineId: o.offlineId, status: 'duplicate', orderId: Number(again[0].Id), orderCode: again[0].OrderCode };
    }
    return { offlineId: o.offlineId, status: 'error', error: e?.message || 'Lỗi ghi đơn' };
  }

  if (!voided) {
    // Lỗi các bước sau KHÔNG làm hỏng đơn đã ghi (đơn đã có OfflineId → app không gửi lại)
    await deductFgForPosOrder(orderId, cashier).catch((e) => console.error('[offline] trừ kho thành phẩm lỗi', e));
    if (shift?.closed) await refreshClosedShiftTotals(shift.id).catch((e) => console.error('[offline] tính lại ca lỗi', e));
    void autoIssueForPosOrder(orderId, cashier);
  }
  void logAudit(
    user.id,
    user.name,
    'create',
    'PosOrder',
    String(orderId),
    `${voided ? 'Đơn offline đã huỷ' : 'Đơn bán offline'} ${orderCode} · ${ceilMoney(subtotal).toLocaleString('vi-VN')}đ · bán lúc ${o.paidAt}` +
      (shift ? ` · ca #${shift.id}${shift.closed ? ' (đã chốt — tính lại)' : ''}` : voided ? '' : ' · NGOÀI CA')
  );
  return { offlineId: o.offlineId, status: 'created', orderId, orderCode };
}

/** Ghi tuần tự trong process → 2 lần gửi trùng nhau không ghi đôi (thêm unique index chặn ở DB) */
let chain: Promise<unknown> = Promise.resolve();

export function importOfflineOrders(
  orders: OfflineOrderInput[],
  user: { id: string; name: string },
  canUseStore: (storeId: number) => Promise<boolean>
): Promise<OfflineImportResult[]> {
  const run = async () => {
    await ensureOfflineSchema();
    const out: OfflineImportResult[] = [];
    for (const o of orders.slice(0, OFFLINE_BATCH_MAX)) {
      try {
        if (!(await canUseStore(Number(o?.storeId) || 1))) {
          out.push({ offlineId: String(o?.offlineId || ''), status: 'error', error: 'Tài khoản không được bán ở cửa hàng này' });
          continue;
        }
        out.push(await importOne(o, user));
      } catch (e: any) {
        out.push({ offlineId: String(o?.offlineId || ''), status: 'error', error: e?.message || 'Lỗi' });
      }
    }
    return out;
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}
