/**
 * Phiếu chi bán hàng (PCBH): thu ngân chi tiền mặt từ két để mua hàng hóa — CHỈ lập trên app điện thoại,
 * bắt buộc ảnh hàng hóa + ảnh giấy biên nhận / hóa đơn.
 *
 * - Thuộc ca ĐANG MỞ lúc lập. Cộng vào "Chi ra từ két" của ca (computeShiftStats / getMovements) ngay khi lập,
 *   vì tiền đã rời két — kể cả khi kế toán chưa duyệt hoặc từ chối. Chỉ phiếu "Đã huỷ" (người lập huỷ khi ca còn mở) không tính.
 * - Kế toán duyệt (ký) trên web → sinh phiếu chi PC-xxxx trong Thu chi tiền mặt (CashVouchers) để vào sổ quỹ.
 *   Từ chối → không vào sổ quỹ, vẫn tính chi trong ca (lệch phải xử lý với người lập).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { saveUpload, MAX_FILE_BYTES } from '@/lib/chat/files';
import { saveVoucher } from '@/lib/services/cashVoucherService';
import { ShiftError, ensureShiftSchema, getOpenShiftId } from './shifts';

export type ExpenseStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface ExpensePhoto {
  id: string;
  url: string;
  name: string;
}

export interface ExpenseVoucher {
  Id: number;
  Code: string;
  ShiftId: number | null;
  ShiftCode: string | null;
  ShiftStatus: string | null;
  Amount: number;
  Payee: string;
  Content: string;
  Note: string;
  GoodsPhotos: ExpensePhoto[];
  ReceiptPhotos: ExpensePhoto[];
  Status: ExpenseStatus;
  CreatedBy: string;
  CreatedAt: string;
  ReviewedBy: string | null;
  ReviewedAt: string | null;
  ReviewNote: string | null;
  CashVoucherId: number | null;
  CashVoucherCode: string | null;
  /** Ngày lập YYYY-MM-DD theo giờ máy chủ SQL */
  CreatedDate: string;
}

export const MAX_EXPENSE_PHOTOS = 10;

/** Bảng PosExpenseVouchers được tạo trong ensureShiftSchema (số liệu ca đọc bảng này). */
export const ensureExpenseSchema = ensureShiftSchema;

