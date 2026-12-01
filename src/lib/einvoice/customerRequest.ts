/**
 * Khách tự yêu cầu xuất hóa đơn công ty bằng mã QR in trên phiếu thanh toán POS.
 *
 * - Link: /hoa-don/<orderId>.<chữ ký HMAC> — chữ ký bằng AUTH_JWT_SECRET → không đoán được link của đơn khác.
 *   Ai cầm phiếu (link) đều xuất được → hạn chế bằng thời hạn 3 giờ tính từ lúc thanh toán (PosOrders.PaidAt)
 *   và mỗi đơn chỉ xuất cho công ty 1 lần qua link (đã có MST → khoá, muốn đổi phải nhờ tiệm).
 * - Gửi xong → hóa đơn NHÁP (chưa số) gửi Zalo theo SĐT khách nhập (lib/einvoice/draft.ts) để khách kiểm tra.
 * - KHÔNG phát hành ngay: thông tin công ty lưu lên đơn + vào hàng chờ DUYỆT TAY (lib/einvoice/review.ts). Người duyệt
 *   (Quản lý / Kế toán / Thủ kho) bấm Duyệt → phát hành (hóa đơn bán lẻ đã phát hành thì lập hóa đơn THAY THẾ).
 * - Email bắt buộc: MISA gửi hóa đơn vào email khi phát hành (IsSendEmail — tài khoản sandbox MISA KHÔNG gửi).
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { executeQuery, sql } from '@/lib/db';
import { EInvoiceBuyer, ensureEInvoiceSchema, getCurrentForSource, getEInvoiceSettings, normalizeBuyer } from './store';
import { ensureReviewSchema, requestCompanyInvoice } from './review';
import { getMeInvoiceConfig } from './meinvoice';

export const REQUEST_WINDOW_MINUTES = 180;
const ACTOR = 'Khách tự xuất (QR)';

function secret(): string {
  const s = process.env.AUTH_JWT_SECRET || '';
  if (s.length < 32) throw new Error('Máy chủ thiếu AUTH_JWT_SECRET');
  return createHmac('sha256', s).update('einvoice-customer-request').digest('hex');
}

const sign = (orderId: number) => createHmac('sha256', secret()).update(`pos:${orderId}`).digest('base64url').slice(0, 22);

export function makeRequestToken(orderId: number): string {
  return `${orderId}.${sign(orderId)}`;
}

/** Trả orderId nếu chữ ký đúng, ngược lại null */
export function verifyRequestToken(token: string): number | null {
  const m = /^(\d{1,10})\.([A-Za-z0-9_-]{22})$/.exec(String(token || ''));
  if (!m) return null;
  const id = Number(m[1]);
  try {
    const a = Buffer.from(m[2]);
    const b = Buffer.from(sign(id));
    return a.length === b.length && timingSafeEqual(a, b) ? id : null;
  } catch {
    return null;
  }
}

export type RequestState = 'open' | 'done' | 'expired' | 'unpaid' | 'disabled' | 'processing';

export interface RequestInfo {
  state: RequestState;
  orderCode: string;
  paidAt: string | null;
  minutesLeft: number;
  total: number;
  items: { name: string; qty: number }[];
  shopName: string;
  company?: { legalName: string; taxCode: string; email: string; invNo: string | null };
}

const maskEmail = (e: string) => e.replace(/^(.{2})[^@]*(@.*)$/, (_, a, b) => `${a}***${b}`);

async function loadOrder(orderId: number) {
  await Promise.all([ensureEInvoiceSchema(), ensureReviewSchema()]);
  const [o] = await executeQuery<any>(
    `SELECT Id, OrderCode, PaymentStatus, PaidAt, FinalAmount, EInvoiceBuyer, EInvoiceRequestedAt,
       CASE WHEN PaidAt IS NULL THEN NULL ELSE DATEDIFF(SECOND, PaidAt, GETDATE()) END AS SecondsSincePaid
     FROM PosOrders WHERE Id = @Id`,
    { Id: { type: sql.Int, value: orderId } }
  );
  return o || null;
}

