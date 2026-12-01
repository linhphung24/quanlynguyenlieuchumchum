/**
 * Tài khoản khách của cửa hàng online (đăng ký bằng số điện thoại + mật khẩu).
 *
 * - Bảng `ShopAccounts` (tự tạo). Mỗi tài khoản gắn 1 dòng CRM `Customers` theo SĐT (chưa có thì tạo, Source='web')
 *   → đơn đặt trên web tích điểm như khách quen, nhân viên thấy khách trong mục Khách hàng.
 * - Phiên đăng nhập: cookie httpOnly `cc_shop_session` = payload + HMAC với khoá DẪN XUẤT từ AUTH_JWT_SECRET
 *   (khác định dạng + khác khoá với token nhân viên → không dùng thay token nhân viên được). Đổi mật khẩu /
 *   khoá tài khoản tăng `SessionVersion` → mọi phiên cũ hết hiệu lực.
 * - SĐT xác minh bằng mã OTP gửi qua Zalo (`otp.ts`): bắt buộc khi đăng ký và khi tự đặt lại mật khẩu (quên mật khẩu).
 *   Cột `PhoneVerifiedAt`. Tài khoản tạo trước khi có OTP (chưa xác minh) vẫn đăng nhập được nhưng phải xác minh
 *   trước khi đặt bánh.
 * - Lịch sử mua hàng: đơn đặt khi đã đăng nhập (`ChatOrders.ShopAccountId`). SĐT ĐÃ xác minh → thêm đơn chat / web
 *   và hóa đơn mua tại quầy (POS) của khách CRM đã gắn (theo `CustomerId`). Chưa xác minh → không hiện đơn cũ.
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from '@/lib/password';
import { normalizePhone, ShopError } from './orders';

export const SHOP_SESSION_COOKIE = 'cc_shop_session';
const SESSION_TTL_SEC = 90 * 24 * 3600;

export interface ShopAccount {
  Id: number;
  Phone: string;
  FullName: string;
  Email: string | null;
  Birthday: string | null;
  Address: string | null;
  CustomerId: number | null;
  IsActive: boolean;
  SessionVersion: number;
  PhoneVerifiedAt: string | null;
  CreatedAt: string;
  LastLoginAt: string | null;
}

/** Thông tin trả cho trình duyệt khách (không có hash mật khẩu / phiên) */
export function publicAccount(a: ShopAccount) {
  return {
    id: a.Id,
    phone: a.Phone,
    fullName: a.FullName,
    email: a.Email || '',
    birthday: a.Birthday ? new Date(a.Birthday).toISOString().slice(0, 10) : '',
    address: a.Address || '',
    verified: !!a.PhoneVerifiedAt,
    createdAt: a.CreatedAt,
  };
}

