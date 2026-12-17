/**
 * Kiểm tra nhân viên CÒN Ở CỬA HÀNG lúc hết ca (điều kiện để tự chấm ra — autoPunchOut.ts).
 *
 * Server không tự đọc được Wi-Fi của điện thoại → gửi THÔNG BÁO NGẦM (FCM data `type: presence`) tới máy của người đó;
 * app thức dậy (kể cả đang ở nền), đọc Wi-Fi + GPS rồi gửi `POST /api/hr/attendance/presence` (route CÔNG KHAI vì app
 * ở nền không có phiên đăng nhập — xác thực bằng `token` ký HMAC trong thông báo, gắn người + lượt vào + hạn dùng).
 *
 * Kết quả (bảng HrPresenceChecks, tự tạo):
 *  - ok      = bắt Wi-Fi của địa điểm (hoặc GPS trong bán kính nếu quy định cho phép)
 *  - away    = đọc được Wi-Fi / GPS nhưng KHÔNG ở cửa hàng (hoặc vị trí giả lập) → bằng chứng đã rời đi
 *  - unknown = máy không đọc được (thiếu quyền vị trí "luôn cho phép", tắt định vị...) → không tính là có mặt
 * Chỉ nhận kết quả gửi từ ĐÚNG điện thoại đã được quản lý xác minh.
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { sendFcmData } from '@/lib/chat/fcm';
import { getEmployee, listLocations } from './config';
import { matchPresence } from './punch';
import { getRules } from './settings';
import { isApprovedDevice } from './mobileDevices';

export type PresenceStatus = 'ok' | 'away' | 'unknown';

export interface PresenceCheck {
  Id: number;
  UserId: number;
  PunchId: number;
  CheckedAt: string;
  Status: PresenceStatus;
  Method: string | null;
  LocationName: string | null;
  WifiSsid: string | null;
  DistanceM: number | null;
  Reason: string | null;
}

let ready: Promise<void> | null = null;
export function ensurePresenceSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('HrPresenceChecks') IS NULL
      BEGIN
        CREATE TABLE HrPresenceChecks (
          Id           BIGINT IDENTITY(1,1) PRIMARY KEY,
          UserId       INT NOT NULL,
          PunchId      BIGINT NOT NULL,
          DeviceId     VARCHAR(64) NULL,
          CheckedAt    DATETIME2 NOT NULL CONSTRAINT DF_HrPresenceChecks_At DEFAULT SYSUTCDATETIME(),
          Status       VARCHAR(10) NOT NULL,
          Method       VARCHAR(10) NULL,
          LocationId   INT NULL,
          LocationName NVARCHAR(100) NULL,
          WifiSsid     NVARCHAR(100) NULL,
          WifiBssid    VARCHAR(30) NULL,
          Lat          FLOAT NULL,
          Lng          FLOAT NULL,
          AccuracyM    FLOAT NULL,
          DistanceM    INT NULL,
          Reason       NVARCHAR(300) NULL
        );
        CREATE INDEX IX_HrPresenceChecks_Punch ON HrPresenceChecks (PunchId, CheckedAt);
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

function key(): Buffer {
  const s = process.env.AUTH_JWT_SECRET || '';
  if (s.length < 32) throw httpError('Chưa cấu hình AUTH_JWT_SECRET', 503);
  return crypto.createHmac('sha256', s).update('hr-presence-v1').digest();
}
const sign = (payload: string) => crypto.createHmac('sha256', key()).update(payload).digest('base64url').slice(0, 22);

/** Token gắn (người, lượt vào) — hết hạn `expiresAt`. */
export function presenceToken(userId: number, punchId: number, expiresAt: Date): string {
  const p = `${userId}.${punchId}.${Math.floor(expiresAt.getTime() / 1000)}`;
  return `${p}.${sign(p)}`;
}

function verifyToken(token: string): { userId: number; punchId: number } {
  const m = /^(\d+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]{22})$/.exec(String(token || '').trim());
  if (!m) throw httpError('Mã kiểm tra không hợp lệ', 401);
  const p = `${m[1]}.${m[2]}.${m[3]}`;
  const expect = Buffer.from(sign(p));
  if (!crypto.timingSafeEqual(expect, Buffer.from(m[4]))) throw httpError('Mã kiểm tra không hợp lệ', 401);
  if (Number(m[3]) * 1000 < Date.now()) throw httpError('Mã kiểm tra đã hết hạn', 410);
  return { userId: Number(m[1]), punchId: Number(m[2]) };
}

/** Gửi thông báo ngầm "kiểm tra Wi-Fi" tới các máy của người này. Trả số máy đã gửi. Không ném lỗi. */
export async function requestPresence(userId: number, punchId: number, expiresAt: Date): Promise<number> {
  try {
    const devices = await executeQuery<any>(`SELECT Id, Token FROM HrPushDevices WHERE UserId = @U`, { U: { type: sql.Int, value: userId } });
    if (!devices.length) return 0;
    const base = (process.env.PUBLIC_BASE_URL || 'https://kho.chumchumbakery.com').trim().replace(/\/+$/, '');
    const data = { type: 'presence', token: presenceToken(userId, punchId, expiresAt), url: base };
    let sent = 0;
    for (const d of devices) {
      const r = await sendFcmData(d.Token, data);
      if (r === 'ok') sent++;
      else if (r === 'gone')
        await executeNonQuery('DELETE FROM HrPushDevices WHERE Id = @Id', { Id: { type: sql.Int, value: d.Id } }).catch(() => {});
    }
    return sent;
  } catch (e) {
    console.error('[hr-presence] gửi lỗi', (e as Error).message);
    return 0;
  }
}

