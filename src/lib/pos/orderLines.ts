/**
 * Tính tiền dòng món POS — THUẦN, chạy cả client lẫn server (giỏ hàng, lưu đơn, sửa đơn đã thanh toán dùng chung).
 *
 * Chiết khấu theo % TỪNG MÓN: Discount (tiền) = làm tròn(SL × đơn giá × % / 100) tới đồng.
 * Lưu cả `DiscountPercent` (để hiện lại %) lẫn `Discount` (tiền — hóa đơn điện tử, báo cáo đọc cột này).
 * Dòng cũ chỉ có `Discount` tiền (không có %) → giữ nguyên số tiền.
 */
export const MAX_DISCOUNT_PERCENT = 100;

export function normalizePercent(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_DISCOUNT_PERCENT, Math.round(n * 100) / 100);
}

export interface LineInput {
  Quantity?: number;
  quantity?: number;
  Price?: number;
  price?: number;
  Discount?: number;
  discount?: number;
  DiscountPercent?: number | null;
  discountPercent?: number | null;
}

/** Tính chiết khấu + thành tiền của 1 dòng. */
export function calcLine(it: LineInput): { qty: number; price: number; percent: number | null; discount: number; subtotal: number } {
  const qty = Number(it.Quantity ?? it.quantity ?? 1) || 0;
  const price = Number(it.Price ?? it.price ?? 0) || 0;
  const gross = qty * price;
  const rawPct = it.DiscountPercent ?? it.discountPercent;
  let percent: number | null = null;
  let discount: number;
  if (rawPct !== undefined && rawPct !== null && String(rawPct) !== '') {
    percent = normalizePercent(rawPct);
    discount = Math.round((gross * percent) / 100);
  } else {
    discount = Math.max(0, Number(it.Discount ?? it.discount ?? 0) || 0);
  }
  discount = Math.min(discount, Math.max(0, gross));
  return { qty, price, percent: percent || null, discount, subtotal: Math.max(0, gross - discount) };
}

/** Tổng tiền món trước & sau chiết khấu dòng. */
export function sumLines(items: LineInput[]) {
  let gross = 0;
  let discount = 0;
  for (const it of items) {
    const c = calcLine(it);
    gross += c.qty * c.price;
    discount += c.discount;
  }
  return { gross, lineDiscount: discount, subtotal: gross - discount };
}
