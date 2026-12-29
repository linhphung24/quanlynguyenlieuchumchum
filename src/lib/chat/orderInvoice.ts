/**
 * Hóa đơn đặt hàng gửi khách ngay trong hội thoại, kèm QR chuyển khoản của cửa hàng.
 *
 * - Số liệu luôn đọc lại từ ChatOrders lúc xem / lúc gửi. Ảnh do trình duyệt vẽ (server không có font chữ Việt),
 *   nên lúc gửi so lại số còn phải trả: khách vừa chuyển tiền hoặc đơn vừa sửa → từ chối, bắt xem lại.
 * - QR = tài khoản ở POS → Cấu hình Ngân hàng QR, nội dung = mã đơn bỏ "-" → SMS ngân hàng tự xác nhận (bankSms.ts).
 *   QR vẽ ngay trên server, không gọi dịch vụ ngoài.
 * - Đơn hoàn thành / đã trả đủ → hóa đơn không có QR (tránh khách trả 2 lần).
 */
import QRCode from 'qrcode';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { ceilMoney } from '@/lib/utils';
import { vietQrPayload } from '@/lib/vietqr';
import { saveUpload } from './files';
import { getThreadPhoneOrders } from './phoneOrders';
import type { UploadInput } from './send';

export interface OrderInvoice {
  orderId: number;
  code: string;
  customerName: string;
  phone: string;
  address: string;
  delivery: boolean;
  deliveryAt: string | null;
  createdAt: string;
  cakeMessage: string;
  items: { name: string; qty: number; unit: string; price: number; discount: number; note: string }[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  pointsDiscount: number;
  total: number;
  deposit: number;
  due: number;
  paid: boolean;
  shop: { name: string; address: string; phone: string };
  transfer: { qr: string; content: string; bankName: string; accountNumber: string; accountHolder: string } | null;
  /** Vì sao hóa đơn không có QR (null = có QR) */
  noQrReason: string | null;
  message: string;
}

const vnd = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;

/** null = không có đơn này, hoặc đơn không thuộc khách của hội thoại */
export async function getOrderInvoice(threadId: number, orderId: number): Promise<OrderInvoice | null> {
  const list = await getThreadPhoneOrders(threadId, 200);
  if (!list?.orders.some((o) => o.Source === 'chat' && o.Id === orderId)) return null;

  const rows = await executeQuery<any>('SELECT * FROM ChatOrders WHERE Id = @Id', { Id: { type: sql.Int, value: orderId } });
  const o = rows[0];
  if (!o) return null;
  if (o.Status === 'cancelled') throw new Error('Đơn đã huỷ, không gửi hóa đơn được');

  const { getBankAccount, transferContent } = await import('@/lib/shop/payment');
  const { getShopSettings } = await import('@/lib/shop/settings');
  const { getCompanyInfo } = await import('@/lib/services/companyInfoService');
  const [bank, company, shop] = await Promise.all([getBankAccount(), getCompanyInfo(), getShopSettings()]);

  let items: any[] = [];
  try {
    const parsed = JSON.parse(o.Items || '[]');
    if (Array.isArray(parsed)) items = parsed;
  } catch {}

  const total = Number(o.Total) || 0;
  const deposit = Number(o.Deposit) || 0;
  const paid = !!o.PaidAt || o.Status === 'done' || (total > 0 && deposit >= total);
  const due = paid ? 0 : Math.max(0, total - deposit);

  let transfer: OrderInvoice['transfer'] = null;
  let noQrReason: string | null = null;
  if (paid) noQrReason = o.Status === 'done' ? 'Đơn đã hoàn thành nên hóa đơn không kèm QR.' : 'Khách đã trả đủ nên hóa đơn không kèm QR.';
  else if (due <= 0) noQrReason = 'Đơn chưa có số tiền nên hóa đơn không kèm QR.';
  else if (!bank) noQrReason = 'Chưa có số tài khoản thật của tiệm. Nhập ở Bán hàng → Cấu hình Ngân hàng QR để hóa đơn có QR.';
  else {
    const content = transferContent(o.OrderCode);
    const payload = vietQrPayload({ bin: bank.bin, account: bank.accountNumber, amount: ceilMoney(due), content });
    transfer = {
      qr: await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 640 }),
      content,
      bankName: bank.bankName,
      accountNumber: bank.accountNumber,
      accountHolder: bank.accountHolder,
    };
  }

  const message = transfer
    ? [
        `Chum Chum gửi bạn hóa đơn của đơn ${o.OrderCode}, ${deposit > 0 ? 'còn lại' : 'tổng'} ${vnd(due)}.`,
        'Bạn quét mã QR trong ảnh, hoặc chuyển khoản tới:',
        `${transfer.bankName} ${transfer.accountNumber}`,
        ...(transfer.accountHolder ? [transfer.accountHolder] : []),
        `Nội dung: ${transfer.content}`,
      ].join('\n')
    : `Chum Chum gửi bạn hóa đơn của đơn ${o.OrderCode}, tổng ${vnd(total)}. Cảm ơn bạn!`;

  return {
    orderId,
    code: o.OrderCode,
    customerName: o.CustomerName || '',
    phone: o.Phone || '',
    address: o.Address || '',
    delivery: o.DeliveryMethod === 'delivery',
    deliveryAt: o.DeliveryAt ? new Date(o.DeliveryAt).toISOString() : null,
    createdAt: new Date(o.CreatedAt).toISOString(),
    cakeMessage: o.CakeMessage || '',
    items: items.map((i) => ({
      name: String(i.name || ''),
      qty: Number(i.qty) || 0,
      unit: String(i.unit || ''),
      price: Number(i.price) || 0,
      discount: Math.max(0, Number(i.discount) || 0),
      note: String(i.note || ''),
    })),
    subtotal: Number(o.Subtotal) || 0,
    shippingFee: Number(o.ShippingFee) || 0,
    discount: Number(o.Discount) || 0,
    pointsDiscount: Number(o.PointsDiscount) || 0,
    total,
    deposit,
    due,
    paid,
    shop: { name: company.Name, address: shop.address || company.Address || '', phone: shop.phone || company.Phone || '' },
    transfer,
    noQrReason,
    message,
  };
}

