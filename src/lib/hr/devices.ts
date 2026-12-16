/**
 * Máy chấm công vân tay (ZKTeco...) đồng bộ qua app Windows "ChumChum Chấm Công" (thư mục tools/cham-cong-agent).
 *
 *  - HrDevices      : mỗi máy 1 dòng, xác thực bằng khoá riêng (chỉ lưu SHA-256), địa điểm gắn kèm, ngày bắt đầu nhận
 *  - HrDeviceUsers  : danh sách mã chấm công đang có trên máy (app gửi lên để ghép với nhân viên)
 *  - HrDeviceLogs   : lượt chấm THÔ từ máy (chống trùng theo máy + mã + giờ), trạng thái xử lý
 *  - HrEmployees.AttendanceCode : mã chấm công trên máy của nhân viên (dùng chung cho mọi máy)
 *
 * Lượt thô → HrPunches (Source 'device') qua `insertDevicePunch`: vào / ra suy theo lượt trước, gắn ca như chấm trên app.
 * Giờ trên máy là giờ VN (giờ treo tường) → lưu `LocalTime` nguyên văn, `PunchAt` = UTC.
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureHrSchema, parseIdList } from './schema';
import { listLocations } from './config';
import { insertDevicePunch } from './punch';
import { vnDateStr } from './time';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });

let ready: Promise<void> | null = null;

export function ensureDeviceSchema(): Promise<void> {
  if (!ready) {
    ready = ensureHrSchema()
      .then(() =>
        executeNonQuery(`
          IF OBJECT_ID('HrDevices') IS NULL
            CREATE TABLE HrDevices (
              Id INT IDENTITY(1,1) PRIMARY KEY,
              Name NVARCHAR(100) NOT NULL,
              KeyHash CHAR(64) NOT NULL,
              KeyHint VARCHAR(10) NOT NULL,
              LocationId INT NULL,
              ImportFrom DATE NOT NULL,
              IsActive BIT NOT NULL CONSTRAINT DF_HrDevices_Active DEFAULT 1,
              Serial NVARCHAR(50) NULL,
              Model NVARCHAR(100) NULL,
              Firmware NVARCHAR(100) NULL,
              DeviceIp NVARCHAR(100) NULL,
              AgentVersion NVARCHAR(20) NULL,
              AgentHost NVARCHAR(100) NULL,
              UserCount INT NULL,
              LogCount INT NULL,
              DeviceTime NVARCHAR(30) NULL,
              LastSeenAt DATETIME2 NULL,
              LastSyncAt DATETIME2 NULL,
              LastStatus NVARCHAR(500) NULL,
              CreatedBy NVARCHAR(100) NOT NULL,
              CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrDevices_CreatedAt DEFAULT SYSUTCDATETIME(),
              UpdatedBy NVARCHAR(100) NULL,
              UpdatedAt DATETIME2 NULL
            );
          IF OBJECT_ID('HrDeviceUsers') IS NULL
            CREATE TABLE HrDeviceUsers (
              DeviceId INT NOT NULL,
              DeviceUserId VARCHAR(20) NOT NULL,
              Name NVARCHAR(50) NULL,
              Role INT NULL,
              CardNo VARCHAR(20) NULL,
              UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrDeviceUsers_At DEFAULT SYSUTCDATETIME(),
              CONSTRAINT PK_HrDeviceUsers PRIMARY KEY (DeviceId, DeviceUserId)
            );
          IF OBJECT_ID('HrDeviceLogs') IS NULL
          BEGIN
            CREATE TABLE HrDeviceLogs (
              Id BIGINT IDENTITY(1,1) PRIMARY KEY,
              DeviceId INT NOT NULL,
              DeviceUserId VARCHAR(20) NOT NULL,
              LocalTime DATETIME2(0) NOT NULL,
              PunchAt DATETIME2(0) NOT NULL,
              VerifyType INT NULL,
              InOut INT NULL,
              Status VARCHAR(12) NOT NULL CONSTRAINT DF_HrDeviceLogs_Status DEFAULT 'pending',
              UserId INT NULL,
              PunchId BIGINT NULL,
              Message NVARCHAR(300) NULL,
              ReceivedAt DATETIME2 NOT NULL CONSTRAINT DF_HrDeviceLogs_At DEFAULT SYSUTCDATETIME(),
              ProcessedAt DATETIME2 NULL
            );
            CREATE UNIQUE INDEX UX_HrDeviceLogs ON HrDeviceLogs (DeviceId, DeviceUserId, LocalTime);
            CREATE INDEX IX_HrDeviceLogs_Status ON HrDeviceLogs (Status, PunchAt);
          END
          IF COL_LENGTH('HrEmployees', 'AttendanceCode') IS NULL
            ALTER TABLE HrEmployees ADD AttendanceCode NVARCHAR(20) NULL;
          IF COL_LENGTH('HrDeviceUsers', 'SortNo') IS NULL
            ALTER TABLE HrDeviceUsers ADD SortNo INT NULL;`)
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

// ───────────────────────── Tiện ích ─────────────────────────

/** Mã chấm công: bỏ khoảng trắng, mã toàn số bỏ số 0 đầu ("007" = "7"). */
export function normCode(v: unknown): string {
  const s = String(v ?? '').trim().slice(0, 20);
  if (/^\d+$/.test(s)) return String(Number(s));
  return s.toUpperCase();
}