let schemaReady: Promise<void> | null = null;
export function ensureAccountSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('ShopAccounts') IS NULL
      BEGIN
        CREATE TABLE ShopAccounts (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Phone NVARCHAR(20) NOT NULL,
          PasswordHash NVARCHAR(200) NOT NULL,
          FullName NVARCHAR(100) NOT NULL,
          Email NVARCHAR(100) NULL,
          Birthday DATE NULL,
          Address NVARCHAR(300) NULL,
          CustomerId INT NULL,
          IsActive BIT NOT NULL CONSTRAINT DF_ShopAccounts_IsActive DEFAULT 1,
          SessionVersion INT NOT NULL CONSTRAINT DF_ShopAccounts_SessionVersion DEFAULT 1,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopAccounts_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedAt DATETIME2 NULL,
          LastLoginAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_ShopAccounts_Phone ON ShopAccounts(Phone);
      END
      IF COL_LENGTH('ShopAccounts', 'PhoneVerifiedAt') IS NULL ALTER TABLE ShopAccounts ADD PhoneVerifiedAt DATETIME2 NULL;
      IF COL_LENGTH('ChatOrders', 'ShopAccountId') IS NULL ALTER TABLE ChatOrders ADD ShopAccountId INT NULL;`)
      .then(() =>
        executeNonQuery(`
          IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ChatOrders_ShopAccountId')
            CREATE INDEX IX_ChatOrders_ShopAccountId ON ChatOrders(ShopAccountId) WHERE ShopAccountId IS NOT NULL;`)
      )
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

// ───────────── Phiên đăng nhập ─────────────

function sessionKey(): Buffer {
  const s = process.env.AUTH_JWT_SECRET || '';
  if (s.length < 32) throw new ShopError('Hệ thống tài khoản chưa sẵn sàng, vui lòng gọi tiệm để đặt bánh', 503);
  return crypto.createHmac('sha256', s).update('shop-customer-session/v1').digest();
}

const b64u = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function signSession(a: Pick<ShopAccount, 'Id' | 'SessionVersion'>): string {
  const body = b64u(Buffer.from(JSON.stringify({ a: a.Id, v: a.SessionVersion, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC })));
  const sig = b64u(crypto.createHmac('sha256', sessionKey()).update(body).digest());
  return `${body}~${sig}`;
}

function readSession(token: string): { a: number; v: number } | null {
  const [body, sig] = token.split('~');
  if (!body || !sig) return null;
  try {
    const expected = b64u(crypto.createHmac('sha256', sessionKey()).update(body).digest());
    const x = Buffer.from(sig);
    const y = Buffer.from(expected);
    if (x.length !== y.length || !crypto.timingSafeEqual(x, y)) return null;
    const p = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (!p?.a || !p?.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    return { a: Number(p.a), v: Number(p.v) || 0 };
  } catch {
    return null;
  }
}

const isHttps = (req: NextRequest) =>
  (req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')).split(',')[0].trim() === 'https';

export function setSessionCookie(res: NextResponse, req: NextRequest, a: Pick<ShopAccount, 'Id' | 'SessionVersion'>) {
  res.cookies.set(SHOP_SESSION_COOKIE, signSession(a), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps(req),
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse, req: NextRequest) {
  res.cookies.set(SHOP_SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: isHttps(req), path: '/', maxAge: 0 });
  return res;
}

const ACCOUNT_COLS = 'Id, Phone, FullName, Email, Birthday, Address, CustomerId, IsActive, SessionVersion, PhoneVerifiedAt, CreatedAt, LastLoginAt';

export async function getAccountById(id: number): Promise<ShopAccount | null> {
  await ensureAccountSchema();
  const r = await executeQuery<ShopAccount>(`SELECT ${ACCOUNT_COLS} FROM ShopAccounts WHERE Id = @Id`, { Id: { type: sql.Int, value: id } });
  return r[0] || null;
}

/** Khách đang đăng nhập (cookie hợp lệ, tài khoản còn hoạt động, đúng phiên) — không có thì null. */
export async function getShopCustomer(req: NextRequest): Promise<ShopAccount | null> {
  const token = req.cookies.get(SHOP_SESSION_COOKIE)?.value;
  if (!token) return null;
  let s: { a: number; v: number } | null = null;
  try {
    s = readSession(token);
  } catch {
    return null;
  }
  if (!s) return null;
  const a = await getAccountById(s.a);
  if (!a || !a.IsActive || a.SessionVersion !== s.v) return null;
  return a;
}

// ───────────── Đăng ký / đăng nhập ─────────────

const cleanName = (v: unknown) => String(v || '').trim().replace(/\s+/g, ' ').slice(0, 100);
const cleanEmail = (v: unknown) => {
  const e = String(v || '').trim().slice(0, 100);
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ShopError('Email chưa đúng định dạng');
  return e || null;
};
const cleanBirthday = (v: unknown) => {
  const s = String(v || '').trim();
  if (!s) return null;
  const d = new Date(s + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(d.getTime()) || d.getTime() > Date.now() || d.getUTCFullYear() < 1900) {
    throw new ShopError('Ngày sinh chưa đúng');
  }
  return d;
};

function checkPassword(pw: unknown): string {
  const p = String(pw || '');
  if (p.length < MIN_PASSWORD_LENGTH) throw new ShopError(`Mật khẩu cần ít nhất ${MIN_PASSWORD_LENGTH} ký tự`);
  if (p.length > 100) throw new ShopError('Mật khẩu quá dài');
  return p;
}

/** Gắn (hoặc tạo) khách CRM theo SĐT. Khách đã có: chỉ điền thêm trường đang trống, không ghi đè. */
async function linkCustomer(phone: string, name: string, email: string | null, birthday: Date | null, address: string | null): Promise<number | null> {
  try {
    const { createCustomerFromChat } = await import('@/lib/chat/customers');
    const r = await createCustomerFromChat(
      { name, phone, email: email || undefined, address: address || undefined, birthday: birthday ? birthday.toISOString().slice(0, 10) : null, source: 'web', tags: 'web' },
      'Website'
    );
    if (r.existed) {
      await executeNonQuery(
        `UPDATE Customers SET Email = COALESCE(NULLIF(Email, ''), @E), Address = COALESCE(NULLIF(Address, ''), @A), Birthday = COALESCE(Birthday, @B)
         WHERE Id = @Id`,
        {
          Id: { type: sql.Int, value: r.id },
          E: { type: sql.NVarChar(100), value: email },
          A: { type: sql.NVarChar(255), value: address ? address.slice(0, 255) : null },
          B: { type: sql.Date, value: birthday },
        }
      ).catch(() => {});
    }
    return r.id;
  } catch (e) {
    console.error('[shop-account] không gắn được khách CRM', e);
    return null;
  }
}

export async function registerAccount(input: { phone?: unknown; fullName?: unknown; password?: unknown; email?: unknown; birthday?: unknown; address?: unknown; otp?: unknown }) {
  await ensureAccountSchema();
  const phone = normalizePhone(input.phone);
  if (!phone) throw new ShopError('Số điện thoại không hợp lệ');
  const fullName = cleanName(input.fullName);
  if (fullName.length < 2) throw new ShopError('Vui lòng nhập họ tên');
  const password = checkPassword(input.password);
  const email = cleanEmail(input.email);
  const birthday = cleanBirthday(input.birthday);
  const address = String(input.address || '').trim().slice(0, 300) || null;

  const exists = await executeScalar<number>('SELECT TOP 1 Id FROM ShopAccounts WHERE Phone = @P', { P: { type: sql.NVarChar(20), value: phone } });
  if (exists) throw new ShopError('Số điện thoại này đã có tài khoản — vui lòng đăng nhập', 409);

  // Mã OTP kiểm tra SAU cùng (form còn lỗi thì không tiêu mã)
  const { consumeOtp } = await import('./otp');
  await consumeOtp(phone, 'register', input.otp);

  const customerId = await linkCustomer(phone, fullName, email, birthday, address);
  let id: number | null = null;
  try {
    id = await executeScalar<number>(
      `INSERT INTO ShopAccounts (Phone, PasswordHash, FullName, Email, Birthday, Address, CustomerId, LastLoginAt, PhoneVerifiedAt)
       OUTPUT INSERTED.Id VALUES (@P, @H, @N, @E, @B, @A, @C, SYSUTCDATETIME(), SYSUTCDATETIME())`,
      {
        P: { type: sql.NVarChar(20), value: phone },
        H: { type: sql.NVarChar(200), value: hashPassword(password) },
        N: { type: sql.NVarChar(100), value: fullName },
        E: { type: sql.NVarChar(100), value: email },
        B: { type: sql.Date, value: birthday },
        A: { type: sql.NVarChar(300), value: address },
        C: { type: sql.Int, value: customerId },
      }
    );
  } catch (e: any) {
    const n = e?.number ?? e?.originalError?.info?.number;
    if (n === 2601 || n === 2627) throw new ShopError('Số điện thoại này đã có tài khoản — vui lòng đăng nhập', 409);
    throw e;
  }
  const a = await getAccountById(Number(id));
  if (!a) throw new ShopError('Chưa tạo được tài khoản, vui lòng thử lại', 500);
  const { logAudit } = await import('@/lib/audit');
  await logAudit('Website', `Khách web ${phone}`, 'CREATE', 'ShopAccounts', String(a.Id), `Khách đăng ký tài khoản cửa hàng online — ${fullName} (${phone})`).catch(() => {});
  return a;
}

export async function loginAccount(phoneRaw: unknown, passwordRaw: unknown): Promise<ShopAccount> {
  await ensureAccountSchema();
  const phone = normalizePhone(phoneRaw);
  const password = String(passwordRaw || '');
  if (!phone || !password) throw new ShopError('Nhập số điện thoại và mật khẩu');
  const r = await executeQuery<ShopAccount & { PasswordHash: string }>(`SELECT ${ACCOUNT_COLS}, PasswordHash FROM ShopAccounts WHERE Phone = @P`, {
    P: { type: sql.NVarChar(20), value: phone },
  });
  const row = r[0];
  // Băm giả khi không có tài khoản để thời gian phản hồi như nhau (không dò được SĐT nào đã đăng ký)
  const ok = row ? verifyPassword(password, row.PasswordHash) : (verifyPassword(password, hashPassword('x')), false);
  if (!row || !ok) throw new ShopError('Số điện thoại hoặc mật khẩu chưa đúng', 401);
  if (!row.IsActive) throw new ShopError('Tài khoản đang bị khoá — vui lòng liên hệ tiệm', 403);
  await executeNonQuery('UPDATE ShopAccounts SET LastLoginAt = SYSUTCDATETIME() WHERE Id = @Id', { Id: { type: sql.Int, value: row.Id } });
  const { PasswordHash: _h, ...a } = row;
  return a;
}

export async function updateProfile(a: ShopAccount, input: { fullName?: unknown; email?: unknown; birthday?: unknown; address?: unknown }) {
  const fullName = input.fullName !== undefined ? cleanName(input.fullName) : a.FullName;
  if (fullName.length < 2) throw new ShopError('Vui lòng nhập họ tên');
  const email = input.email !== undefined ? cleanEmail(input.email) : a.Email;
  const birthday = input.birthday !== undefined ? cleanBirthday(input.birthday) : a.Birthday ? new Date(a.Birthday) : null;
  const address = input.address !== undefined ? String(input.address || '').trim().slice(0, 300) || null : a.Address;
  await executeNonQuery(
    'UPDATE ShopAccounts SET FullName = @N, Email = @E, Birthday = @B, Address = @A, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
    {
      Id: { type: sql.Int, value: a.Id },
      N: { type: sql.NVarChar(100), value: fullName },
      E: { type: sql.NVarChar(100), value: email },
      B: { type: sql.Date, value: birthday },
      A: { type: sql.NVarChar(300), value: address },
    }
  );
  // CRM chưa có / khách đã xoá → gắn lại
  if (!a.CustomerId) {
    const cid = await linkCustomer(a.Phone, fullName, email, birthday, address);
    if (cid) await executeNonQuery('UPDATE ShopAccounts SET CustomerId = @C WHERE Id = @Id', { Id: { type: sql.Int, value: a.Id }, C: { type: sql.Int, value: cid } });
  }
  return (await getAccountById(a.Id))!;
}

/** Đổi mật khẩu (khách tự đổi cần mật khẩu hiện tại; quản trị đặt lại thì bỏ qua). Tăng SessionVersion → đăng xuất mọi máy khác. */
export async function setAccountPassword(accountId: number, newPassword: unknown, currentPassword?: unknown) {
  await ensureAccountSchema();
  const pw = checkPassword(newPassword);
  if (currentPassword !== undefined) {
    const h = await executeScalar<string>('SELECT PasswordHash FROM ShopAccounts WHERE Id = @Id', { Id: { type: sql.Int, value: accountId } });
    if (!h || !verifyPassword(String(currentPassword || ''), h)) throw new ShopError('Mật khẩu hiện tại chưa đúng', 401);
  }
  await executeNonQuery(
    'UPDATE ShopAccounts SET PasswordHash = @H, SessionVersion = SessionVersion + 1, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
    { Id: { type: sql.Int, value: accountId }, H: { type: sql.NVarChar(200), value: hashPassword(pw) } }
  );
  return (await getAccountById(accountId))!;
}

/** Quên mật khẩu: xác minh SĐT bằng OTP rồi đặt mật khẩu mới (đăng xuất mọi máy khác). */
export async function resetPasswordWithOtp(phoneRaw: unknown, otp: unknown, newPassword: unknown): Promise<ShopAccount> {
  await ensureAccountSchema();
  const phone = normalizePhone(phoneRaw);
  if (!phone) throw new ShopError('Số điện thoại không hợp lệ');
  const pw = checkPassword(newPassword);
  const r = await executeQuery<{ Id: number; IsActive: boolean }>('SELECT Id, IsActive FROM ShopAccounts WHERE Phone = @P', {
    P: { type: sql.NVarChar(20), value: phone },
  });
  if (!r[0]) throw new ShopError('Số điện thoại này chưa có tài khoản — vui lòng tạo tài khoản', 404);
  if (!r[0].IsActive) throw new ShopError('Tài khoản đang bị khoá — vui lòng liên hệ tiệm', 403);
  const { consumeOtp } = await import('./otp');
  await consumeOtp(phone, 'reset', otp);
  await executeNonQuery(
    `UPDATE ShopAccounts SET PasswordHash = @H, SessionVersion = SessionVersion + 1, PhoneVerifiedAt = COALESCE(PhoneVerifiedAt, SYSUTCDATETIME()),
       LastLoginAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
    { Id: { type: sql.Int, value: r[0].Id }, H: { type: sql.NVarChar(200), value: hashPassword(pw) } }
  );
  const { logAudit } = await import('@/lib/audit');
  await logAudit('Website', `Khách web ${phone}`, 'UPDATE', 'ShopAccounts', String(r[0].Id), 'Khách tự đặt lại mật khẩu (xác minh OTP Zalo)').catch(() => {});
  return (await getAccountById(r[0].Id))!;
}

