import { BookingStatus, ProviderId } from './schema';

export interface StopInfo {
  name: string;
  phone: string;
  address: string;
  lat: number;
  lng: number;
}

export interface DeliveryRequest {
  pickup: StopInfo;
  drop: StopInfo;
  /** Tiền tài xế thu hộ của người nhận (tiền bánh còn thiếu). 0 = không thu hộ */
  cod: number;
  /** Ghi chú cho tài xế */
  note: string;
  /** Mã đơn của tiệm (DHO… / CV…) */
  trackingNumber: string;
  /** Tên hàng hiện cho tài xế */
  itemName: string;
}

export interface Quote {
  provider: ProviderId;
  fee: number;
  currency: string;
  distanceKm: number | null;
  durationMin: number | null;
  serviceId: string;
  /** recipient = người nhận trả phí ship cho tài xế; shop = trừ ví / tiệm trả */
  feePayer: 'recipient' | 'shop';
  /** Hãng có thu hộ (COD) được qua API không */
  codSupported: boolean;
  warnings: string[];
}

export interface DriverInfo {
  id: string | null;
  name: string | null;
  phone: string | null;
  plate: string | null;
}

export interface OrderState {
  externalId: string;
  status: BookingStatus;
  rawStatus: string;
  fee: number | null;
  shareLink: string | null;
  driver: DriverInfo | null;
  /** Lý do huỷ / giao thất bại (nếu có) */
  reason: string | null;
}

export interface PlacedOrder extends OrderState {
  serviceId: string;
}

/** 0912345678 / +84912345678 → 84912345678 */
export function phone84(p: string) {
  let d = String(p || '').replace(/[^\d]/g, '');
  if (d.startsWith('0')) d = '84' + d.slice(1);
  else if (!d.startsWith('84') && d.length === 9) d = '84' + d;
  return d;
}
export const phoneE164 = (p: string) => '+' + phone84(p);
/** 84912345678 → 0912345678 (hiển thị) */
export const phoneLocal = (p: string | null | undefined) => {
  const d = String(p || '').replace(/[^\d]/g, '');
  return d.startsWith('84') && d.length >= 11 ? '0' + d.slice(2) : d || null;
};