const hashKey = (key: string) => crypto.createHash('sha256').update(key.trim()).digest('hex');
const newKey = () => `ccd_${crypto.randomBytes(24).toString('base64url')}`;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (v: any) => (v ? new Date(v).toISOString() : null);
const d10 = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : null);
/** DATETIME2 lưu giờ treo tường → driver trả như UTC → đọc lại bằng getUTC*. */
const wall = (v: any) => {
  if (!v) return null;
  const d = new Date(v);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
};

/** 'YYYY-MM-DD HH:mm:ss' (giờ VN) → { local: Date giờ treo tường (để lưu DATETIME2), utc } */
function parseLocal(s: unknown): { local: Date; utc: Date; date: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map((x) => Number(x || 0));
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const localMs = Date.UTC(y, mo - 1, d, h, mi, se);
  return { local: new Date(localMs), utc: new Date(localMs - 7 * 3600_000), date: `${m[1]}-${m[2]}-${m[3]}` };
}

/** Chạy tuần tự trong process (PM2 1 instance) — nhận lượt + xử lý không chạy chồng nhau. */
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as any;
  const prev: Promise<unknown> = g.__hrDeviceLock || Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  g.__hrDeviceLock = run.catch(() => undefined);
  return run;
}

// ───────────────────────── Quản lý máy ─────────────────────────

export interface HrDevice {
  Id: number;
  Name: string;
  KeyHint: string;
  LocationId: number | null;
  LocationName: string | null;
  ImportFrom: string;
  IsActive: boolean;
  Serial: string | null;
  Model: string | null;
  Firmware: string | null;
  DeviceIp: string | null;
  AgentVersion: string | null;
  AgentHost: string | null;
  UserCount: number | null;
  LogCount: number | null;
  DeviceTime: string | null;
  LastSeenAt: string | null;
  LastSyncAt: string | null;
  LastStatus: string | null;
  CreatedBy: string;
  CreatedAt: string | null;
  /** Số lượt thô theo trạng thái. */
  Counts: Record<string, number>;
}

function mapDevice(r: any, locNames: Map<number, string>, counts: Record<string, number> = {}): HrDevice {
  const loc = r.LocationId === null || r.LocationId === undefined ? null : Number(r.LocationId);
  return {
    Id: Number(r.Id),
    Name: r.Name,
    KeyHint: r.KeyHint,
    LocationId: loc,
    LocationName: loc ? locNames.get(loc) || null : null,
    ImportFrom: d10(r.ImportFrom)!,
    IsActive: !!r.IsActive,
    Serial: r.Serial || null,
    Model: r.Model || null,
    Firmware: r.Firmware || null,
    DeviceIp: r.DeviceIp || null,
    AgentVersion: r.AgentVersion || null,
    AgentHost: r.AgentHost || null,
    UserCount: r.UserCount === null ? null : Number(r.UserCount),
    LogCount: r.LogCount === null ? null : Number(r.LogCount),
    DeviceTime: r.DeviceTime || null,
    LastSeenAt: iso(r.LastSeenAt),
    LastSyncAt: iso(r.LastSyncAt),
    LastStatus: r.LastStatus || null,
    CreatedBy: r.CreatedBy,
    CreatedAt: iso(r.CreatedAt),
    Counts: counts,
  };
}

async function locationNames(): Promise<Map<number, string>> {
  return new Map((await listLocations({ includeInactive: true })).map((l) => [l.Id, l.Name]));
}

export async function listDevices(): Promise<HrDevice[]> {
  await ensureDeviceSchema();
  const [rows, counts, locs] = await Promise.all([
    executeQuery<any>('SELECT * FROM HrDevices ORDER BY IsActive DESC, Name'),
    executeQuery<any>('SELECT DeviceId, Status, COUNT(*) AS N FROM HrDeviceLogs GROUP BY DeviceId, Status'),
    locationNames(),
  ]);
  const byDev = new Map<number, Record<string, number>>();
  for (const c of counts) {
    const k = Number(c.DeviceId);
    byDev.set(k, { ...(byDev.get(k) || {}), [c.Status]: Number(c.N) });
  }
  return rows.map((r) => mapDevice(r, locs, byDev.get(Number(r.Id)) || {}));
}

