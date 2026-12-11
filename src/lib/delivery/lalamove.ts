/**
 * Lalamove API v3 (https://developers.lalamove.com) — ký HMAC-SHA256 mỗi request, Market: VN.
 * Báo giá giữ 5 phút → lúc đặt luôn lấy báo giá MỚI rồi đặt ngay.
 * Phí ship trừ ví Lalamove của tiệm (API không có lựa chọn người nhận trả, không thu hộ COD).
 */
import { createHmac, randomUUID } from 'crypto';
import { DeliverySettings } from './settings';
import { DeliveryRequest, DriverInfo, OrderState, PlacedOrder, Quote, phoneE164 } from './types';
import { BookingStatus } from './schema';

const BASE = { sandbox: 'https://rest.sandbox.lalamove.com', production: 'https://rest.lalamove.com' };

const ERRORS: Record<string, string> = {
  ERR_INSUFFICIENT_CREDIT: 'Ví Lalamove không đủ tiền — nạp thêm trên Lalamove Business',
  ERR_OUT_OF_SERVICE_AREA: 'Ngoài vùng phục vụ của Lalamove',
  ERR_INVALID_SERVICE_TYPE: 'Loại xe Lalamove không đúng (sửa ở Quản trị → Vận chuyển)',
  ERR_INVALID_PHONE_NUMBER: 'Số điện thoại không hợp lệ',
  ERR_REVERSE_GEOCODE_FAILURE: 'Lalamove không đọc được toạ độ điểm giao',
  ERR_INVALID_MARKET: 'Tài khoản Lalamove không thuộc thị trường Việt Nam',
  ERR_CANCELLATION_FORBIDDEN: 'Lalamove không cho huỷ nữa (tài xế nhận quá 5 phút hoặc đã lấy hàng) — gọi CSKH Lalamove',
  ERR_RATE_LIMIT_EXCEEDED: 'Gọi Lalamove quá nhanh, thử lại sau ít giây',
};

async function call(s: DeliverySettings, method: string, path: string, body?: unknown) {
  const ts = Date.now().toString();
  const payload = body === undefined ? '' : JSON.stringify(body);
  const sig = createHmac('sha256', s.lalamoveSecret).update(`${ts}\r\n${method}\r\n${path}\r\n\r\n${payload}`).digest('hex');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(BASE[s.lalamoveEnv] + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `hmac ${s.lalamoveApiKey}:${ts}:${sig}`,
        Market: 'VN',
        'Request-ID': randomUUID(),
      },
      body: payload || undefined,
      signal: ctl.signal,
      cache: 'no-store',
    });
    if (res.status === 204) return {};
    const text = await res.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const e0 = Array.isArray(data?.errors) ? data.errors[0] : null;
      const id = String(e0?.id || '');
      const msg =
        ERRORS[id] ||
        (res.status === 401 ? 'Lalamove từ chối xác thực (kiểm tra API key / secret và môi trường)' : `Lalamove lỗi ${res.status}${id ? ' ' + id : ''}${e0?.message ? ': ' + e0.message : ''}`);
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('Lalamove không phản hồi (quá 20 giây)');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

interface LalaQuotation {
  quotationId: string;
  stopIds: string[];
  quote: Quote;
}

async function quotation(s: DeliverySettings, r: DeliveryRequest): Promise<LalaQuotation> {
  const data = await call(s, 'POST', '/v3/quotations', {
    data: {
      serviceType: s.lalamoveService || 'MOTORCYCLE',
      language: 'vi_VN',
      stops: [
        { coordinates: { lat: String(r.pickup.lat), lng: String(r.pickup.lng) }, address: r.pickup.address },
        { coordinates: { lat: String(r.drop.lat), lng: String(r.drop.lng) }, address: r.drop.address },
      ],
    },
  });
  const d = data?.data || {};
  const fee = Number(d?.priceBreakdown?.total);
  if (!d.quotationId || !Number.isFinite(fee)) throw new Error('Lalamove không trả báo giá');
  const dist = Number(d?.distance?.value);
  const warnings = ['Phí trừ ví Lalamove của tiệm (Lalamove chưa cho người nhận trả qua API)'];
  if (r.cod > 0) warnings.push('Lalamove không thu hộ tiền bánh — dặn tài xế / khách chuyển khoản');
  return {
    quotationId: String(d.quotationId),
    stopIds: (d.stops || []).map((x: any) => String(x.stopId)),
    quote: {
      provider: 'lalamove',
      fee: Math.round(fee),
      currency: String(d?.priceBreakdown?.currency || 'VND'),
      // distance.value là mét
      distanceKm: Number.isFinite(dist) ? Math.round((String(d?.distance?.unit || 'm') === 'm' ? dist / 1000 : dist) * 10) / 10 : null,
      durationMin: null,
      serviceId: String(d.serviceType || s.lalamoveService),
      feePayer: 'shop',
      codSupported: false,
      warnings,
    },
  };
}

