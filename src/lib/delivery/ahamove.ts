/**
 * Ahamove API v3 (https://developers.ahamove.com) — giao nội thành.
 * Token lấy bằng api_key + SĐT tài khoản, giữ trong process tới khi hết hạn (JWT exp) hoặc bị 401.
 * Phí ship: payment_method CASH_BY_RECIPIENT = người nhận trả tiền mặt cho tài xế (mặc định của tiệm).
 */
import { DeliverySettings } from './settings';
import { DeliveryRequest, DriverInfo, OrderState, PlacedOrder, Quote, phone84 } from './types';
import { BookingStatus } from './schema';

const BASE = { staging: 'https://partner-apistg.ahamove.com/v3', production: 'https://partner-api.ahamove.com/v3' };

const cache = globalThis as unknown as { __ahamoveToken?: { key: string; token: string; exp: number } };

function jwtExp(token: string): number {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (p?.exp) return Number(p.exp) * 1000;
  } catch {
    /* không phải JWT */
  }
  return Date.now() + 6 * 3600 * 1000;
}

const ERRORS: Record<string, string> = {
  NOT_AUTHORIZED: 'Ahamove từ chối xác thực (kiểm tra API key / SĐT tài khoản)',
  PARTNER_NOT_FOUND: 'API key Ahamove không đúng',
  USER_NOT_FOUND: 'SĐT tài khoản Ahamove chưa đăng ký',
  INVALID_PHONE_NUMBER: 'Số điện thoại không hợp lệ',
  DEACTIVATED_ACCOUNT: 'Tài khoản Ahamove đã bị khoá',
  SERVICE_NOT_FOUND: 'Mã dịch vụ Ahamove không tồn tại (sửa ở Quản trị → Vận chuyển)',
  SERVICE_NOT_VALID_AT_PICKUP: 'Dịch vụ Ahamove không hoạt động ở điểm lấy hàng',
  INVALID_PICKUP_AREA: 'Điểm lấy hàng ngoài vùng phục vụ của Ahamove',
  INVALID_DELIVERY_AREA: 'Điểm giao ngoài vùng phục vụ của Ahamove',
  INVALID_MAX_DISTANCE: 'Quãng đường vượt giới hạn của dịch vụ',
  INVALID_MAX_COD: 'Tiền thu hộ vượt mức cho phép',
  NOT_ENOUGH_CREDIT: 'Ví Ahamove không đủ tiền',
  INVALID_SERVICE_HOUR: 'Ngoài giờ hoạt động của dịch vụ',
  ORDER_NOT_FOUND: 'Không tìm thấy đơn trên Ahamove',
  INVALID_ORDER_STATUS: 'Đơn Ahamove ở trạng thái không huỷ được (tài xế đã lấy hàng?)',
  DUPLICATE_TRACKING_NUMBER: 'Mã đơn này vừa được gửi sang Ahamove',
};

async function token(s: DeliverySettings, force = false): Promise<string> {
  const key = `${s.ahamoveEnv}|${s.ahamoveApiKey}|${s.ahamoveMobile}`;
  const c = cache.__ahamoveToken;
  if (!force && c && c.key === key && c.exp - Date.now() > 60_000) return c.token;
  const r = await raw(s, 'POST', '/accounts/token', { mobile: phone84(s.ahamoveMobile), api_key: s.ahamoveApiKey }, null);
  const t = String(r?.token || '');
  if (!t) throw new Error('Ahamove không trả token');
  cache.__ahamoveToken = { key, token: t, exp: jwtExp(t) };
  return t;
}