async function getDevice(id: number): Promise<HrDevice | null> {
  return (await listDevices()).find((d) => d.Id === id) || null;
}

/** Thêm / sửa máy. Thêm mới → trả `key` (chỉ hiện 1 lần). */
export async function saveDevice(input: any, actor: string): Promise<{ device: HrDevice; key?: string }> {
  await ensureDeviceSchema();
  const id = Number(input?.Id) || 0;
  const name = String(input?.Name ?? '').trim().slice(0, 100);
  if (!name) throw httpError('Nhập tên máy chấm công');
  const importFrom = String(input?.ImportFrom ?? '').trim() || vnDateStr();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(importFrom)) throw httpError('Ngày bắt đầu nhận dữ liệu không hợp lệ');
  const locationId = Number(input?.LocationId) || null;
  if (locationId && !(await locationNames()).has(locationId)) throw httpError('Địa điểm không tồn tại');
  const params = {
    Name: { type: sql.NVarChar(100), value: name },
    Loc: { type: sql.Int, value: locationId },
    From: { type: sql.Date, value: importFrom },
    Active: { type: sql.Bit, value: input?.IsActive === false ? 0 : 1 },
    By: { type: sql.NVarChar(100), value: actor },
  };
  if (id) {
    const before = await getDevice(id);
    if (!before) throw httpError('Không tìm thấy máy', 404);
    await executeNonQuery(
      `UPDATE HrDevices SET Name=@Name, LocationId=@Loc, ImportFrom=@From, IsActive=@Active, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE Id=@Id`,
      { ...params, Id: { type: sql.Int, value: id } }
    );
    await logAudit(actor, actor, 'update', 'HrDevice', String(id), `Sửa máy chấm công ${name} (nhận từ ${importFrom})`);
    // Lùi ngày bắt đầu nhận → các lượt cũ trước đây bị gác lại được xử lý
    if (before.ImportFrom !== importFrom) void processPendingLogs().catch(() => undefined);
    return { device: (await getDevice(id))! };
  }
  const key = newKey();
  const rows = await executeQuery<any>(
    `INSERT INTO HrDevices (Name, KeyHash, KeyHint, LocationId, ImportFrom, IsActive, CreatedBy) OUTPUT inserted.Id
     VALUES (@Name, @Hash, @Hint, @Loc, @From, @Active, @By)`,
    { ...params, Hash: { type: sql.Char(64), value: hashKey(key) }, Hint: { type: sql.VarChar(10), value: key.slice(-6) } }
  );
  const newId = Number(rows[0].Id);
  await logAudit(actor, actor, 'create', 'HrDevice', String(newId), `Thêm máy chấm công ${name}`);
  return { device: (await getDevice(newId))!, key };
}

