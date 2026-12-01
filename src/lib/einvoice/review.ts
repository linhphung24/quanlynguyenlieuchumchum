/**
 * DUYỆT TAY hóa đơn điện tử CÔNG TY cho đơn POS (theo yêu cầu khách).
 *
 * - Hóa đơn máy tính tiền BÁN LẺ phát hành NGAY khi thanh toán (`autoIssueForPosOrder`, store.ts) → đơn hiện "Đã xuất".
 * - Chỉ treo chờ duyệt: đơn thu ngân nhập MST trước khi thanh toán (chưa có hóa đơn → duyệt = phát hành hóa đơn công ty),
 *   đơn khách quét QR xin hóa đơn công ty sau khi đã có hóa đơn bán lẻ (duyệt = lập hóa đơn THAY THẾ), và đơn lỗi /
 *   chưa phát hành được (vd tắt tự xuất). Quản lý / Kế toán / Thủ kho (`canReviewSales`) xem lại, sửa đơn nếu sai
 *   (EditPaidOrderModal — chỉ khi chưa có hóa đơn), rồi bấm Duyệt → đọc dữ liệu đơn MỚI NHẤT (`loadPosSource`) và phát hành.
 * - Khách quét QR trên bill xin hóa đơn công ty → chỉ LƯU thông tin công ty lên đơn (`PosOrders.EInvoiceBuyer`) + đánh dấu
 *   `EInvoiceRequestedAt`; đơn hiện "Chờ duyệt" (hoặc "Chờ duyệt thay thế" nếu hóa đơn bán lẻ đã phát hành).
 * - Ngay khi có yêu cầu hóa đơn công ty: hóa đơn NHÁP (MISA xem trước, chưa số) gửi Zalo khách (lib/einvoice/draft.ts) để khách
 *   tự kiểm tra; người duyệt chỉ bấm Duyệt → phát hành.
 * - "Không xuất" (vd đơn thử, đơn nhập nhầm) — ghi lý do ở `PosOrders.EInvoiceSkipReason`, bỏ được.
 * - Trạng thái duyệt suy ra từ đơn + hóa đơn hiện hành, không lưu bảng riêng → không lệch.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import {
  EInvoiceBuyer,
  ensureEInvoiceSchema,
  getCurrentForSource,
  getEInvoiceSettings,
  issueInvoice,
  loadPosSource,
  normalizeBuyer,
  replaceInvoice,
} from './store';
import { getMeInvoiceConfig } from './meinvoice';
import { ensurePosOrderSchema } from '@/lib/pos/orderSchema';

export type ReviewState = 'awaiting' | 'awaiting_replace' | 'publishing' | 'published' | 'error' | 'skipped';
export const REVIEW_STATE_LABELS: Record<ReviewState, string> = {
  awaiting: 'Chờ duyệt',
  awaiting_replace: 'Chờ duyệt thay thế',
  publishing: 'Đang phát hành',
  published: 'Đã xuất',
  error: 'Lỗi phát hành',
  skipped: 'Không xuất',
};
export const MAX_APPROVE_BATCH = 100;

let ready: Promise<void> | null = null;
export function ensureReviewSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await Promise.all([ensureEInvoiceSchema(), ensurePosOrderSchema()]);
      await executeNonQuery(`
        IF COL_LENGTH('PosOrders', 'EInvoiceRequestedAt') IS NULL ALTER TABLE PosOrders ADD EInvoiceRequestedAt DATETIME2 NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceRequestedBy') IS NULL ALTER TABLE PosOrders ADD EInvoiceRequestedBy NVARCHAR(100) NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceSkipReason') IS NULL ALTER TABLE PosOrders ADD EInvoiceSkipReason NVARCHAR(300) NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceSkipBy') IS NULL ALTER TABLE PosOrders ADD EInvoiceSkipBy NVARCHAR(100) NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceSkipAt') IS NULL ALTER TABLE PosOrders ADD EInvoiceSkipAt DATETIME2 NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceDraftFile') IS NULL ALTER TABLE PosOrders ADD EInvoiceDraftFile NVARCHAR(300) NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceDraftAt') IS NULL ALTER TABLE PosOrders ADD EInvoiceDraftAt DATETIME2 NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceDraftTo') IS NULL ALTER TABLE PosOrders ADD EInvoiceDraftTo NVARCHAR(200) NULL;
        IF COL_LENGTH('PosOrders', 'EInvoiceDraftError') IS NULL ALTER TABLE PosOrders ADD EInvoiceDraftError NVARCHAR(500) NULL;`);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

function parseBuyer(s: string | null | undefined): EInvoiceBuyer {
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    return {};
  }
}

function stateOf(r: any): ReviewState {
  const buyer = parseBuyer(r.EInvoiceBuyer);
  if (!r.InvId) return r.EInvoiceSkipReason ? 'skipped' : 'awaiting';
  if (r.InvStatus === 'error') return 'error';
  if (r.InvStatus === 'pending' || r.InvStatus === 'publishing') return 'publishing';
  if (r.InvStatus === 'published') {
    if (buyer.taxCode && buyer.taxCode !== (r.InvTaxCode || '')) return 'awaiting_replace';
    return 'published';
  }
  return 'awaiting';
}

const MANUAL_REF = `(o.TransactionRef IS NULL OR o.TransactionRef = '' OR o.TransactionRef = N'Thu ngân xác nhận thủ công' OR o.TransactionRef LIKE N'Sửa đơn%')`;

export interface ReviewRow {
  Id: number;
  OrderCode: string;
  PaidAt: string;
  TableName: string | null;
  CustomerName: string | null;
  PaymentMethod: string;
  FinalAmount: number;
  ShiftCode: string | null;
  EditCount: number;
  LastEditedBy: string | null;
  ManualTransfer: boolean;
  MaxDiscountPercent: number;
  DiscountAmount: number;
  ItemCount: number;
  Items: string;
  Buyer: EInvoiceBuyer;
  RequestedAt: string | null;
  RequestedBy: string | null;
  SkipReason: string | null;
  SkipBy: string | null;
  /** Hóa đơn nháp đã gửi khách qua Zalo (hóa đơn công ty theo yêu cầu) */
  Draft: { file: string | null; at: string | null; to: string | null; error: string | null } | null;
  State: ReviewState;
  Invoice: { Id: number; Status: string; InvNo: string | null; InvSeries: string | null; Error: string | null; By: string | null; TaxCode: string | null } | null;
}

