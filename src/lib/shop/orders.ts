/**
 * Đặt hàng từ web khách → đơn chat (Channel = 'web') → việc bếp theo quy trình của cửa hàng online.
 * Kho thành phẩm KHÔNG bị trừ lúc đặt: số lượng được "giữ" (catalog.getReservedByItem) cho tới khi
 * nhân viên làm bước giảm kho của quy trình (mặc định "Lấy bánh cất tủ cho khách").
 *
 * Kiểm tra tồn + tạo đơn chạy tuần tự trong process (PM2 1 instance) → 2 khách đặt cùng lúc không bán quá số còn.
 */
import { unitBarcode } from '@/lib/production/unitCode';
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { getShopItems } from './catalog';
import { reserveUnits } from '@/lib/production/fgUnits';
import { ensureWebWorkflowId, getShopSettings, ShopSettings } from './settings';
import { buildWebPayment, effectivePayMode, ensurePaymentColumns, getBankAccount, setOrderPayMethod, PayMethod } from './payment';

export const WEB_CHANNEL = 'web';
export const WEB_ORDER_USER = 'Website';

const g = globalThis as unknown as { __shopOrderLock?: Promise<unknown> };
function withOrderLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = g.__shopOrderLock ?? Promise.resolve();
  const run = prev.then(fn, fn);
  g.__shopOrderLock = run.catch(() => undefined);
  return run;
}

export class ShopError extends Error {
  constructor(message: string, public status = 400, public extra?: Record<string, unknown>) {
    super(message);
  }
}

/** 0912345678 / +84912345678 / 84 912 345 678 → 0912345678; sai định dạng → '' */
export function normalizePhone(raw: unknown): string {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+84')) d = '0' + d.slice(3);
  else if (d.startsWith('84') && d.length === 11) d = '0' + d.slice(2);
  return /^0\d{9}$/.test(d) ? d : '';
}

const vnClock = (d: Date) => new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(11, 16);

function validateTime(at: Date, s: ShopSettings) {
  const now = Date.now();
  if (at.getTime() < now + (s.leadMinutes - 5) * 60_000) {
    throw new ShopError(
      s.leadMinutes >= 60
        ? `Vui lòng chọn giờ nhận sau ít nhất ${Math.round(s.leadMinutes / 6) / 10} giờ kể từ bây giờ`
        : `Vui lòng chọn giờ nhận sau ít nhất ${s.leadMinutes} phút kể từ bây giờ`
    );
  }
  if (at.getTime() > now + (s.maxDays + 1) * 86_400_000) throw new ShopError(`Chỉ nhận đặt trước tối đa ${s.maxDays} ngày`);
  const hm = vnClock(at);
  if (hm < s.openTime || hm > s.closeTime) throw new ShopError(`Giờ nhận hàng trong khoảng ${s.openTime} – ${s.closeTime}`);
}

export interface WebOrderInput {
  customerName?: string;
  phone?: string;
  deliveryMethod?: string;
  address?: string;
  deliveryAt?: string;
  note?: string;
  /** Chữ viết trên bánh (bước "Viết chữ & đóng hộp") */
  cakeMessage?: string;
  /** 'transfer' = chuyển khoản QR (khi cửa hàng cho chọn); bỏ trống = thanh toán khi nhận */
  payMethod?: string;
  /** unitId = chọn đúng 1 chiếc bánh bán sẵn (theo ảnh) — qty luôn 1 */
  items?: { id?: number; qty?: number; unitId?: number }[];
}

