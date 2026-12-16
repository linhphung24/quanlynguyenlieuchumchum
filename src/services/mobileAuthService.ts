/**
 * Đăng nhập app điện thoại: access token ngắn hạn (JWT, lib/authToken) + refresh token dài hạn.
 * Refresh token chỉ lưu bản băm SHA-256; mỗi lần làm mới sẽ xoay vòng (thu hồi token cũ, cấp token mới).
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { signAccessToken } from '@/lib/authToken';
import { getPermissionsByRole } from '@/services/permissionService';
import { User } from '@/types';
import { canReviewSales } from '@/lib/constants';
import { profileBadge } from '@/services/profileService';
import { isAttendanceEnabled } from '@/lib/hr/config';
import { getCompanyInfo } from '@/services/companyInfoService';

/**
 * Công ty của server này (app hiện để chọn khi 1 tài khoản có ở nhiều server: bản thật + bản thử nghiệm).
 * Env `APP_COMPANY_NAME` ghi đè (bản test đặt "Công ty ABC (thử nghiệm)"), không có thì lấy Thông tin công ty.
 */
export async function appCompany(): Promise<{ name: string; test: boolean }> {
  const test = process.env.APP_COMPANY_TEST === '1';
  const env = (process.env.APP_COMPANY_NAME || '').trim();
  if (env) return { name: env, test };
  const info = await getCompanyInfo().catch(() => null);
  return { name: info?.Name || 'Chum Chum Bakery', test };
}

const REFRESH_TTL_DAYS = 60;

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = executeNonQuery(`
      IF OBJECT_ID('AuthRefreshTokens') IS NULL
      BEGIN
        CREATE TABLE AuthRefreshTokens (
          Id         INT IDENTITY(1,1) PRIMARY KEY,
          UserId     INT NOT NULL,
          TokenHash  CHAR(64) NOT NULL,
          DeviceName NVARCHAR(200) NULL,
          ExpiresAt  DATETIME2 NOT NULL,
          CreatedAt  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
          LastUsedAt DATETIME2 NULL,
          RevokedAt  DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_AuthRefreshTokens_Hash ON AuthRefreshTokens(TokenHash);
        CREATE INDEX IX_AuthRefreshTokens_User ON AuthRefreshTokens(UserId);
      END`)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export function displayName(u: Pick<User, 'FullName' | 'Username'>) {
  return u.FullName || u.Username;
}

/** Có quyền dùng app chat không (giống điều kiện hiện phân hệ Chat trên web). */
export function canUseChat(role: string, permissions: Record<string, { canView: boolean }>) {
  return role === 'admin' || !!permissions['Menu_ChatInbox']?.canView || !!permissions['Menu_ChatOrders']?.canView;
}

/** Có quyền dùng app "Chum Chum Bếp" (công việc sản xuất) không. */
export function canUseProduction(role: string, permissions: Record<string, { canView: boolean }>) {
  return role === 'admin' || !!permissions['Menu_ProductionTasks']?.canView;
}

/** Có xem được ca bán hàng / báo cáo chốt ca không (phân hệ Bán hàng của app). */
export function canUseSales(role: string, permissions: Record<string, { canView: boolean }>) {
  return role === 'admin' || !!permissions['Menu_POSShifts']?.canView;
}

/**
 * Các phân hệ của app "Chum Chum" (dashboard) mà tài khoản được dùng.
 * `sales` = xem ca / báo cáo chốt ca; `sales_review` = duyệt HĐĐT + sửa đơn đã thanh toán (QL / KT / thủ kho, theo VAI TRÒ).
 * App hiện ô Bán hàng khi có 1 trong 2.
 */
export type MobileModule = 'chat' | 'tasks' | 'sales' | 'sales_review' | 'attendance';
export function mobileModules(role: string, permissions: Record<string, { canView: boolean }>): MobileModule[] {
  const m: MobileModule[] = [];
  if (canUseChat(role, permissions)) m.push('chat');
  if (canUseProduction(role, permissions)) m.push('tasks');
  if (canUseSales(role, permissions)) m.push('sales');
  if (canReviewSales(role)) m.push('sales_review');
  return m;
}

