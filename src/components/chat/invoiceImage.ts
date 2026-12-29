import logo from '@/assets/logo-chumchum.png';
import type { OrderInvoice } from '@/lib/chat/orderInvoice';
import { ceilMoney } from '@/lib/utils';

/** Vẽ hóa đơn đặt hàng thành ảnh PNG để gửi trong chat. Vẽ ở trình duyệt vì có sẵn font tiếng Việt của app. */

const W = 720;
const PAD = 44;
const SCALE = 1.5; // ảnh rộng 1080px: đọc rõ trên điện thoại, đủ nhẹ cho Zalo OA (≤ 1 MB)
const INK = '#1a0f07';
const SOFT = '#5b4a3b';
const LINE = '#e6dccf';

const vnd = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('Không tải được ảnh để dựng hóa đơn'));
    im.src = src;
  });
}

/** Ngắt dòng theo bề rộng; từ dài hơn cả dòng thì cắt giữa từ */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= max) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = '';
      for (const ch of Array.from(word)) {
        if (line && ctx.measureText(line + ch).width > max) {
          out.push(line);
          line = '';
        }
        line += ch;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Vẽ từ trên xuống, trả về chiều cao. Gọi 2 lần: lần 1 để đo, lần 2 vẽ thật. */
function paint(ctx: CanvasRenderingContext2D, inv: OrderInvoice, family: string, logoImg: HTMLImageElement, qrImg: HTMLImageElement | null): number {
  const font = (size: number, weight = 400) => {
    ctx.font = `${weight} ${size}px ${family}`;
  };
  const right = W - PAD;
  let y = 0;
  ctx.textBaseline = 'alphabetic';

  // Đầu hóa đơn
  ctx.fillStyle = '#351500';
  ctx.fillRect(0, 0, W, 148);
  const lh = 124;
  const lw = (logoImg.width / logoImg.height) * lh;
  ctx.drawImage(logoImg, PAD - 6, 12, lw, lh);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  font(30, 800);
  ctx.fillText('Hóa đơn đặt hàng', right, 66);
  ctx.fillStyle = '#e9d3b4';
  font(21, 600);
  ctx.fillText(inv.code, right, 100);
  ctx.textAlign = 'left';
  y = 148 + 42;

  // Thông tin khách
  const info: [string, string][] = [
    ['Khách hàng', [inv.customerName, inv.phone].filter(Boolean).join(' · ')],
    ['Ngày đặt', when(inv.createdAt)],
    ...(inv.deliveryAt ? ([[inv.delivery ? 'Giờ giao' : 'Giờ lấy', when(inv.deliveryAt)]] as [string, string][]) : []),
    ['Nhận hàng', inv.delivery ? inv.address || 'Giao tận nơi' : 'Lấy tại cửa hàng'],
    ...(inv.cakeMessage ? ([['Chữ trên bánh', inv.cakeMessage]] as [string, string][]) : []),
  ];
  for (const [label, value] of info) {
    if (!value) continue;
    font(20);
    ctx.fillStyle = SOFT;
    ctx.fillText(label, PAD, y);
    font(20, 600);
    ctx.fillStyle = INK;
    for (const l of wrap(ctx, value, right - PAD - 160)) {
      ctx.fillText(l, PAD + 160, y);
      y += 29;
    }
    y += 4;
  }

  const rule = (color = LINE, h = 1.5) => {
    ctx.fillStyle = color;
    ctx.fillRect(PAD, y, right - PAD, h);
  };
  y += 4;
  rule(INK, 2);
  y += 38;

  // Món
  for (const i of inv.items) {
    const net = Math.max(0, i.qty * i.price - i.discount);
    font(22, 700);
    ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    ctx.fillText(vnd(net), right, y);
    ctx.textAlign = 'left';
    for (const l of wrap(ctx, i.name, right - PAD - 170)) {
      ctx.fillText(l, PAD, y);
      y += 30;
    }
    font(19);
    ctx.fillStyle = SOFT;
    const sub = `${i.qty.toLocaleString('vi-VN')}${i.unit ? ` ${i.unit}` : ''} × ${vnd(i.price)}${i.discount > 0 ? `, giảm ${vnd(i.discount)}` : ''}`;
    for (const l of [...wrap(ctx, sub, right - PAD - 170), ...(i.note ? wrap(ctx, i.note, right - PAD - 170) : [])]) {
      ctx.fillText(l, PAD, y);
      y += 27;
    }
    y += 14;
  }
  rule();
  y += 36;

  // Tổng tiền
  const row = (label: string, value: string, size = 20, weight = 600) => {
    if (size > 24) y += 8;
    font(size, weight === 600 ? 400 : weight);
    ctx.fillStyle = weight === 600 ? SOFT : INK;
    ctx.fillText(label, PAD, y);
    font(size, weight);
    ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    ctx.fillText(value, right, y);
    ctx.textAlign = 'left';
    y += Math.round(size * 1.6);
  };
  const extras = inv.shippingFee > 0 || inv.discount > 0 || inv.pointsDiscount > 0;
  if (extras) row('Tiền hàng', vnd(inv.subtotal));
  if (inv.shippingFee > 0) row('Phí ship', vnd(inv.shippingFee));
  if (inv.discount > 0) row('Giảm giá', `-${vnd(inv.discount)}`);
  if (inv.pointsDiscount > 0) row('Đổi điểm', `-${vnd(inv.pointsDiscount)}`);
  row('Tổng cộng', vnd(inv.total), 26, 800);
  if (inv.paid) row('Thanh toán', 'Đã thanh toán', 22, 700);
  else if (inv.deposit > 0) {
    row('Đã trả trước', vnd(inv.deposit));
    row('Còn phải trả', vnd(inv.due), 26, 800);
  }

  // QR chuyển khoản
  if (inv.transfer && qrImg) {
    const t = inv.transfer;
    y += 6;
    const top = y;
    const qr = 330;
    const cx = W / 2;
    font(19);
    const bankLines = wrap(ctx, [t.bankName, t.accountHolder].filter(Boolean).join(' · '), right - PAD - 48);
    const boxH = 58 + qr + 40 + 36 + bankLines.length * 27 + 30;
    ctx.fillStyle = '#f4efe8';
    ctx.beginPath();
    ctx.roundRect(PAD, top, right - PAD, boxH, 20);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    font(23, 800);
    ctx.fillText(`Quét mã để chuyển ${vnd(inv.due)}`, cx, top + 40);
    ctx.drawImage(qrImg, cx - qr / 2, top + 58, qr, qr);
    y = top + 58 + qr + 40;
    font(28, 800);
    ctx.fillText(t.accountNumber, cx, y);
    y += 36;
    font(19);
    ctx.fillStyle = SOFT;
    for (const l of bankLines) {
      ctx.fillText(l, cx, y);
      y += 27;
    }
    font(20, 700);
    ctx.fillStyle = INK;
    ctx.fillText(`Nội dung: ${t.content}`, cx, y + 7);
    ctx.textAlign = 'left';
    y = top + boxH;
  }

  // Chân hóa đơn
  y += 36;
  ctx.textAlign = 'center';
  ctx.fillStyle = SOFT;
  font(18);
  for (const l of [
    ...wrap(ctx, [inv.shop.phone, inv.shop.address].filter(Boolean).join(' · '), right - PAD),
    'Đây là hóa đơn đặt hàng, không thay cho hóa đơn điện tử.',
  ]) {
    ctx.fillText(l, W / 2, y);
    y += 26;
  }
  ctx.textAlign = 'left';
  return y + 14;
}

export async function drawInvoice(inv: OrderInvoice): Promise<Blob> {
  const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
  // Canvas không tự đợi font: nạp trước cả bộ latin lẫn bộ tiếng Việt
  await Promise.all([400, 600, 700, 800].map((w) => document.fonts.load(`${w} 20px ${family}`, 'Hóa đơn đặt hàng 0123 ỹ').catch(() => [])));
  const [logoImg, qrImg] = await Promise.all([loadImage(logo.src), inv.transfer ? loadImage(inv.transfer.qr) : null]);

  const measure = document.createElement('canvas').getContext('2d');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!measure || !ctx) throw new Error('Trình duyệt không dựng được ảnh hóa đơn');
  const height = Math.ceil(paint(measure, inv, family, logoImg, qrImg));
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(height * SCALE);
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, height);
  paint(ctx, inv, family, logoImg, qrImg);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Trình duyệt không dựng được ảnh hóa đơn'))), 'image/png')
  );
}
