/**
 * Hồ sơ cá nhân của người dùng đang đăng nhập (app điện thoại → Tài khoản của tôi).
 * Cột thêm vào `Users` (tự tạo lần đầu, `ensureProfileColumns`):
 *   Phone, Email, Birthday (DATE), Address, AvatarUrl, Position (chức vụ — do quản trị đặt ở trang Người dùng).
 * Người dùng TỰ sửa được: SĐT, email, ngày sinh, địa chỉ, ảnh đại diện, mật khẩu.
 * KHÔNG tự sửa được: tên đăng nhập, họ tên (dùng để khớp người được giao việc / phụ trách chat), vai trò, chức vụ.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { hashPassword, validateNewPassword, verifyPassword } from '@/lib/password';
import { logAudit } from '@/lib/audit';
import { roleLabel } from '@/lib/constants';

let columnsReady: Promise<void> | null = null;
export function ensureProfileColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = executeNonQuery(`
      IF COL_LENGTH('Users', 'Phone') IS NULL ALTER TABLE Users ADD Phone NVARCHAR(30) NULL;
      IF COL_LENGTH('Users', 'Email') IS NULL ALTER TABLE Users ADD Email NVARCHAR(200) NULL;
      IF COL_LENGTH('Users', 'Birthday') IS NULL ALTER TABLE Users ADD Birthday DATE NULL;
      IF COL_LENGTH('Users', 'Address') IS NULL ALTER TABLE Users ADD Address NVARCHAR(500) NULL;
      IF COL_LENGTH('Users', 'AvatarUrl') IS NULL ALTER TABLE Users ADD AvatarUrl NVARCHAR(500) NULL;
      IF COL_LENGTH('Users', 'Position') IS NULL ALTER TABLE Users ADD Position NVARCHAR(100) NULL;`)
      .then(() => undefined)
      .catch((err) => {
        columnsReady = null;
        throw err;
      });
  }
  return columnsReady;
}

export interface UserProfile {
  Id: number;
  Username: string;
  FullName: string;
  DisplayName: string;
  Role: string;
  RoleLabel: string;
  /** Chức vụ quản trị đặt; trống → app hiện RoleLabel */
  Position: string;
  Phone: string;
  Email: string;
  /** yyyy-mm-dd */
  Birthday: string | null;
  Address: string;
  AvatarUrl: string;
  CreatedAt: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
