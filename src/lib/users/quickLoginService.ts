/**
 * Đăng nhập nhanh bằng mã PIN (màn đăng nhập máy POS / máy quầy).
 *
 * - Mã PIN (4–6 số) là của NGƯỜI DÙNG: cột `Users.PinHash` (băm PBKDF2 như mật khẩu, tự thêm).
 * - PIN CHỈ dùng được trên máy đã "ghi nhớ": đăng nhập bằng mật khẩu + tick "Ghi nhớ trên máy này" → server cấp
 *   token thiết bị ngẫu nhiên 256 bit (lưu localStorage máy đó, server lưu băm SHA-256 ở `AuthQuickLogins`).
 *   Đăng nhập PIN = token thiết bị + PIN → lộ PIN mà không có máy thì vô dụng.
 * - Sai PIN `MAX_PIN_FAILS` lần liên tiếp trên 1 máy → thu hồi token máy đó (phải đăng nhập lại bằng mật khẩu).
 * - Đổi mật khẩu (tự đổi / quản trị đặt lại) → thu hồi mọi token đăng nhập nhanh của người đó.
 */
import { createHash, randomBytes } from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/password';
import { ensureProfileColumns } from '@/lib/users/profileService';
import { roleLabel } from '@/lib/constants';
import { User } from '@/types';

export const MAX_PIN_FAILS = 5;
/** Token máy không dùng quá số ngày này → hết hạn */
const DEVICE_TTL_DAYS = 90;