export async function placeWebOrder(input: WebOrderInput, account?: { Id: number; CustomerId: number | null } | null) {
  const s = await getShopSettings();
  if (!s.enabled) throw new ShopError('Cửa hàng tạm ngừng nhận đơn online', 503);

  const customerName = String(input.customerName || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (customerName.length < 2) throw new ShopError('Vui lòng nhập họ tên');
  const phone = normalizePhone(input.phone);
  if (!phone) throw new ShopError('Số điện thoại không hợp lệ');
  const delivery = input.deliveryMethod === 'delivery';
  if (delivery && !s.allowDelivery) throw new ShopError('Hiện chỉ nhận đơn đến lấy tại tiệm');
  const address = String(input.address || '').trim().slice(0, 300);
  if (delivery && address.length < 6) throw new ShopError('Vui lòng nhập địa chỉ giao hàng');
  const at = new Date(String(input.deliveryAt || ''));
  if (isNaN(at.getTime())) throw new ShopError('Vui lòng chọn ngày giờ nhận hàng');
  validateTime(at, s);
  const note = String(input.note || '').trim().slice(0, 500);
  const cakeMessage = String(input.cakeMessage || '').trim().slice(0, 200);
  const bank = await getBankAccount();
  const payMode = effectivePayMode(s, bank);
  const payMethod: PayMethod = payMode === 'transfer' || (payMode === 'both' && input.payMethod === 'transfer') ? 'transfer' : 'cod';
  await ensurePaymentColumns();

  // Gộp dòng trùng món; chiếc bánh (unitId) tách riêng
  const wanted = new Map<number, number>();
  const wantedUnits = new Map<number, number>(); // unitId → menuItemId
  for (const i of input.items || []) {
    const id = Number(i?.id);
    const unitId = Number(i?.unitId);
    if (id > 0 && unitId > 0) {
      wantedUnits.set(unitId, id);
      continue;
    }
    const qty = Math.floor(Number(i?.qty));
    if (id > 0 && qty > 0) wanted.set(id, (wanted.get(id) || 0) + qty);
  }
  if (!wanted.size && !wantedUnits.size) throw new ShopError('Giỏ hàng đang trống');
  if (wantedUnits.size > 20) throw new ShopError('Đơn có quá nhiều bánh, vui lòng chia nhỏ');
  if (wanted.size > 30) throw new ShopError('Đơn có quá nhiều món, vui lòng chia nhỏ');

  return withOrderLock(async () => {
    const workflowId = await ensureWebWorkflowId(s, WEB_ORDER_USER);
    const all = new Map((await getShopItems()).map((i) => [i.id, i]));
    const shortages: { id: number; name: string; available: number }[] = [];
    const lines: { menuItemId: number; name: string; qty: number; price: number; note?: string }[] = [];
    const unitPhotos: { id: string; url: string; name: string }[] = [];
    // Chiếc bánh chọn theo ảnh: phải còn đang hiện trên web
    for (const [unitId, id] of Array.from(wantedUnits)) {
      const it = all.get(id);
      const u = it?.units.find((x) => x.id === unitId);
      if (!it || !it.onWeb || !u) {
        shortages.push({ id, name: `${it?.name || 'Bánh'} (chiếc bạn chọn vừa được đặt / không còn)`, available: it?.units.length || 0 });
        continue;
      }
      lines.push({ menuItemId: id, name: it.name, qty: 1, price: it.price, note: `Tem ${unitBarcode(unitId)} (khách chọn theo ảnh)` });
      unitPhotos.push({ id: `unit-${unitId}`, url: u.photoUrl, name: `${it.name} · tem ${unitBarcode(unitId)}` });
    }
    for (const [id, qty] of Array.from(wanted)) {
      const it = all.get(id);
      if (!it || !it.onWeb) {
        shortages.push({ id, name: it?.name || 'Món không còn bán', available: 0 });
        continue;
      }
      if (qty > s.maxQtyPerItem) throw new ShopError(`Mỗi món đặt tối đa ${s.maxQtyPerItem} ${it.unit || 'cái'} / đơn — cần nhiều hơn vui lòng gọi tiệm`);
      if (it.units.length) {
        // Bánh bán theo từng chiếc → phải chọn chiếc theo ảnh
        shortages.push({ id, name: `${it.name} (hãy chọn chiếc bánh theo ảnh)`, available: it.units.length });
        continue;
      }
      if (qty > it.available) shortages.push({ id, name: it.name, available: it.available });
      // Giá luôn lấy từ Menu bán phía server, không tin giá client gửi
      lines.push({ menuItemId: id, name: it.name, qty, price: it.price });
    }
    if (shortages.length) {
      throw new ShopError(
        `Không đủ hàng: ${shortages.map((x) => `${x.name} (còn ${x.available})`).join(', ')}`,
        409,
        { shortages }
      );
    }

    // Khách đã có trong CRM theo SĐT → gắn để tích điểm khi đơn hoàn thành
    const customerId =
      account?.CustomerId ||
      (await executeScalar<number>('SELECT TOP 1 Id FROM Customers WHERE Phone = @P', {
        P: { type: sql.NVarChar(20), value: phone },
      }).catch(() => null));

    const { createChatOrder } = await import('@/lib/chat/orders');
    const order = await createChatOrder(
      {
        customerName,
        phone,
        address: delivery ? address : '',
        deliveryMethod: delivery ? 'delivery' : 'pickup',
        deliveryAt: at.toISOString(),
        items: lines,
        shippingFee: delivery ? s.shippingFee : 0,
        customerId: customerId || null,
        note: ['Đơn đặt trên web', payMethod === 'transfer' ? 'Khách chọn chuyển khoản QR' : 'Thanh toán khi nhận', note ? `Khách ghi chú: ${note}` : '', delivery && !s.shippingFee ? 'Phí ship: báo khách khi xác nhận' : '']
          .filter(Boolean)
          .join(' · '),
        cakeMessage,
        accessories: '',
        sendConfirmation: false,
        workflowId,
        channel: WEB_CHANNEL,
      },
      WEB_ORDER_USER
    );
    await setOrderPayMethod(order.id, payMethod, s.payTimeoutMinutes);
    if (wantedUnits.size) {
      try {
        await reserveUnits(Array.from(wantedUnits.keys()), order.id, WEB_ORDER_USER);
      } catch (e) {
        const { updateChatOrderStatus } = await import('@/lib/chat/orders');
        await updateChatOrderStatus(order.id, 'cancelled', WEB_ORDER_USER).catch(() => {});
        throw new ShopError('Có chiếc bánh bạn chọn vừa được người khác đặt — vui lòng chọn lại', 409);
      }
      // Ảnh từng chiếc khách chọn → ảnh mẫu của việc để nhân viên lấy đúng chiếc
      await executeNonQuery(`UPDATE ProductionTasks SET RefPhotos = @P WHERE ChatOrderId = @O`, {
        P: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(unitPhotos) },
        O: { type: sql.Int, value: order.id },
      }).catch((e) => console.error('[shop] gắn ảnh chiếc bánh vào việc lỗi', e));
    }
    const payRow = (
      await executeQuery<any>(
        `SELECT OrderCode, Status, Total, Deposit, PayMethod, PayDeadline, PaidAt, PaidAmount FROM ChatOrders WHERE Id = @Id`,
        { Id: { type: sql.Int, value: order.id } }
      )
    )[0];
    return { id: order.id, code: order.code, total: order.total, phone, payment: payRow ? buildWebPayment(payRow, bank) : null };
  });
}