/**
 * Ô trên Dashboard app theo TỪNG người dùng — cột `Users.MobileModules` (tự thêm):
 *  - NULL          → theo quyền vai trò (mặc định)
 *  - '["chat",…]'  → chỉ hiện các ô này (vẫn phải có quyền vai trò; KHÔNG cấp thêm quyền)
 * Ô: chat · tasks · sales (sales ẩn → ẩn cả xem ca lẫn duyệt HĐĐT).
 */
export const MOBILE_TILES = ['chat', 'tasks', 'sales'] as const;
export type MobileTile = (typeof MOBILE_TILES)[number];

let tilesColumnReady = false;
export async function ensureMobileTilesColumn(): Promise<void> {
  if (tilesColumnReady) return;
  await executeNonQuery(`IF COL_LENGTH('Users', 'MobileModules') IS NULL ALTER TABLE Users ADD MobileModules NVARCHAR(200) NULL`);
  tilesColumnReady = true;
}

export function parseMobileTiles(raw: unknown): MobileTile[] | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return null;
    return MOBILE_TILES.filter((t) => v.includes(t));
  } catch {
    return null;
  }
}

export function serializeMobileTiles(tiles: MobileTile[] | null): string | null {
  return tiles === null ? null : JSON.stringify(parseMobileTiles(tiles) || []);
}

/** Phân hệ app của 1 người dùng = quyền vai trò ∩ ô được bật riêng cho người đó. */
export async function userMobileModules(
  userId: number | null | undefined,
  role: string,
  permissions: Record<string, { canView: boolean }>
): Promise<MobileModule[]> {
  const all = mobileModules(role, permissions);
  if (!userId) return all;
  await ensureMobileTilesColumn();
  const rows = await executeQuery<{ MobileModules: string | null }>('SELECT MobileModules FROM Users WHERE Id = @Id', {
    Id: { type: sql.Int, value: userId },
  });
  const tiles = parseMobileTiles(rows[0]?.MobileModules);
  const out = tiles === null ? all : all.filter((m) => tiles.includes(m === 'sales_review' ? 'sales' : (m as MobileTile)));
  // Chấm công: bật / tắt theo nhân viên ở phân hệ Nhân sự (không theo quyền vai trò, không theo ô Dashboard)
  // Quản lý Nhân sự (quyền xem Menu_HR) / người duyệt đơn (trưởng tổ) cũng thấy ô dù bản thân chưa bật chấm công
  // → vào được Bảng công nhân viên + Duyệt đơn.
  if (await hasAttendanceTile(userId, role, permissions).catch(() => false)) out.push('attendance');
  return out;
}

async function hasAttendanceTile(userId: number, role: string, permissions: Record<string, { canView: boolean }>) {
  if (role === 'admin' || permissions['Menu_HR']?.canView) return true;
  if (await isAttendanceEnabled(userId)) return true;
  const { isApprover } = await import('@/lib/hr/requests');
  return isApprover({ userId, name: '', role });
}

/**
 * App gọi tới: 'chat' (app Chat cũ, mặc định — tương thích bản cũ) | 'tasks' (app Bếp cũ)
 * | 'hub' (app "Chum Chum" gộp — chỉ cần có ít nhất 1 phân hệ).
 */
export type MobileApp = 'chat' | 'tasks' | 'hub';
export function parseMobileApp(v: unknown): MobileApp {
  return v === 'tasks' || v === 'hub' ? v : 'chat';
}

