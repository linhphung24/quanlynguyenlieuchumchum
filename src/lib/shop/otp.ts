/**
 * Mã xác minh (OTP) số điện thoại cho tài khoản khách cửa hàng online — gửi qua ZALO từ tài khoản Zalo nhắn khách
 * của tiệm (`getCustomerZaloAccount`, mặc định tài khoản "Chum Chum"; cùng đường gửi với ảnh bánh / hóa đơn nháp).
 *
 * - Bảng `ShopOtpCodes` (tự tạo). Lưu HMAC của mã (khoá dẫn xuất từ AUTH_JWT_SECRET), không lưu mã thô.
 * - Mã 6 số, sống 5 phút, sai tối đa 5 lần / mã. Gửi mã mới → mã cũ cùng mục đích hết hiệu lực.
 * - Chống spam: mỗi SĐT 60 giây / lần, tối đa 5 lần / giờ (đếm trong DB) + giới hạn theo IP ở route.
 * - Tin lưu vào Hộp thư dạng ĐÃ CHE mã → nhân viên đọc Hộp thư không thấy mã.
 * - Mục đích: `register` (đăng ký), `reset` (quên mật khẩu), `verify` (tài khoản cũ xác minh SĐT).
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { normalizePhone, ShopError } from './orders';

export type OtpPurpose = 'register' | 'reset' | 'verify';
export const OTP_PURPOSES: OtpPurpose[] = ['register', 'reset', 'verify'];

const OTP_TTL_MIN = 5;
const MAX_ATTEMPTS = 5;
const RESEND_SEC = 60;
const MAX_PER_HOUR = 5;

let schemaReady: Promise<void> | null = null;
function ensureOtpSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('ShopOtpCodes') IS NULL
      BEGIN
        CREATE TABLE ShopOtpCodes (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Phone NVARCHAR(20) NOT NULL,
          Purpose NVARCHAR(20) NOT NULL,
          CodeHash VARCHAR(64) NOT NULL,
          ExpiresAt DATETIME2 NOT NULL,
          Attempts INT NOT NULL CONSTRAINT DF_ShopOtpCodes_Attempts DEFAULT 0,
          UsedAt DATETIME2 NULL,
          Ip NVARCHAR(64) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopOtpCodes_CreatedAt DEFAULT SYSUTCDATETIME()
        );
        CREATE INDEX IX_ShopOtpCodes_Phone ON ShopOtpCodes(Phone, Purpose, CreatedAt DESC);
      END`)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

function otpKey(): Buffer {
  const s = process.env.AUTH_JWT_SECRET || '';
  if (s.length < 32) throw new ShopError('Hệ thống xác minh chưa sẵn sàng, vui lòng nhắn page của tiệm', 503);
  return crypto.createHmac('sha256', s).update('shop-otp/v1').digest();
}

const hashCode = (phone: string, purpose: OtpPurpose, code: string) =>
  crypto.createHmac('sha256', otpKey()).update(`${phone}|${purpose}|${code}`).digest('hex');

const PURPOSE_TEXT: Record<OtpPurpose, string> = {
  register: 'đăng ký tài khoản',
  reset: 'đặt lại mật khẩu',
  verify: 'xác minh số điện thoại',
};

/** Gửi mã qua Zalo. Ném ShopError tiếng Việt nếu không gửi được. Trả số giây phải chờ trước khi gửi lại. */
export async function sendOtp(phoneRaw: unknown, purpose: OtpPurpose, ip: string): Promise<{ resendIn: number; via: string | null }> {
  await ensureOtpSchema();
  const phone = normalizePhone(phoneRaw);
  if (!phone) throw new ShopError('Số điện thoại không hợp lệ');

  const [stat] = await executeQuery<{ LastSec: number | null; HourCount: number }>(
    `SELECT DATEDIFF(SECOND, MAX(CreatedAt), SYSUTCDATETIME()) AS LastSec,
            SUM(CASE WHEN CreatedAt > DATEADD(HOUR, -1, SYSUTCDATETIME()) THEN 1 ELSE 0 END) AS HourCount
     FROM ShopOtpCodes WHERE Phone = @P AND CreatedAt > DATEADD(HOUR, -1, SYSUTCDATETIME())`,
    { P: { type: sql.NVarChar(20), value: phone } }
  );
  if (stat?.LastSec != null && stat.LastSec < RESEND_SEC) {
    throw new ShopError(`Vui lòng chờ ${RESEND_SEC - stat.LastSec} giây rồi gửi lại mã`, 429);
  }
  if ((stat?.HourCount || 0) >= MAX_PER_HOUR) throw new ShopError('Đã gửi mã quá nhiều lần, vui lòng thử lại sau 1 giờ', 429);

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

  // Tìm Zalo của khách TRƯỚC khi ghi mã: không tìm được thì không tính lượt
  const { resolveCustomerThread } = await import('@/lib/chat/sendToCustomer');
  const { sendTextToThread } = await import('@/lib/chat/send');
  let target: Awaited<ReturnType<typeof resolveCustomerThread>>;
  try {
    target = await resolveCustomerThread({ phone });
  } catch (e) {
    console.warn('[shop-otp] không tìm được Zalo', phone, (e as Error).message);
    throw new ShopError(
      'Không gửi được mã qua Zalo tới số này. Hãy kiểm tra số điện thoại đã dùng Zalo và đang cho phép tìm bằng số điện thoại, hoặc nhắn page của tiệm để được hỗ trợ.',
      422
    );
  }

  // Vô hiệu mã cũ cùng mục đích, ghi mã mới
  await executeNonQuery(
    `UPDATE ShopOtpCodes SET UsedAt = SYSUTCDATETIME() WHERE Phone = @P AND Purpose = @U AND UsedAt IS NULL;
     INSERT INTO ShopOtpCodes (Phone, Purpose, CodeHash, ExpiresAt, Ip)
     VALUES (@P, @U, @H, DATEADD(MINUTE, ${OTP_TTL_MIN}, SYSUTCDATETIME()), @Ip);`,
    {
      P: { type: sql.NVarChar(20), value: phone },
      U: { type: sql.NVarChar(20), value: purpose },
      H: { type: sql.VarChar(64), value: hashCode(phone, purpose, code) },
      Ip: { type: sql.NVarChar(64), value: ip.slice(0, 64) },
    }
  );

  const text =
    `Mã xác minh Chum Chum Bakery của bạn là ${code} (dùng để ${PURPOSE_TEXT[purpose]}, hiệu lực ${OTP_TTL_MIN} phút).\n` +
    `Không chia sẻ mã này cho bất kỳ ai, kể cả nhân viên tiệm. Nếu bạn không yêu cầu, vui lòng bỏ qua tin nhắn này.`;
  try {
    await sendTextToThread(target.threadId, text, 'Hệ thống (OTP)', {
      storeAs: `Mã xác minh Chum Chum Bakery: ****** (${PURPOSE_TEXT[purpose]} trên cửa hàng online — mã đã ẩn)`,
    });
  } catch (e) {
    // Gửi lỗi → bỏ mã vừa ghi (không giữ lượt) để khách thử lại ngay được
    await executeNonQuery(
      `DELETE FROM ShopOtpCodes WHERE Phone = @P AND Purpose = @U AND UsedAt IS NULL AND CodeHash = @H`,
      {
        P: { type: sql.NVarChar(20), value: phone },
        U: { type: sql.NVarChar(20), value: purpose },
        H: { type: sql.VarChar(64), value: hashCode(phone, purpose, code) },
      }
    ).catch(() => {});
    console.error('[shop-otp] gửi Zalo lỗi', phone, e);
    throw new ShopError('Chưa gửi được mã qua Zalo, vui lòng thử lại sau ít phút hoặc nhắn page của tiệm', 502);
  }
  return { resendIn: RESEND_SEC, via: target.accountName };
}