const num = (v: unknown) => Number(v) || 0;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function parsePhotos(v: unknown): ExpensePhoto[] {
  if (!v) return [];
  try {
    const a = JSON.parse(String(v));
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

const SELECT_SQL = `
  SELECT e.*, CONVERT(VARCHAR(10), e.CreatedAt, 23) AS CreatedDate, s.ShiftCode, s.Status AS ShiftStatus, cv.Code AS CashVoucherCode
  FROM PosExpenseVouchers e
  LEFT JOIN PosShifts s ON s.Id = e.ShiftId
  LEFT JOIN CashVouchers cv ON cv.Id = e.CashVoucherId`;

function mapRow(r: any): ExpenseVoucher {
  return {
    Id: num(r.Id),
    Code: r.Code,
    ShiftId: r.ShiftId ? num(r.ShiftId) : null,
    ShiftCode: r.ShiftCode || null,
    ShiftStatus: r.ShiftStatus || null,
    Amount: num(r.Amount),
    Payee: r.Payee || '',
    Content: r.Content || '',
    Note: r.Note || '',
    GoodsPhotos: parsePhotos(r.GoodsPhotos),
    ReceiptPhotos: parsePhotos(r.ReceiptPhotos),
    Status: r.Status,
    CreatedBy: r.CreatedBy || '',
    CreatedAt: iso(r.CreatedAt) || '',
    ReviewedBy: r.ReviewedBy || null,
    ReviewedAt: iso(r.ReviewedAt),
    ReviewNote: r.ReviewNote || null,
    CashVoucherId: r.CashVoucherId ? num(r.CashVoucherId) : null,
    CashVoucherCode: r.CashVoucherCode || null,
    CreatedDate: r.CreatedDate || '',
  };
}

export async function getExpenseVoucher(id: number): Promise<ExpenseVoucher | null> {
  await ensureExpenseSchema();
  const [r] = await executeQuery<any>(`${SELECT_SQL} WHERE e.Id = @Id`, { Id: { type: sql.Int, value: id } });
  return r ? mapRow(r) : null;
}

export async function listExpenseVouchers(opts: {
  status?: string | null;
  from?: string | null;
  to?: string | null;
  shiftId?: number | null;
  createdBy?: string | null;
}): Promise<ExpenseVoucher[]> {
  await ensureExpenseSchema();
  const where: string[] = ['1=1'];
  const params: Record<string, { type: any; value: any }> = {};
  if (opts.status && ['pending', 'approved', 'rejected', 'cancelled'].includes(opts.status)) {
    where.push('e.Status = @Status');
    params.Status = { type: sql.NVarChar(20), value: opts.status };
  }
  // Chờ duyệt: hiện mọi phiếu đang chờ, không giới hạn ngày (tránh sót phiếu cũ)
  if (opts.status !== 'pending') {
    if (opts.from && /^\d{4}-\d{2}-\d{2}$/.test(opts.from)) {
      where.push('e.CreatedAt >= @From');
      params.From = { type: sql.Date, value: opts.from };
    }
    if (opts.to && /^\d{4}-\d{2}-\d{2}$/.test(opts.to)) {
      where.push('e.CreatedAt < DATEADD(DAY, 1, @To)');
      params.To = { type: sql.Date, value: opts.to };
    }
  }
  if (opts.shiftId) {
    where.push('e.ShiftId = @ShiftId');
    params.ShiftId = { type: sql.Int, value: opts.shiftId };
  }
  if (opts.createdBy) {
    where.push('e.CreatedBy = @CreatedBy');
    params.CreatedBy = { type: sql.NVarChar(100), value: opts.createdBy };
  }
  const rows = await executeQuery<any>(`${SELECT_SQL} WHERE ${where.join(' AND ')} ORDER BY e.Id DESC OFFSET 0 ROWS FETCH NEXT 300 ROWS ONLY`, params);
  return rows.map(mapRow);
}

export async function countPendingExpenses(): Promise<{ count: number; amount: number }> {
  await ensureExpenseSchema();
  const [r] = await executeQuery<any>(
    `SELECT COUNT(*) AS Cnt, ISNULL(SUM(Amount), 0) AS Amount FROM PosExpenseVouchers WHERE Status = 'pending'`
  );
  return { count: num(r?.Cnt), amount: num(r?.Amount) };
}

export interface ExpenseUpload {
  data: Buffer;
  name: string;
  mime?: string;
}

/** Đọc multipart: field ảnh `goodsPhotos` (hàng hóa) + `receiptPhotos` (giấy biên nhận) + các field chữ. */
export async function readExpenseForm(fd: FormData) {
  const goods: ExpenseUpload[] = [];
  const receipts: ExpenseUpload[] = [];
  const fields: Record<string, string> = {};
  for (const [k, v] of Array.from(fd.entries())) {
    if (typeof v === 'string') {
      fields[k] = v;
      continue;
    }
    const target = k === 'goodsPhotos' ? goods : k === 'receiptPhotos' ? receipts : null;
    if (!target) continue;
    if (v.size > MAX_FILE_BYTES) throw new ShiftError(`Ảnh "${v.name}" vượt quá 25 MB`);
    target.push({ data: Buffer.from(await v.arrayBuffer()), name: v.name || 'anh.jpg', mime: v.type });
  }
  return { goods, receipts, fields };
}

async function storePhotos(list: ExpenseUpload[]): Promise<ExpensePhoto[]> {
  const out: ExpensePhoto[] = [];
  for (const p of list) {
    const f = await saveUpload(p.data, p.name, p.mime);
    if (f.kind !== 'image') throw new ShiftError(`"${f.name}" không phải ảnh (chỉ nhận JPG/PNG/WEBP)`);
    out.push({ id: f.id, url: f.path, name: f.name });
  }
  return out;
}

export async function createExpenseVoucher(opts: {
  /** Cửa hàng lập phiếu (két của ca đang mở ở cửa hàng này) */
  storeId: number;
  amount: number;
  payee: string;
  content: string;
  note: string;
  goods: ExpenseUpload[];
  receipts: ExpenseUpload[];
  user: string;
}): Promise<ExpenseVoucher> {
  await ensureExpenseSchema();
  const amount = Math.round(num(opts.amount));
  const content = String(opts.content || '').trim();
  if (amount <= 0) throw new ShiftError('Số tiền chi phải lớn hơn 0');
  if (!content) throw new ShiftError('Vui lòng nhập nội dung chi (mua hàng gì)');
  if (!opts.goods.length) throw new ShiftError('Bắt buộc chụp ảnh hàng hóa');
  if (!opts.receipts.length) throw new ShiftError('Bắt buộc chụp ảnh giấy biên nhận / hóa đơn');
  if (opts.goods.length > MAX_EXPENSE_PHOTOS || opts.receipts.length > MAX_EXPENSE_PHOTOS) {
    throw new ShiftError(`Tối đa ${MAX_EXPENSE_PHOTOS} ảnh mỗi loại`);
  }
  const shiftId = await getOpenShiftId(opts.storeId);
  if (!shiftId) throw new ShiftError('Chưa mở ca bán hàng — chỉ lập phiếu chi khi đang có ca mở');

  const goods = await storePhotos(opts.goods);
  const receipts = await storePhotos(opts.receipts);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rows = await executeQuery<any>(
        `DECLARE @Prefix NVARCHAR(20) = 'PCBH-' + CONVERT(CHAR(6), GETDATE(), 12);
         DECLARE @Seq INT = ISNULL((
           SELECT MAX(TRY_CAST(RIGHT(Code, LEN(Code) - LEN(@Prefix) - 1) AS INT))
           FROM PosExpenseVouchers WHERE Code LIKE @Prefix + '-%'), 0) + 1;
         INSERT INTO PosExpenseVouchers (Code, ShiftId, Amount, Payee, Content, Note, GoodsPhotos, ReceiptPhotos, Status, CreatedBy, CreatedAt)
         OUTPUT INSERTED.Id
         SELECT @Prefix + '-' + RIGHT('0' + CAST(@Seq AS VARCHAR(10)), CASE WHEN @Seq < 100 THEN 2 ELSE LEN(@Seq) END),
           @ShiftId, @Amount, @Payee, @Content, @Note, @Goods, @Receipts, 'pending', @User, GETDATE()
         WHERE EXISTS (SELECT 1 FROM PosShifts WHERE Id = @ShiftId AND Status = 'open')`,
        {
          ShiftId: { type: sql.Int, value: shiftId },
          Amount: { type: sql.Decimal(18, 2), value: amount },
          Payee: { type: sql.NVarChar(255), value: String(opts.payee || '').trim().slice(0, 255) },
          Content: { type: sql.NVarChar(500), value: content.slice(0, 500) },
          Note: { type: sql.NVarChar(sql.MAX), value: String(opts.note || '').trim() || null },
          Goods: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(goods) },
          Receipts: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(receipts) },
          User: { type: sql.NVarChar(100), value: opts.user.slice(0, 100) },
        }
      );
      if (!rows[0]) throw new ShiftError('Ca vừa được chốt, không lập được phiếu chi');
      await syncShiftPaidOut(shiftId);
      return (await getExpenseVoucher(num(rows[0].Id)))!;
    } catch (e: any) {
      const code = e?.number ?? e?.originalError?.info?.number;
      if (code === 2601 || code === 2627) continue; // trùng mã → sinh lại
      throw e;
    }
  }
  throw new ShiftError('Không sinh được mã phiếu chi, vui lòng thử lại', 500);
}