/** Tài khoản chưa xác minh (tạo trước khi có OTP) xác minh SĐT bằng mã. */
export async function verifyAccountPhone(a: ShopAccount, otp: unknown): Promise<ShopAccount> {
  if (a.PhoneVerifiedAt) return a;
  const { consumeOtp } = await import('./otp');
  await consumeOtp(a.Phone, 'verify', otp);
  await executeNonQuery('UPDATE ShopAccounts SET PhoneVerifiedAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id', {
    Id: { type: sql.Int, value: a.Id },
  });
  // Chưa gắn khách CRM thì gắn luôn theo SĐT vừa xác minh
  if (!a.CustomerId) {
    const cid = await linkCustomer(a.Phone, a.FullName, a.Email, a.Birthday ? new Date(a.Birthday) : null, a.Address);
    if (cid) await executeNonQuery('UPDATE ShopAccounts SET CustomerId = @C WHERE Id = @Id', { Id: { type: sql.Int, value: a.Id }, C: { type: sql.Int, value: cid } });
  }
  return (await getAccountById(a.Id))!;
}

export async function setAccountActive(accountId: number, active: boolean) {
  await ensureAccountSchema();
  await executeNonQuery(
    'UPDATE ShopAccounts SET IsActive = @A, SessionVersion = SessionVersion + CASE WHEN @A = 0 THEN 1 ELSE 0 END, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
    { Id: { type: sql.Int, value: accountId }, A: { type: sql.Bit, value: active ? 1 : 0 } }
  );
}