async function loadUser(id: number): Promise<User | null> {
  const rows = await executeQuery<any>('SELECT Id, Username, FullName, Role FROM Users WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });
  const r = rows[0];
  return r ? ({ Id: Number(r.Id), Username: r.Username || '', FullName: r.FullName || '', Role: r.Role || 'staff' } as User) : null;
}

/** Cấp cặp token cho người dùng đã xác thực. */
export async function issueTokens(user: User, deviceName: string | null, app: MobileApp = 'chat') {
  await ensureTable();
  const permissions = await getPermissionsByRole(user.Role);
  const modules = await userMobileModules(user.Id, user.Role, permissions);
  if (app === 'hub') {
    if (!modules.length) {
      throw Object.assign(new Error('Tài khoản chưa được cấp quyền Chat, Công việc, Bán hàng hay Chấm công trên app'), { status: 403 });
    }
  } else if (app === 'tasks') {
    if (!canUseProduction(user.Role, permissions)) {
      throw Object.assign(new Error('Tài khoản chưa được cấp quyền Công việc sản xuất'), { status: 403 });
    }
  } else if (!canUseChat(user.Role, permissions)) throw Object.assign(new Error('Tài khoản chưa được cấp quyền Chat'), { status: 403 });
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  await executeNonQuery(
    `INSERT INTO AuthRefreshTokens (UserId, TokenHash, DeviceName, ExpiresAt)
     VALUES (@U, @H, @D, DATEADD(DAY, ${REFRESH_TTL_DAYS}, SYSUTCDATETIME()))`,
    {
      U: { type: sql.Int, value: user.Id },
      H: { type: sql.Char(64), value: hash(refreshToken) },
      D: { type: sql.NVarChar(200), value: deviceName ? deviceName.slice(0, 200) : null },
    }
  );
  const access = await signAccessToken({ sub: user.Id, name: displayName(user), username: user.Username, role: user.Role });
  // Ảnh đại diện + chức vụ để app hiện ở góc màn hình (lỗi đọc hồ sơ không chặn đăng nhập)
  const badge = await profileBadge(user.Id);
  const company = await appCompany();
  return {
    company,
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
    refreshToken,
    // modules nằm trong user để app lưu cùng phiên (cập nhật lại mỗi lần làm mới token)
    user: { Id: user.Id, Username: user.Username, FullName: user.FullName, Role: user.Role, DisplayName: displayName(user), ...badge, modules },
    modules,
    permissions,
  };
}

/** Đổi refresh token lấy cặp token mới (xoay vòng). Lỗi → người dùng phải đăng nhập lại. */
export async function refreshTokens(refreshToken: string, deviceName: string | null, app: MobileApp = 'chat') {
  await ensureTable();
  const rows = await executeQuery<{ Id: number; UserId: number }>(
    `UPDATE AuthRefreshTokens SET RevokedAt = SYSUTCDATETIME(), LastUsedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.Id, INSERTED.UserId
     WHERE TokenHash = @H AND RevokedAt IS NULL AND ExpiresAt > SYSUTCDATETIME()`,
    { H: { type: sql.Char(64), value: hash(refreshToken || '') } }
  );
  if (!rows.length) throw Object.assign(new Error('Phiên đăng nhập đã hết hạn — vui lòng đăng nhập lại'), { status: 401 });
  const user = await loadUser(rows[0].UserId);
  if (!user) throw Object.assign(new Error('Tài khoản không còn tồn tại'), { status: 401 });
  return issueTokens(user, deviceName, app);
}

export async function revokeRefreshToken(refreshToken: string) {
  await ensureTable();
  await executeNonQuery('UPDATE AuthRefreshTokens SET RevokedAt = SYSUTCDATETIME() WHERE TokenHash = @H AND RevokedAt IS NULL', {
    H: { type: sql.Char(64), value: hash(refreshToken || '') },
  });
}

/** Đổi mật khẩu → thu hồi mọi phiên app của người dùng, trừ phiên đang dùng (nếu app gửi refresh token của nó). */
export async function revokeOtherRefreshTokens(userId: number, keepRefreshToken?: string | null) {
  await ensureTable();
  await executeNonQuery(
    `UPDATE AuthRefreshTokens SET RevokedAt = SYSUTCDATETIME()
     WHERE UserId = @U AND RevokedAt IS NULL AND TokenHash <> @Keep`,
    {
      U: { type: sql.Int, value: userId },
      Keep: { type: sql.Char(64), value: keepRefreshToken ? hash(keepRefreshToken) : '' },
    }
  );
}
