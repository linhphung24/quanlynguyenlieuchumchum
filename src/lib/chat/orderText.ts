import { ceilMoney } from '@/lib/utils';
/**
 * Dựng nội dung đơn hàng theo mẫu tiệm dùng khi chốt đơn qua chat:
 *   Tên / Sđt / Ngày giờ nhận / Địa chỉ / Sản phẩm / Nội dung / Phí ship / Tổng bill / Phụ kiện tặng kèm
 * Dùng chung cho mô tả thẻ Trello, tin nhắn xác nhận gửi khách và ô xem trước trong modal.
 * File thuần (không import DB) để chạy được cả client lẫn server.
 */

export const ORDER_GREETING = 'Chum Chum gửi bạn thông tin đơn, bạn xem lại giúp tiệm có đúng không nhé:';

export const DEFAULT_ACCESSORIES = ['1 bộ dao thìa đĩa', '1 gói nến tăm (10 cái)', '1 mũ giấy'].join('\n');

export interface OrderTextItem {
  name: string;
  qty: number;
  price: number;
  note?: string;
  /** Giảm giá riêng dòng (tiền), đã quy từ % nếu có */
  discount?: number;
  /** % giảm của dòng (chỉ để hiển thị) */
  discountPercent?: number;
}

/** Tiền giảm của 1 dòng: theo % (nếu có) hoặc số tiền, không vượt thành tiền dòng. */
export function lineDiscount(qty: number, price: number, discount?: number, percent?: number) {
  const gross = Math.max(0, (Number(qty) || 0) * (Number(price) || 0));
  const pct = Math.min(100, Math.max(0, Number(percent) || 0));
  const d = pct > 0 ? Math.round((gross * pct) / 100) : Math.max(0, Math.round(Number(discount) || 0));
  return Math.min(gross, d);
}

/** Thành tiền dòng sau giảm giá */
export function lineNet(i: { qty: number; price: number; discount?: number }) {
  return Math.max(0, (Number(i.qty) || 0) * (Number(i.price) || 0) - Math.max(0, Number(i.discount) || 0));
}

export interface OrderTextInput {
  customerName: string;
  phone: string;
  deliveryAt: Date | null;
  deliveryMethod: string; // pickup | delivery
  address: string;
  items: OrderTextItem[];
  cakeMessage: string;
  shippingFee: number;
  discount: number;
  pointsDiscount: number;
  total: number;
  deposit: number;
  accessories: string;
  /** Bánh tặng: người được tặng (người nhận bánh) — khác người đặt */
  giftRecipient?: string;
  giftPhone?: string;
  /** Lời nhắn / dặn khi giao bánh tặng (giao bất ngờ, kèm thiệp…) */
  giftNote?: string;
}

/** 350000 → "350k", 1250000 → "1.250k", 12500 → "12.500đ" */
export function shortMoney(n: number) {
  const v = Math.round(Number(n) || 0);
  if (v % 1000 === 0) return `${(v / 1000).toLocaleString('vi-VN')}k`;
  return `${ceilMoney(v).toLocaleString('vi-VN')}đ`;
}

/** Giờ VN dạng "20/11 9h30" (giống cách tiệm ghi tay). */
export function fmtPickupTime(d: Date | null) {
  if (!d || isNaN(d.getTime())) return '';
  const vn = new Date(d.getTime() + 7 * 3600 * 1000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const h = vn.getUTCHours();
  const mi = vn.getUTCMinutes();
  return `${dd}/${mm} ${h}h${mi ? String(mi).padStart(2, '0') : ''}`;
}

function itemText(i: OrderTextItem) {
  const qty = i.qty > 1 ? `${i.qty} x ` : '';
  const d = Math.max(0, Number(i.discount) || 0);
  const net = lineNet(i);
  const off = d > 0 ? ` (giảm ${i.discountPercent ? `${i.discountPercent}%` : shortMoney(d)}, gốc ${shortMoney(i.price * i.qty)})` : '';
  const price = i.price > 0 ? ` ${shortMoney(net)}${off}` : '';
  const note = i.note?.trim() ? `, ${i.note.trim()}` : '';
  return `${qty}${i.name}${price}${note}`;
}

/** Các dòng theo mẫu (chưa có lời chào). Mỗi mục cách nhau 1 dòng trống như mẫu gốc. */
export function buildOrderLines(o: OrderTextInput) {
  const products = o.items.length <= 1 ? (o.items[0] ? itemText(o.items[0]) : '') : '\n' + o.items.map((i) => `- ${itemText(i)}`).join('\n');
  const address = o.deliveryMethod === 'delivery' ? o.address.trim() : 'Nhận tại cửa hàng';

  const lines = [
    `Tên : ${o.customerName.trim()}`,
    `Sđt : ${o.phone.trim()}`,
    `Ngày giờ nhận : ${fmtPickupTime(o.deliveryAt)}`,
    `Địa chỉ : ${address}`,
    ...(o.deliveryMethod === 'delivery' && o.giftRecipient?.trim()
      ? [
          `Bánh tặng — người nhận : ${o.giftRecipient.trim()}${o.giftPhone?.trim() ? ` - ${o.giftPhone.trim()}` : ''}`,
          ...(o.giftNote?.trim() ? [`Lời nhắn khi giao : ${o.giftNote.trim()}`] : []),
        ]
      : []),
    `Sản phẩm : ${products}`,
    `Nội dung : ${o.cakeMessage.trim()}`,
    `Phí ship : ${o.shippingFee > 0 ? shortMoney(o.shippingFee) : ''}`,
  ];
  if (o.discount > 0) lines.push(`Giảm giá : -${shortMoney(o.discount)}`);
  if (o.pointsDiscount > 0) lines.push(`Đổi điểm : -${shortMoney(o.pointsDiscount)}`);
  lines.push(`Tổng bill : ${shortMoney(o.total)}`);
  if (o.deposit > 0) lines.push(`Đã cọc : ${shortMoney(o.deposit)} — Còn lại : ${shortMoney(Math.max(0, o.total - o.deposit))}`);

  const acc = o.accessories
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (acc.length) lines.push(['Phụ kiện tặng kèm bánh sinh nhật:', ...acc].join('\n\n'));
  return lines;
}

/** Tin nhắn xác nhận gửi khách (lời chào + mẫu). */
export function buildOrderMessage(o: OrderTextInput) {
  return [ORDER_GREETING, ...buildOrderLines(o)].join('\n\n');
}