/** Ghi lại PosShifts.TotalPaidOut của ca đang mở (= chi két cũ + phiếu chi bán hàng chưa huỷ). */
async function syncShiftPaidOut(shiftId: number) {
  await executeNonQuery(
    `UPDATE s SET TotalPaidOut =
       ISNULL((SELECT SUM(Amount) FROM PosShiftCashMovements WHERE ShiftId = s.Id AND Type = 'out'), 0)
       + ISNULL((SELECT SUM(Amount) FROM PosExpenseVouchers WHERE ShiftId = s.Id AND Status <> 'cancelled'), 0)
     FROM PosShifts s WHERE s.Id = @ShiftId AND s.Status = 'open'`,
    { ShiftId: { type: sql.Int, value: shiftId } }
  );
}

/** Người lập (hoặc người duyệt) huỷ phiếu đang chờ duyệt — chỉ khi ca còn mở (tiền trả lại két). */
export async function cancelExpenseVoucher(id: number, user: string, isApprover: boolean, reason: string): Promise<ExpenseVoucher> {
  const v = await getExpenseVoucher(id);
  if (!v) throw new ShiftError('Không tìm thấy phiếu chi', 404);
  if (v.Status !== 'pending') throw new ShiftError('Chỉ huỷ được phiếu đang chờ duyệt');
  if (!isApprover && v.CreatedBy !== user) throw new ShiftError('Chỉ người lập phiếu được huỷ', 403);
  if (v.ShiftStatus !== 'open') throw new ShiftError('Ca đã chốt, không huỷ được phiếu chi');
  const affected = await executeNonQuery(
    `UPDATE e SET Status = 'cancelled', ReviewedBy = @User, ReviewedAt = GETDATE(), ReviewNote = @Note
     FROM PosExpenseVouchers e JOIN PosShifts s ON s.Id = e.ShiftId
     WHERE e.Id = @Id AND e.Status = 'pending' AND s.Status = 'open'`,
    {
      Id: { type: sql.Int, value: id },
      User: { type: sql.NVarChar(100), value: user.slice(0, 100) },
      Note: { type: sql.NVarChar(500), value: (reason || 'Người lập huỷ').slice(0, 500) },
    }
  );
  if (!affected) throw new ShiftError('Phiếu vừa được xử lý hoặc ca vừa chốt, vui lòng tải lại', 409);
  if (v.ShiftId) await syncShiftPaidOut(v.ShiftId);
  return (await getExpenseVoucher(id))!;
}

