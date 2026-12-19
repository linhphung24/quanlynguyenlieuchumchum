/**
 * Tự xác nhận chuyển khoản bằng SMS biến động số dư (OCB...) chuyển tiếp từ iPhone (Phím tắt / Shortcuts → Tự động hoá "Tin nhắn").
 *
 * iPhone POST nội dung tin nhắn lên /api/payments/bank-sms?key=<khoá> → handleBankSms:
 *   1. Chống trùng theo SHA-256 nội dung (Phím tắt có thể chạy 2 lần cho 1 tin)
 *   2. Tách số tiền GHI CÓ ("+500,000 VND") — tin trừ tiền bỏ qua
 *   3. Tìm mã đơn trong nội dung (đã bỏ dấu cách / "-" vì ngân hàng hay tự bỏ): DHO… = đơn web, ORD… = đơn POS
 *   4. Xác nhận đơn tương ứng; mọi tin (kể cả không khớp) ghi bảng BankSmsLog để quản lý xem lại
 *
 * Bảng tự tạo: PaymentConfig (key/value — khoá bí mật SMS), BankSmsLog.
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { ceilMoney } from '@/lib/utils';

let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('PaymentConfig') IS NULL
        CREATE TABLE PaymentConfig (
          [Key] VARCHAR(50) NOT NULL PRIMARY KEY,
          [Value] NVARCHAR(500) NULL,
          UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_PaymentConfig_UpdatedAt DEFAULT SYSUTCDATETIME()
        );
      IF OBJECT_ID('BankSmsLog') IS NULL
        CREATE TABLE BankSmsLog (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          ReceivedAt DATETIME2 NOT NULL CONSTRAINT DF_BankSmsLog_ReceivedAt DEFAULT SYSUTCDATETIME(),
          Sender NVARCHAR(100) NULL,
          RawText NVARCHAR(1000) NOT NULL,
          TextHash CHAR(64) NOT NULL,
          Amount DECIMAL(18,2) NULL,
          MatchType VARCHAR(10) NULL,
          MatchCode NVARCHAR(50) NULL,
          Status VARCHAR(30) NOT NULL,
          Message NVARCHAR(300) NULL
        );
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_BankSmsLog_Hash')
        CREATE UNIQUE INDEX UX_BankSmsLog_Hash ON BankSmsLog(TextHash);`)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

const KEY_NAME = 'bank_sms_key';
const newKey = () => crypto.randomBytes(18).toString('base64url');

/** Khoá bí mật trong URL của Phím tắt iPhone (tự sinh lần đầu) */
export async function getSmsKey(): Promise<string> {
  await ensureSchema();
  const v = await executeScalar<string>('SELECT [Value] FROM PaymentConfig WHERE [Key] = @K', { K: { type: sql.VarChar(50), value: KEY_NAME } });
  if (v) return v;
  const key = newKey();
  await executeNonQuery(
    `IF NOT EXISTS (SELECT 1 FROM PaymentConfig WHERE [Key] = @K) INSERT INTO PaymentConfig ([Key], [Value]) VALUES (@K, @V)`,
    { K: { type: sql.VarChar(50), value: KEY_NAME }, V: { type: sql.NVarChar(500), value: key } }
  );
  return (await executeScalar<string>('SELECT [Value] FROM PaymentConfig WHERE [Key] = @K', { K: { type: sql.VarChar(50), value: KEY_NAME } })) || key;
}

/** Đổi khoá — Phím tắt cũ hết dùng được, phải dán URL mới vào iPhone */
export async function rotateSmsKey(): Promise<string> {
  await ensureSchema();
  const key = newKey();
  await executeNonQuery(
    `MERGE PaymentConfig AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET [Value] = @V, UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], [Value]) VALUES (@K, @V);`,
    { K: { type: sql.VarChar(50), value: KEY_NAME }, V: { type: sql.NVarChar(500), value: key } }
  );
  return key;
}

