/**
 * Điện thoại chấm công được quản lý xác minh (bảng HrMobileDevices, tự tạo).
 * Mã máy (`DeviceId`) là mã ngẫu nhiên app tự sinh lúc cài (secure storage `hr_device_id`) — cài lại app = mã mới,
 * phải xác minh lại. Trạng thái: pending (chờ xác minh) → approved | rejected; approved → revoked (thu hồi).
 *
 * Dùng cho:
 *  - Tự chấm RA khi hết ca mà quên chấm (autoPunchOut.ts): chỉ khi lượt VÀO chấm từ máy đã xác minh.
 *  - Quy định `requireVerifiedDevice`: chỉ cho chấm công trên app từ máy đã xác minh.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';

export type MobileDeviceStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export interface MobileDevice {
  Id: number;
  UserId: number;
  UserName: string;
  DeviceId: string;
  DeviceName: string;
  Platform: string;
  Status: MobileDeviceStatus;
  RequestedAt: string;
  LastSeenAt: string | null;
  DecidedBy: string | null;
  DecidedAt: string | null;
  Note: string | null;
}

let ready: Promise<void> | null = null;
export function ensureMobileDeviceSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('HrMobileDevices') IS NULL
      BEGIN
        CREATE TABLE HrMobileDevices (
          Id          INT IDENTITY(1,1) PRIMARY KEY,
          UserId      INT NOT NULL,
          DeviceId    VARCHAR(64) NOT NULL,
          DeviceName  NVARCHAR(200) NOT NULL CONSTRAINT DF_HrMobileDevices_Name DEFAULT N'',
          Platform    VARCHAR(10) NOT NULL CONSTRAINT DF_HrMobileDevices_Pl DEFAULT 'android',
          Status      VARCHAR(10) NOT NULL CONSTRAINT DF_HrMobileDevices_St DEFAULT 'pending',
          RequestedAt DATETIME2 NOT NULL CONSTRAINT DF_HrMobileDevices_Req DEFAULT SYSUTCDATETIME(),
          LastSeenAt  DATETIME2 NULL,
          DecidedBy   NVARCHAR(100) NULL,
          DecidedAt   DATETIME2 NULL,
          Note        NVARCHAR(300) NULL
        );
        CREATE UNIQUE INDEX UX_HrMobileDevices_UserDevice ON HrMobileDevices (UserId, DeviceId);
      END`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const cleanId = (v: unknown) =>
  String(v ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64);
const cleanName = (v: unknown) =>
  String(v ?? '')
    .trim()
    .slice(0, 200);
const cleanPlatform = (v: unknown) => (['android', 'ios', 'pwa'].includes(String(v)) ? String(v) : 'android');

function mapRow(r: any): MobileDevice {
  return {
    Id: Number(r.Id),
    UserId: Number(r.UserId),
    UserName: String(r.UserName || '').trim(),
    DeviceId: r.DeviceId,
    DeviceName: r.DeviceName || '',
    Platform: r.Platform || 'android',
    Status: r.Status,
    RequestedAt: new Date(r.RequestedAt).toISOString(),
    LastSeenAt: r.LastSeenAt ? new Date(r.LastSeenAt).toISOString() : null,
    DecidedBy: r.DecidedBy || null,
    DecidedAt: r.DecidedAt ? new Date(r.DecidedAt).toISOString() : null,
    Note: r.Note || null,
  };
}

const SELECT = `SELECT d.*, ISNULL(NULLIF(u.FullName, ''), u.Username) AS UserName FROM HrMobileDevices d LEFT JOIN Users u ON u.Id = d.UserId`;

/** Máy `deviceId` của người dùng (null = chưa đăng ký). */
export async function getMyDevice(userId: number, deviceId: string): Promise<MobileDevice | null> {
  const id = cleanId(deviceId);
  if (!id) return null;
  await ensureMobileDeviceSchema();
  const rows = await executeQuery<any>(`${SELECT} WHERE d.UserId = @U AND d.DeviceId = @D`, {
    U: { type: sql.Int, value: userId },
    D: { type: sql.VarChar(64), value: id },
  });
  return rows[0] ? mapRow(rows[0]) : null;
}

/**
 * Nhân viên gửi yêu cầu xác minh máy đang dùng (đã có → cập nhật tên máy + lần thấy gần nhất;
 * bị từ chối / thu hồi → gửi lại thành chờ xác minh).
 */
export async function requestDevice(userId: number, input: { deviceId: unknown; deviceName: unknown; platform: unknown }): Promise<MobileDevice> {
  const id = cleanId(input.deviceId);
  if (id.length < 8) throw httpError('Mã máy không hợp lệ');
  await ensureMobileDeviceSchema();
  await executeNonQuery(
    `UPDATE HrMobileDevices SET DeviceName = @N, Platform = @Pl, LastSeenAt = SYSUTCDATETIME(),
       Status = CASE WHEN Status IN ('rejected', 'revoked') THEN 'pending' ELSE Status END,
       RequestedAt = CASE WHEN Status IN ('rejected', 'revoked') THEN SYSUTCDATETIME() ELSE RequestedAt END
     WHERE UserId = @U AND DeviceId = @D;
     IF @@ROWCOUNT = 0
       INSERT INTO HrMobileDevices (UserId, DeviceId, DeviceName, Platform, LastSeenAt) VALUES (@U, @D, @N, @Pl, SYSUTCDATETIME());`,
    {
      U: { type: sql.Int, value: userId },
      D: { type: sql.VarChar(64), value: id },
      N: {
        type: sql.NVarChar(200),
        value: cleanName(input.deviceName) || 'Điện thoại',
      },
      Pl: { type: sql.VarChar(10), value: cleanPlatform(input.platform) },
    },
  );
  return (await getMyDevice(userId, id))!;
}