let ready: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF COL_LENGTH('Users', 'PinHash') IS NULL ALTER TABLE Users ADD PinHash NVARCHAR(255) NULL;
      IF OBJECT_ID('AuthQuickLogins') IS NULL
      BEGIN
        CREATE TABLE AuthQuickLogins (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          UserId INT NOT NULL,
          TokenHash CHAR(64) NOT NULL,
          DeviceName NVARCHAR(200) NULL,
          FailCount INT NOT NULL DEFAULT 0,
          CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
          LastUsedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
          RevokedAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_AuthQuickLogins_Token ON AuthQuickLogins(TokenHash);
        CREATE INDEX IX_AuthQuickLogins_User ON AuthQuickLogins(UserId);
      END`)
      .then(() => ensureProfileColumns())
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function validatePin(pin: string) {
  if (!/^\d{4,6}$/.test(pin)) {
    throw Object.assign(new Error('Mã PIN phải gồm 4–6 chữ số.'), { status: 400, code: 'pin_invalid' });
  }
  if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) {
    throw Object.assign(new Error('Mã PIN quá dễ đoán (số lặp / dãy liên tiếp) — chọn mã khác.'), { status: 400, code: 'pin_weak' });
  }
}

/** Thẻ người dùng hiện trên màn đăng nhập */
export interface QuickLoginCard {
  userId: number;
  username: string;
  name: string;
  avatarUrl: string;
  position: string;
}

async function loadCard(userId: number): Promise<QuickLoginCard | null> {
  const rows = await executeQuery<any>('SELECT Id, Username, FullName, Role, AvatarUrl, Position FROM Users WHERE Id = @Id', {
    Id: { type: sql.Int, value: userId },
  });
  const r = rows[0];
  if (!r) return null;
  return {
    userId: Number(r.Id),
    username: r.Username || '',
    name: r.FullName || r.Username || '',
    avatarUrl: r.AvatarUrl || '',
    position: r.Position || roleLabel(r.Role || ''),
  };
}

export async function hasPin(userId: number): Promise<boolean> {
  await ensureSchema();
  const rows = await executeQuery<any>('SELECT PinHash FROM Users WHERE Id = @Id', { Id: { type: sql.Int, value: userId } });
  return !!rows[0]?.PinHash;
}

/**
 * Gọi sau khi đã đăng nhập đúng mật khẩu: (đặt PIN nếu gửi) + cấp token cho máy này.
 * Chưa có PIN mà không gửi PIN → lỗi `pin_required`.
 */
export async function rememberDevice(userId: number, pin: string | null, deviceName: string) {
  await ensureSchema();
  if (pin) {
    validatePin(pin);
    await executeNonQuery('UPDATE Users SET PinHash = @P WHERE Id = @Id', {
      P: { type: sql.NVarChar(255), value: hashPassword(pin) },
      Id: { type: sql.Int, value: userId },
    });
  } else if (!(await hasPin(userId))) {
    throw Object.assign(new Error('Đặt mã PIN để đăng nhập nhanh trên máy này.'), { status: 400, code: 'pin_required' });
  }
  const token = randomBytes(32).toString('base64url');
  await executeNonQuery(
    'INSERT INTO AuthQuickLogins (UserId, TokenHash, DeviceName) VALUES (@U, @H, @D)',
    {
      U: { type: sql.Int, value: userId },
      H: { type: sql.Char(64), value: sha(token) },
      D: { type: sql.NVarChar(200), value: deviceName.slice(0, 200) || null },
    }
  );
  const card = await loadCard(userId);
  return { token, card };
}

export type PinResult =
  | { ok: true; user: User; card: QuickLoginCard }
  | { ok: false; code: 'device_revoked' | 'wrong_pin' | 'no_pin'; error: string; left?: number };

/** Đăng nhập bằng token máy + PIN */
export async function loginWithPin(token: string, pin: string): Promise<PinResult> {
  await ensureSchema();
  const rows = await executeQuery<any>(
    `SELECT q.Id, q.UserId, q.FailCount, u.Username, u.FullName, u.Role, u.PinHash
     FROM AuthQuickLogins q JOIN Users u ON u.Id = q.UserId
     WHERE q.TokenHash = @H AND q.RevokedAt IS NULL
       AND q.LastUsedAt > DATEADD(DAY, -${DEVICE_TTL_DAYS}, SYSUTCDATETIME())`,
    { H: { type: sql.Char(64), value: sha(token || '') } }
  );
  const r = rows[0];
  if (!r) {
    return { ok: false, code: 'device_revoked', error: 'Máy này cần đăng nhập lại bằng mật khẩu.' };
  }
  if (!r.PinHash) {
    return { ok: false, code: 'no_pin', error: 'Tài khoản chưa có mã PIN — đăng nhập bằng mật khẩu để đặt PIN.' };
  }
  if (!verifyPassword(pin, r.PinHash)) {
    const fails = Number(r.FailCount || 0) + 1;
    const revoke = fails >= MAX_PIN_FAILS;
    await executeNonQuery(
      `UPDATE AuthQuickLogins SET FailCount = @F${revoke ? ', RevokedAt = SYSUTCDATETIME()' : ''} WHERE Id = @Id`,
      { F: { type: sql.Int, value: fails }, Id: { type: sql.Int, value: r.Id } }
    );
    if (revoke) {
      return {
        ok: false,
        code: 'device_revoked',
        error: `Sai mã PIN ${MAX_PIN_FAILS} lần — vui lòng đăng nhập lại bằng mật khẩu.`,
      };
    }
    return { ok: false, code: 'wrong_pin', error: 'Mã PIN không đúng.', left: MAX_PIN_FAILS - fails };
  }
  await executeNonQuery('UPDATE AuthQuickLogins SET FailCount = 0, LastUsedAt = SYSUTCDATETIME() WHERE Id = @Id', {
    Id: { type: sql.Int, value: r.Id },
  });
  const user = { Id: Number(r.UserId), Username: r.Username || '', FullName: r.FullName || '', Role: r.Role || 'staff' } as User;
  const card = (await loadCard(user.Id))!;
  return { ok: true, user, card };
}

/** Bỏ ghi nhớ trên máy (nút × ở thẻ người dùng) */
export async function forgetDevice(token: string) {
  await ensureSchema();
  await executeNonQuery('UPDATE AuthQuickLogins SET RevokedAt = SYSUTCDATETIME() WHERE TokenHash = @H AND RevokedAt IS NULL', {
    H: { type: sql.Char(64), value: sha(token || '') },
  });
}

/** Đổi mật khẩu → mọi máy đã ghi nhớ của người dùng phải đăng nhập lại bằng mật khẩu */
export async function revokeQuickLogins(userId: number) {
  await ensureSchema();
  await executeNonQuery('UPDATE AuthQuickLogins SET RevokedAt = SYSUTCDATETIME() WHERE UserId = @U AND RevokedAt IS NULL', {
    U: { type: sql.Int, value: userId },
  });
}
