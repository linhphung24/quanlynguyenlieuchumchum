/**
 * Hóa đơn NHÁP gửi khách qua Zalo trước khi kế toán duyệt (hóa đơn công ty theo yêu cầu, đơn POS).
 *
 * Luồng: khách điền thông tin công ty (QR trên bill) / thu ngân nhập MST → lưu yêu cầu (review.requestCompanyInvoice)
 *   → `sendDraftForPosOrder`: MISA "xem trước" (unpublishview, chưa có số) → PDF → gửi Zalo khách theo SĐT khách nhập,
 *     từ tài khoản Zalo "Chum Chum" (lib/chat/sendToCustomer.ts)
 *   → Kế toán / Quản lý / Thủ kho bấm Duyệt ở trang "Duyệt đơn bán & HĐĐT" → phát hành thật (MISA gửi email cho khách).
 * Kết quả gửi lưu lên đơn (PosOrders.EInvoiceDraft*) để trang duyệt hiện "đã gửi nháp" / lỗi + nút Gửi lại.
 * Không bao giờ chặn việc ghi nhận yêu cầu: lỗi MISA / Zalo chỉ ghi vào EInvoiceDraftError.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { buildDraftPdf, getCurrentForSource, loadPosSource, normalizeBuyer } from './store';
import { ensureReviewSchema } from './review';

const SENDER = 'Hệ thống (HĐĐT nháp)';

export interface DraftResult {
  ok: boolean;
  message: string;
  file?: string | null;
}

async function saveResult(orderId: number, r: { file?: string | null; to?: string | null; error?: string | null }) {
  await executeNonQuery(
    `UPDATE PosOrders SET
       EInvoiceDraftFile = COALESCE(@F, EInvoiceDraftFile),
       EInvoiceDraftAt = CASE WHEN @E IS NULL THEN GETDATE() ELSE EInvoiceDraftAt END,
       EInvoiceDraftTo = CASE WHEN @E IS NULL THEN @To ELSE EInvoiceDraftTo END,
       EInvoiceDraftError = @E
     WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: orderId },
      F: { type: sql.NVarChar(300), value: r.file || null },
      To: { type: sql.NVarChar(200), value: r.to ? r.to.slice(0, 200) : null },
      E: { type: sql.NVarChar(500), value: r.error ? r.error.slice(0, 500) : null },
    }
  );
}

/**
 * Lập hóa đơn nháp cho đơn POS có yêu cầu hóa đơn công ty và gửi Zalo cho khách.
 * Không ném lỗi — trả { ok, message } và lưu kết quả lên đơn.
 */
export async function sendDraftForPosOrder(orderId: number, user: string = SENDER, origin?: string): Promise<DraftResult> {
  let file: string | null = null;
  try {
    await ensureReviewSchema();
    const src = await loadPosSource(orderId);
    const buyer = normalizeBuyer(src.buyer);
    if (!buyer.taxCode) throw new Error('Đơn chưa có thông tin công ty (MST)');
    if (!buyer.phone) throw new Error('Thiếu SĐT khách để gửi Zalo');
    const cur = await getCurrentForSource('pos', orderId);
    let replaces = null;
    if (cur) {
      if (cur.Status === 'published' && (cur.BuyerTaxCode || '') === buyer.taxCode) throw new Error(`Đơn đã có hóa đơn công ty số ${cur.InvNo}`);
      if (cur.Status === 'published') replaces = cur;
      else if (cur.Status === 'pending' || cur.Status === 'publishing') throw new Error('Hóa đơn đang phát hành');
    }

    const pdf = await buildDraftPdf(src, replaces, 'Khách yêu cầu xuất hóa đơn đơn vị (bổ sung thông tin người mua)');
    const { saveUpload } = await import('@/lib/chat/files');
    const stored = await saveUpload(pdf, `HoaDonNhap-${src.sourceCode || orderId}.pdf`, 'application/pdf');
    file = stored.path;

    const text = [
      `Chum Chum gửi bạn bản nháp hóa đơn đơn ${src.sourceCode} cho ${buyer.legalName} (MST ${buyer.taxCode}).`,
      `Bạn xem giúp tên công ty, địa chỉ, số tiền đã đúng chưa nhé, sai chỗ nào nhắn tiệm sửa.`,
      buyer.email ? `Bản chính thức tiệm sẽ gửi về email ${buyer.email} sau khi phát hành.` : 'Bản chính thức tiệm sẽ gửi sau khi phát hành.',
    ].join('\n');

    const { sendPhotosToCustomer } = await import('@/lib/chat/sendToCustomer');
    const base = (origin || process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
    const r = await sendPhotosToCustomer({ phone: buyer.phone }, [stored], text, user, base);
    const to = `Zalo ${buyer.phone}${r.accountName ? ` (từ "${r.accountName}")` : ''}`;
    await saveResult(orderId, { file, to, error: null });
    await logAudit(user, user, 'UPDATE', 'PosOrders', String(orderId), `Gửi hóa đơn nháp ${src.sourceCode} qua ${to}`);
    return { ok: true, message: `Đã gửi hóa đơn nháp qua ${to}`, file };
  } catch (e: any) {
    const msg = String(e?.message || e);
    console.error('[einvoice] draft', orderId, msg);
    await saveResult(orderId, { file, error: msg }).catch(() => undefined);
    return { ok: false, message: msg, file };
  }
}