/**
 * Kiểm tra + DÙNG mã (đúng thì mã hết hiệu lực). Sai → ném ShopError kèm số lần còn lại.
 * Gọi SAU khi đã kiểm tra các trường khác của form để mã không bị tiêu khi form còn lỗi.
 */
export async function consumeOtp(phoneRaw: unknown, purpose: OtpPurpose, codeRaw: unknown): Promise<void> {
  await ensureOtpSchema();
  const phone = normalizePhone(phoneRaw);
  const code = String(codeRaw || '').replace(/\D/g, '');
  if (!phone) throw new ShopError('Số điện thoại không hợp lệ');
  if (code.length !== 6) throw new ShopError('Nhập mã xác minh 6 số đã gửi qua Zalo');

  const [row] = await executeQuery<{ Id: number; CodeHash: string; Attempts: number; Expired: number }>(
    `SELECT TOP 1 Id, CodeHash, Attempts, CASE WHEN ExpiresAt < SYSUTCDATETIME() THEN 1 ELSE 0 END AS Expired
     FROM ShopOtpCodes WHERE Phone = @P AND Purpose = @U AND UsedAt IS NULL ORDER BY Id DESC`,
    { P: { type: sql.NVarChar(20), value: phone }, U: { type: sql.NVarChar(20), value: purpose } }
  );
  if (!row) throw new ShopError('Chưa có mã xác minh — bấm "Gửi mã" để nhận mã qua Zalo');
  if (row.Expired) throw new ShopError('Mã xác minh đã hết hạn — vui lòng gửi lại mã');
  if (row.Attempts >= MAX_ATTEMPTS) throw new ShopError('Nhập sai quá nhiều lần — vui lòng gửi lại mã mới');

  const a = Buffer.from(hashCode(phone, purpose, code));
  const b = Buffer.from(row.CodeHash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await executeNonQuery('UPDATE ShopOtpCodes SET Attempts = Attempts + 1 WHERE Id = @Id', { Id: { type: sql.Int, value: row.Id } });
    const left = MAX_ATTEMPTS - row.Attempts - 1;
    throw new ShopError(left > 0 ? `Mã xác minh chưa đúng (còn ${left} lần thử)` : 'Nhập sai quá nhiều lần — vui lòng gửi lại mã mới', 400);
  }
  // "Giành" mã: 2 yêu cầu cùng lúc chỉ 1 cái dùng được
  const used = await executeQuery<{ Id: number }>(
    'UPDATE ShopOtpCodes SET UsedAt = SYSUTCDATETIME() OUTPUT INSERTED.Id WHERE Id = @Id AND UsedAt IS NULL',
    { Id: { type: sql.Int, value: row.Id } }
  );
  if (!used.length) throw new ShopError('Mã xác minh đã được dùng — vui lòng gửi lại mã');
}