/** Đơn POS đã thanh toán trong khoảng ngày (theo ngày thanh toán) kèm trạng thái duyệt hóa đơn. */
export async function listReviewOrders(f: { from: string; to: string }): Promise<ReviewRow[]> {
  await ensureReviewSchema();
  const rows = await executeQuery<any>(
    `SELECT o.Id, o.OrderCode, o.PaidAt, o.TableName, o.CustomerName, o.PaymentMethod, o.FinalAmount, o.DiscountAmount,
            ISNULL(o.EditCount, 0) AS EditCount, o.LastEditedBy, o.EInvoiceBuyer, o.EInvoiceRequestedAt, o.EInvoiceRequestedBy,
            o.EInvoiceSkipReason, o.EInvoiceSkipBy, s.ShiftCode,
            o.EInvoiceDraftFile, o.EInvoiceDraftAt, o.EInvoiceDraftTo, o.EInvoiceDraftError,
            CASE WHEN o.PaymentMethod = 'qr_transfer' AND ${MANUAL_REF} THEN 1 ELSE 0 END AS ManualTransfer,
            d.ItemCount, d.MaxPct, d.Items,
            e.Id AS InvId, e.Status AS InvStatus, e.InvNo, e.InvSeries, e.BuyerTaxCode AS InvTaxCode, e.ErrorMessage, e.CreatedBy AS InvBy
     FROM PosOrders o
     LEFT JOIN PosShifts s ON s.Id = o.ShiftId
     OUTER APPLY (
       SELECT COUNT(*) AS ItemCount, ISNULL(MAX(x.DiscountPercent), 0) AS MaxPct,
              STRING_AGG(CONCAT(x.ProductName, N' ×', FORMAT(x.Quantity, '0.##')), N', ') AS Items
       FROM PosOrderDetails x WHERE x.OrderId = o.Id AND ISNULL(x.Status, '') <> 'cancelled'
     ) d
     OUTER APPLY (
       SELECT TOP 1 Id, Status, InvNo, InvSeries, BuyerTaxCode, ErrorMessage, CreatedBy
       FROM EInvoices WHERE SourceType = 'pos' AND SourceId = o.Id AND ReplacedById IS NULL ORDER BY Id DESC
     ) e
     WHERE o.PaymentStatus = 'paid' AND o.OrderStatus = 'completed'
       AND o.PaidAt >= @From AND o.PaidAt < DATEADD(DAY, 1, @To)
     ORDER BY o.PaidAt DESC, o.Id DESC`,
    { From: { type: sql.Date, value: f.from }, To: { type: sql.Date, value: f.to } }
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    OrderCode: r.OrderCode,
    PaidAt: r.PaidAt,
    TableName: r.TableName,
    CustomerName: r.CustomerName,
    PaymentMethod: r.PaymentMethod,
    FinalAmount: Number(r.FinalAmount) || 0,
    ShiftCode: r.ShiftCode || null,
    EditCount: Number(r.EditCount) || 0,
    LastEditedBy: r.LastEditedBy || null,
    ManualTransfer: !!r.ManualTransfer,
    MaxDiscountPercent: Number(r.MaxPct) || 0,
    DiscountAmount: Number(r.DiscountAmount) || 0,
    ItemCount: Number(r.ItemCount) || 0,
    Items: r.Items || '',
    Buyer: parseBuyer(r.EInvoiceBuyer),
    RequestedAt: r.EInvoiceRequestedAt || null,
    RequestedBy: r.EInvoiceRequestedBy || null,
    SkipReason: r.EInvoiceSkipReason || null,
    SkipBy: r.EInvoiceSkipBy || null,
    Draft:
      r.EInvoiceDraftAt || r.EInvoiceDraftError
        ? { file: r.EInvoiceDraftFile || null, at: r.EInvoiceDraftAt || null, to: r.EInvoiceDraftTo || null, error: r.EInvoiceDraftError || null }
        : null,
    State: stateOf(r),
    Invoice: r.InvId
      ? { Id: Number(r.InvId), Status: r.InvStatus, InvNo: r.InvNo, InvSeries: r.InvSeries, Error: r.ErrorMessage, By: r.InvBy, TaxCode: r.InvTaxCode }
      : null,
  }));
}