export class InvoiceChangedError extends Error {}

/** Gửi ảnh hóa đơn + lời nhắn vào hội thoại. `seenDue` / `seenTotal` = số trên ảnh nhân viên đã xem. */
export async function sendOrderInvoice(o: {
  threadId: number;
  orderId: number;
  image: UploadInput;
  text: string;
  seenDue: number;
  seenTotal: number;
  user: string;
  origin: string;
}): Promise<{ warning?: string } | null> {
  const inv = await getOrderInvoice(o.threadId, o.orderId);
  if (!inv) return null;
  if (inv.due !== o.seenDue || inv.total !== o.seenTotal) {
    throw new InvoiceChangedError('Đơn vừa thay đổi số tiền. Đã tải lại hóa đơn, bạn xem lại rồi gửi.');
  }

  const { sendStoredFilesToThread, sendTextToThread } = await import('./send');
  // Hóa đơn nhiều món rất dài: không thu nhỏ theo cạnh dài như ảnh thường, chữ và QR sẽ nhòe
  const stored = await saveUpload(o.image.data, o.image.name, o.image.mime, { compress: { maxSide: 8000, quality: 90 } });
  await sendStoredFilesToThread(o.threadId, [stored], '', o.user, o.origin);

  // Ảnh đã tới khách → ghi nhận ngay, kể cả khi lời nhắn phía sau lỗi
  await executeNonQuery('UPDATE ChatOrders SET InvoiceSentAt = SYSUTCDATETIME(), InvoiceSentBy = @U WHERE Id = @Id', {
    Id: { type: sql.Int, value: o.orderId },
    U: { type: sql.NVarChar(100), value: o.user.slice(0, 100) },
  });
  const { logAudit } = await import('@/lib/audit');
  await logAudit(o.user, o.user, 'UPDATE', 'ChatOrders', String(o.orderId), `Gửi hóa đơn ${inv.code} cho khách qua chat${inv.transfer ? ` kèm QR ${vnd(inv.due)}` : ''}`);

  if (!o.text) return {};
  try {
    await sendTextToThread(o.threadId, o.text, o.user);
    return {};
  } catch (e) {
    return { warning: `Đã gửi ảnh hóa đơn nhưng lời nhắn chưa gửi được: ${(e as Error).message}` };
  }
}
