import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { emitChat } from './bus';
import { CHANNEL_LABELS, ChatChannel, getThreadContext } from './store';
import { createTrelloCard, addTrelloComment, isTrelloEnabled } from './trello';
import { redeemPoints, refundPoints, earnForCompletedOrder, reverseCompletedOrder, VND_PER_POINT_REDEEM } from './loyalty';
import { sendTextToThread } from './send';
import { buildOrderLines, buildOrderMessage, OrderTextInput, lineDiscount, lineNet } from './orderText';
import { ceilMoney } from '@/lib/utils';

export const ORDER_STATUSES = ['new', 'confirmed', 'making', 'delivering', 'done', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'Mới',
  confirmed: 'Đã xác nhận',
  making: 'Đang làm',
  delivering: 'Đang giao',
  done: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};

export interface OrderItemInput {
  menuItemId?: number | null;
  name: string;
  qty: number;
  price: number;
  note?: string;
  /** Giảm giá riêng món (tiền). Có discountPercent thì tính theo %. */
  discount?: number;
  discountPercent?: number;
}

/** Chuẩn hoá 1 dòng hàng: số lượng, giá, giảm giá dòng (≤ thành tiền). Bỏ trường giảm khi = 0. */
export function normalizeOrderItem(i: OrderItemInput) {
  const qty = Number(i.qty) || 0;
  const price = Math.max(0, Number(i.price) || 0);
  const pct = Math.min(100, Math.max(0, Number(i.discountPercent) || 0));
  const discount = lineDiscount(qty, price, i.discount, pct);
  // Giữ trường phụ của nguồn khác gửi lên (vd unit), bỏ trường giảm giá cũ rồi ghi lại theo chuẩn
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { discount: _d, discountPercent: _p, ...rest } = i;
  return {
    ...rest,
    menuItemId: i.menuItemId ? Number(i.menuItemId) : null,
    name: String(i.name || '').trim(),
    qty,
    price,
    ...(i.note ? { note: String(i.note) } : {}),
    ...(discount > 0 ? { discount, ...(pct > 0 ? { discountPercent: pct } : {}) } : {}),
  };
}

export interface CreateOrderInput {
  threadId?: number | null;
  customerId?: number | null;
  customerName: string;
  phone?: string;
  address?: string;
  deliveryMethod?: 'pickup' | 'delivery';
  deliveryAt?: string | null; // ISO
  items: OrderItemInput[];
  shippingFee?: number;
  discount?: number;
  pointsUsed?: number;
  deposit?: number;
  note?: string;
  /** Chữ viết / in trên bánh (mục "Nội dung" trong mẫu đơn) */
  cakeMessage?: string;
  /** Phụ kiện tặng kèm, mỗi dòng 1 món */
  accessories?: string;
  sendConfirmation?: boolean;
  /** Quy trình sản xuất của việc bếp (Quản trị → Quy trình). Không gửi = mặc định của "Bánh đặt". */
  workflowId?: number | null;
  /** Nguồn đơn khi không gắn hội thoại, vd 'web' (cửa hàng online) */
  channel?: string | null;
  /** Việc bếp tự sinh: mức ưu tiên (0–3) + tổ được giao (vd đơn bánh theo mẫu trên web → tổ sản xuất, ưu tiên Cao) */
  task?: { priority?: number; groupId?: number | null } | null;
  /** Bánh tặng (chỉ đơn giao hàng): người được tặng nhận bánh tại địa chỉ giao */
  isGift?: boolean;
  giftRecipient?: string;
  giftPhone?: string;
  giftNote?: string;
}

const vnd = (n: number) => ceilMoney(n).toLocaleString('vi-VN') + 'đ';

