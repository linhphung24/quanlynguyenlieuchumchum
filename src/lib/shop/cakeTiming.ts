/**
 * Giờ nhận bánh đặt theo mẫu (THUẦN — chạy cả client lẫn server, giờ VN = UTC+7 cố định).
 *
 * - Thời gian chuẩn bị: bánh giá ≤ priceThreshold (300k) → leadHoursSmall (4 tiếng), đắt hơn → leadHoursLarge (6 tiếng).
 * - Khách chỉ nhận bánh trong khung [from, to] (08:00 – 16:00), bước 30 phút.
 * - Đặt TRONG khung giờ và còn kịp trong ngày → sớm nhất = bây giờ + thời gian chuẩn bị (làm tròn lên 30').
 * - Đặt NGOÀI khung giờ / không kịp trong ngày → `afterHours`: khách được nhắc nhắn tin Fanpage nếu cần gấp, hoặc nhận
 *   từ nextDayTime (12:00) của ngày làm kế tiếp (trước 8h sáng = ngay hôm nay; nếu from + chuẩn bị muộn hơn thì lấy giờ đó).
 * - Mẫu có "đặt trước N ngày" → không sớm hơn ngày hôm nay + N (từ giờ `from`).
 */

export interface CakeTimingRules {
  from: string;
  to: string;
  leadHoursSmall: number;
  leadHoursLarge: number;
  priceThreshold: number;
  nextDayTime: string;
}

export const VN_OFFSET_MS = 7 * 3600_000;
const DAY = 86_400_000;
const SLOT_MIN = 30;

const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const fmtHm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** Mốc 00:00 giờ VN (tính bằng ms UTC) của ngày chứa t */
export const vnDayStart = (t: number) => Math.floor((t + VN_OFFSET_MS) / DAY) * DAY - VN_OFFSET_MS;
/** Phút trong ngày (giờ VN) */
export const vnMinuteOfDay = (t: number) => Math.floor((t - vnDayStart(t)) / 60_000);

export function cakeLeadHours(price: number, r: CakeTimingRules) {
  return price <= r.priceThreshold ? r.leadHoursSmall : r.leadHoursLarge;
}

export interface EarliestPickup {
  /** Thời điểm nhận sớm nhất (ms UTC), luôn nằm trên mốc 30' trong khung giờ */
  at: number;
  /** Đặt ngoài khung giờ / không kịp trong hôm nay → hiện cảnh báo nhắn tin Fanpage */
  afterHours: boolean;
  leadHours: number;
}

export function earliestCakePickup(now: number, price: number, r: CakeTimingRules, leadDays?: number | null): EarliestPickup {
  const lead = cakeLeadHours(price, r);
  const from = toMin(r.from);
  const to = toMin(r.to);
  const today = vnDayStart(now);
  const nowMin = vnMinuteOfDay(now);
  const ceilSlot = (t: number) => {
    const m = Math.ceil((t - vnDayStart(t)) / 60_000 / SLOT_MIN) * SLOT_MIN;
    return vnDayStart(t) + m * 60_000;
  };
  // Giờ sớm nhất khi bếp bắt đầu làm lúc mở khung giờ của 1 ngày
  const morning = (day: number) => day + Math.max(toMin(r.nextDayTime), from + lead * 60) * 60_000;

  let at: number;
  let afterHours = false;
  const sameDay = ceilSlot(now + lead * 3600_000);
  if (nowMin >= from && nowMin < to && sameDay <= today + to * 60_000 && vnDayStart(sameDay) === today) {
    at = sameDay;
  } else {
    afterHours = true;
    at = morning(nowMin < from ? today : today + DAY);
  }
  if (leadDays && leadDays > 0) {
    const minDay = today + leadDays * DAY + from * 60_000;
    if (at < minDay) at = Math.max(minDay, ceilSlot(minDay));
  }
  // Rơi ra ngoài khung giờ (cấu hình lạ: nextDayTime > to...) → đầu khung ngày hôm sau
  if (vnMinuteOfDay(at) > to) at = vnDayStart(at) + DAY + from * 60_000;
  if (vnMinuteOfDay(at) < from) at = vnDayStart(at) + from * 60_000;
  return { at, afterHours, leadHours: lead };
}

/** Các mốc nhận bánh (30') của 1 ngày VN (dayStart = vnDayStart), chỉ từ `earliest` trở đi. */
export function cakePickupSlots(dayStart: number, earliest: number, r: CakeTimingRules) {
  const out: { at: number; label: string }[] = [];
  for (let m = toMin(r.from); m <= toMin(r.to); m += SLOT_MIN) {
    const t = dayStart + m * 60_000;
    if (t < earliest) continue;
    out.push({ at: t, label: fmtHm(m) });
  }
  return out;
}

/** Kiểm tra giờ khách chọn (server). Trả lỗi dạng chữ hoặc null. `graceMs` = cho phép trễ vì khách mở trang lâu. */
export function validateCakePickup(at: number, now: number, price: number, r: CakeTimingRules, leadDays: number | null | undefined, graceMs = 10 * 60_000) {
  const m = vnMinuteOfDay(at);
  if (m < toMin(r.from) || m > toMin(r.to)) return `Giờ nhận bánh theo mẫu trong khoảng ${r.from} – ${r.to}`;
  const e = earliestCakePickup(now, price, r, leadDays);
  if (at < e.at - graceMs) {
    const d = new Date(e.at + VN_OFFSET_MS);
    const day = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return `Bánh này cần chuẩn bị ít nhất ${e.leadHours} tiếng — giờ nhận sớm nhất hiện là ${fmtHm(vnMinuteOfDay(e.at))} ngày ${day}`;
  }
  return null;
}

export function cakeTimingRules(s: {
  cakePickupFrom: string;
  cakePickupTo: string;
  cakeLeadHoursSmall: number;
  cakeLeadHoursLarge: number;
  cakePriceThreshold: number;
  cakeNextDayTime: string;
}): CakeTimingRules {
  return {
    from: s.cakePickupFrom,
    to: s.cakePickupTo,
    leadHoursSmall: s.cakeLeadHoursSmall,
    leadHoursLarge: s.cakeLeadHoursLarge,
    priceThreshold: s.cakePriceThreshold,
    nextDayTime: s.cakeNextDayTime,
  };
}