// Cột DATE đọc ra Date lúc 00:00 UTC → lấy theo UTC để không lệch ngày
const dateStr = (d: unknown) =>
  d instanceof Date && !isNaN(d.getTime()) ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` : null;

export async function getProfile(userId: number): Promise<UserProfile | null> {
  await ensureProfileColumns();
  const rows = await executeQuery<any>(
    `SELECT Id, Username, FullName, Role, Position, Phone, Email, Birthday, Address, AvatarUrl, CreatedAt
     FROM Users WHERE Id = @Id`,
    { Id: { type: sql.Int, value: userId } }
  );
  const r = rows[0];
  if (!r) return null;
  return {
    Id: Number(r.Id),
    Username: r.Username || '',
    FullName: r.FullName || '',
    DisplayName: r.FullName || r.Username || '',
    Role: r.Role || 'staff',
    RoleLabel: roleLabel(r.Role),
    Position: r.Position || '',
    Phone: r.Phone || '',
    Email: r.Email || '',
    Birthday: dateStr(r.Birthday),
    Address: r.Address || '',
    AvatarUrl: r.AvatarUrl || '',
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : null,
  };
}

/** Phần hồ sơ gắn vào `user` của token app / dashboard (hiện ở góc app). */
export async function profileBadge(userId: number) {
  const p = await getProfile(userId).catch(() => null);
  return p ? { AvatarUrl: p.AvatarUrl, Position: p.Position, RoleLabel: p.RoleLabel } : {};
}

const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });

export async function updateProfile(
  userId: number,
  input: { Phone?: unknown; Email?: unknown; Birthday?: unknown; Address?: unknown },
  actor: string
): Promise<UserProfile> {
  const before = await getProfile(userId);
  if (!before) throw Object.assign(new Error('Tài khoản không còn tồn tại'), { status: 404 });

  const text = (v: unknown, max: number) => (v === undefined ? undefined : String(v ?? '').trim().slice(0, max));
  const phone = text(input.Phone, 30);
  const email = text(input.Email, 200);
  const address = text(input.Address, 500);
  let birthday: string | null | undefined;
  if (input.Birthday !== undefined) {
    const b = String(input.Birthday ?? '').trim();
    if (!b) birthday = null;
    else {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(b);
      const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
      if (!d || dateStr(d) !== b || +m![1] < 1900 || d.getTime() > Date.now()) throw bad('Ngày sinh không hợp lệ');
      birthday = b;
    }
  }
  if (phone && !/^\+?[0-9 .\-()]{8,20}$/.test(phone)) throw bad('Số điện thoại không hợp lệ');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Email không hợp lệ');

  const next = {
    Phone: phone ?? before.Phone,
    Email: email ?? before.Email,
    Birthday: birthday === undefined ? before.Birthday : birthday,
    Address: address ?? before.Address,
  };
  await executeNonQuery(
    `UPDATE Users SET Phone = @Phone, Email = @Email, Birthday = @Birthday, Address = @Address,
            UpdatedBy = @By, UpdatedAt = GETDATE()
     WHERE Id = @Id`,
    {
      Phone: { type: sql.NVarChar(30), value: next.Phone || null },
      Email: { type: sql.NVarChar(200), value: next.Email || null },
      Birthday: { type: sql.Date, value: next.Birthday ? new Date(`${next.Birthday}T00:00:00Z`) : null },
      Address: { type: sql.NVarChar(500), value: next.Address || null },
      By: { type: sql.NVarChar(100), value: actor },
      Id: { type: sql.Int, value: userId },
    }
  );

  const labels: Record<keyof typeof next, string> = { Phone: 'SĐT', Email: 'Email', Birthday: 'Ngày sinh', Address: 'Địa chỉ' };
  const changes = (Object.keys(next) as (keyof typeof next)[])
    .filter((k) => (before[k] || '') !== (next[k] || ''))
    .map((k) => `${labels[k]}: ${before[k] || '(trống)'} → ${next[k] || '(trống)'}`);
  if (changes.length) {
    await logAudit(actor, actor, 'UPDATE', 'User', String(userId), `Tự cập nhật thông tin cá nhân | ${changes.join('; ')}`);
  }
  return (await getProfile(userId))!;
}

export async function setAvatar(userId: number, url: string | null, actor: string): Promise<UserProfile> {
  await ensureProfileColumns();
  await executeNonQuery('UPDATE Users SET AvatarUrl = @U, UpdatedBy = @By, UpdatedAt = GETDATE() WHERE Id = @Id', {
    U: { type: sql.NVarChar(500), value: url },
    By: { type: sql.NVarChar(100), value: actor },
    Id: { type: sql.Int, value: userId },
  });
  await logAudit(actor, actor, 'UPDATE', 'User', String(userId), url ? 'Đổi ảnh đại diện' : 'Gỡ ảnh đại diện');
  const p = await getProfile(userId);
  if (!p) throw Object.assign(new Error('Tài khoản không còn tồn tại'), { status: 404 });
  return p;
}

/**
 * Đổi mật khẩu của chính mình. Sai mật khẩu hiện tại → lỗi 400 `wrong_password` (route đếm để chặn dò).
 * Trả về Username để route thu hồi các phiên app khác.
 */
export async function changeOwnPassword(userId: number, current: string, next: string, actor: string) {
  const rows = await executeQuery<{ Username: string; PasswordHash: string }>(
    'SELECT Username, PasswordHash FROM Users WHERE Id = @Id',
    { Id: { type: sql.Int, value: userId } }
  );
  const r = rows[0];
  if (!r) throw Object.assign(new Error('Tài khoản không còn tồn tại'), { status: 404 });
  if (!verifyPassword(current || '', r.PasswordHash)) {
    throw Object.assign(new Error('Mật khẩu hiện tại không đúng'), { status: 400, code: 'wrong_password' });
  }
  validateNewPassword(next);
  if (next === current) throw bad('Mật khẩu mới phải khác mật khẩu hiện tại');
  await executeNonQuery('UPDATE Users SET PasswordHash = @P, UpdatedBy = @By, UpdatedAt = GETDATE() WHERE Id = @Id', {
    P: { type: sql.NVarChar(255), value: hashPassword(next) },
    By: { type: sql.NVarChar(100), value: actor },
    Id: { type: sql.Int, value: userId },
  });
  await logAudit(actor, actor, 'UPDATE', 'User', String(userId), 'Tự đổi mật khẩu');
  return { username: r.Username };
}