// ───────────── Lịch sử mua hàng ─────────────

const STATUS_TEXT: Record<string, string> = {
  new: 'Tiệm đã nhận đơn',
  confirmed: 'Đã xác nhận',
  making: 'Đang làm bánh',
  delivering: 'Đang giao',
  done: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};

type HistoryOwner = Pick<ShopAccount, 'Id' | 'CustomerId' | 'PhoneVerifiedAt'>;

/** Khách CRM được xem lịch sử cũ: chỉ khi SĐT đã xác minh OTP. */
const historyCustomerId = (a: HistoryOwner) => (a.PhoneVerifiedAt && a.CustomerId ? Number(a.CustomerId) : null);

export async function listAccountOrders(account: HistoryOwner, limit = 50) {
  await ensureAccountSchema();
  const accountId = account.Id;
  const cust = { type: sql.Int, value: historyCustomerId(account) };
  const rows = await executeQuery<any>(
    `SELECT TOP (@L) o.Id, o.OrderCode, o.Status, o.Items, o.Subtotal, o.ShippingFee, o.Discount, o.Total, o.DeliveryMethod, o.DeliveryAt,
            o.Address, o.CakeMessage, o.Phone, o.CustomerName, o.CreatedAt, o.PointsEarned,
            t.Steps, t.StepIndex
     FROM ChatOrders o LEFT JOIN ProductionTasks t ON t.ChatOrderId = o.Id
     WHERE o.ShopAccountId = @A OR (@C IS NOT NULL AND o.CustomerId = @C) ORDER BY o.Id DESC`,
    { A: { type: sql.Int, value: accountId }, C: cust, L: { type: sql.Int, value: Math.min(200, Math.max(1, limit)) } }
  ).catch(async (e) => {
    // DB chưa có bảng ProductionTasks (môi trường mới) → bỏ phần tiến độ
    if (!/ProductionTasks/i.test(String(e?.message))) throw e;
    return executeQuery<any>(
      `SELECT TOP (@L) Id, OrderCode, Status, Items, Subtotal, ShippingFee, Discount, Total, DeliveryMethod, DeliveryAt, Address, CakeMessage, Phone,
              CustomerName, CreatedAt, PointsEarned, NULL AS Steps, NULL AS StepIndex
       FROM ChatOrders WHERE ShopAccountId = @A OR (@C IS NOT NULL AND CustomerId = @C) ORDER BY Id DESC`,
      { A: { type: sql.Int, value: accountId }, C: cust, L: { type: sql.Int, value: Math.min(200, Math.max(1, limit)) } }
    );
  });
  return rows.map((o) => {
    let steps: { label: string; done: boolean }[] = [];
    try {
      const list = JSON.parse(o.Steps || '[]') as { label: string }[];
      const idx = o.StepIndex != null ? Number(o.StepIndex) : -1;
      steps = list.map((s, i) => ({ label: s.label, done: o.Status === 'done' || i <= idx }));
    } catch {
      steps = [];
    }
    let items: { name: string; qty: number; price: number }[] = [];
    try {
      items = (JSON.parse(o.Items || '[]') as any[]).map((i) => ({ name: String(i.name), qty: Number(i.qty) || 0, price: Number(i.price) || 0 }));
    } catch {
      items = [];
    }
    return {
      code: o.OrderCode as string,
      status: o.Status as string,
      statusText: STATUS_TEXT[o.Status] || o.Status,
      items,
      subtotal: Number(o.Subtotal) || 0,
      shippingFee: Number(o.ShippingFee) || 0,
      discount: Number(o.Discount) || 0,
      total: Number(o.Total) || 0,
      deliveryMethod: o.DeliveryMethod as string,
      deliveryAt: o.DeliveryAt,
      address: o.Address || '',
      cakeMessage: o.CakeMessage || '',
      phone: o.Phone || '',
      receiver: o.CustomerName || '',
      createdAt: o.CreatedAt,
      pointsEarned: Number(o.PointsEarned) || 0,
      steps: o.Status === 'cancelled' ? [] : steps,
    };
  });
}

