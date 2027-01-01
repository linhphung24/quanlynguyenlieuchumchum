/**
 * Đặt trước món đang hết trên web khách (THUẦN — trình duyệt + máy chủ dùng chung, giờ VN = UTC+7 cố định).
 *
 * - Đặt trước giờ `cutoff` (18:00) → nhận sớm nhất `from` (10:00) hôm sau; từ `cutoff` trở đi → `from` ngày kia.
 * - Đặt xa nhất `maxDays` ngày. Nhận trong khung `from`–`to` (to = giờ đóng cửa).
 * - Cả đơn là đơn đặt trước khi có món vượt số còn trong tủ, hoặc ngày nhận xa hơn số ngày cho hàng có sẵn. Khi đó
 *   bếp làm mới cả đơn: mọi món phải thuộc danh mục được đặt trước, không đi chung với chiếc bánh chọn theo ảnh.
 */
import { vnDayStart, vnMinuteOfDay } from './cakeTiming';

const DAY = 86_400_000;
const SLOT_MIN = 30;

export interface PreorderRules {
  enabled: boolean;
  cutoff: string;
  from: string;
  to: string;
  maxDays: number;
}

export interface StockTimeRules {
  openTime: string;
  closeTime: string;
  leadMinutes: number;
  maxDays: number;
}

export interface DaySlots {
  /** 00:00 giờ VN của ngày (ms UTC) */
  day: number;
  /** Các mốc nhận hàng (ms UTC) */
  slots: number[];
}

const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const ceilSlot = (min: number) => Math.ceil(min / SLOT_MIN) * SLOT_MIN;

/** Số ngày (theo lịch VN) từ hôm nay tới ngày nhận */
export const vnDayDiff = (at: number, now: number) => Math.round((vnDayStart(at) - vnDayStart(now)) / DAY);

/** dd/mm theo giờ VN */
export const vnDayMonth = (t: number) => {
  const d = new Date(vnDayStart(t) + 7 * 3600_000);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Thời điểm nhận sớm nhất của đơn đặt trước (ms UTC) */
export function preorderEarliest(now: number, r: PreorderRules): number {
  const days = vnMinuteOfDay(now) < toMin(r.cutoff) ? 1 : 2;
  return vnDayStart(now) + days * DAY + toMin(r.from) * 60_000;
}

/** Ngày nhận xa nhất: ít nhất vẫn có 1 ngày chọn được dù cài đặt số ngày quá nhỏ */
const lastDiff = (now: number, r: PreorderRules) => Math.max(r.maxDays, vnDayDiff(preorderEarliest(now, r), now));

export function preorderTimeError(at: number, now: number, r: PreorderRules): string | null {
  const earliest = preorderEarliest(now, r);
  if (at < earliest) return `Món đặt trước nhận sớm nhất ${r.from} ngày ${vnDayMonth(earliest)}`;
  if (vnDayDiff(at, now) > lastDiff(now, r)) return `Chỉ nhận đặt trước tối đa ${lastDiff(now, r)} ngày`;
  const m = vnMinuteOfDay(at);
  if (m < toMin(r.from) || m > toMin(r.to)) return `Giờ nhận món đặt trước trong khoảng ${r.from} đến ${r.to}`;
  return null;
}

function daySlots(day: number, fromMin: number, toMinute: number, notBefore: number): number[] {
  const out: number[] = [];
  for (let m = ceilSlot(fromMin); m <= toMinute; m += SLOT_MIN) {
    const at = day + m * 60_000;
    if (at >= notBefore) out.push(at);
  }
  return out;
}

/** Ngày + mốc giờ chọn được cho đơn đặt trước (chỉ các ngày còn giờ) */
export function preorderSlots(now: number, r: PreorderRules): DaySlots[] {
  const earliest = preorderEarliest(now, r);
  const today = vnDayStart(now);
  const out: DaySlots[] = [];
  for (let i = vnDayDiff(earliest, now); i <= lastDiff(now, r); i++) {
    const slots = daySlots(today + i * DAY, toMin(r.from), toMin(r.to), earliest);
    if (slots.length) out.push({ day: today + i * DAY, slots });
  }
  return out;
}

/** Ngày + mốc giờ chọn được cho bánh có sẵn trong tủ */
export function stockSlots(now: number, r: StockTimeRules): DaySlots[] {
  const today = vnDayStart(now);
  const out: DaySlots[] = [];
  for (let i = 0; i <= r.maxDays; i++) {
    const slots = daySlots(today + i * DAY, toMin(r.openTime), toMin(r.closeTime), now + r.leadMinutes * 60_000);
    if (slots.length) out.push({ day: today + i * DAY, slots });
  }
  return out;
}

/** Món có bán theo từng chiếc (chọn theo ảnh) không đặt trước được */
export function canPreorder(item: { category: string; unitCount: number }, categories: string[], enabled: boolean): boolean {
  return enabled && item.unitCount === 0 && categories.includes(item.category);
}

export interface PlanLine {
  id: number;
  qty: number;
  available: number;
  /** Món được phép đặt trước (canPreorder) */
  preorder: boolean;
}

export type OrderPlan =
  | { kind: 'stock' }
  | { kind: 'preorder' }
  /** Vượt số còn mà không đặt trước được */
  | { kind: 'short'; ids: number[] }
  /** Phải tách 2 đơn: units = có chiếc bánh chọn theo ảnh, category = có món không nhận đặt trước */
  | { kind: 'split'; reason: 'units' | 'category'; ids: number[] };

export function planOrder(o: {
  lines: PlanLine[];
  /** Số chiếc bánh chọn theo ảnh trong đơn */
  unitCount: number;
  /** Số ngày từ hôm nay tới ngày nhận; null = khách chưa chọn */
  dayDiff: number | null;
  /** Hàng có sẵn cho hẹn trước tối đa bao nhiêu ngày */
  stockMaxDays: number;
}): OrderPlan {
  const over = o.lines.filter((l) => l.qty > l.available);
  const short = over.filter((l) => !l.preorder);
  if (short.length) return { kind: 'short', ids: short.map((l) => l.id) };
  const far = o.dayDiff != null && o.dayDiff > o.stockMaxDays;
  if (!over.length && !far) return { kind: 'stock' };
  if (o.unitCount > 0) return { kind: 'split', reason: 'units', ids: [] };
  const other = o.lines.filter((l) => !l.preorder);
  if (other.length) return { kind: 'split', reason: 'category', ids: other.map((l) => l.id) };
  return { kind: 'preorder' };
}

/**
 * Đơn đặt trước sai giờ nhận: món nào là "vừa hết hàng"? Chỉ khi khách chọn nhận HÔM NAY (đang mua hàng có sẵn thì món hết).
 * Chọn từ ngày mai trở đi mà sai giờ (vd để trang mở qua giờ chốt đơn) thì chỉ cần chọn lại giờ, món vẫn đặt được.
 */
export function soldOutToday(lines: PlanLine[], dayDiff: number): number[] {
  return dayDiff > 0 ? [] : lines.filter((l) => l.qty > l.available).map((l) => l.id);
}

/** Chữ trên thẻ giá của món đang hết: "Đặt trước, mai lấy" / "Đặt trước, lấy từ 03/01" */
export function preorderLabel(now: number, r: PreorderRules): string {
  const at = preorderEarliest(now, r);
  return vnDayDiff(at, now) === 1 ? 'Đặt trước, mai lấy' : `Đặt trước, lấy từ ${vnDayMonth(at)}`;
}