export interface PresenceInput {
  token: string;
  deviceId?: string | null;
  wifiSsid?: string | null;
  wifiBssid?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  mocked?: boolean;
  /** Lý do máy không đọc được (vd 'no_permission', 'location_off'). */
  error?: string | null;
}

/** App gửi kết quả kiểm tra về. */
export async function submitPresence(input: PresenceInput): Promise<{ status: PresenceStatus }> {
  const { userId, punchId } = verifyToken(input.token);
  if (!(await isApprovedDevice(userId, input.deviceId))) throw httpError('Điện thoại chưa được xác minh', 403);
  await ensurePresenceSchema();
  const [emp, rules, allLocs] = await Promise.all([getEmployee(userId), getRules(), listLocations()]);
  if (!emp) throw httpError('Không tìm thấy nhân viên', 404);
  const allowed = emp.LocationIds === null ? allLocs : allLocs.filter((l) => emp.LocationIds!.includes(l.Id));

  const hasWifi = !!String(input.wifiBssid || input.wifiSsid || '').trim();
  const hasGps = input.lat !== null && input.lat !== undefined && Number.isFinite(Number(input.lat));
  let status: PresenceStatus;
  let reason: string | null = null;
  let match: ReturnType<typeof matchPresence> = null;
  if (input.mocked) {
    status = 'away';
    reason = 'Vị trí giả lập';
  } else {
    match = matchPresence(allowed, input, { gps: rules.autoOutPresence === 'wifi_gps' });
    if (match) status = 'ok';
    else if (hasWifi || (hasGps && rules.autoOutPresence === 'wifi_gps')) {
      status = 'away';
      reason = hasWifi ? `Đang bắt Wi-Fi khác: ${String(input.wifiSsid || input.wifiBssid).slice(0, 80)}` : 'Ngoài bán kính GPS';
    } else if (hasGps) {
      // Chỉ nhận Wi-Fi: không bắt Wi-Fi nào. Có GPS ngoài mọi bán kính → coi là đã rời đi; trong bán kính → chưa rõ
      const near = matchPresence(allowed, input, { gps: true });
      status = near ? 'unknown' : 'away';
      reason = near ? 'Không bắt Wi-Fi cửa hàng (GPS vẫn ở gần)' : 'Không bắt Wi-Fi cửa hàng, GPS ngoài cửa hàng';
    } else {
      status = 'unknown';
      reason = String(input.error || 'Máy không đọc được Wi-Fi / vị trí').slice(0, 300);
    }
  }
  const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  await executeNonQuery(
    `INSERT INTO HrPresenceChecks (UserId, PunchId, DeviceId, Status, Method, LocationId, LocationName, WifiSsid, WifiBssid, Lat, Lng, AccuracyM, DistanceM, Reason)
     VALUES (@U, @P, @Dev, @S, @M, @LocId, @LocName, @Ssid, @Bssid, @Lat, @Lng, @Acc, @Dist, @R)`,
    {
      U: { type: sql.Int, value: userId },
      P: { type: sql.BigInt, value: punchId },
      Dev: { type: sql.VarChar(64), value: String(input.deviceId || '').slice(0, 64) || null },
      S: { type: sql.VarChar(10), value: status },
      M: { type: sql.VarChar(10), value: match?.method ?? null },
      LocId: { type: sql.Int, value: match?.location.Id ?? null },
      LocName: { type: sql.NVarChar(100), value: match?.location.Name ?? null },
      Ssid: {
        type: sql.NVarChar(100),
        value:
          String(input.wifiSsid || '')
            .replace(/"/g, '')
            .slice(0, 100) || null,
      },
      Bssid: { type: sql.VarChar(30), value: String(input.wifiBssid || '').slice(0, 30) || null },
      Lat: { type: sql.Float, value: num(input.lat) },
      Lng: { type: sql.Float, value: num(input.lng) },
      Acc: { type: sql.Float, value: num(input.accuracy) },
      Dist: { type: sql.Int, value: match?.distance ?? null },
      R: { type: sql.NVarChar(300), value: reason },
    },
  );
  return { status };
}

/** Các lần kiểm tra của 1 lượt vào trong khoảng [from, to], cũ → mới. */
export async function presenceChecks(punchId: number, from: Date, to: Date): Promise<PresenceCheck[]> {
  await ensurePresenceSchema();
  const rows = await executeQuery<any>(`SELECT * FROM HrPresenceChecks WHERE PunchId = @P AND CheckedAt BETWEEN @F AND @T ORDER BY CheckedAt, Id`, {
    P: { type: sql.BigInt, value: punchId },
    F: { type: sql.DateTime2, value: from },
    T: { type: sql.DateTime2, value: to },
  });
  return rows.map((r) => ({
    Id: Number(r.Id),
    UserId: Number(r.UserId),
    PunchId: Number(r.PunchId),
    CheckedAt: new Date(r.CheckedAt).toISOString(),
    Status: r.Status,
    Method: r.Method || null,
    LocationName: r.LocationName || null,
    WifiSsid: r.WifiSsid || null,
    DistanceM: r.DistanceM === null ? null : Number(r.DistanceM),
    Reason: r.Reason || null,
  }));
}