/** Hóa đơn mua tại quầy (POS) của khách CRM đã gắn — chỉ khi SĐT đã xác minh. */
export async function listAccountStoreOrders(account: HistoryOwner, limit = 50) {
  const cid = historyCustomerId(account);
  if (!cid) return [];
  const orders = await executeQuery<any>(
    `SELECT TOP (@L) Id, OrderCode, FinalAmount, PaidAt, CreatedAt, ISNULL(PointsEarned, 0) AS PointsEarned
     FROM PosOrders WHERE CustomerId = @C AND PaymentStatus = 'paid' ORDER BY COALESCE(PaidAt, CreatedAt) DESC`,
    { C: { type: sql.Int, value: cid }, L: { type: sql.Int, value: Math.min(200, Math.max(1, limit)) } }
  ).catch((e) => {
    console.error('[shop-account] không đọc được đơn POS', e);
    return [] as any[];
  });
  if (!orders.length) return [];
  const ids = orders.map((o) => Number(o.Id)).filter((n) => Number.isInteger(n));
  const details = await executeQuery<{ OrderId: number; ProductName: string; Quantity: number; Subtotal: number }>(
    `SELECT OrderId, ProductName, Quantity, Subtotal FROM PosOrderDetails
     WHERE OrderId IN (${ids.join(',')}) AND ISNULL(Status, '') <> 'cancelled' ORDER BY Id`
  ).catch(() => []);
  return orders.map((o) => ({
    code: o.OrderCode as string,
    paidAt: o.PaidAt || o.CreatedAt,
    total: Number(o.FinalAmount) || 0,
    pointsEarned: Number(o.PointsEarned) || 0,
    items: details
      .filter((d) => d.OrderId === o.Id)
      .map((d) => ({ name: d.ProductName, qty: Number(d.Quantity) || 0, amount: Number(d.Subtotal) || 0 })),
  }));
}