export interface ApproveResult {
  orderId: number;
  code: string;
  ok: boolean;
  message: string;
  invNo?: string | null;
}

/** Duyệt + phát hành hóa đơn cho các đơn (tuần tự). Đơn không ở trạng thái cần duyệt → bỏ qua, báo lý do. */
export async function approveOrders(orderIds: number[], user: string): Promise<ApproveResult[]> {
  await ensureReviewSchema();
  const settings = await getEInvoiceSettings();
  if (!settings.enabled) throw new Error('Chưa bật hóa đơn điện tử (Hóa đơn điện tử → Cấu hình)');
  if (!getMeInvoiceConfig()) throw new Error('Máy chủ chưa cấu hình tài khoản meInvoice (biến môi trường MEINVOICE_*)');
  const ids = Array.from(new Set(orderIds.map(Number).filter((n) => n > 0))).slice(0, MAX_APPROVE_BATCH);
  const out: ApproveResult[] = [];

  for (const id of ids) {
    let code = `#${id}`;
    try {
      const [o] = await executeQuery<any>(
        `SELECT Id, OrderCode, PaymentStatus, OrderStatus, EInvoiceBuyer, EInvoiceSkipReason FROM PosOrders WHERE Id = @Id`,
        { Id: { type: sql.Int, value: id } }
      );
      if (!o) throw new Error('Không tìm thấy đơn');
      code = o.OrderCode;
      if (o.PaymentStatus !== 'paid' || o.OrderStatus !== 'completed') throw new Error('Đơn chưa thanh toán / đã huỷ');
      const cur = await getCurrentForSource('pos', id);
      const buyer = parseBuyer(o.EInvoiceBuyer);

      if (!cur) {
        if (o.EInvoiceSkipReason) throw new Error('Đơn đang đánh dấu "Không xuất" — bỏ đánh dấu trước');
        const inv = await issueInvoice(await loadPosSource(id), user);
        out.push(result(id, code, inv));
      } else if (cur.Status === 'error') {
        const inv = await issueInvoice(await loadPosSource(id), user); // phát hành lại với dữ liệu đơn mới nhất, giữ RefID
        out.push(result(id, code, inv));
      } else if (cur.Status === 'published' && buyer.taxCode && buyer.taxCode !== (cur.BuyerTaxCode || '')) {
        const inv = await replaceInvoice(cur.Id, normalizeBuyer(buyer), 'Khách yêu cầu xuất hóa đơn đơn vị (bổ sung thông tin người mua)', user);
        out.push(result(id, code, inv));
      } else if (cur.Status === 'published') {
        out.push({ orderId: id, code, ok: true, message: `Đã có hóa đơn số ${cur.InvNo}`, invNo: cur.InvNo });
      } else {
        out.push({ orderId: id, code, ok: false, message: 'Hóa đơn đang phát hành, chờ giây lát' });
      }
    } catch (e) {
      out.push({ orderId: id, code, ok: false, message: (e as Error).message });
    }
  }
  const okCount = out.filter((r) => r.ok).length;
  await logAudit(user, user, 'UPDATE', 'EInvoices', 'review', `Duyệt hóa đơn ${okCount}/${out.length} đơn POS: ${out.map((r) => r.code).join(', ')}`);
  return out;
}