export async function getRequestInfo(orderId: number): Promise<RequestInfo | null> {
  const o = await loadOrder(orderId);
  if (!o) return null;
  const [settings, current, items, tpl] = await Promise.all([
    getEInvoiceSettings(),
    getCurrentForSource('pos', orderId),
    executeQuery<{ ProductName: string; Quantity: number }>(
      `SELECT ProductName, Quantity FROM PosOrderDetails WHERE OrderId = @Id AND ISNULL(Status, '') <> 'cancelled' ORDER BY Id`,
      { Id: { type: sql.Int, value: orderId } }
    ),
    executeQuery<{ ShopName: string }>(`SELECT TOP 1 ShopName FROM PosReceiptTemplates ORDER BY IsDefault DESC, Id`).catch(() => []),
  ]);
  let requested: EInvoiceBuyer = {};
  try {
    requested = o.EInvoiceBuyer ? JSON.parse(o.EInvoiceBuyer) : {};
  } catch {}
  const secs = o.SecondsSincePaid == null ? null : Number(o.SecondsSincePaid);
  const minutesLeft = secs == null ? 0 : Math.max(0, Math.floor((REQUEST_WINDOW_MINUTES * 60 - secs) / 60));

  let state: RequestState = 'open';
  if (!settings.enabled || !getMeInvoiceConfig()) state = 'disabled';
  else if (o.PaymentStatus !== 'paid') state = 'unpaid';
  else if (current?.BuyerTaxCode && current.Status === 'published') state = 'done';
  else if (current?.BuyerTaxCode && (current.Status === 'pending' || current.Status === 'publishing')) state = 'processing';
  else if (o.EInvoiceRequestedAt && requested.taxCode) state = 'processing'; // đã gửi yêu cầu, chờ tiệm duyệt
  else if (secs == null || secs > REQUEST_WINDOW_MINUTES * 60) state = 'expired';

  return {
    state,
    orderCode: o.OrderCode,
    paidAt: o.PaidAt ? new Date(o.PaidAt).toISOString() : null,
    minutesLeft,
    total: Number(o.FinalAmount) || 0,
    items: items.map((i) => ({ name: i.ProductName, qty: Number(i.Quantity) })),
    shopName: tpl[0]?.ShopName || 'Chum Chum Bakery',
    company:
      current?.BuyerTaxCode && (state === 'done' || state === 'processing')
        ? { legalName: current.BuyerLegalName || '', taxCode: current.BuyerTaxCode, email: maskEmail(current.BuyerEmail || ''), invNo: current.InvNo }
        : state === 'processing' && requested.taxCode
        ? { legalName: requested.legalName || '', taxCode: requested.taxCode, email: maskEmail(requested.email || ''), invNo: null }
        : undefined,
  };
}

/** Khách gửi thông tin công ty → lưu yêu cầu, gửi hóa đơn NHÁP qua Zalo, chờ tiệm duyệt (không phát hành ngay) */
export async function submitRequest(orderId: number, input: EInvoiceBuyer, origin?: string) {
  const info = await getRequestInfo(orderId);
  if (!info) throw new Error('Không tìm thấy đơn hàng');
  if (info.state === 'disabled') throw new Error('Cửa hàng chưa mở xuất hóa đơn điện tử, vui lòng liên hệ quầy');
  if (info.state === 'unpaid') throw new Error('Đơn hàng chưa thanh toán');
  if (info.state === 'done' || info.state === 'processing') throw new Error('Đơn hàng này đã xuất hóa đơn công ty');
  if (info.state === 'expired') throw new Error(`Đã quá ${REQUEST_WINDOW_MINUTES / 60} giờ kể từ lúc thanh toán — vui lòng liên hệ cửa hàng`);

  const buyer = normalizeBuyer(input);
  if (!buyer.taxCode) throw new Error('Nhập mã số thuế công ty');
  if (!buyer.phone || !/^[0-9+().\s-]{8,20}$/.test(buyer.phone)) throw new Error('Nhập số điện thoại hợp lệ');
  if (!buyer.email) throw new Error('Nhập email nhận hóa đơn');

  await requestCompanyInvoice(orderId, buyer, ACTOR);
  const { sendDraftForPosOrder } = await import('./draft');
  const draft = await sendDraftForPosOrder(orderId, ACTOR, origin);
  return {
    status: 'awaiting',
    invNo: null,
    email: maskEmail(buyer.email || ''),
    sandbox: false,
    draftSent: draft.ok,
  };
}

/* ───────────── Tra cứu thông tin doanh nghiệp theo MST ───────────── */

const lookupCache = new Map<string, { at: number; data: { name: string; address: string } | null }>();

/** Tra tên + địa chỉ theo MST (dữ liệu tổng hợp từ Cục Thuế qua api.vietqr.io). null = không tìm thấy */
export async function lookupTaxCode(taxCode: string): Promise<{ name: string; address: string } | null> {
  const mst = String(taxCode || '').replace(/\s+/g, '');
  if (!/^\d{10}(-\d{3})?$|^\d{12}$/.test(mst)) throw new Error('Mã số thuế gồm 10 số, 10 số-3 số hoặc 12 số');
  const hit = lookupCache.get(mst);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.data;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://api.vietqr.io/v2/business/${encodeURIComponent(mst)}`, { signal: ctrl.signal, cache: 'no-store' });
    const j: any = await res.json().catch(() => ({}));
    if (j?.code === '00' && j.data?.name) {
      const data = { name: String(j.data.name), address: String(j.data.address || '') };
      lookupCache.set(mst, { at: Date.now(), data });
      return data;
    }
    if (j?.code === '51') {
      lookupCache.set(mst, { at: Date.now(), data: null });
      return null;
    }
    throw new Error('Dịch vụ tra cứu MST đang bận');
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Tra cứu MST quá lâu, vui lòng nhập tay' : e?.message || 'Không tra cứu được MST');
  } finally {
    clearTimeout(t);
    if (lookupCache.size > 2000) lookupCache.clear();
  }
}