const STATUS_TEXT: Record<string, string> = {
  new: 'Tiệm đã nhận đơn',
  confirmed: 'Đã xác nhận',
  making: 'Đang chuẩn bị',
  delivering: 'Đang giao',
  done: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};

/** Khách tra cứu đơn bằng mã đơn + SĐT đặt hàng (SĐT đóng vai trò mật khẩu). */
export async function trackWebOrder(codeRaw: unknown, phoneRaw: unknown) {
  const code = String(codeRaw || '').trim().toUpperCase().slice(0, 30);
  const phone = normalizePhone(phoneRaw);
  if (!code || !phone) throw new ShopError('Nhập mã đơn và số điện thoại đặt hàng');
  await ensurePaymentColumns();
  const rows = await executeQuery<any>(
    `SELECT TOP 1 o.OrderCode, o.Status, o.CustomerName, o.CakeMessage, o.DeliveryMethod, o.DeliveryAt, o.Address, o.Items,
            o.Subtotal, o.ShippingFee, o.Discount, o.Total, o.Deposit, o.CreatedAt,
            o.PayMethod, o.PayDeadline, o.PaidAt, o.PaidAmount,
            t.Steps, t.StepIndex, t.Status AS TaskStatus
     FROM ChatOrders o LEFT JOIN ProductionTasks t ON t.ChatOrderId = o.Id
     WHERE o.OrderCode = @C AND o.Phone = @P AND o.Channel = @Ch`,
    {
      C: { type: sql.NVarChar(30), value: code },
      P: { type: sql.NVarChar(20), value: phone },
      Ch: { type: sql.VarChar(20), value: WEB_CHANNEL },
    }
  );
  const o = rows[0];
  if (!o) throw new ShopError('Không tìm thấy đơn — kiểm tra lại mã đơn và số điện thoại', 404);
  let steps: { label: string; done: boolean }[] = [];
  try {
    const list = JSON.parse(o.Steps || '[]') as { label: string }[];
    const idx = o.StepIndex != null ? Number(o.StepIndex) : -1;
    steps = list.map((s, i) => ({ label: s.label, done: o.Status === 'done' || i <= idx }));
  } catch {
    steps = [];
  }
  return {
    code: o.OrderCode,
    status: o.Status,
    statusText: STATUS_TEXT[o.Status] || o.Status,
    customerName: o.CustomerName,
    deliveryMethod: o.DeliveryMethod,
    deliveryAt: o.DeliveryAt,
    address: o.Address || '',
    cakeMessage: o.CakeMessage || '',
    items: (JSON.parse(o.Items || '[]') as any[]).map((i) => ({ name: i.name, qty: Number(i.qty) || 0, price: Number(i.price) || 0 })),
    subtotal: Number(o.Subtotal) || 0,
    shippingFee: Number(o.ShippingFee) || 0,
    discount: Number(o.Discount) || 0,
    total: Number(o.Total) || 0,
    createdAt: o.CreatedAt,
    steps: o.Status === 'cancelled' ? [] : steps,
    payment: buildWebPayment(o, o.PayMethod === 'transfer' ? await getBankAccount() : null),
  };
}