/** Ghi lần thấy gần nhất khi chấm công (không tạo mới). Không ném lỗi. */
export async function touchDevice(userId: number, deviceId: unknown, deviceName: unknown) {
  const id = cleanId(deviceId);
  if (!id) return;
  try {
    await ensureMobileDeviceSchema();
    await executeNonQuery(
      `UPDATE HrMobileDevices SET LastSeenAt = SYSUTCDATETIME(), DeviceName = CASE WHEN @N = N'' THEN DeviceName ELSE @N END
       WHERE UserId = @U AND DeviceId = @D`,
      {
        U: { type: sql.Int, value: userId },
        D: { type: sql.VarChar(64), value: id },
        N: { type: sql.NVarChar(200), value: cleanName(deviceName) },
      },
    );
  } catch {}
}

export async function isApprovedDevice(userId: number, deviceId: unknown): Promise<boolean> {
  const id = cleanId(deviceId);
  if (!id) return false;
  await ensureMobileDeviceSchema();
  const rows = await executeQuery<any>(`SELECT 1 AS ok FROM HrMobileDevices WHERE UserId = @U AND DeviceId = @D AND Status = 'approved'`, {
    U: { type: sql.Int, value: userId },
    D: { type: sql.VarChar(64), value: id },
  });
  return rows.length > 0;
}

/** Máy đã xác minh theo (UserId|DeviceId) — cho xử lý hàng loạt. */
export async function approvedDeviceMap(): Promise<Map<string, MobileDevice>> {
  await ensureMobileDeviceSchema();
  const rows = await executeQuery<any>(`${SELECT} WHERE d.Status = 'approved'`);
  return new Map(rows.map((r) => [`${r.UserId}|${r.DeviceId}`, mapRow(r)]));
}

export async function listMobileDevices(status?: string | null): Promise<MobileDevice[]> {
  await ensureMobileDeviceSchema();
  const st = ['pending', 'approved', 'rejected', 'revoked'].includes(String(status)) ? String(status) : '';
  const rows = await executeQuery<any>(
    `${SELECT} ${st ? 'WHERE d.Status = @S' : ''}
     ORDER BY CASE d.Status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, d.RequestedAt DESC`,
    { S: { type: sql.VarChar(10), value: st } },
  );
  return rows.map(mapRow);
}

export async function countPendingDevices(): Promise<number> {
  await ensureMobileDeviceSchema();
  const rows = await executeQuery<any>(`SELECT COUNT(*) AS n FROM HrMobileDevices WHERE Status = 'pending'`);
  return Number(rows[0]?.n) || 0;
}

/** Quản lý xác minh / từ chối / thu hồi / xoá máy. */
export async function decideDevice(id: number, action: string, note: string | null, actor: string): Promise<MobileDevice | null> {
  await ensureMobileDeviceSchema();
  const Id = { type: sql.Int, value: id };
  const cur = (await executeQuery<any>(`${SELECT} WHERE d.Id = @Id`, { Id }))[0];
  if (!cur) throw httpError('Không tìm thấy máy', 404);
  const dev = mapRow(cur);
  if (action === 'delete') {
    await executeNonQuery('DELETE FROM HrMobileDevices WHERE Id = @Id', { Id });
    await logAudit(
      actor,
      actor,
      'delete',
      'HrMobileDevice',
      String(id),
      `Xoá điện thoại chấm công "${dev.DeviceName}" (${dev.DeviceId}) của ${dev.UserName}`,
    );
    return null;
  }
  const next = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : action === 'revoke' ? 'revoked' : '';
  if (!next) throw httpError('Thao tác không hợp lệ');
  if (next === 'revoked' && dev.Status !== 'approved') throw httpError('Chỉ thu hồi được máy đã xác minh');
  await executeNonQuery(`UPDATE HrMobileDevices SET Status = @S, DecidedBy = @By, DecidedAt = SYSUTCDATETIME(), Note = @Note WHERE Id = @Id`, {
    Id,
    S: { type: sql.VarChar(10), value: next },
    By: { type: sql.NVarChar(100), value: actor },
    Note: {
      type: sql.NVarChar(300),
      value: note ? String(note).slice(0, 300) : null,
    },
  });
  const label = next === 'approved' ? 'Xác minh' : next === 'rejected' ? 'Từ chối' : 'Thu hồi';
  await logAudit(
    actor,
    actor,
    'update',
    'HrMobileDevice',
    String(id),
    `${label} điện thoại chấm công "${dev.DeviceName}" (${dev.DeviceId}) của ${dev.UserName}${note ? ` — ${note}` : ''}`,
  );
  return mapRow((await executeQuery<any>(`${SELECT} WHERE d.Id = @Id`, { Id }))[0]);
}