function result(orderId: number, code: string, inv: any): ApproveResult {
  if (!inv) return { orderId, code, ok: false, message: 'Không phát hành được' };
  if (inv.Status === 'published') return { orderId, code, ok: true, message: `Đã phát hành số ${inv.InvNo}`, invNo: inv.InvNo };
  if (inv.Status === 'error') return { orderId, code, ok: false, message: inv.ErrorMessage || 'Lỗi phát hành' };
  return { orderId, code, ok: true, message: 'Đang phát hành' };
}

/** Đánh dấu / bỏ đánh dấu "Không xuất hóa đơn" (chỉ khi đơn chưa có hóa đơn). */
export async function setSkip(orderId: number, reason: string | null, user: string) {
  await ensureReviewSchema();
  if (await getCurrentForSource('pos', orderId)) throw new Error('Đơn đã có hóa đơn, không đánh dấu "Không xuất" được');
  const r = reason === null ? null : String(reason).trim().slice(0, 300);
  if (r !== null && r.length < 3) throw new Error('Ghi lý do không xuất hóa đơn');
  const n = await executeNonQuery(
    `UPDATE PosOrders SET EInvoiceSkipReason = @R, EInvoiceSkipBy = @U, EInvoiceSkipAt = CASE WHEN @R IS NULL THEN NULL ELSE GETDATE() END
     WHERE Id = @Id AND PaymentStatus = 'paid'`,
    {
      Id: { type: sql.Int, value: orderId },
      R: { type: sql.NVarChar(300), value: r },
      U: { type: sql.NVarChar(100), value: r === null ? null : user.slice(0, 100) },
    }
  );
  if (!n) throw new Error('Không tìm thấy đơn đã thanh toán');
  await logAudit(user, user, 'UPDATE', 'PosOrders', String(orderId), r === null ? 'Bỏ đánh dấu không xuất hóa đơn' : `Không xuất hóa đơn: ${r}`);
}

/** Khách (QR) / thu ngân gửi thông tin công ty → lưu lên đơn + vào hàng chờ duyệt (KHÔNG phát hành ngay). */
export async function requestCompanyInvoice(orderId: number, buyer: EInvoiceBuyer, by: string) {
  await ensureReviewSchema();
  const b = normalizeBuyer(buyer);
  await executeNonQuery(
    `UPDATE PosOrders SET EInvoiceBuyer = @B, EInvoiceRequestedAt = GETDATE(), EInvoiceRequestedBy = @By,
       EInvoiceSkipReason = NULL, EInvoiceSkipBy = NULL, EInvoiceSkipAt = NULL,
       EInvoiceDraftFile = NULL, EInvoiceDraftAt = NULL, EInvoiceDraftTo = NULL, EInvoiceDraftError = NULL
     WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: orderId },
      B: { type: sql.NVarChar(2000), value: JSON.stringify(b) },
      By: { type: sql.NVarChar(100), value: by.slice(0, 100) },
    }
  );
  return b;
}

/** Thu ngân bỏ yêu cầu hóa đơn công ty trước khi thanh toán → xoá đánh dấu yêu cầu (chỉ khi đơn chưa có hóa đơn). */
export async function clearCompanyRequest(orderId: number) {
  await ensureReviewSchema();
  await executeNonQuery(
    `UPDATE PosOrders SET EInvoiceRequestedAt = NULL, EInvoiceRequestedBy = NULL
     WHERE Id = @Id AND NOT EXISTS (SELECT 1 FROM EInvoices WHERE SourceType = 'pos' AND SourceId = @Id)`,
    { Id: { type: sql.Int, value: orderId } }
  );
}

/** Số đơn đang chờ duyệt (badge). */
export async function countAwaiting(days = 7): Promise<number> {
  await ensureReviewSchema();
  const to = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const from = new Date(Date.now() + 7 * 3600e3 - days * 86400e3).toISOString().slice(0, 10);
  const rows = await listReviewOrders({ from, to });
  return rows.filter((r) => r.State === 'awaiting' || r.State === 'awaiting_replace' || r.State === 'error').length;
}