function fmtDeliveryVN(d: Date | null) {
  if (!d) return 'Chưa hẹn';
  return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

async function nextOrderCode() {
  const now = new Date(Date.now() + 7 * 3600 * 1000); // giờ VN
  const ymd = now.toISOString().slice(2, 10).replace(/-/g, '');
  const prefix = `DHO-${ymd}-`;
  const count = await executeScalar<number>('SELECT COUNT(*) FROM ChatOrders WHERE OrderCode LIKE @P', {
    P: { type: sql.NVarChar(30), value: prefix + '%' },
  });
  return prefix + String((count || 0) + 1).padStart(3, '0');
}

let orderColumnsReady: Promise<void> | null = null;
/** Cột CakeMessage / Accessories thêm sau — tự tạo nếu DB chưa có. */
export function ensureOrderColumns(): Promise<void> {
  if (!orderColumnsReady) {
    orderColumnsReady = executeNonQuery(`
      IF COL_LENGTH('ChatOrders', 'CakeMessage') IS NULL ALTER TABLE ChatOrders ADD CakeMessage NVARCHAR(1000) NULL;
      IF COL_LENGTH('ChatOrders', 'Accessories') IS NULL ALTER TABLE ChatOrders ADD Accessories NVARCHAR(2000) NULL;
      IF COL_LENGTH('ChatOrders', 'WorkflowId') IS NULL ALTER TABLE ChatOrders ADD WorkflowId INT NULL;
      IF COL_LENGTH('ChatOrders', 'GiftRecipient') IS NULL
        ALTER TABLE ChatOrders ADD GiftRecipient NVARCHAR(255) NULL, GiftPhone NVARCHAR(20) NULL, GiftNote NVARCHAR(500) NULL;
      IF COL_LENGTH('ChatOrders', 'InvoiceSentAt') IS NULL
        ALTER TABLE ChatOrders ADD InvoiceSentAt DATETIME2 NULL, InvoiceSentBy NVARCHAR(100) NULL;`)
      .then(() => undefined)
      .catch((err) => {
        orderColumnsReady = null;
        throw err;
      });
  }
  return orderColumnsReady;
}

function buildCard(
  o: OrderTextInput & { code: string; subtotal: number; note: string; channel: string | null; createdBy: string }
) {
  const name = `🧾 ${o.code} · ${o.customerName}${o.deliveryAt ? ' · ' + fmtDeliveryVN(o.deliveryAt) : ''}`;
  const desc = [
    ...buildOrderLines(o),
    '---',
    `Mã đơn: ${o.code} · ${o.deliveryMethod === 'delivery' ? 'Giao hàng' : 'Tự đến lấy'} · Kênh: ${
      o.channel ? CHANNEL_LABELS[o.channel as ChatChannel] || o.channel : 'Trực tiếp'
    }`,
    o.note ? `Ghi chú đơn: ${o.note}` : '',
    `_Nhân viên tạo: ${o.createdBy}_`,
  ];
  return { name, desc: desc.filter((l) => l !== '').join('\n\n') };
}

export async function createChatOrder(input: CreateOrderInput, user: string) {
  const items = (input.items || []).map(normalizeOrderItem).filter((i) => i.name && i.qty > 0);
  if (!items.length) throw new Error('Đơn hàng cần ít nhất 1 sản phẩm');
  const customerName = String(input.customerName || '').trim();
  if (!customerName) throw new Error('Vui lòng nhập tên khách hàng');

  let channel: string | null = input.channel ? String(input.channel).slice(0, 20) : null;
  let contactId: number | null = null;
  let customerId = input.customerId || null;
  if (input.threadId) {
    const t = await getThreadContext(input.threadId);
    if (t) {
      channel = t.Channel;
      contactId = t.ContactId;
      customerId = customerId || t.CustomerId || null;
    }
  }

  // Tạm tính = Σ thành tiền dòng SAU giảm giá từng món (giống POS). Giảm cả đơn chỉ còn cho nguồn cũ gửi lên.
  const subtotal = items.reduce((s, i) => s + lineNet(i), 0);
  const shippingFee = Math.max(0, Number(input.shippingFee) || 0);
  const discount = Math.min(subtotal, Math.max(0, Number(input.discount) || 0));
  let pointsUsed = Math.max(0, Math.floor(Number(input.pointsUsed) || 0));
  if (!customerId) pointsUsed = 0;
  const maxPoints = Math.floor(Math.max(0, subtotal + shippingFee - discount) / VND_PER_POINT_REDEEM);
  pointsUsed = Math.min(pointsUsed, maxPoints);
  const pointsDiscount = pointsUsed * VND_PER_POINT_REDEEM;
  const total = Math.max(0, subtotal + shippingFee - discount - pointsDiscount);
  const deposit = Math.max(0, Number(input.deposit) || 0);
  const deliveryAt = input.deliveryAt ? new Date(input.deliveryAt) : null;
  const deliveryMethod = input.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
  const cakeMessage = String(input.cakeMessage || '').trim();
  const accessories = String(input.accessories || '').trim();
  const isGift = !!input.isGift && deliveryMethod === 'delivery';
  const giftRecipient = isGift ? String(input.giftRecipient || '').trim().slice(0, 255) : '';
  const giftPhone = isGift ? String(input.giftPhone || '').trim().slice(0, 20) : '';
  const giftNote = isGift ? String(input.giftNote || '').trim().slice(0, 500) : '';
  if (isGift && (!giftRecipient || !giftPhone)) throw new Error('Bánh tặng: nhập tên và SĐT người được tặng');
  await ensureOrderColumns();
  // Bắt buộc gắn quy trình hợp lệ (đúng loại "Bánh đặt", đang dùng) — kiểm tra TRƯỚC khi ghi đơn
  const { resolveWorkflowForKind } = await import('@/lib/production/workflows');
  const workflow = await resolveWorkflowForKind('order', input.workflowId || null);

  let code = await nextOrderCode();
  let orderId: number | null = null;
  for (let attempt = 0; attempt < 3 && !orderId; attempt++) {
    try {
      orderId = await executeScalar<number>(
        `INSERT INTO ChatOrders (OrderCode, ThreadId, ContactId, CustomerId, Channel, CustomerName, Phone, Address, DeliveryMethod,
           DeliveryAt, Items, Subtotal, ShippingFee, Discount, PointsUsed, PointsDiscount, Total, Deposit, Note, CakeMessage, Accessories, WorkflowId,
           GiftRecipient, GiftPhone, GiftNote, Status, CreatedBy)
         OUTPUT INSERTED.Id
         VALUES (@Code, @Th, @Ct, @Cu, @Ch, @N, @Ph, @Ad, @DM, @DA, @It, @Sub, @Ship, @Dis, @PU, @PD, @Tot, @Dep, @Note, @Cake, @Acc, @Wf,
           @GR, @GP, @GN, 'new', @U)`,
        {
          Code: { type: sql.NVarChar(30), value: code },
          Th: { type: sql.Int, value: input.threadId || null },
          Ct: { type: sql.Int, value: contactId },
          Cu: { type: sql.Int, value: customerId },
          Ch: { type: sql.VarChar(20), value: channel },
          N: { type: sql.NVarChar(255), value: customerName },
          Ph: { type: sql.NVarChar(20), value: (input.phone || '').trim() || null },
          Ad: { type: sql.NVarChar(500), value: (input.address || '').trim() || null },
          DM: { type: sql.VarChar(20), value: deliveryMethod },
          DA: { type: sql.DateTime2, value: deliveryAt && !isNaN(deliveryAt.getTime()) ? deliveryAt : null },
          It: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(items) },
          Sub: { type: sql.Decimal(18, 2), value: subtotal },
          Ship: { type: sql.Decimal(18, 2), value: shippingFee },
          Dis: { type: sql.Decimal(18, 2), value: discount },
          PU: { type: sql.Int, value: pointsUsed },
          PD: { type: sql.Decimal(18, 2), value: pointsDiscount },
          Tot: { type: sql.Decimal(18, 2), value: total },
          Dep: { type: sql.Decimal(18, 2), value: deposit },
          Note: { type: sql.NVarChar(sql.MAX), value: input.note || null },
          Cake: { type: sql.NVarChar(1000), value: cakeMessage || null },
          Acc: { type: sql.NVarChar(2000), value: accessories || null },
          Wf: { type: sql.Int, value: workflow.Id },
          GR: { type: sql.NVarChar(255), value: giftRecipient || null },
          GP: { type: sql.NVarChar(20), value: giftPhone || null },
          GN: { type: sql.NVarChar(500), value: giftNote || null },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
    } catch (e: any) {
      const n = e?.number ?? e?.originalError?.info?.number;
      if (n !== 2601 && n !== 2627) throw e;
      code = code.replace(/\d{3}$/, String(Math.floor(100 + Math.random() * 900)));
    }
  }
  if (!orderId) throw new Error('Không tạo được mã đơn, thử lại');

  // Trừ điểm (nếu lỗi → huỷ đơn vừa tạo)
  if (customerId && pointsUsed > 0) {
    try {
      await redeemPoints(customerId, pointsUsed, code, user);
    } catch (e) {
      await executeNonQuery('DELETE FROM ChatOrders WHERE Id = @Id', { Id: { type: sql.Int, value: orderId } });
      throw e;
    }
  }

  // Tạo thẻ Trello (chỉ khi bật ở Cài đặt) — lỗi Trello KHÔNG làm mất đơn, lưu lỗi để tạo lại
  const text: OrderTextInput = {
    customerName,
    phone: input.phone || '',
    address: input.address || '',
    deliveryMethod,
    deliveryAt,
    items,
    cakeMessage,
    shippingFee,
    discount,
    pointsDiscount,
    total,
    deposit,
    accessories,
    giftRecipient,
    giftPhone,
    giftNote,
  };
  const card = buildCard({ ...text, code, subtotal, note: input.note || '', channel, createdBy: user });
  let trello: { id: string; url: string } | null = null;
  let trelloError: string | null = null;
  try {
    if (await isTrelloEnabled()) trello = await createTrelloCard({ ...card, due: deliveryAt });
  } catch (e: any) {
    trelloError = e.message;
  }
  await executeNonQuery('UPDATE ChatOrders SET TrelloCardId = @Ci, TrelloUrl = @Cu, TrelloError = @Ce WHERE Id = @Id', {
    Id: { type: sql.Int, value: orderId },
    Ci: { type: sql.NVarChar(100), value: trello?.id || null },
    Cu: { type: sql.NVarChar(500), value: trello?.url || null },
    Ce: { type: sql.NVarChar(500), value: trelloError ? trelloError.slice(0, 500) : null },
  });

  let confirmationError: string | null = null;
  if (input.sendConfirmation && input.threadId) {
    try {
      await sendTextToThread(input.threadId, buildOrderMessage(text), user);
    } catch (e: any) {
      confirmationError = e.message;
    }
  }

  await logAudit(user, user, 'CREATE', 'ChatOrders', String(orderId), `Tạo đơn chat ${code} — ${customerName} — ${vnd(total)}`);
  // Đơn mới lên ngay bảng công việc bếp (thay cho thẻ Trello). Lỗi không làm hỏng đơn.
  try {
    const tasks = await import('@/lib/production/tasks');
    await tasks.ensureTaskForOrder(orderId, user, input.task || undefined);
  } catch (e) {
    console.error('[chat-orders] giao việc sản xuất lỗi', e);
  }
  emitChat({ type: 'order', orderId });
  return { id: orderId, code, total, trelloUrl: trello?.url || null, trelloError, confirmationError };
}

export async function getChatOrder(id: number) {
  const rows = await executeQuery<any>('SELECT * FROM ChatOrders WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return rows[0] || null;
}

export interface UpdateOrderInfoInput {
  customerName?: string;
  phone?: string;
  address?: string;
  deliveryMethod?: string;
  deliveryAt?: string | null;
  items?: OrderItemInput[];
  shippingFee?: number;
  deposit?: number;
  note?: string;
  cakeMessage?: string;
  accessories?: string;
  workflowId?: number | null;
}

const itemsLabel = (items: { name: string; qty: number; price?: number; discount?: number }[]) =>
  items
    .map((i) => `${i.qty} ${i.name}${i.price ? ` (${Math.round(i.price / 1000)}k)` : ''}${i.discount ? ` −${Math.round(i.discount / 1000)}k` : ''}`)
    .join(', ') || '(trống)';

/**
 * Sửa thông tin đơn (quản lý sửa trong app Bếp / web). Không đổi trạng thái, điểm đã dùng, giảm giá.
 * Tính lại Tạm tính + Tổng. Trả danh sách thay đổi dạng "trường: cũ → mới" để ghi nhật ký.
 * Đơn đã Hoàn thành / Đã huỷ thì không sửa được (điểm đã tích theo tổng cũ).
 */
export async function updateChatOrderInfo(id: number, input: UpdateOrderInfoInput, user: string) {
  await ensureOrderColumns();
  const o = await getChatOrder(id);
  if (!o) throw new Error('Không tìm thấy đơn');
  if (o.Status === 'done' || o.Status === 'cancelled') {
    throw new Error(`Đơn ${o.OrderCode} đã ${ORDER_STATUS_LABELS[o.Status as OrderStatus]}, không sửa được thông tin`);
  }
  const changes: string[] = [];
  const str = (v: unknown) => String(v ?? '').trim();
  const pick = (key: keyof UpdateOrderInfoInput, old: string, label: string, max: number) => {
    if (input[key] === undefined) return old;
    const v = str(input[key]).slice(0, max);
    if (v !== old) changes.push(`${label}: ${old || '(trống)'} → ${v || '(trống)'}`);
    return v;
  };
  const customerName = pick('customerName', str(o.CustomerName), 'tên khách', 255);
  if (!customerName) throw new Error('Vui lòng nhập tên khách hàng');
  const phone = pick('phone', str(o.Phone), 'SĐT', 20);
  const cakeMessage = pick('cakeMessage', str(o.CakeMessage), 'chữ trên bánh', 1000);
  const accessories = pick('accessories', str(o.Accessories), 'phụ kiện', 2000);
  const note = pick('note', str(o.Note), 'ghi chú nội bộ', 4000);

  let deliveryMethod: 'pickup' | 'delivery' = o.DeliveryMethod === 'delivery' ? 'delivery' : 'pickup';
  if (input.deliveryMethod !== undefined) {
    const m = input.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
    if (m !== deliveryMethod) changes.push(`hình thức nhận: ${m === 'delivery' ? 'lấy tại CH → đi ship' : 'đi ship → lấy tại CH'}`);
    deliveryMethod = m;
  }
  const address = pick('address', str(o.Address), 'địa chỉ', 500);
  if (deliveryMethod === 'delivery' && !address) throw new Error('Đơn ship cần địa chỉ giao');

  let deliveryAt: Date | null = o.DeliveryAt ? new Date(o.DeliveryAt) : null;
  if (input.deliveryAt !== undefined) {
    const d = input.deliveryAt ? new Date(input.deliveryAt) : null;
    const nd = d && !isNaN(d.getTime()) ? d : null;
    if (!nd) throw new Error('Đơn cần ngày giờ nhận');
    if (nd.getTime() !== (deliveryAt?.getTime() ?? null)) changes.push(`giờ nhận: ${fmtDeliveryVN(deliveryAt)} → ${fmtDeliveryVN(nd)}`);
    deliveryAt = nd;
  }

  const oldItems: OrderItemInput[] = (() => {
    try {
      return JSON.parse(o.Items || '[]');
    } catch {
      return [];
    }
  })();
  let items = oldItems;
  if (input.items !== undefined) {
    // Nơi sửa không gửi giảm giá (vd app Bếp cũ) → giữ giảm giá của dòng cũ cùng món (theo % nếu có, không thì số tiền)
    const used = new Set<number>();
    items = (input.items || [])
      .map((i) => {
        if (i.discount === undefined && i.discountPercent === undefined) {
          const idx = oldItems.findIndex(
            (x, k) => !used.has(k) && (i.menuItemId ? Number(x.menuItemId) === Number(i.menuItemId) : String(x.name).trim() === String(i.name).trim())
          );
          if (idx >= 0) {
            used.add(idx);
            return normalizeOrderItem({ ...i, discount: oldItems[idx].discount, discountPercent: oldItems[idx].discountPercent });
          }
        }
        return normalizeOrderItem(i);
      })
      .filter((i) => i.name && i.qty > 0);
    if (!items.length) throw new Error('Đơn hàng cần ít nhất 1 sản phẩm');
    const a = itemsLabel(oldItems);
    const b = itemsLabel(items);
    if (a !== b) changes.push(`sản phẩm: ${a} → ${b}`);
  }
  const money = (key: 'shippingFee' | 'deposit', old: number, label: string) => {
    if (input[key] === undefined) return old;
    const v = Math.max(0, Number(input[key]) || 0);
    if (v !== old) changes.push(`${label}: ${vnd(old)} → ${vnd(v)}`);
    return v;
  };
  const shippingFee = money('shippingFee', Number(o.ShippingFee) || 0, 'phí ship');
  const deposit = money('deposit', Number(o.Deposit) || 0, 'đã cọc');

  let workflowId: number | null = o.WorkflowId != null ? Number(o.WorkflowId) : null;
  if (input.workflowId) workflowId = Number(input.workflowId);

  const subtotal = items.reduce((s, i) => s + lineNet(i), 0);
  const discount = Number(o.Discount) || 0;
  const pointsDiscount = Number(o.PointsDiscount) || 0;
  const total = Math.max(0, subtotal + shippingFee - discount - pointsDiscount);
  const oldTotal = Number(o.Total) || 0;
  if (total !== oldTotal) changes.push(`tổng bill: ${vnd(oldTotal)} → ${vnd(total)}`);

  if (!changes.length && workflowId === (o.WorkflowId ?? null)) return { order: o, changes };

  await executeNonQuery(
    `UPDATE ChatOrders SET CustomerName = @N, Phone = @Ph, Address = @Ad, DeliveryMethod = @DM, DeliveryAt = @DA, Items = @It,
       Subtotal = @Sub, ShippingFee = @Ship, Total = @Tot, Deposit = @Dep, Note = @Note, CakeMessage = @Cake, Accessories = @Acc,
       WorkflowId = @Wf, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: id },
      N: { type: sql.NVarChar(255), value: customerName },
      Ph: { type: sql.NVarChar(20), value: phone || null },
      Ad: { type: sql.NVarChar(500), value: address || null },
      DM: { type: sql.VarChar(20), value: deliveryMethod },
      DA: { type: sql.DateTime2, value: deliveryAt },
      It: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(items) },
      Sub: { type: sql.Decimal(18, 2), value: subtotal },
      Ship: { type: sql.Decimal(18, 2), value: shippingFee },
      Tot: { type: sql.Decimal(18, 2), value: total },
      Dep: { type: sql.Decimal(18, 2), value: deposit },
      Note: { type: sql.NVarChar(sql.MAX), value: note || null },
      Cake: { type: sql.NVarChar(1000), value: cakeMessage || null },
      Acc: { type: sql.NVarChar(2000), value: accessories || null },
      Wf: { type: sql.Int, value: workflowId },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  if (changes.length) {
    if (o.TrelloCardId) addTrelloComment(o.TrelloCardId, `Sửa đơn (${user}):\n- ${changes.join('\n- ')}`);
    await logAudit(user, user, 'UPDATE', 'ChatOrders', String(id), `Sửa đơn ${o.OrderCode}: ${changes.join('; ')}`.slice(0, 4000));
  }
  emitChat({ type: 'order', orderId: id });
  return { order: await getChatOrder(id), changes };
}

export async function updateChatOrderStatus(id: number, status: OrderStatus, user: string) {
  if (!ORDER_STATUSES.includes(status)) throw new Error('Trạng thái không hợp lệ');
  const o = await getChatOrder(id);
  if (!o) throw new Error('Không tìm thấy đơn');
  const prev: OrderStatus = o.Status;
  if (prev === status) return o;
  if (prev === 'cancelled') throw new Error('Đơn đã huỷ, không thể đổi trạng thái');

  let pointsEarned = Number(o.PointsEarned) || 0;
  const total = Number(o.Total) || 0;
  if (o.CustomerId) {
    if (status === 'done' && prev !== 'done') {
      pointsEarned = await earnForCompletedOrder(o.CustomerId, total, o.OrderCode, user);
    } else if (prev === 'done' && status !== 'done') {
      await reverseCompletedOrder(o.CustomerId, total, pointsEarned, o.OrderCode, user);
      pointsEarned = 0;
    }
    if (status === 'cancelled') {
      await refundPoints(o.CustomerId, Number(o.PointsUsed) || 0, o.OrderCode, user);
    }
  }

  await executeNonQuery(
    'UPDATE ChatOrders SET Status = @S, PointsEarned = @PE, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
    {
      Id: { type: sql.Int, value: id },
      S: { type: sql.VarChar(20), value: status },
      PE: { type: sql.Int, value: pointsEarned },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  if (o.TrelloCardId) {
    addTrelloComment(o.TrelloCardId, `Trạng thái: ${ORDER_STATUS_LABELS[prev]} → **${ORDER_STATUS_LABELS[status]}** (${user})`);
  }
  await logAudit(user, user, 'UPDATE', 'ChatOrders', String(id), `Đơn ${o.OrderCode}: ${prev} → ${status}`);
  // Giao việc làm bánh cho bếp (app "Chum Chum Bếp"). Lỗi ở đây không chặn đổi trạng thái đơn.
  try {
    const tasks = await import('@/lib/production/tasks');
    if (status === 'confirmed' || status === 'making') await tasks.ensureTaskForOrder(id, user);
    else if (status === 'cancelled') await tasks.cancelTaskForOrder(id, user);
    else if (status === 'done') await tasks.deliverTaskForOrder(id, user);
  } catch (e) {
    console.error('[chat-orders] giao việc sản xuất lỗi', e);
  }
  // Bánh bán sẵn khách chọn theo ảnh trên web: huỷ → bày bán lại; hoàn thành → đã bán
  if (status === 'cancelled' || status === 'done') {
    try {
      const { settleUnitsForOrder } = await import('@/lib/production/fgUnits');
      await settleUnitsForOrder(id, status === 'cancelled' ? 'release' : 'sold', user);
    } catch (e) {
      console.error('[chat-orders] cập nhật chiếc bánh bán sẵn lỗi', e);
    }
  }
  emitChat({ type: 'order', orderId: id });
  return getChatOrder(id);
}

/** Tạo lại thẻ Trello cho đơn bị lỗi lúc tạo. */
export async function retryTrelloCard(id: number) {
  const o = await getChatOrder(id);
  if (!o) throw new Error('Không tìm thấy đơn');
  if (o.TrelloCardId) return { url: o.TrelloUrl };
  const items: OrderItemInput[] = JSON.parse(o.Items || '[]');
  const deliveryAt = o.DeliveryAt ? new Date(o.DeliveryAt) : null;
  const card = buildCard({
    code: o.OrderCode,
    customerName: o.CustomerName,
    phone: o.Phone || '',
    address: o.Address || '',
    deliveryMethod: o.DeliveryMethod,
    deliveryAt,
    items,
    cakeMessage: o.CakeMessage || '',
    accessories: o.Accessories || '',
    subtotal: Number(o.Subtotal),
    shippingFee: Number(o.ShippingFee),
    discount: Number(o.Discount),
    pointsDiscount: Number(o.PointsDiscount),
    total: Number(o.Total),
    deposit: Number(o.Deposit),
    note: o.Note || '',
    channel: o.Channel,
    createdBy: o.CreatedBy || '',
  });
  const t = await createTrelloCard({ ...card, due: deliveryAt });
  await executeNonQuery('UPDATE ChatOrders SET TrelloCardId = @Ci, TrelloUrl = @Cu, TrelloError = NULL WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
    Ci: { type: sql.NVarChar(100), value: t.id },
    Cu: { type: sql.NVarChar(500), value: t.url },
  });
  emitChat({ type: 'order', orderId: id });
  return { url: t.url };
}