export async function rotateDeviceKey(id: number, actor: string): Promise<string> {
  await ensureDeviceSchema();
  const key = newKey();
  const n = await executeQuery<any>(
    `UPDATE HrDevices SET KeyHash=@Hash, KeyHint=@Hint, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() OUTPUT inserted.Id WHERE Id=@Id`,
    {
      Id: { type: sql.Int, value: id },
      Hash: { type: sql.Char(64), value: hashKey(key) },
      Hint: { type: sql.VarChar(10), value: key.slice(-6) },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  if (!n.length) throw httpError('Không tìm thấy máy', 404);
  await logAudit(actor, actor, 'update', 'HrDevice', String(id), 'Đổi khoá kết nối máy chấm công');
  return key;
}

/** Xoá máy chưa có lượt nào được ghi thành công; đã có → ngừng dùng (giữ lịch sử). */
export async function deleteDevice(id: number, actor: string): Promise<'deleted' | 'deactivated'> {
  await ensureDeviceSchema();
  const used = await executeQuery<any>(`SELECT TOP 1 1 AS X FROM HrDeviceLogs WHERE DeviceId=@Id AND Status='imported'`, {
    Id: { type: sql.Int, value: id },
  });
  if (used.length) {
    await executeNonQuery(`UPDATE HrDevices SET IsActive=0, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE Id=@Id`, {
      Id: { type: sql.Int, value: id },
      By: { type: sql.NVarChar(100), value: actor },
    });
    await logAudit(actor, actor, 'update', 'HrDevice', String(id), 'Ngừng dùng máy chấm công');
    return 'deactivated';
  }
  await executeNonQuery(
    `DELETE FROM HrDeviceLogs WHERE DeviceId=@Id; DELETE FROM HrDeviceUsers WHERE DeviceId=@Id; DELETE FROM HrDevices WHERE Id=@Id`,
    { Id: { type: sql.Int, value: id } }
  );
  await logAudit(actor, actor, 'delete', 'HrDevice', String(id), 'Xoá máy chấm công');
  return 'deleted';
}

// ───────────────────────── App Windows gửi dữ liệu ─────────────────────────

/** Xác thực khoá máy (header x-device-key). */
export async function authDevice(key: string | null): Promise<{ id: number; name: string; importFrom: string; isActive: boolean } | null> {
  const k = String(key ?? '').trim();
  if (!k.startsWith('ccd_') || k.length < 20) return null;
  await ensureDeviceSchema();
  const rows = await executeQuery<any>('SELECT Id, Name, ImportFrom, IsActive FROM HrDevices WHERE KeyHash = @H', {
    H: { type: sql.Char(64), value: hashKey(k) },
  });
  const r = rows[0];
  return r ? { id: Number(r.Id), name: r.Name, importFrom: d10(r.ImportFrom)!, isActive: !!r.IsActive } : null;
}

export interface SyncPayload {
  info?: {
    serial?: string;
    model?: string;
    firmware?: string;
    ip?: string;
    agentVersion?: string;
    host?: string;
    userCount?: number;
    logCount?: number;
    deviceTime?: string;
  };
  users?: { userId: string; name?: string; role?: number; cardno?: number | string }[];
  /** time = 'YYYY-MM-DD HH:mm:ss' giờ trên máy (giờ VN). */
  logs?: { userId: string; time: string; type?: number; state?: number }[];
  status?: string;
}

const MAX_LOGS_PER_CALL = 5000;

export async function receiveSync(deviceId: number, p: SyncPayload) {
  await ensureDeviceSchema();
  const D = { type: sql.Int, value: deviceId };
  const info = p.info || {};
  const str = (v: unknown, n: number) => (v === undefined || v === null ? null : String(v).slice(0, n));
  const int = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? Math.trunc(Number(v)) : null);
  const hasLogs = Array.isArray(p.logs);

  await executeNonQuery(
    `UPDATE HrDevices SET LastSeenAt = SYSUTCDATETIME(),
       Serial = ISNULL(@Serial, Serial), Model = ISNULL(@Model, Model), Firmware = ISNULL(@Fw, Firmware), DeviceIp = ISNULL(@Ip, DeviceIp),
       AgentVersion = ISNULL(@Ver, AgentVersion), AgentHost = ISNULL(@Host, AgentHost),
       UserCount = ISNULL(@Users, UserCount), LogCount = ISNULL(@Logs, LogCount), DeviceTime = ISNULL(@DevTime, DeviceTime),
       LastStatus = ISNULL(@Status, LastStatus)
     WHERE Id = @D`,
    {
      D,
      Serial: { type: sql.NVarChar(50), value: str(info.serial, 50) },
      Model: { type: sql.NVarChar(100), value: str(info.model, 100) },
      Fw: { type: sql.NVarChar(100), value: str(info.firmware, 100) },
      Ip: { type: sql.NVarChar(100), value: str(info.ip, 100) },
      Ver: { type: sql.NVarChar(20), value: str(info.agentVersion, 20) },
      Host: { type: sql.NVarChar(100), value: str(info.host, 100) },
      Users: { type: sql.Int, value: int(info.userCount) },
      Logs: { type: sql.Int, value: int(info.logCount) },
      DevTime: { type: sql.NVarChar(30), value: str(info.deviceTime, 30) },
      Status: { type: sql.NVarChar(500), value: str(p.status, 500) },
    }
  );

  // Danh sách mã chấm công trên máy (thay toàn bộ)
  if (Array.isArray(p.users)) {
    // SortNo = vị trí trong danh sách app gửi (đúng thứ tự lưu trên máy vân tay, như app máy tính hiển thị)
    const users = new Map<string, { name: string | null; role: number | null; card: string | null; sort: number }>();
    for (const u of p.users.slice(0, 5000)) {
      const code = normCode(u?.userId);
      if (!code || users.has(code)) continue;
      const card = u?.cardno !== undefined && u?.cardno !== null && String(u.cardno) !== '0' ? String(u.cardno).slice(0, 20) : null;
      users.set(code, { name: str(u?.name, 50), role: int(u?.role), card, sort: users.size + 1 });
    }
    await withLock(async () => {
      await executeNonQuery('DELETE FROM HrDeviceUsers WHERE DeviceId = @D', { D });
      const list = Array.from(users.entries());
      for (let i = 0; i < list.length; i += 400) {
        const chunk = list.slice(i, i + 400);
        const params: Record<string, any> = { D };
        const values = chunk.map(([code, u], j) => {
          params[`c${j}`] = { type: sql.VarChar(20), value: code };
          params[`n${j}`] = { type: sql.NVarChar(50), value: u.name };
          params[`r${j}`] = { type: sql.Int, value: u.role };
          params[`k${j}`] = { type: sql.VarChar(20), value: u.card };
          params[`s${j}`] = { type: sql.Int, value: u.sort };
          return `(@D, @c${j}, @n${j}, @r${j}, @k${j}, @s${j})`;
        });
        await executeNonQuery(`INSERT INTO HrDeviceUsers (DeviceId, DeviceUserId, Name, Role, CardNo, SortNo) VALUES ${values.join(',')}`, params);
      }
    });
  }

  // Lượt chấm thô
  let received = 0;
  let inserted = 0;
  let invalid = 0;
  let lastTime: string | null = null;
  if (hasLogs) {
    const logs = p.logs!.slice(0, MAX_LOGS_PER_CALL);
    received = logs.length;
    const maxUtc = Date.now() + 24 * 3600_000;
    const seen = new Map<string, { code: string; local: Date; utc: Date; type: number | null; state: number | null; text: string }>();
    for (const l of logs) {
      const code = normCode(l?.userId);
      const t = parseLocal(l?.time);
      if (!code || !t || t.local.getUTCFullYear() < 2020 || t.utc.getTime() > maxUtc) {
        invalid++;
        continue;
      }
      const text = String(l.time).trim().replace('T', ' ');
      seen.set(`${code}|${t.local.getTime()}`, { code, local: t.local, utc: t.utc, type: int(l?.type), state: int(l?.state), text });
      if (!lastTime || text > lastTime) lastTime = text;
    }
    const rows = Array.from(seen.values());
    inserted = await withLock(async () => {
      let n = 0;
      for (let i = 0; i < rows.length; i += 300) {
        const chunk = rows.slice(i, i + 300);
        const params: Record<string, any> = { D };
        const values = chunk.map((r, j) => {
          params[`u${j}`] = { type: sql.VarChar(20), value: r.code };
          params[`l${j}`] = { type: sql.DateTime2(0), value: r.local };
          params[`p${j}`] = { type: sql.DateTime2(0), value: r.utc };
          params[`s${j}`] = { type: sql.Int, value: r.state };
          params[`o${j}`] = { type: sql.Int, value: r.type };
          return `(@u${j}, @l${j}, @p${j}, @s${j}, @o${j})`;
        });
        const res = await executeQuery<any>(
          `INSERT INTO HrDeviceLogs (DeviceId, DeviceUserId, LocalTime, PunchAt, VerifyType, InOut)
           OUTPUT inserted.Id
           SELECT @D, v.u, v.l, v.p, v.vt, v.io FROM (VALUES ${values.join(',')}) v(u, l, p, vt, io)
           WHERE NOT EXISTS (SELECT 1 FROM HrDeviceLogs x WHERE x.DeviceId = @D AND x.DeviceUserId = v.u AND x.LocalTime = v.l)`,
          params
        );
        n += res.length;
      }
      return n;
    });
    await executeNonQuery('UPDATE HrDevices SET LastSyncAt = SYSUTCDATETIME() WHERE Id = @D', { D });
  }

  const processed = hasLogs ? await processPendingLogs({ maxMs: 20_000 }) : null;
  const dev = await authDeviceById(deviceId);
  return { received, inserted, invalid, lastTime, processed, importFrom: dev?.importFrom ?? null, deviceName: dev?.name ?? null };
}

async function authDeviceById(id: number) {
  const rows = await executeQuery<any>('SELECT Name, ImportFrom FROM HrDevices WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return rows[0] ? { name: rows[0].Name as string, importFrom: d10(rows[0].ImportFrom)! } : null;
}

// ───────────────────────── Xử lý lượt thô → HrPunches ─────────────────────────

interface MappedEmp {
  userId: number;
  name: string;
  enabled: boolean;
  endDate: string | null;
  shiftIds: number[];
}

async function employeesByCode(): Promise<Map<string, MappedEmp>> {
  const rows = await executeQuery<any>(
    `SELECT e.UserId, e.AttendanceCode, CASE WHEN u.HrExcluded = 1 THEN 0 ELSE e.Enabled END AS Enabled, e.EndDate, e.ShiftIds,
       ISNULL(NULLIF(u.FullName, ''), u.Username) AS Name
     FROM HrEmployees e JOIN Users u ON u.Id = e.UserId WHERE e.AttendanceCode IS NOT NULL AND e.AttendanceCode <> ''`
  );
  const map = new Map<string, MappedEmp>();
  for (const r of rows) {
    map.set(normCode(r.AttendanceCode), {
      userId: Number(r.UserId),
      name: String(r.Name || '').trim(),
      enabled: !!r.Enabled,
      endDate: d10(r.EndDate),
      shiftIds: parseIdList(r.ShiftIds) || [],
    });
  }
  return map;
}

const BATCH = 500;

/**
 * Xử lý các lượt chờ của máy đang dùng: pending, trước ngày nhận (khi đã lùi ngày), và chưa gắn NV nhưng mã NAY đã có người.
 * Lượt chưa gắn mà mã vẫn chưa có người KHÔNG bị quét lại mỗi lần (không chặn lượt mới).
 * `maxMs`: dừng sau khoảng này (gọi trong request của app) — phần còn lại chạy nền. Trả số lượt theo kết quả.
 */
export function processPendingLogs(opts: { maxMs?: number } = {}): Promise<Record<string, number>> {
  return withLock(async () => {
    await ensureDeviceSchema();
    const started = Date.now();
    const result: Record<string, number> = {};
    const bump = (k: string) => (result[k] = (result[k] || 0) + 1);

    // Lượt trước ngày bắt đầu nhận của máy → gác lại ('before'), lùi ngày thì được xử lý
    await executeNonQuery(
      `UPDATE l SET Status = 'before', Message = NULL FROM HrDeviceLogs l JOIN HrDevices d ON d.Id = l.DeviceId
       WHERE l.Status IN ('pending', 'unmapped') AND CAST(l.LocalTime AS DATE) < d.ImportFrom`
    );
    const [emps, locs] = await Promise.all([employeesByCode(), locationNames()]);

    const setStatus = (id: number, status: string, msg: string | null, userId: number | null = null, punchId: number | null = null) =>
      executeNonQuery(
        `UPDATE HrDeviceLogs SET Status=@S, Message=@M, UserId=@U, PunchId=@P, ProcessedAt=SYSUTCDATETIME() WHERE Id=@Id`,
        {
          Id: { type: sql.BigInt, value: id },
          S: { type: sql.VarChar(12), value: status },
          M: { type: sql.NVarChar(300), value: msg ? msg.slice(0, 300) : null },
          U: { type: sql.Int, value: userId },
          P: { type: sql.BigInt, value: punchId },
        }
      );

    const seen = new Set<number>();
    for (;;) {
      const batch = await executeQuery<any>(
        `SELECT TOP ${BATCH} l.Id, l.DeviceId, l.DeviceUserId, l.PunchAt, l.LocalTime, d.Name AS DeviceName, d.LocationId
         FROM HrDeviceLogs l JOIN HrDevices d ON d.Id = l.DeviceId
         WHERE d.IsActive = 1 AND CAST(l.LocalTime AS DATE) >= d.ImportFrom
           AND (l.Status IN ('pending', 'before')
             OR (l.Status = 'unmapped' AND EXISTS (SELECT 1 FROM HrEmployees e WHERE e.AttendanceCode = l.DeviceUserId)))
         ORDER BY l.PunchAt, l.Id`
      );
      // Mỗi lượt chỉ xử lý 1 lần trong 1 lần chạy (phòng mã so khớp khác nhau giữa SQL và JS gây lặp mãi)
      const rows = batch.filter((r) => !seen.has(Number(r.Id)));
      if (!rows.length) break;
      for (const r of rows) {
        const id = Number(r.Id);
        seen.add(id);
        const code = String(r.DeviceUserId);
        const emp = emps.get(code);
        if (!emp) {
          await setStatus(id, 'unmapped', 'Mã chấm công chưa gắn với nhân viên');
          bump('unmapped');
          continue;
        }
        const localDate = wall(r.LocalTime)!.slice(0, 10);
        if (!emp.enabled) {
          await setStatus(id, 'skipped', `${emp.name} chưa được bật chấm công`, emp.userId);
          bump('skipped');
          continue;
        }
        if (emp.endDate && localDate > emp.endDate) {
          await setStatus(id, 'skipped', `${emp.name} đã nghỉ việc từ sau ${emp.endDate.split('-').reverse().join('/')}`, emp.userId);
          bump('skipped');
          continue;
        }
        try {
          const locId = r.LocationId === null ? null : Number(r.LocationId);
          const res = await insertDevicePunch({
            userId: emp.userId,
            userName: emp.name,
            shiftIds: emp.shiftIds,
            at: new Date(r.PunchAt),
            deviceKey: `zk:${r.DeviceId}`,
            deviceName: r.DeviceName,
            locationId: locId,
            locationName: locId ? locs.get(locId) || null : null,
          });
          if (res.status === 'duplicate') {
            await setStatus(id, 'duplicate', 'Trùng lượt chấm gần đó (bấm nhiều lần)', emp.userId, res.punchId);
            bump('duplicate');
          } else {
            await setStatus(id, 'imported', res.kind === 'out' ? 'Ra' : 'Vào', emp.userId, res.punchId);
            bump('imported');
          }
        } catch (e: any) {
          const locked = e?.status === 409;
          await setStatus(id, locked ? 'skipped' : 'error', e?.message || 'Lỗi xử lý', emp.userId);
          bump(locked ? 'skipped' : 'error');
        }
      }
      if (batch.length < BATCH) break;
      if (opts.maxMs && Date.now() - started > opts.maxMs) {
        result.more = 1;
        break;
      }
    }
    return result;
  }).then((r) => {
    // Còn việc → chạy tiếp nền (không giới hạn thời gian)
    if (r.more) void processPendingLogs().catch((e) => console.error('[hr/devices] process', e));
    return r;
  });
}

/** Đưa các lượt bị bỏ qua / lỗi về chờ xử lý lại (vd sau khi bật chấm công / mở khoá bảng công). */
export async function retryLogs(deviceId: number | null): Promise<Record<string, number>> {
  await ensureDeviceSchema();
  await executeNonQuery(
    `UPDATE HrDeviceLogs SET Status='pending', Message=NULL WHERE Status IN ('skipped', 'error') ${deviceId ? 'AND DeviceId=@D' : ''}`,
    { D: { type: sql.Int, value: deviceId || 0 } }
  );
  return processPendingLogs();
}

// ───────────────────────── Ghép mã chấm công ↔ nhân viên ─────────────────────────

export interface DeviceUserRow {
  DeviceUserId: string;
  DeviceName: string | null;
  CardNo: string | null;
  Role: number | null;
  OnDevice: boolean;
  UserId: number | null;
  EmployeeName: string | null;
  EmployeeEnabled: boolean;
  Unmapped: number;
  Imported: number;
  LastPunch: string | null;
  /** Thứ tự trên máy vân tay (1 = đầu danh sách); null = mã không còn trên máy. */
  SortNo: number | null;
}

export async function listDeviceUsers(deviceId: number) {
  await ensureDeviceSchema();
  const D = { type: sql.Int, value: deviceId };
  const [users, stats, emps, staff] = await Promise.all([
    executeQuery<any>('SELECT DeviceUserId, Name, CardNo, Role, SortNo FROM HrDeviceUsers WHERE DeviceId = @D', { D }),
    executeQuery<any>(
      `SELECT DeviceUserId, SUM(CASE WHEN Status = 'unmapped' THEN 1 ELSE 0 END) AS Unmapped,
         SUM(CASE WHEN Status = 'imported' THEN 1 ELSE 0 END) AS Imported, MAX(LocalTime) AS LastPunch
       FROM HrDeviceLogs WHERE DeviceId = @D GROUP BY DeviceUserId`,
      { D }
    ),
    employeesByCode(),
    executeQuery<any>(
      `SELECT e.UserId, e.Enabled, e.AttendanceCode, e.EmployeeCode, ISNULL(NULLIF(u.FullName, ''), u.Username) AS Name
       FROM HrEmployees e JOIN Users u ON u.Id = e.UserId WHERE u.HrExcluded = 0 ORDER BY Name`
    ),
  ]);
  const map = new Map<string, DeviceUserRow>();
  const blank = (code: string): DeviceUserRow => {
    const emp = emps.get(code);
    return {
      DeviceUserId: code,
      DeviceName: null,
      CardNo: null,
      Role: null,
      OnDevice: false,
      UserId: emp?.userId ?? null,
      EmployeeName: emp?.name ?? null,
      EmployeeEnabled: !!emp?.enabled,
      Unmapped: 0,
      Imported: 0,
      LastPunch: null,
      SortNo: null,
    };
  };
  for (const u of users) {
    const row = blank(String(u.DeviceUserId));
    Object.assign(row, {
      DeviceName: u.Name || null,
      CardNo: u.CardNo || null,
      Role: u.Role === null ? null : Number(u.Role),
      OnDevice: true,
      SortNo: u.SortNo === null || u.SortNo === undefined ? null : Number(u.SortNo),
    });
    map.set(row.DeviceUserId, row);
  }
  for (const s of stats) {
    const code = String(s.DeviceUserId);
    const row = map.get(code) || blank(code);
    Object.assign(row, { Unmapped: Number(s.Unmapped) || 0, Imported: Number(s.Imported) || 0, LastPunch: wall(s.LastPunch) });
    map.set(code, row);
  }
  // Mã trên máy: đúng thứ tự trên máy (như app máy tính); mã đã xoá khỏi máy xuống cuối, xếp theo mã
  const rows = Array.from(map.values()).sort((a, b) => {
    const sa = a.SortNo ?? (a.OnDevice ? 1e6 : 2e6);
    const sb = b.SortNo ?? (b.OnDevice ? 1e6 : 2e6);
    if (sa !== sb) return sa - sb;
    const na = Number(a.DeviceUserId);
    const nb = Number(b.DeviceUserId);
    return Number.isFinite(na) && Number.isFinite(nb) ? na - nb : a.DeviceUserId.localeCompare(b.DeviceUserId);
  });
  const employees = staff.map((r) => ({
    UserId: Number(r.UserId),
    Name: String(r.Name || '').trim(),
    Enabled: !!r.Enabled,
    EmployeeCode: r.EmployeeCode || '',
    AttendanceCode: r.AttendanceCode ? normCode(r.AttendanceCode) : null,
  }));
  return { users: rows, employees };
}

/** Gắn mã chấm công cho nhân viên (code rỗng = bỏ gắn). Mã đang gắn người khác → chuyển sang người này. */
export async function setAttendanceCode(userId: number, code: string | null, actor: string) {
  await ensureDeviceSchema();
  const c = code ? normCode(code) : '';
  const U = { type: sql.Int, value: userId };
  const exists = await executeQuery<any>('SELECT AttendanceCode FROM HrEmployees WHERE UserId = @U', { U });
  if (!exists.length) throw httpError('Nhân viên chưa được thiết lập chấm công — mở Hồ sơ nhân viên để bật trước');
  if (c) {
    await executeNonQuery(
      `UPDATE HrEmployees SET AttendanceCode = NULL WHERE UserId <> @U AND AttendanceCode IS NOT NULL AND AttendanceCode = @C`,
      { U, C: { type: sql.NVarChar(20), value: c } }
    );
    // Mã dạng số có thể lưu kèm số 0 đầu ở dữ liệu cũ → so theo mã đã chuẩn hoá
    for (const r of await executeQuery<any>('SELECT UserId, AttendanceCode FROM HrEmployees WHERE UserId <> @U AND AttendanceCode IS NOT NULL', { U })) {
      if (normCode(r.AttendanceCode) === c) {
        await executeNonQuery('UPDATE HrEmployees SET AttendanceCode = NULL WHERE UserId = @X', { X: { type: sql.Int, value: Number(r.UserId) } });
      }
    }
  }
  await executeNonQuery('UPDATE HrEmployees SET AttendanceCode = @C, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() WHERE UserId = @U', {
    U,
    C: { type: sql.NVarChar(20), value: c || null },
    By: { type: sql.NVarChar(100), value: actor },
  });
  await logAudit(actor, actor, 'update', 'HrEmployee', String(userId), c ? `Gắn mã chấm công máy vân tay ${c}` : 'Bỏ mã chấm công máy vân tay');
  return processPendingLogs();
}

// ───────────────────────── Nhật ký lượt thô ─────────────────────────

export async function listDeviceLogs(opts: { deviceId: number; status?: string | null; code?: string | null; limit?: number }) {
  await ensureDeviceSchema();
  const limit = Math.min(Math.max(Number(opts.limit) || 200, 1), 1000);
  const rows = await executeQuery<any>(
    `SELECT TOP ${limit} l.Id, l.DeviceUserId, l.LocalTime, l.VerifyType, l.Status, l.UserId, l.PunchId, l.Message, l.ReceivedAt,
       ISNULL(NULLIF(u.FullName, ''), u.Username) AS EmployeeName
     FROM HrDeviceLogs l LEFT JOIN Users u ON u.Id = l.UserId
     WHERE l.DeviceId = @D ${opts.status ? 'AND l.Status = @S' : ''} ${opts.code ? 'AND l.DeviceUserId = @C' : ''}
     ORDER BY l.LocalTime DESC, l.Id DESC`,
    {
      D: { type: sql.Int, value: opts.deviceId },
      S: { type: sql.VarChar(12), value: opts.status || '' },
      C: { type: sql.VarChar(20), value: opts.code ? normCode(opts.code) : '' },
    }
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    DeviceUserId: String(r.DeviceUserId),
    LocalTime: wall(r.LocalTime),
    VerifyType: r.VerifyType === null ? null : Number(r.VerifyType),
    Status: r.Status as string,
    UserId: r.UserId === null ? null : Number(r.UserId),
    EmployeeName: r.EmployeeName || null,
    PunchId: r.PunchId === null ? null : Number(r.PunchId),
    Message: r.Message || null,
    ReceivedAt: iso(r.ReceivedAt),
  }));
}