async function raw(s: DeliverySettings, method: string, path: string, body: unknown, bearer: string | null) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(BASE[s.ahamoveEnv] + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
      cache: 'no-store',
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const code = String(data?.code || data?.title || data?.error || '').toUpperCase();
      const err = new Error(ERRORS[code] || `Ahamove lỗi ${res.status}${code ? ' ' + code : ''}${data?.description ? ': ' + data.description : ''}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('Ahamove không phản hồi (quá 20 giây)');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Gọi API cần token; 401 → lấy token mới thử lại 1 lần */
async function call(s: DeliverySettings, method: string, path: string, body?: unknown) {
  try {
    return await raw(s, method, path, body, await token(s));
  } catch (e) {
    if ((e as { status?: number }).status === 401) return raw(s, method, path, body, await token(s, true));
    throw e;
  }
}

function service(s: DeliverySettings) {
  const id = (s.ahamoveService || 'BIKE').toUpperCase();
  return id.includes('-') ? { full: id } : { group: id };
}

function path(r: DeliveryRequest) {
  return [
    {
      lat: r.pickup.lat,
      lng: r.pickup.lng,
      address: r.pickup.address,
      name: r.pickup.name,
      mobile: phone84(r.pickup.phone),
    },
    {
      lat: r.drop.lat,
      lng: r.drop.lng,
      address: r.drop.address,
      name: r.drop.name,
      mobile: phone84(r.drop.phone),
      ...(r.cod > 0 ? { cod: Math.round(r.cod) } : {}),
      tracking_number: r.trackingNumber,
      remarks: r.note.slice(0, 500),
    },
  ];
}

const feePayer = (s: DeliverySettings) => (s.ahamovePayment === 'CASH_BY_RECIPIENT' ? 'recipient' : 'shop') as 'recipient' | 'shop';

export async function ahamoveQuote(s: DeliverySettings, r: DeliveryRequest): Promise<Quote> {
  const sv = service(s);
  const body: Record<string, unknown> = {
    order_time: 0,
    path: path(r),
    payment_method: s.ahamovePayment,
    remarks: r.note.slice(0, 500),
    items: [{ _id: r.trackingNumber, name: r.itemName.slice(0, 200), price: 0, num: 1 }],
    ...(sv.full ? { services: [{ _id: sv.full, requests: [] }] } : { group_services: [{ _id: sv.group, group_requests: [] }] }),
  };
  const data = await call(s, 'POST', '/orders/estimates', body);
  const first = Array.isArray(data) ? data.find((x: any) => x?.data) || data[0] : data;
  const d = first?.data || first || {};
  const fee = Number(d.total_price ?? d.total_fee ?? d.total_pay);
  if (!Number.isFinite(fee)) throw new Error(first?.error?.description || first?.error || 'Ahamove không trả phí ship cho tuyến này');
  return {
    provider: 'ahamove',
    fee: Math.round(fee),
    currency: 'VND',
    distanceKm: Number.isFinite(Number(d.distance)) ? Math.round(Number(d.distance) * 10) / 10 : null,
    durationMin: Number.isFinite(Number(d.duration)) ? Math.round(Number(d.duration) / 60) : null,
    serviceId: String(first?.service_id || sv.full || sv.group),
    feePayer: feePayer(s),
    codSupported: true,
    warnings: [],
  };
}

const STATUS: Record<string, BookingStatus> = {
  IDLE: 'assigning',
  ASSIGNING: 'assigning',
  CONFIRMING: 'assigning',
  PAYING: 'assigning',
  ACCEPTED: 'accepted',
  'IN PROCESS': 'picked_up',
  IN_PROCESS: 'picked_up',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

function driverOf(o: any): DriverInfo | null {
  const id = o?.supplier_id ? String(o.supplier_id) : null;
  const name = o?.supplier_name ? String(o.supplier_name) : null;
  if (!id && !name) return null;
  // Ahamove dùng SĐT tài xế làm supplier_id
  const phone = id && /^\+?\d{9,13}$/.test(id) ? id : o?.supplier_mobile ? String(o.supplier_mobile) : null;
  const plate = o?.supplier_plate_number || o?.supplier_plate || o?.plate_number || null;
  return { id, name, phone, plate: plate ? String(plate) : null };
}

/** Đơn Ahamove (từ API chi tiết hoặc payload webhook) → trạng thái chung */
export function ahamoveState(o: any): OrderState {
  const rawStatus = String(o?.status || '').toUpperCase();
  let status = STATUS[rawStatus] || 'assigning';
  const drop = Array.isArray(o?.path) ? o.path[o.path.length - 1] : null;
  let reason: string | null = null;
  if (status === 'completed' && String(drop?.status || '').toUpperCase() === 'FAILED') {
    status = 'failed';
    reason = drop?.fail_comment ? `Giao thất bại: ${drop.fail_comment}` : 'Tài xế báo giao thất bại';
  }
  if (status === 'cancelled') reason = o?.cancel_comment ? String(o.cancel_comment) : o?.cancel_by_user ? 'Tiệm huỷ' : 'Ahamove huỷ đơn';
  const fee = Number(o?.total_price ?? o?.total_pay);
  return {
    externalId: String(o?._id || o?.order_id || ''),
    status,
    rawStatus: o?.sub_status ? `${rawStatus}/${o.sub_status}` : rawStatus,
    fee: Number.isFinite(fee) && fee > 0 ? Math.round(fee) : null,
    shareLink: o?.shared_link ? String(o.shared_link) : null,
    driver: status === 'assigning' ? null : driverOf(o),
    reason,
  };
}

export async function ahamovePlace(s: DeliverySettings, r: DeliveryRequest): Promise<PlacedOrder> {
  const sv = service(s);
  const body: Record<string, unknown> = {
    order_time: 0,
    path: path(r),
    payment_method: s.ahamovePayment,
    remarks: r.note.slice(0, 500),
    items: [{ _id: r.trackingNumber, name: r.itemName.slice(0, 200), price: 0, num: 1 }],
    ...(sv.full ? { service_id: sv.full, requests: [] } : { group_service_id: sv.group, group_requests: [] }),
  };
  const data = await call(s, 'POST', '/orders', body);
  const order = { ...(data?.order || {}), _id: data?.order_id || data?.order?._id, status: data?.status || data?.order?.status, shared_link: data?.shared_link || data?.order?.shared_link };
  if (!order._id) throw new Error('Ahamove không trả mã đơn');
  const st = ahamoveState(order);
  return { ...st, serviceId: String(data?.order?.service_id || sv.full || sv.group) };
}

export async function ahamoveGet(s: DeliverySettings, id: string): Promise<OrderState> {
  const o = await call(s, 'GET', `/orders/${encodeURIComponent(id)}`);
  return ahamoveState(o);
}

export async function ahamoveCancel(s: DeliverySettings, id: string, comment: string) {
  await call(s, 'DELETE', `/orders/${encodeURIComponent(id)}`, { comment: comment || 'Khách hàng muốn hủy đơn' });
}

/** Kiểm tra kết nối: lấy token + danh sách dịch vụ quanh điểm lấy hàng */
export async function ahamoveTest(s: DeliverySettings) {
  await token(s, true);
  const q = s.pickupLat != null && s.pickupLng != null ? `lat=${s.pickupLat}&lng=${s.pickupLng}` : 'city_id=HAN';
  const list = await call(s, 'GET', `/services?${q}&delivery_type=INSTANT`).catch(() => []);
  return {
    services: (Array.isArray(list) ? list : []).map((x: any) => ({ id: String(x._id), name: String(x.name_vi_vn || x.description_vi_vn || x.name || x._id) })),
  };
}