export async function lalamoveQuote(s: DeliverySettings, r: DeliveryRequest): Promise<Quote> {
  return (await quotation(s, r)).quote;
}

const STATUS: Record<string, BookingStatus> = {
  ASSIGNING_DRIVER: 'assigning',
  ON_GOING: 'accepted',
  PICKED_UP: 'picked_up',
  COMPLETED: 'completed',
  CANCELED: 'cancelled',
  CANCELLED: 'cancelled',
  REJECTED: 'failed',
  EXPIRED: 'failed',
};

function stateOf(d: any): OrderState {
  const rawStatus = String(d?.status || '').toUpperCase();
  const status = STATUS[rawStatus] || 'assigning';
  const fee = Number(d?.priceBreakdown?.total);
  return {
    externalId: String(d?.orderId || ''),
    status,
    rawStatus,
    fee: Number.isFinite(fee) && fee > 0 ? Math.round(fee) : null,
    shareLink: d?.shareLink ? String(d.shareLink) : null,
    driver: d?.driverId ? { id: String(d.driverId), name: null, phone: null, plate: null } : null,
    reason:
      rawStatus === 'REJECTED'
        ? 'Tài xế từ chối 2 lần liên tiếp'
        : rawStatus === 'EXPIRED'
        ? 'Không có tài xế nhận trong 2 giờ'
        : rawStatus === 'CANCELED' || rawStatus === 'CANCELLED'
        ? 'Đơn Lalamove đã huỷ'
        : null,
  };
}

async function driverDetail(s: DeliverySettings, orderId: string, driverId: string): Promise<DriverInfo | null> {
  try {
    const d = (await call(s, 'GET', `/v3/orders/${encodeURIComponent(orderId)}/drivers/${encodeURIComponent(driverId)}`))?.data || {};
    return { id: driverId, name: d.name ? String(d.name) : null, phone: d.phone ? String(d.phone) : null, plate: d.plateNumber ? String(d.plateNumber) : null };
  } catch {
    // 403 ngoài khung thời gian cho xem tài xế
    return { id: driverId, name: null, phone: null, plate: null };
  }
}

export async function lalamovePlace(s: DeliverySettings, r: DeliveryRequest): Promise<PlacedOrder> {
  const q = await quotation(s, r);
  if (q.stopIds.length < 2) throw new Error('Lalamove không trả điểm dừng của báo giá');
  const remarks = [r.note, r.itemName ? `Hàng: ${r.itemName}` : '', `Mã đơn: ${r.trackingNumber}`].filter(Boolean).join('\r\n').slice(0, 1500);
  const data = await call(s, 'POST', '/v3/orders', {
    data: {
      quotationId: q.quotationId,
      sender: { stopId: q.stopIds[0], name: r.pickup.name, phone: phoneE164(r.pickup.phone) },
      recipients: [{ stopId: q.stopIds[1], name: r.drop.name, phone: phoneE164(r.drop.phone), remarks }],
      isPODEnabled: true,
      metadata: { trackingNumber: r.trackingNumber },
    },
  });
  const st = stateOf(data?.data || {});
  if (!st.externalId) throw new Error('Lalamove không trả mã đơn');
  return { ...st, fee: st.fee ?? q.quote.fee, serviceId: q.quote.serviceId };
}

export async function lalamoveGet(s: DeliverySettings, id: string): Promise<OrderState> {
  const d = (await call(s, 'GET', `/v3/orders/${encodeURIComponent(id)}`))?.data || {};
  const st = stateOf(d);
  if (st.driver?.id && st.status !== 'assigning') st.driver = await driverDetail(s, id, st.driver.id);
  return st;
}

export async function lalamoveCancel(s: DeliverySettings, id: string) {
  await call(s, 'DELETE', `/v3/orders/${encodeURIComponent(id)}`);
}

/** Đăng ký URL webhook với Lalamove (Lalamove gọi thử URL, phải trả 200) */
export async function lalamoveSetWebhook(s: DeliverySettings, url: string) {
  await call(s, 'PATCH', '/v3/webhook', { data: { url } });
}

/** Kiểm tra kết nối: danh sách thành phố + loại xe ở Việt Nam */
export async function lalamoveTest(s: DeliverySettings) {
  const data = await call(s, 'GET', '/v3/cities');
  return {
    cities: (data?.data || []).map((c: any) => ({
      locode: String(c.locode || ''),
      name: String(c.name || ''),
      services: (c.services || []).map((x: any) => ({ key: String(x.key), description: String(x.description || x.key) })),
    })),
  };
}

/** Webhook Lalamove: lấy mã đơn (payload chỉ dùng làm tín hiệu — trạng thái thật đọc lại qua API) */
export function lalamoveWebhookOrderId(body: any): string | null {
  const d = body?.data || {};
  const id = d?.order?.orderId || d?.orderId || d?.order?.id || body?.orderId;
  return id ? String(id) : null;
}