/** Kế toán duyệt (ký) → sinh phiếu chi trong Thu chi tiền mặt. */
export async function approveExpenseVoucher(id: number, user: string, note: string): Promise<ExpenseVoucher> {
  const v = await getExpenseVoucher(id);
  if (!v) throw new ShiftError('Không tìm thấy phiếu chi', 404);
  if (v.Status !== 'pending') throw new ShiftError('Phiếu không ở trạng thái chờ duyệt');
  // "Giành" phiếu trước để 2 người duyệt cùng lúc không sinh 2 phiếu chi
  const claimed = await executeNonQuery(
    `UPDATE PosExpenseVouchers SET Status = 'approved', ReviewedBy = @User, ReviewedAt = GETDATE(), ReviewNote = @Note
     WHERE Id = @Id AND Status = 'pending'`,
    {
      Id: { type: sql.Int, value: id },
      User: { type: sql.NVarChar(100), value: user.slice(0, 100) },
      Note: { type: sql.NVarChar(500), value: note ? note.slice(0, 500) : null },
    }
  );
  if (!claimed) throw new ShiftError('Phiếu vừa được người khác xử lý, vui lòng tải lại', 409);

  try {
    const date = v.CreatedDate;
    const photoCount = v.GoodsPhotos.length + v.ReceiptPhotos.length;
    const cashVoucherId = await saveVoucher(
      {
        Type: 'chi',
        VoucherDate: date,
        Partner: v.Payee || v.CreatedBy,
        Receiver: v.CreatedBy,
        Reason: `${v.Content} (${v.Code})`.slice(0, 500),
        Amount: v.Amount,
        PaymentMethod: 'Tiền mặt',
        AttachedDocs: `${photoCount} ảnh (hàng hóa + biên nhận)`,
        Note: [`Phiếu chi bán hàng ${v.Code}${v.ShiftCode ? ` — ca ${v.ShiftCode}` : ''}, lập bởi ${v.CreatedBy}`, v.Note, note ? `Duyệt: ${note}` : '']
          .filter(Boolean)
          .join('\n'),
      },
      [],
      user
    );
    await executeNonQuery(`UPDATE PosExpenseVouchers SET CashVoucherId = @Cv WHERE Id = @Id`, {
      Id: { type: sql.Int, value: id },
      Cv: { type: sql.Int, value: cashVoucherId },
    });
  } catch (e) {
    // Không tạo được phiếu chi (vd kỳ đã khoá sổ) → trả phiếu về chờ duyệt
    await executeNonQuery(
      `UPDATE PosExpenseVouchers SET Status = 'pending', ReviewedBy = NULL, ReviewedAt = NULL, ReviewNote = NULL
       WHERE Id = @Id AND CashVoucherId IS NULL`,
      { Id: { type: sql.Int, value: id } }
    );
    throw e;
  }
  return (await getExpenseVoucher(id))!;
}

export async function rejectExpenseVoucher(id: number, user: string, reason: string): Promise<ExpenseVoucher> {
  const r = String(reason || '').trim();
  if (!r) throw new ShiftError('Vui lòng nhập lý do từ chối');
  const affected = await executeNonQuery(
    `UPDATE PosExpenseVouchers SET Status = 'rejected', ReviewedBy = @User, ReviewedAt = GETDATE(), ReviewNote = @Note
     WHERE Id = @Id AND Status = 'pending'`,
    {
      Id: { type: sql.Int, value: id },
      User: { type: sql.NVarChar(100), value: user.slice(0, 100) },
      Note: { type: sql.NVarChar(500), value: r.slice(0, 500) },
    }
  );
  if (!affected) throw new ShiftError('Phiếu không ở trạng thái chờ duyệt (có thể vừa được xử lý)', 409);
  return (await getExpenseVoucher(id))!;
}

/** Bỏ duyệt: phiếu đã duyệt → chờ duyệt, xoá phiếu chi đã sinh trong Thu chi tiền mặt. */
export async function unapproveExpenseVoucher(id: number, user: string): Promise<ExpenseVoucher> {
  const v = await getExpenseVoucher(id);
  if (!v) throw new ShiftError('Không tìm thấy phiếu chi', 404);
  if (v.Status !== 'approved' && v.Status !== 'rejected') throw new ShiftError('Phiếu chưa được duyệt / từ chối');
  if (v.CashVoucherId) {
    const { deleteVoucher } = await import('@/lib/services/cashVoucherService');
    await deleteVoucher(v.CashVoucherId, user); // ném lỗi nếu kỳ đã khoá sổ
  }
  await executeNonQuery(
    `UPDATE PosExpenseVouchers SET Status = 'pending', ReviewedBy = NULL, ReviewedAt = NULL, ReviewNote = NULL, CashVoucherId = NULL
     WHERE Id = @Id`,
    { Id: { type: sql.Int, value: id } }
  );
  return (await getExpenseVoucher(id))!;
}