/** Gắn đơn vừa tạo vào tài khoản khách (đơn bánh có sẵn / bánh theo mẫu). */
export async function attachOrderToAccount(orderId: number, accountId: number) {
  await ensureAccountSchema();
  await executeNonQuery('UPDATE ChatOrders SET ShopAccountId = @A WHERE Id = @O', {
    A: { type: sql.Int, value: accountId },
    O: { type: sql.Int, value: orderId },
  });
}

// ───────────── Quản trị ─────────────

export async function listAccountsForAdmin(search: string) {
  await ensureAccountSchema();
  const q = search.trim();
  const digits = q.replace(/\D/g, '');
  return executeQuery<any>(
    `SELECT TOP 300 a.Id, a.Phone, a.FullName, a.Email, a.Birthday, a.Address, a.CustomerId, a.IsActive, a.CreatedAt, a.LastLoginAt, a.PhoneVerifiedAt,
            c.CustomerCode, c.Points, c.[Rank],
            s.OrderCount, s.DoneCount, s.TotalSpent, s.LastOrderAt
     FROM ShopAccounts a
     LEFT JOIN Customers c ON c.Id = a.CustomerId
     OUTER APPLY (
       SELECT COUNT(*) AS OrderCount,
              SUM(CASE WHEN o.Status = 'done' THEN 1 ELSE 0 END) AS DoneCount,
              SUM(CASE WHEN o.Status <> 'cancelled' THEN o.Total ELSE 0 END) AS TotalSpent,
              MAX(o.CreatedAt) AS LastOrderAt
       FROM ChatOrders o WHERE o.ShopAccountId = a.Id
     ) s
     WHERE (@Q = '' OR a.FullName LIKE @Like OR (@D <> '' AND a.Phone LIKE @DLike) OR a.Email LIKE @Like)
     ORDER BY COALESCE(s.LastOrderAt, a.CreatedAt) DESC`,
    {
      Q: { type: sql.NVarChar(100), value: q },
      Like: { type: sql.NVarChar(110), value: `%${q}%` },
      D: { type: sql.VarChar(20), value: digits },
      DLike: { type: sql.VarChar(30), value: `%${digits}%` },
    }
  );
}