export async function checkSmsKey(given: string | null | undefined): Promise<boolean> {
  if (!given) return false;
  const key = await getSmsKey();
  const a = Buffer.from(String(given));
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** "500,000" / "500.000" / "1,250,000.00" → số; không hợp lệ → 0 */
function toAmount(grouped: string): number {
  const n = Number(grouped.replace(/[.,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Tách số tiền GHI CÓ trong SMS ngân hàng. Không biết chắc mẫu tin của từng ngân hàng → nhận các dạng phổ biến:
 * "+500,000 VND", "PS: +500.000đ", "GD: +50,000VND", "so tien 500,000 ... ghi co".
 * Trả { amount, credit } — credit=false khi tin là trừ tiền ("-500,000").
 */
export function parseSmsAmount(text: string): { amount: number; credit: boolean } {
  // Bỏ dấu tiếng Việt (chữ số / dấu +- không đổi), chuẩn hoá dấu cách đặc biệt + các biến thể dấu cộng / trừ
  const folded = text
    .replace(/[\u00a0\u202f\u2007]/g, ' ')
    .replace(/[\uff0b\ufe62]/g, '+')
    .replace(/[\u2212\u2013\u2014\ufe63\uff0d]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd')
    .toLowerCase();
  const num = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d{4,})(?:[.,]\d{1,2}(?!\d))?`;
  const cur = String.raw`\s?(?:vnd|dong|d\b)`;
  // Bỏ số dư ("So du: 20,800,066 VND", "SD: ...", "So du kha dung ...") — không phải số tiền giao dịch
  const t = folded.replace(
    new RegExp(String.raw`(?:so\s?du|\bsd)(?:\s?(?:kha dung|cuoi ky|cuoi|tk))?\s*[:=]?\s*[+-]?\s?` + num + `(?:` + cur + `)?`, 'g'),
    ' ',
  );
  const first = (re: RegExp) => {
    for (const m of Array.from(t.matchAll(re))) {
      const n = toAmount(m[1]);
      if (n > 0 && n <= 500_000_000) return n; // bỏ qua số quá lớn (vd "+84901234567" là số điện thoại)
    }
    return 0;
  };
  const plus = first(new RegExp(String.raw`\+\s?` + num + String.raw`(?!\d)`, 'g'));
  if (plus) return { amount: plus, credit: true };
  const minus = first(new RegExp(String.raw`(?:^|[\s:|(])-\s?` + num + cur, 'g'));
  if (minus) return { amount: minus, credit: false };
  // Không có dấu +/-: dựa vào chữ trong tin ("ghi co", "tien vao"... / "ghi no", "tien ra"...)
  const amount = first(new RegExp(num + cur, 'g'));
  if (!amount) return { amount: 0, credit: false };
  if (/ghi co|da nhan|nhan duoc|nhan tien|tien vao|tien den|\btang\b|credit/.test(t)) return { amount, credit: true };
  if (/ghi no|tien ra|\bgiam\b|\btru\b|debit/.test(t)) return { amount, credit: false };
  return { amount, credit: true };
}

/** Mã đơn trong nội dung (ngân hàng có thể bỏ "-" và dấu cách) */
export function findOrderCodes(text: string): { web: string[]; pos: string[] } {
  const compact = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const web = new Set<string>();
  const pos = new Set<string>();
  for (const m of Array.from(compact.matchAll(/DHO(\d{6})(\d{3})/g))) web.add(`DHO-${m[1]}-${m[2]}`);
  for (const m of Array.from(compact.matchAll(/ORD(\d{8})(\d{4})/g))) pos.add(`ORD-${m[1]}-${m[2]}`);
  return { web: Array.from(web), pos: Array.from(pos) };
}

export type SmsStatus =
  | 'paid'
  | 'partial'
  | 'already_paid'
  | 'underpaid'
  | 'cancelled_order'
  | 'not_found'
  | 'no_code'
  | 'no_amount'
  | 'debit'
  | 'duplicate'
  | 'untrusted_sender'
  | 'test'
  | 'error';

export interface SmsResult {
  status: SmsStatus;
  message: string;
  amount?: number;
  code?: string;
}

const SMS_USER = 'Chuyển khoản (SMS ngân hàng)';

/**
 * Chỉ tin có người gửi là tên ngân hàng mới được xác nhận đơn. Tên người gửi dạng chữ ("OCB") không giả được bằng
 * SMS từ số điện thoại / iMessage → chặn người nhắn tin giả mẫu biến động số dư. Phím tắt iPhone phải gửi trường
 * `sender` = Người gửi; thiếu / khác → vẫn ghi nhật ký nhưng KHÔNG xác nhận đơn.
 */
const TRUSTED_SMS_SENDERS = ['OCB'];
export function isTrustedSmsSender(sender: string | null | undefined): boolean {
  const s = String(sender || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return !!s && TRUSTED_SMS_SENDERS.includes(s);
}
const vnd = (n: number) => ceilMoney(n).toLocaleString('vi-VN') + 'đ';

/** dryRun = chỉ phân tích, không xác nhận đơn, không ghi nhật ký (nút "Thử" trên trang cấu hình) */
export async function handleBankSms(input: { text: string; sender?: string; dryRun?: boolean }): Promise<SmsResult> {
  await ensureSchema();
  const text = String(input.text || '').trim().slice(0, 1000);
  const sender = String(input.sender || '').trim().slice(0, 100) || null;
  if (!text) return { status: 'no_amount', message: 'Tin nhắn trống' };

  const parsed = parseSmsAmount(text);
  // Số quá lớn = đọc nhầm (vd số điện thoại) → coi như không đọc được, KHÔNG xác nhận đơn
  const amount = parsed.amount > 0 && parsed.amount <= 500_000_000 ? parsed.amount : 0;
  const credit = parsed.credit;
  const codes = findOrderCodes(text);
  const code = codes.web[0] || codes.pos[0];

  let result: SmsResult;
  if (!amount) result = { status: 'no_amount', message: 'Không đọc được số tiền trong tin' };
  else if (!credit) result = { status: 'debit', message: `Tin trừ tiền ${vnd(amount)} — bỏ qua`, amount };
  else if (!code) result = { status: 'no_code', message: `Nhận ${vnd(amount)} nhưng nội dung không có mã đơn`, amount };
  else if (input.dryRun) result = { status: 'test', message: `Đọc được: +${vnd(amount)}, mã đơn ${code}`, amount, code };
  else if (!isTrustedSmsSender(sender))
    result = {
      status: 'untrusted_sender',
      message: `Người gửi "${sender || 'không rõ'}" không phải ngân hàng (chỉ nhận ${TRUSTED_SMS_SENDERS.join(', ')}) — không xác nhận đơn ${code}`,
      amount,
      code,
    };
  else result = { status: 'not_found', message: '', amount, code };

  if (input.dryRun) return result;

  // Chống trùng: chiếm chỗ trong nhật ký TRƯỚC khi xác nhận đơn
  // Tin không phải từ ngân hàng băm kèm người gửi → không chiếm chỗ của tin OCB thật cùng nội dung
  const hashSrc = text.replace(/\s+/g, ' ');
  const hash = crypto
    .createHash('sha256')
    .update(isTrustedSmsSender(sender) ? hashSrc : `untrusted|${sender || ''}|${hashSrc}`)
    .digest('hex');
  let logId: number | null = null;
  try {
    logId = await executeScalar<number>(
      `INSERT INTO BankSmsLog (Sender, RawText, TextHash, Amount, MatchType, MatchCode, Status, Message)
       OUTPUT INSERTED.Id VALUES (@S, @R, @H, @A, @MT, @MC, @St, @M)`,
      {
        S: { type: sql.NVarChar(100), value: sender },
        R: { type: sql.NVarChar(1000), value: text },
        H: { type: sql.Char(64), value: hash },
        A: { type: sql.Decimal(18, 2), value: amount || null },
        MT: { type: sql.VarChar(10), value: code ? (code.startsWith('DHO') ? 'web' : 'pos') : null },
        MC: { type: sql.NVarChar(50), value: code || null },
        St: { type: sql.VarChar(30), value: result.status === 'not_found' ? 'processing' : result.status },
        M: { type: sql.NVarChar(300), value: result.message || null },
      }
    );
  } catch (e: any) {
    const n = e?.number ?? e?.originalError?.info?.number;
    if (n === 2601 || n === 2627) return { status: 'duplicate', message: 'Tin này đã xử lý trước đó', amount, code };
    throw e;
  }
  if (result.status !== 'not_found' || !code) return result;

  const ref = `SMS#${logId}`;
  try {
    if (code.startsWith('DHO')) {
      const { confirmWebOrderTransfer } = await import('@/lib/shop/payment');
      const r = await confirmWebOrderTransfer(code, amount, ref, SMS_USER);
      result =
        r.status === 'paid'
          ? { status: 'paid', message: `Đơn web ${code} đã thanh toán đủ`, amount, code }
          : r.status === 'partial'
            ? { status: 'partial', message: `Đơn web ${code} còn thiếu ${vnd(r.due)}`, amount, code }
            : r.status === 'already_paid'
              ? { status: 'already_paid', message: `Đơn web ${code} đã thanh toán trước đó — kiểm tra khách chuyển thừa`, amount, code }
              : r.status === 'cancelled_order'
                ? { status: 'cancelled_order', message: `Đơn web ${code} đã huỷ — cần liên hệ khách hoàn tiền`, amount, code }
                : { status: 'not_found', message: `Không có đơn ${code}`, amount, code };
    } else {
      const { findUnpaidPosOrder, confirmPosOrderTransfer } = await import('@/lib/pos/transferConfirm');
      const order = await findUnpaidPosOrder(code);
      if (!order) result = { status: 'not_found', message: `Không có đơn POS ${code} đang chờ thanh toán`, amount, code };
      else {
        const r = await confirmPosOrderTransfer(order, amount, ref, SMS_USER);
        result =
          r.status === 'paid'
            ? { status: 'paid', message: `Đơn POS ${code} đã thanh toán`, amount, code }
            : r.status === 'underpaid'
              ? { status: 'underpaid', message: `Đơn POS ${code}: chuyển ${vnd(amount)} < ${vnd(r.due)} — thu ngân xử lý`, amount, code }
              : { status: 'already_paid', message: `Đơn POS ${code} đã thanh toán trước đó`, amount, code };
      }
    }
  } catch (e: any) {
    console.error('[bank-sms] xác nhận đơn lỗi', e);
    result = { status: 'error', message: `Lỗi xác nhận: ${String(e?.message || e).slice(0, 200)}`, amount, code };
  }
  await executeNonQuery('UPDATE BankSmsLog SET Status = @St, Message = @M WHERE Id = @Id', {
    Id: { type: sql.Int, value: logId },
    St: { type: sql.VarChar(30), value: result.status },
    M: { type: sql.NVarChar(300), value: result.message.slice(0, 300) },
  }).catch((e) => console.error('[bank-sms] cập nhật nhật ký lỗi', e));
  return result;
}

export async function listSmsLog(limit = 50) {
  await ensureSchema();
  const rows = await executeQuery<any>(
    `SELECT TOP (@N) Id, ReceivedAt, Sender, RawText, Amount, MatchType, MatchCode, Status, Message FROM BankSmsLog ORDER BY Id DESC`,
    { N: { type: sql.Int, value: Math.min(200, Math.max(1, limit)) } }
  );
  return rows.map((r) => ({
    id: Number(r.Id),
    receivedAt: new Date(r.ReceivedAt).toISOString(),
    sender: r.Sender || '',
    text: r.RawText,
    amount: r.Amount == null ? null : Number(r.Amount),
    matchType: r.MatchType || null,
    code: r.MatchCode || null,
    status: r.Status as SmsStatus,
    message: r.Message || '',
  }));
}
