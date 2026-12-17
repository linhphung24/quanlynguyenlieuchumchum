/**
 * Chấm công trên app: kiểm tra vị trí (GPS / Wi-Fi / mã QR tại quầy) + ảnh selfie, gắn ca, tính đi muộn / về sớm.
 * Lượt chấm lưu ở HrPunches (không sửa, chỉ huỷ có lý do). Ngày công (WorkDate) = ngày VN của giờ vào ca,
 * nên ca qua nửa đêm vẫn tính về ngày bắt đầu ca.
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { saveUpload, imageSize, MAX_FILE_BYTES } from '@/lib/chat/files';
import { ensureHrSchema } from './schema';
import { getEmployee, getLocationSecret, HrLocation, HrShift, listLocations, listShifts, PunchMethod } from './config';
import { addDays, atVn, distanceM, vnDateStr, vnTimeStr, weekdayOf } from './time';
import { scheduledShifts } from './schedules';
import { assertNotLocked, getRules } from './settings';
import { getMyDevice, requestDevice, touchDevice } from './mobileDevices';

const httpError = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { status, ...extra });

/** Lượt chấm trước còn "mở" (chưa chấm ra) nếu trong vòng này. Quá → coi như quên chấm ra. */
const OPEN_WINDOW_HOURS = 20;
/**
 * Lượt RA tự động (hệ thống chấm hộ khi hết ca) bị THAY bằng lượt chấm thật nếu người đó chấm trong vòng này
 * sau giờ ra tự động (vd ở lại làm thêm rồi mới chấm về). Quá → lượt chấm mới là VÀO ca sau.
 */
export const AUTO_OUT_REPLACE_HOURS = 4;
/** Chống bấm 2 lần. */
const MIN_GAP_SECONDS = 60;
/** Sai số GPS được cộng thêm vào bán kính tối đa (mét). */
const GPS_TOLERANCE_CAP_M = 50;

// ───────────────────────── Mã QR tại quầy ─────────────────────────

/** Mã QR đổi mỗi 20 giây, nhận mã của 80 giây gần nhất (chụp ảnh gửi người khác cũng hết hạn nhanh). */
const QR_STEP_MS = 20_000;
const QR_ACCEPT_STEPS = 4;

const qrSig = (secret: string, locationId: number, step: number) =>
  crypto.createHmac('sha256', secret).update(`hrqr.${locationId}.${step}`).digest('base64url').slice(0, 16);

export async function currentQrToken(locationId: number): Promise<{ token: string; expiresInMs: number } | null> {
  const s = await getLocationSecret(locationId);
  if (!s || !s.location.IsActive) return null;
  const now = Date.now();
  const step = Math.floor(now / QR_STEP_MS);
  return { token: `CCHR1.${locationId}.${step}.${qrSig(s.secret, locationId, step)}`, expiresInMs: (step + 1) * QR_STEP_MS - now };
}

async function verifyQr(token: string): Promise<number | null> {
  const m = /^CCHR1\.(\d+)\.(\d+)\.([A-Za-z0-9_-]{16})$/.exec(String(token || '').trim());
  if (!m) return null;
  const [locationId, step] = [Number(m[1]), Number(m[2])];
  const cur = Math.floor(Date.now() / QR_STEP_MS);
  if (step > cur || cur - step >= QR_ACCEPT_STEPS) return null;
  const s = await getLocationSecret(locationId);
  if (!s || !s.location.IsActive) return null;
  const expect = qrSig(s.secret, locationId, step);
  return crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(m[3])) ? locationId : null;
}

// ───────────────────────── Kiểu dữ liệu ─────────────────────────

export interface Punch {
  Id: number;
  UserId: number;
  UserName: string;
  PunchAt: string;
  WorkDate: string;
  Kind: 'in' | 'out';
  ShiftId: number | null;
  ShiftName: string | null;
  LocationId: number | null;
  LocationName: string | null;
  Method: PunchMethod | 'manual' | 'device' | 'auto';
  DistanceM: number | null;
  AccuracyM: number | null;
  WifiSsid: string | null;
  SelfieUrl: string | null;
  DeviceName: string | null;
  LateMinutes: number;
  EarlyMinutes: number;
  OffShift: boolean;
  Source: string;
  Note: string | null;
  IsVoid: boolean;
  VoidBy: string | null;
  VoidReason: string | null;
  CreatedBy: string;
}

function mapPunch(r: any): Punch {
  return {
    Id: Number(r.Id),
    UserId: Number(r.UserId),
    UserName: r.UserName || '',
    PunchAt: new Date(r.PunchAt).toISOString(),
    WorkDate: new Date(r.WorkDate).toISOString().slice(0, 10),
    Kind: r.Kind === 'out' ? 'out' : 'in',
    ShiftId: r.ShiftId === null ? null : Number(r.ShiftId),
    ShiftName: r.ShiftName || null,
    LocationId: r.LocationId === null ? null : Number(r.LocationId),
    LocationName: r.LocationName || null,
    Method: r.Method,
    DistanceM: r.DistanceM === null ? null : Number(r.DistanceM),
    AccuracyM: r.AccuracyM === null ? null : Number(r.AccuracyM),
    WifiSsid: r.WifiSsid || null,
    SelfieUrl: r.SelfieUrl || null,
    DeviceName: r.DeviceName || null,
    LateMinutes: Number(r.LateMinutes) || 0,
    EarlyMinutes: Number(r.EarlyMinutes) || 0,
    OffShift: !!r.OffShift,
    Source: r.Source || 'app',
    Note: r.Note || null,
    IsVoid: !!r.IsVoid,
    VoidBy: r.VoidBy || null,
    VoidReason: r.VoidReason || null,
    CreatedBy: r.CreatedBy || '',
  };
}

export interface PunchInput {
  userId: number;
  userName: string;
  kind?: 'in' | 'out' | 'auto';
  shiftId?: number | null;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  mocked?: boolean;
  wifiSsid?: string | null;
  wifiBssid?: string | null;
  qr?: string | null;
  selfie?: { data: Buffer; name: string; mime?: string } | null;
  deviceId?: string | null;
  deviceName?: string | null;
  note?: string | null;
}

/** Lượt chấm gần nhất còn hiệu lực trong OPEN_WINDOW_HOURS giờ. */
async function lastPunch(userId: number): Promise<Punch | null> {
  const rows = await executeQuery<any>(
    `SELECT TOP 1 * FROM HrPunches WHERE UserId = @U AND IsVoid = 0 AND PunchAt > DATEADD(HOUR, -${OPEN_WINDOW_HOURS}, SYSUTCDATETIME())
     ORDER BY PunchAt DESC, Id DESC`,
    { U: { type: sql.Int, value: userId } }
  );
  return rows[0] ? mapPunch(rows[0]) : null;
}

// ───────────────────────── Vị trí ─────────────────────────

const BOGUS_BSSID = new Set(['', '02:00:00:00:00:00', '00:00:00:00:00:00']);
const cleanSsid = (v: unknown) => String(v ?? '').trim().replace(/^"|"$/g, '').slice(0, 100);
const cleanBssid = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/-/g, ':').slice(0, 30);

interface LocationMatch {
  location: HrLocation;
  method: PunchMethod;
  distance: number | null;
}

/**
 * Điện thoại có đang ở địa điểm không (kiểm tra còn ở cửa hàng lúc hết ca, xem autoPunchOut.ts) — cùng cách so
 * Wi-Fi / GPS như lúc chấm công. Chỉ xét địa điểm có bật cách tương ứng. `gps: false` = chỉ nhận Wi-Fi.
 * Trả null = không khớp địa điểm nào.
 */
export function matchPresence(
  allowed: HrLocation[],
  input: { wifiSsid?: string | null; wifiBssid?: string | null; lat?: number | null; lng?: number | null; accuracy?: number | null },
  opts: { gps: boolean }
): { location: HrLocation; method: 'wifi' | 'gps'; distance: number | null } | null {
  const bssid = cleanBssid(input.wifiBssid);
  const ssid = cleanSsid(input.wifiSsid);
  for (const loc of allowed) {
    if (!loc.Methods.includes('wifi')) continue;
    const ok = loc.Wifi.some((w) =>
      w.bssid ? !BOGUS_BSSID.has(bssid) && w.bssid === bssid : !!w.ssid && !!ssid && w.ssid.toLowerCase() === ssid.toLowerCase()
    );
    if (ok) return { location: loc, method: 'wifi', distance: null };
  }
  if (!opts.gps) return null;
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (input.lat === null || input.lat === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const tolerance = Math.min(Math.max(Number(input.accuracy) || 0, 0), GPS_TOLERANCE_CAP_M);
  for (const loc of allowed) {
    if (!loc.Methods.includes('gps') || loc.Lat === null || loc.Lng === null) continue;
    const d = distanceM(lat, lng, loc.Lat, loc.Lng);
    if (d <= loc.RadiusM + tolerance) return { location: loc, method: 'gps', distance: Math.round(d) };
  }
  return null;
}

async function matchLocation(input: PunchInput, allowed: HrLocation[]): Promise<LocationMatch> {
  if (!allowed.length) throw httpError('Chưa có địa điểm chấm công nào được gán cho bạn — liên hệ quản lý');

  // 1. Mã QR tại quầy
  if (input.qr) {
    const locId = await verifyQr(input.qr);
    if (!locId) throw httpError('Mã QR không hợp lệ hoặc đã hết hạn — quét lại mã đang hiện trên màn hình');
    const loc = allowed.find((l) => l.Id === locId && l.Methods.includes('qr'));
    if (!loc) throw httpError('Bạn không được chấm công bằng mã QR ở địa điểm này');
    return { location: loc, method: 'qr', distance: null };
  }

  if (input.mocked) throw httpError('Máy đang dùng vị trí giả lập — tắt ứng dụng đổi vị trí rồi chấm lại', 400, { code: 'mock_location' });

  // 2. Wi-Fi của tiệm (so địa chỉ bộ phát trước, không có thì so tên)
  const bssid = cleanBssid(input.wifiBssid);
  const ssid = cleanSsid(input.wifiSsid);
  for (const loc of allowed) {
    if (!loc.Methods.includes('wifi')) continue;
    const ok = loc.Wifi.some((w) =>
      w.bssid ? !BOGUS_BSSID.has(bssid) && w.bssid === bssid : !!w.ssid && !!ssid && w.ssid.toLowerCase() === ssid.toLowerCase()
    );
    if (ok) return { location: loc, method: 'wifi', distance: null };
  }

  // 3. GPS trong bán kính
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const hasGps = input.lat !== null && input.lat !== undefined && Number.isFinite(lat) && Number.isFinite(lng);
  let nearest: { loc: HrLocation; d: number } | null = null;
  if (hasGps) {
    const tolerance = Math.min(Math.max(Number(input.accuracy) || 0, 0), GPS_TOLERANCE_CAP_M);
    for (const loc of allowed) {
      if (!loc.Methods.includes('gps') || loc.Lat === null || loc.Lng === null) continue;
      const d = distanceM(lat, lng, loc.Lat, loc.Lng);
      if (!nearest || d < nearest.d) nearest = { loc, d };
      if (d <= loc.RadiusM + tolerance) return { location: loc, method: 'gps', distance: Math.round(d) };
    }
  }

  // 4. Chụp ảnh khuôn mặt (ngoài vùng) — địa điểm cho phép thì nhận lượt chấm kèm ảnh, ghi lại vị trí (nếu có) để quản lý xem
  const photoLocs = allowed.filter((l) => l.Methods.includes('photo'));
  if (photoLocs.length && input.selfie) {
    let best: { loc: HrLocation; d: number | null } = { loc: photoLocs[0], d: null };
    if (hasGps) {
      for (const loc of photoLocs) {
        if (loc.Lat === null || loc.Lng === null) continue;
        const d = distanceM(lat, lng, loc.Lat, loc.Lng);
        if (best.d === null || d < best.d) best = { loc, d };
      }
    }
    return { location: best.loc, method: 'photo', distance: best.d === null ? null : Math.round(best.d) };
  }

  const gpsLocs = allowed.filter((l) => l.Methods.includes('gps'));
  const wifiLocs = allowed.filter((l) => l.Methods.includes('wifi'));
  const hints: string[] = [];
  if (nearest) hints.push(`Bạn đang cách ${nearest.loc.Name} khoảng ${Math.round(nearest.d)} m (cho phép ${nearest.loc.RadiusM} m)`);
  else if (gpsLocs.length) hints.push('Chưa lấy được vị trí GPS — bật định vị và cho app quyền vị trí');
  if (wifiLocs.length) {
    const names = Array.from(new Set(wifiLocs.flatMap((l) => l.Wifi.map((w) => w.ssid).filter(Boolean))));
    hints.push(names.length ? `hoặc kết nối Wi-Fi ${names.join(' / ')}` : 'hoặc kết nối Wi-Fi của tiệm');
  }
  if (allowed.some((l) => l.Methods.includes('qr'))) hints.push('hoặc quét mã QR tại quầy');
  if (photoLocs.length) {
    hints.push('hoặc chấm bằng chụp ảnh khuôn mặt');
    throw httpError(hints.join(', '), 400, { code: 'photo_required' });
  }
  throw httpError(hints.join(', ') || 'Không xác định được vị trí chấm công', 400, { code: 'out_of_range' });
}

// ───────────────────────── Ca ─────────────────────────

export interface ShiftSlot {
  shift: HrShift;
  workDate: string;
  start: Date | null;
  end: Date | null;
  /** Khung nghỉ giữa ca (null = ca không khai báo nghỉ giữa ca). */
  breakStart: Date | null;
  breakEnd: Date | null;
}

/** Khung giờ của ca cố định vào ngày `workDate` (ca qua nửa đêm → giờ ra / giờ nghỉ sang hôm sau). */
export function slotOf(shift: HrShift, workDate: string): ShiftSlot {
  if (shift.Kind !== 'fixed' || !shift.StartTime || !shift.EndTime) {
    return { shift, workDate, start: null, end: null, breakStart: null, breakEnd: null };
  }
  const start = atVn(workDate, shift.StartTime);
  const after = (t: string) => {
    const d = atVn(workDate, t);
    return d <= start ? new Date(d.getTime() + 86_400_000) : d;
  };
  const end = after(shift.EndTime);
  let breakStart: Date | null = null;
  let breakEnd: Date | null = null;
  if (shift.BreakStart && shift.BreakEnd) {
    const bs = after(shift.BreakStart);
    const be = after(shift.BreakEnd);
    if (bs < be && be < end) {
      breakStart = bs;
      breakEnd = be;
    }
  }
  return { shift, workDate, start, end, breakStart, breakEnd };
}

/** Số phút phải làm của khung ca (trừ khung nghỉ giữa ca nếu có, không thì trừ số phút nghỉ). */
export function slotWorkMinutes(slot: ShiftSlot): number {
  if (!slot.start || !slot.end) return 0;
  const span = Math.round((slot.end.getTime() - slot.start.getTime()) / 60_000);
  const brk =
    slot.breakStart && slot.breakEnd
      ? Math.round((slot.breakEnd.getTime() - slot.breakStart.getTime()) / 60_000)
      : slot.shift.BreakMinutes || 0;
  return Math.max(0, span - brk);
}

/** Số phút của khoảng [a, b] nằm trong giờ làm của khung ca (bỏ phần trùng khung nghỉ giữa ca). */
export function overlapWorkMinutes(slot: ShiftSlot, a: Date, b: Date): number {
  if (!slot.start || !slot.end) return 0;
  const ov = (x1: number, x2: number, y1: number, y2: number) => Math.max(0, Math.min(x2, y2) - Math.max(x1, y1));
  let ms = ov(a.getTime(), b.getTime(), slot.start.getTime(), slot.end.getTime());
  if (slot.breakStart && slot.breakEnd) ms -= ov(a.getTime(), b.getTime(), slot.breakStart.getTime(), slot.breakEnd.getTime());
  return Math.max(0, Math.floor(ms / 60_000));
}

/**
 * Ca của 1 người trong ngày: ngày có xếp ca → đúng các ca đã xếp; không thì ca mặc định áp dụng thứ đó.
 * `allShifts` = mọi ca đang dùng (ca xếp lịch có thể ngoài danh sách ca mặc định).
 */
export function shiftsForDate(allShifts: HrShift[], defaultIds: number[], sched: Map<string, number[]>, date: string): HrShift[] {
  const ids = sched.get(date);
  if (ids) return allShifts.filter((s) => ids.includes(s.Id));
  return allShifts.filter((s) => defaultIds.includes(s.Id) && (s.Kind === 'flex' || s.WeekDays.includes(weekdayOf(date))));
}

/** Ca của lượt chấm VÀO: ca cố định có khung [giờ vào − cho phép sớm, giờ ra] chứa thời điểm chấm, gần giờ vào nhất. */
function pickShiftForIn(
  allShifts: HrShift[],
  defaultIds: number[],
  sched: Map<string, number[]>,
  now: Date,
  wanted?: number | null
): ShiftSlot | null {
  const today = vnDateStr(now);
  let best: { slot: ShiftSlot; gap: number } | null = null;
  for (const wd of [today, addDays(today, -1)]) {
    for (const s of shiftsForDate(allShifts, defaultIds, sched, wd)) {
      if (s.Kind !== 'fixed' || (wanted && s.Id !== wanted)) continue;
      const slot = slotOf(s, wd);
      if (!slot.start || !slot.end) continue;
      const open = slot.start.getTime() - s.CheckinBeforeMin * 60_000;
      if (now.getTime() < open || now > slot.end) continue;
      const gap = Math.abs(now.getTime() - slot.start.getTime());
      if (!best || gap < best.gap) best = { slot, gap };
    }
  }
  if (best) return best.slot;
  const flex = shiftsForDate(allShifts, defaultIds, sched, today).find((s) => s.Kind === 'flex' && (!wanted || s.Id === wanted));
  return flex ? { shift: flex, workDate: today, start: null, end: null, breakStart: null, breakEnd: null } : null;
}

const minutesBetween = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / 60_000);

/**
 * Ca dùng để tính VỀ SỚM cho lượt ra lúc `at` (lượt vào thuộc `openSlot`).
 * Làm nối nhiều ca trong ngày (vd ca 5 + ca 6, chỉ chấm vào đầu ca 5 và ra cuối ca 6): lấy ca muộn nhất đã bắt đầu
 * trước giờ ra mà còn thiếu ≤ `tolerance` phút → về sớm so với giờ hết ca đó. Thiếu nhiều hơn = không làm ca đó.
 */
export function shiftForOut(daySlots: ShiftSlot[], openSlot: ShiftSlot, at: Date, tolerance: number): ShiftSlot {
  if (!openSlot.start) return openSlot;
  const chain = daySlots
    .filter((x) => x.start && x.end && x.shift.Id !== openSlot.shift.Id && x.start >= openSlot.start! && x.start < at)
    .sort((a, b) => b.start!.getTime() - a.start!.getTime());
  for (const c of chain) {
    if (minutesBetween(at, c.end!) <= tolerance) return c;
  }
  return openSlot;
}

/** Số phút về sớm của lượt ra lúc `at` so với khung ca `slot` (ra trước / trong giờ nghỉ giữa ca → so với giờ bắt đầu nghỉ). */
export function earlyMinutesFor(slot: ShiftSlot, at: Date): number {
  if (!slot.end) return 0;
  const ref = slot.breakStart && slot.breakEnd && at < slot.breakEnd ? slot.breakStart : slot.end;
  const m = minutesBetween(at, ref);
  return m > slot.shift.EarlyGraceMin ? m : 0;
}

export interface PunchClass {
  workDate: string;
  shift: HrShift | null;
  late: number;
  early: number;
  offShift: boolean;
  notes: string[];
}

/** Dữ liệu nạp sẵn cho classifyPunch khi xử lý hàng loạt (gắn lại ca) — tránh truy vấn lại mỗi lượt. */
export interface ClassifyContext {
  allShifts: HrShift[];
  allShiftsInclInactive: HrShift[];
  rules: Awaited<ReturnType<typeof getRules>>;
  /** Ca đã xếp của người này — Map ngày → [ShiftId] (phủ đủ khoảng đang xử lý). */
  sched: Map<string, number[]>;
}

/**
 * Gắn ca + tính đi muộn / về sớm cho 1 lượt chấm lúc `at` (dùng chung cho app và máy chấm công).
 * Lượt VÀO: vào lại sau nghỉ giữa ca (lượt trước `prev` là RA của ca có khung nghỉ) → cùng ca, muộn so với giờ hết nghỉ;
 *   không thì ca cố định gần giờ vào nhất (xét cả hôm trước cho ca qua đêm), không có thì ca tính giờ.
 * Lượt RA: theo ca của lượt vào đang mở `open`; làm nối ca (ca 5 + 6) → về sớm so với giờ hết ca sau (`shiftForOut`).
 */
export async function classifyPunch(
  userId: number,
  defaultShiftIds: number[],
  kind: 'in' | 'out',
  at: Date,
  open: Punch | null,
  wantedShiftId: number | null = null,
  prev: Punch | null = null,
  ctx: ClassifyContext | null = null
): Promise<PunchClass> {
  const [allShifts, rules] = ctx ? [ctx.allShifts, ctx.rules] : await Promise.all([listShifts(), getRules()]);
  const day0 = vnDateStr(at);
  const sched = ctx ? ctx.sched : await scheduledShifts(userId, [addDays(day0, -1), day0]);
  let workDate = day0;
  let shift: HrShift | null = null;
  let late = 0;
  let early = 0;
  let offShift = false;
  const notes: string[] = [];
  const findShift = async (id: number | null) =>
    id
      ? allShifts.find((s) => s.Id === id) ||
        (ctx ? ctx.allShiftsInclInactive : await listShifts({ includeInactive: true })).find((s) => s.Id === id) ||
        null
      : null;

  if (kind === 'in') {
    // Vào lại sau nghỉ giữa ca: lượt trước là RA (trước giờ hết nghỉ) của ca có khung nghỉ, giờ vào còn trong ca
    let back: ShiftSlot | null = null;
    if (prev?.Kind === 'out' && prev.ShiftId && !wantedShiftId) {
      const ps = await findShift(prev.ShiftId);
      if (ps?.BreakStart && ps.BreakEnd) {
        const slot = slotOf(ps, prev.WorkDate);
        const prevAt = new Date(prev.PunchAt);
        if (slot.breakEnd && slot.end && slot.start && prevAt >= slot.start && prevAt < slot.breakEnd && at < slot.end) back = slot;
      }
    }
    if (back) {
      shift = back.shift;
      workDate = back.workDate;
      const m = minutesBetween(back.breakEnd!, at);
      if (m > shift.LateGraceMin) late = m;
      notes.push('Vào lại sau nghỉ giữa ca');
    } else {
      const slot = pickShiftForIn(allShifts, defaultShiftIds, sched, at, wantedShiftId);
      if (slot) {
        shift = slot.shift;
        workDate = slot.workDate;
        if (slot.start) {
          const m = minutesBetween(slot.start, at);
          if (m > shift.LateGraceMin) late = m;
        }
      } else {
        offShift = true;
        notes.push('Chấm vào ngoài giờ ca');
      }
    }
    if (open) notes.push(`Lượt vào trước (${vnTimeStr(new Date(open.PunchAt))}) chưa chấm ra`);
  } else if (open) {
    workDate = open.WorkDate;
    shift = await findShift(open.ShiftId);
    offShift = open.OffShift;
    if (shift) {
      const openSlot = slotOf(shift, workDate);
      const daySlots = shiftsForDate(allShifts, defaultShiftIds, sched, workDate)
        .filter((s) => s.Kind === 'fixed')
        .map((s) => slotOf(s, workDate));
      const target = shiftForOut(daySlots, openSlot, at, rules.shiftToleranceMin);
      early = earlyMinutesFor(target, at);
      if (target.shift.Id !== shift.Id) notes.push(`Làm nối sang ${target.shift.Name}`);
      else if (target.breakStart && target.breakEnd && at < target.breakEnd) notes.push('Ra nghỉ giữa ca');
    }
  } else {
    offShift = true;
    notes.push('Không có giờ vào');
  }
  return { workDate, shift, late, early, offShift, notes };
}

// ───────────────────────── Chấm công ─────────────────────────

export async function punch(input: PunchInput): Promise<{ punch: Punch; message: string }> {
  await ensureHrSchema();
  const emp = await getEmployee(input.userId);
  if (!emp?.Enabled) throw httpError('Bạn chưa được thiết lập chấm công — liên hệ quản lý', 403, { code: 'not_enabled' });
  if (emp.EndDate && vnDateStr() > emp.EndDate) {
    throw httpError(`Bạn đã nghỉ việc từ sau ngày ${emp.EndDate.split('-').reverse().join('/')} — không chấm công được`, 403, { code: 'resigned' });
  }

  const rules = await getRules();
  if (rules.requireVerifiedDevice) {
    const dev = input.deviceId ? await getMyDevice(input.userId, input.deviceId) : null;
    if (dev?.Status !== 'approved') {
      // Chưa đăng ký → tự gửi yêu cầu xác minh để quản lý duyệt
      if (!dev && input.deviceId) await requestDevice(input.userId, { deviceId: input.deviceId, deviceName: input.deviceName, platform: null }).catch(() => null);
      throw httpError(
        dev?.Status === 'pending' || !dev
          ? 'Điện thoại này chưa được quản lý xác minh — đã gửi yêu cầu, chờ quản lý duyệt rồi chấm lại'
          : 'Điện thoại này không được phép chấm công — liên hệ quản lý',
        403,
        { code: 'device_unverified' }
      );
    }
  }
  touchDevice(input.userId, input.deviceId, input.deviceName);

  const now = new Date();
  let last = await lastPunch(input.userId);
  // Hệ thống đã tự chấm RA lúc hết ca nhưng người này còn ở lại làm → lượt chấm này thay lượt tự động
  let replaceAuto: Punch | null = null;
  if (
    last?.Kind === 'out' &&
    last.Source === 'auto' &&
    input.kind !== 'in' &&
    now.getTime() - new Date(last.PunchAt).getTime() < AUTO_OUT_REPLACE_HOURS * 3_600_000
  ) {
    const before = await executeQuery<any>(
      `SELECT TOP 1 * FROM HrPunches WHERE UserId = @U AND IsVoid = 0 AND PunchAt < @At ORDER BY PunchAt DESC, Id DESC`,
      { U: { type: sql.Int, value: input.userId }, At: { type: sql.DateTime2, value: new Date(last.PunchAt) } }
    );
    if (before[0]?.Kind === 'in') {
      replaceAuto = last;
      last = mapPunch(before[0]);
    }
  }
  if (!replaceAuto && last && now.getTime() - new Date(last.PunchAt).getTime() < MIN_GAP_SECONDS * 1000) {
    throw httpError(`Bạn vừa chấm ${last.Kind === 'in' ? 'vào' : 'ra'} lúc ${vnTimeStr(new Date(last.PunchAt))}`, 429);
  }
  const open = last?.Kind === 'in' ? last : null;
  const kind: 'in' | 'out' = input.kind === 'in' || input.kind === 'out' ? input.kind : open ? 'out' : 'in';

  const allLocations = await listLocations();
  const allowed = emp.LocationIds === null ? allLocations : allLocations.filter((l) => emp.LocationIds!.includes(l.Id));
  const match = await matchLocation(input, allowed);

  if (match.location.RequireSelfie && !input.selfie) {
    throw httpError('Cần chụp ảnh khuôn mặt để chấm công', 400, { code: 'selfie_required' });
  }

  const { workDate, shift, late, early, offShift, notes } = await classifyPunch(
    input.userId,
    emp.ShiftIds,
    kind,
    now,
    open,
    input.shiftId ? Number(input.shiftId) : null,
    last
  );

  if (match.method === 'photo') {
    notes.push(
      match.distance !== null
        ? `Chấm bằng ảnh · cách ${match.location.Name} ${match.distance >= 1000 ? `${(match.distance / 1000).toFixed(1)} km` : `${match.distance} m`}`
        : 'Chấm bằng ảnh · không có vị trí GPS'
    );
  }

  await assertNotLocked([workDate]);
  let selfieUrl: string | null = null;
  if (input.selfie) {
    if (input.selfie.data.length > MAX_FILE_BYTES) throw httpError('Ảnh quá lớn');
    if (!imageSize(input.selfie.data)) throw httpError('Ảnh selfie không hợp lệ');
    // Selfie chỉ để soát mặt → 800px là đủ (~80 KB / ảnh)
    const stored = await saveUpload(input.selfie.data, input.selfie.name || 'selfie.jpg', input.selfie.mime, {
      compress: { maxSide: 800, quality: 75 },
    });
    selfieUrl = `/api/chat/files/${stored.id}`;
  }

  if (replaceAuto) {
    await executeNonQuery(
      `UPDATE HrPunches SET IsVoid = 1, VoidBy = @By, VoidReason = N'Thay bằng lượt chấm ra thật' WHERE Id = @Id AND IsVoid = 0`,
      { Id: { type: sql.BigInt, value: replaceAuto.Id }, By: { type: sql.NVarChar(100), value: input.userName } }
    );
    notes.push(`Thay lượt tự chấm ra lúc ${vnTimeStr(new Date(replaceAuto.PunchAt))}`);
  }
  const note = [String(input.note ?? '').trim().slice(0, 300), ...notes].filter(Boolean).join(' · ') || null;
  const rows = await executeQuery<any>(
    `INSERT INTO HrPunches (UserId, UserName, PunchAt, WorkDate, Kind, ShiftId, ShiftName, LocationId, LocationName, Method,
       Lat, Lng, AccuracyM, DistanceM, WifiSsid, WifiBssid, SelfieUrl, DeviceId, DeviceName, LateMinutes, EarlyMinutes, OffShift, Source, Note, CreatedBy)
     OUTPUT inserted.*
     VALUES (@U, @Name, @At, @WD, @Kind, @ShiftId, @ShiftName, @LocId, @LocName, @Method,
       @Lat, @Lng, @Acc, @Dist, @Ssid, @Bssid, @Selfie, @DevId, @DevName, @Late, @Early, @Off, 'app', @Note, @Name)`,
    {
      U: { type: sql.Int, value: input.userId },
      Name: { type: sql.NVarChar(100), value: input.userName },
      At: { type: sql.DateTime2, value: now },
      WD: { type: sql.Date, value: workDate },
      Kind: { type: sql.VarChar(5), value: kind },
      ShiftId: { type: sql.Int, value: shift?.Id ?? null },
      ShiftName: { type: sql.NVarChar(100), value: shift ? `${shift.Name}${shift.StartTime ? ` (${shift.StartTime}-${shift.EndTime})` : ''}` : null },
      LocId: { type: sql.Int, value: match.location.Id },
      LocName: { type: sql.NVarChar(100), value: match.location.Name },
      Method: { type: sql.VarChar(10), value: match.method },
      Lat: { type: sql.Float, value: Number.isFinite(Number(input.lat)) && input.lat !== null ? Number(input.lat) : null },
      Lng: { type: sql.Float, value: Number.isFinite(Number(input.lng)) && input.lng !== null ? Number(input.lng) : null },
      Acc: { type: sql.Float, value: Number.isFinite(Number(input.accuracy)) && input.accuracy !== null ? Number(input.accuracy) : null },
      Dist: { type: sql.Int, value: match.distance },
      Ssid: { type: sql.NVarChar(100), value: cleanSsid(input.wifiSsid) || null },
      Bssid: { type: sql.VarChar(30), value: cleanBssid(input.wifiBssid) || null },
      Selfie: { type: sql.NVarChar(300), value: selfieUrl },
      DevId: { type: sql.VarChar(64), value: String(input.deviceId ?? '').slice(0, 64) || null },
      DevName: { type: sql.NVarChar(200), value: String(input.deviceName ?? '').slice(0, 200) || null },
      Late: { type: sql.Int, value: late },
      Early: { type: sql.Int, value: early },
      Off: { type: sql.Bit, value: offShift ? 1 : 0 },
      Note: { type: sql.NVarChar(500), value: note },
    }
  );
  const p = mapPunch(rows[0]);
  const time = vnTimeStr(now);
  const message =
    kind === 'in'
      ? `Đã chấm VÀO lúc ${time}${shift ? ` · ${shift.Name}` : ''}${late ? ` · muộn ${late} phút` : ''}`
      : `Đã chấm RA lúc ${time}${early ? ` · về sớm ${early} phút` : ''}`;
  return { punch: p, message };
}

/** Bấm vân tay nhiều lần liên tiếp trong khoảng này (trước hoặc sau) chỉ tính 1 lượt. */
export const DEVICE_DUP_SECONDS = 180;

/**
 * Ghi 1 lượt chấm từ máy chấm công vân tay (Source 'device', Method 'device') tại thời điểm `at` (UTC).
 * Vào / ra suy theo lượt trước đó của người này (lượt trước là VÀO trong 20 giờ → lượt này là RA).
 * Lượt trong ±DEVICE_DUP_SECONDS của 1 lượt đã có → bỏ qua (trùng). Tháng đã khoá → ném lỗi 409.
 */
export async function insertDevicePunch(opts: {
  userId: number;
  userName: string;
  shiftIds: number[];
  at: Date;
  deviceKey: string;
  deviceName: string;
  locationId: number | null;
  locationName: string | null;
  note?: string | null;
}): Promise<{ status: 'imported' | 'duplicate'; punchId: number; kind?: 'in' | 'out' }> {
  await ensureHrSchema();
  const U = { type: sql.Int, value: opts.userId };
  const At = { type: sql.DateTime2, value: opts.at };
  const dup = await executeQuery<any>(
    `SELECT TOP 1 Id FROM HrPunches WHERE UserId = @U AND IsVoid = 0
       AND PunchAt BETWEEN DATEADD(SECOND, -${DEVICE_DUP_SECONDS}, @At) AND DATEADD(SECOND, ${DEVICE_DUP_SECONDS}, @At)`,
    { U, At }
  );
  if (dup[0]) return { status: 'duplicate', punchId: Number(dup[0].Id) };

  const prevRows = await executeQuery<any>(
    `SELECT TOP 1 * FROM HrPunches WHERE UserId = @U AND IsVoid = 0
       AND PunchAt < @At AND PunchAt > DATEADD(HOUR, -${OPEN_WINDOW_HOURS}, @At)
     ORDER BY PunchAt DESC, Id DESC`,
    { U, At }
  );
  const prev = prevRows[0] ? mapPunch(prevRows[0]) : null;
  const open = prev?.Kind === 'in' ? prev : null;
  const kind: 'in' | 'out' = open ? 'out' : 'in';
  const c = await classifyPunch(opts.userId, opts.shiftIds, kind, opts.at, open, null, prev);
  await assertNotLocked([c.workDate]);

  const note = [String(opts.note ?? '').trim().slice(0, 300), ...c.notes].filter(Boolean).join(' · ') || null;
  const rows = await executeQuery<any>(
    `INSERT INTO HrPunches (UserId, UserName, PunchAt, WorkDate, Kind, ShiftId, ShiftName, LocationId, LocationName, Method,
       DeviceId, DeviceName, LateMinutes, EarlyMinutes, OffShift, Source, Note, CreatedBy)
     OUTPUT inserted.Id
     VALUES (@U, @Name, @At, @WD, @Kind, @ShiftId, @ShiftName, @LocId, @LocName, 'device',
       @DevId, @DevName, @Late, @Early, @Off, 'device', @Note, N'Máy chấm công')`,
    {
      U,
      At,
      Name: { type: sql.NVarChar(100), value: opts.userName },
      WD: { type: sql.Date, value: c.workDate },
      Kind: { type: sql.VarChar(5), value: kind },
      ShiftId: { type: sql.Int, value: c.shift?.Id ?? null },
      ShiftName: { type: sql.NVarChar(100), value: c.shift ? `${c.shift.Name}${c.shift.StartTime ? ` (${c.shift.StartTime}-${c.shift.EndTime})` : ''}` : null },
      LocId: { type: sql.Int, value: opts.locationId },
      LocName: { type: sql.NVarChar(100), value: opts.locationName },
      DevId: { type: sql.VarChar(64), value: opts.deviceKey.slice(0, 64) },
      DevName: { type: sql.NVarChar(200), value: opts.deviceName.slice(0, 200) },
      Late: { type: sql.Int, value: c.late },
      Early: { type: sql.Int, value: c.early },
      Off: { type: sql.Bit, value: c.offShift ? 1 : 0 },
      Note: { type: sql.NVarChar(500), value: note },
    }
  );
  return { status: 'imported', punchId: Number(rows[0].Id), kind };
}

/**
 * Ghi 1 lượt chấm nhập từ file Excel (Source 'import', Method 'manual') — loại VÀO / RA lấy theo cột trong file.
 * Trùng ±DEVICE_DUP_SECONDS với lượt đã có (vd máy vân tay đã gửi) → bỏ qua. Tháng đã khoá → ném lỗi 409.
 * `dryRun` = chỉ kiểm tra (trùng / khoá sổ), không ghi.
 */
export async function insertImportPunch(opts: {
  userId: number;
  userName: string;
  shiftIds: number[];
  at: Date;
  kind: 'in' | 'out';
  actor: string;
  note?: string | null;
  dryRun?: boolean;
}): Promise<{ status: 'imported' | 'duplicate'; punchId: number }> {
  await ensureHrSchema();
  const U = { type: sql.Int, value: opts.userId };
  const At = { type: sql.DateTime2, value: opts.at };
  const dup = await executeQuery<any>(
    `SELECT TOP 1 Id FROM HrPunches WHERE UserId = @U AND IsVoid = 0
       AND PunchAt BETWEEN DATEADD(SECOND, -${DEVICE_DUP_SECONDS}, @At) AND DATEADD(SECOND, ${DEVICE_DUP_SECONDS}, @At)`,
    { U, At }
  );
  if (dup[0]) return { status: 'duplicate', punchId: Number(dup[0].Id) };
  const prevRows = await executeQuery<any>(
    `SELECT TOP 1 * FROM HrPunches WHERE UserId = @U AND IsVoid = 0
       AND PunchAt < @At AND PunchAt > DATEADD(HOUR, -${OPEN_WINDOW_HOURS}, @At)
     ORDER BY PunchAt DESC, Id DESC`,
    { U, At }
  );
  const prev = prevRows[0] ? mapPunch(prevRows[0]) : null;
  const open = opts.kind === 'out' && prev?.Kind === 'in' ? prev : null;
  const c = await classifyPunch(opts.userId, opts.shiftIds, opts.kind, opts.at, open, null, prev);
  await assertNotLocked([c.workDate]);
  if (opts.dryRun) return { status: 'imported', punchId: 0 };
  const note = ['Nhập từ file Excel', String(opts.note ?? '').trim().slice(0, 200), ...c.notes].filter(Boolean).join(' · ');
  const rows = await executeQuery<any>(
    `INSERT INTO HrPunches (UserId, UserName, PunchAt, WorkDate, Kind, ShiftId, ShiftName, Method,
       LateMinutes, EarlyMinutes, OffShift, Source, Note, CreatedBy)
     OUTPUT inserted.Id
     VALUES (@U, @Name, @At, @WD, @Kind, @ShiftId, @ShiftName, 'manual', @Late, @Early, @Off, 'import', @Note, @By)`,
    {
      U,
      At,
      Name: { type: sql.NVarChar(100), value: opts.userName },
      WD: { type: sql.Date, value: c.workDate },
      Kind: { type: sql.VarChar(5), value: opts.kind },
      ShiftId: { type: sql.Int, value: c.shift?.Id ?? null },
      ShiftName: { type: sql.NVarChar(100), value: c.shift ? `${c.shift.Name}${c.shift.StartTime ? ` (${c.shift.StartTime}-${c.shift.EndTime})` : ''}` : null },
      Late: { type: sql.Int, value: c.late },
      Early: { type: sql.Int, value: c.early },
      Off: { type: sql.Bit, value: c.offShift ? 1 : 0 },
      Note: { type: sql.NVarChar(500), value: note.slice(0, 500) },
      By: { type: sql.NVarChar(100), value: opts.actor },
    }
  );
  return { status: 'imported', punchId: Number(rows[0].Id) };
}

/** Huỷ 1 lượt chấm sai (quản lý). Không xoá để còn dấu vết. */
export async function voidPunch(id: number, reason: string, actor: string): Promise<Punch> {
  await ensureHrSchema();
  const r = String(reason || '').trim();
  if (!r) throw httpError('Nhập lý do huỷ lượt chấm');
  const cur = await executeQuery<any>('SELECT WorkDate FROM HrPunches WHERE Id = @Id', { Id: { type: sql.BigInt, value: id } });
  if (cur[0]) await assertNotLocked([new Date(cur[0].WorkDate).toISOString().slice(0, 10)]);
  const rows = await executeQuery<any>(
    `UPDATE HrPunches SET IsVoid = 1, VoidBy = @By, VoidReason = @R OUTPUT inserted.* WHERE Id = @Id AND IsVoid = 0`,
    { Id: { type: sql.BigInt, value: id }, By: { type: sql.NVarChar(100), value: actor }, R: { type: sql.NVarChar(300), value: r.slice(0, 300) } }
  );
  if (!rows.length) throw httpError('Không tìm thấy lượt chấm (hoặc đã huỷ)', 404);
  const p = mapPunch(rows[0]);
  await logAudit(actor, actor, 'delete', 'HrPunch', String(id), `Huỷ lượt chấm ${p.Kind} ${p.UserName} ${p.PunchAt} — ${r}`);
  return p;
}

// ───────────────────────── Tổng hợp theo ngày ─────────────────────────

export interface AttendanceDay {
  UserId: number;
  UserName: string;
  WorkDate: string;
  FirstIn: string | null;
  LastOut: string | null;
  /** Tổng phút giữa các cặp vào → ra (chưa trừ nghỉ giữa ca). */
  Minutes: number;
  LateMinutes: number;
  EarlyMinutes: number;
  Punches: number;
  Shifts: string[];
  /** Còn lượt vào chưa chấm ra (ngày đã qua = quên chấm ra). */
  MissingOut: boolean;
  OffShift: boolean;
}

export function summarizeDays(punches: Punch[]): AttendanceDay[] {
  const byKey = new Map<string, Punch[]>();
  for (const p of punches) {
    if (p.IsVoid) continue;
    const k = `${p.UserId}|${p.WorkDate}`;
    byKey.set(k, [...(byKey.get(k) || []), p]);
  }
  const out: AttendanceDay[] = [];
  for (const list of Array.from(byKey.values())) {
    list.sort((a, b) => a.PunchAt.localeCompare(b.PunchAt));
    let minutes = 0;
    let openAt: string | null = null;
    const ins = list.filter((p) => p.Kind === 'in');
    const outs = list.filter((p) => p.Kind === 'out');
    for (const p of list) {
      if (p.Kind === 'in') openAt = p.PunchAt;
      else if (openAt) {
        minutes += Math.max(0, minutesBetween(new Date(openAt), new Date(p.PunchAt)));
        openAt = null;
      }
    }
    out.push({
      UserId: list[0].UserId,
      UserName: list[0].UserName,
      WorkDate: list[0].WorkDate,
      FirstIn: ins[0]?.PunchAt ?? null,
      LastOut: outs.length ? outs[outs.length - 1].PunchAt : null,
      Minutes: minutes,
      LateMinutes: ins.reduce((s, p) => s + p.LateMinutes, 0),
      EarlyMinutes: outs.reduce((s, p) => s + p.EarlyMinutes, 0),
      Punches: list.length,
      Shifts: Array.from(new Set(list.map((p) => p.ShiftName).filter((x): x is string => !!x))),
      MissingOut: !!openAt,
      OffShift: list.some((p) => p.OffShift),
    });
  }
  return out.sort((a, b) => (a.WorkDate === b.WorkDate ? a.UserName.localeCompare(b.UserName) : b.WorkDate.localeCompare(a.WorkDate)));
}

export async function listPunches(opts: { from: string; to: string; userId?: number | null; includeVoid?: boolean }): Promise<Punch[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT * FROM HrPunches WHERE WorkDate BETWEEN @F AND @T
       ${opts.userId ? 'AND UserId = @U' : ''} ${opts.includeVoid ? '' : 'AND IsVoid = 0'}
     ORDER BY PunchAt DESC, Id DESC`,
    {
      F: { type: sql.Date, value: opts.from },
      T: { type: sql.Date, value: opts.to },
      U: { type: sql.Int, value: opts.userId || 0 },
    }
  );
  return rows.map(mapPunch);
}

// ───────────────────────── Màn chấm công của tôi ─────────────────────────

export interface MyShiftToday {
  Id: number;
  Name: string;
  Code: string;
  Kind: 'fixed' | 'flex';
  StartTime: string | null;
  EndTime: string | null;
}

export async function getMyAttendance(userId: number, month?: string) {
  await ensureHrSchema();
  const emp = await getEmployee(userId);
  const now = new Date();
  const today = vnDateStr(now);
  const ym = /^\d{4}-\d{2}$/.test(month || '') ? month! : today.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const from = `${ym}-01`;
  const to = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1);

  if (!emp?.Enabled) {
    return { enabled: false, employee: emp ? { Name: emp.Name, Department: emp.Department } : null, today, month: ym };
  }

  const [locations, shifts, monthPunches, last] = await Promise.all([
    listLocations(),
    listShifts(),
    listPunches({ from: addDays(from, -1), to: addDays(to, 1), userId }),
    lastPunch(userId),
  ]);
  const sched = await scheduledShifts(userId, [today]);
  const myLocations = emp.LocationIds === null ? locations : locations.filter((l) => emp.LocationIds!.includes(l.Id));
  const todayShifts: MyShiftToday[] = shiftsForDate(shifts, emp.ShiftIds, sched, today).map((s) => ({ Id: s.Id, Name: s.Name, Code: s.Code, Kind: s.Kind, StartTime: s.StartTime, EndTime: s.EndTime }));
  const inMonth = monthPunches.filter((p) => p.WorkDate >= from && p.WorkDate <= to);
  const days = summarizeDays(inMonth);
  const todayPunches = monthPunches
    .filter((p) => p.WorkDate === today || (last?.Kind === 'in' && p.Id === last.Id))
    .sort((a, b) => a.PunchAt.localeCompare(b.PunchAt));

  return {
    enabled: true,
    today,
    month: ym,
    serverTime: now.toISOString(),
    employee: { Name: emp.Name, Department: emp.Department, EmploymentType: emp.EmploymentType, EmployeeCode: emp.EmployeeCode, Groups: emp.Groups },
    state: last?.Kind === 'in' ? 'in' : 'out',
    lastPunch: last,
    todayShifts,
    todayPunches,
    // Không gửi khoá QR / địa chỉ bộ phát Wi-Fi ra app
    locations: myLocations.map((l) => ({
      Id: l.Id,
      Name: l.Name,
      Address: l.Address,
      Lat: l.Lat,
      Lng: l.Lng,
      RadiusM: l.RadiusM,
      Methods: l.Methods,
      RequireSelfie: l.RequireSelfie,
      WifiNames: Array.from(new Set(l.Wifi.map((w) => w.ssid).filter(Boolean))),
    })),
    days,
    totals: {
      days: days.filter((d) => d.Minutes > 0 || d.FirstIn).length,
      minutes: days.reduce((s, d) => s + d.Minutes, 0),
      lateTimes: inMonth.filter((p) => p.Kind === 'in' && p.LateMinutes > 0).length,
      lateMinutes: days.reduce((s, d) => s + d.LateMinutes, 0),
      earlyMinutes: days.reduce((s, d) => s + d.EarlyMinutes, 0),
      missingOut: days.filter((d) => d.MissingOut && d.WorkDate < today).length,
    },
  };
}

/** Ô Chấm công trên Dashboard app (nhẹ hơn getMyAttendance). */
export async function attendanceTile(userId: number) {
  const a = await getMyAttendance(userId);
  if (!a.enabled) return { enabled: false };
  const shift = a.todayShifts?.find((s) => s.Kind === 'fixed') || a.todayShifts?.[0] || null;
  return {
    enabled: true,
    state: a.state,
    lastPunchAt: a.lastPunch?.PunchAt ?? null,
    lastKind: a.lastPunch?.Kind ?? null,
    todayShift: shift ? `${shift.Name}${shift.StartTime ? ` ${shift.StartTime}-${shift.EndTime}` : ''}` : null,
    monthDays: a.totals?.days ?? 0,
    monthLateTimes: a.totals?.lateTimes ?? 0,
    monthMinutes: a.totals?.minutes ?? 0,
  };
}

/** Bảng hôm nay cho quản lý: mỗi nhân viên đang bật chấm công + trạng thái. */
export async function todayBoard() {
  await ensureHrSchema();
  const today = vnDateStr();
  const rows = await executeQuery<any>(
    `SELECT u.Id, u.Username, u.FullName, e.Department, e.EmploymentType, e.ShiftIds
     FROM HrEmployees e JOIN Users u ON u.Id = e.UserId WHERE e.Enabled = 1 AND u.HrExcluded = 0 ORDER BY u.FullName, u.Username`
  );
  const punches = await listPunches({ from: addDays(today, -1), to: today });
  const lastByUser = new Map<number, Punch>();
  for (const p of punches) {
    const cur = lastByUser.get(p.UserId);
    if (!cur || p.PunchAt > cur.PunchAt) lastByUser.set(p.UserId, p);
  }
  const todayDays = summarizeDays(punches.filter((p) => p.WorkDate === today));
  const openCut = Date.now() - OPEN_WINDOW_HOURS * 3600_000;
  return rows.map((r) => {
    const id = Number(r.Id);
    const last = lastByUser.get(id) || null;
    const day = todayDays.find((d) => d.UserId === id) || null;
    return {
      UserId: id,
      Name: String(r.FullName || r.Username || '').trim(),
      Department: r.Department || '',
      EmploymentType: r.EmploymentType || 'fulltime',
      OnShift: !!last && last.Kind === 'in' && new Date(last.PunchAt).getTime() > openCut,
      LastPunch: last,
      Today: day,
    };
  });
}

/**
 * Lượt chấm bổ sung khi đơn "Quên chấm công" được duyệt (Source 'request', không có vị trí / ảnh).
 * Ca qua nửa đêm: giờ ra nhỏ hơn giờ vào ca → tính sang hôm sau.
 */
export async function insertRequestPunch(opts: {
  userId: number;
  userName: string;
  workDate: string;
  kind: 'in' | 'out';
  time: string;
  shiftId: number | null;
  note: string;
  actor: string;
}): Promise<number> {
  await ensureHrSchema();
  await assertNotLocked([opts.workDate]);
  const shift = opts.shiftId ? (await listShifts({ includeInactive: true })).find((s) => s.Id === opts.shiftId) || null : null;
  let at = atVn(opts.workDate, opts.time);
  let late = 0;
  let early = 0;
  if (shift?.Kind === 'fixed' && shift.StartTime) {
    const slot = slotOf(shift, opts.workDate);
    if (opts.kind === 'out' && slot.end && slot.start && at < slot.start) at = new Date(at.getTime() + 86_400_000);
    if (opts.kind === 'in' && slot.start) {
      const m = minutesBetween(slot.start, at);
      if (m > shift.LateGraceMin) late = m;
    }
    if (opts.kind === 'out' && slot.end) early = earlyMinutesFor(slot, at);
  }
  const rows = await executeQuery<any>(
    `INSERT INTO HrPunches (UserId, UserName, PunchAt, WorkDate, Kind, ShiftId, ShiftName, Method, LateMinutes, EarlyMinutes, OffShift, Source, Note, CreatedBy)
     OUTPUT inserted.Id
     VALUES (@U, @Name, @At, @WD, @Kind, @ShiftId, @ShiftName, 'manual', @Late, @Early, @Off, 'request', @Note, @By)`,
    {
      U: { type: sql.Int, value: opts.userId },
      Name: { type: sql.NVarChar(100), value: opts.userName },
      At: { type: sql.DateTime2, value: at },
      WD: { type: sql.Date, value: opts.workDate },
      Kind: { type: sql.VarChar(5), value: opts.kind },
      ShiftId: { type: sql.Int, value: shift?.Id ?? null },
      ShiftName: { type: sql.NVarChar(100), value: shift ? `${shift.Name}${shift.StartTime ? ` (${shift.StartTime}-${shift.EndTime})` : ''}` : null },
      Late: { type: sql.Int, value: late },
      Early: { type: sql.Int, value: early },
      Off: { type: sql.Bit, value: shift ? 0 : 1 },
      Note: { type: sql.NVarChar(500), value: opts.note.slice(0, 500) },
      By: { type: sql.NVarChar(100), value: opts.actor },
    }
  );
  return Number(rows[0].Id);
}

/** Người đang trong ca (lượt chấm cuối trong OPEN_WINDOW_HOURS giờ là VÀO) — tên = FullName || Username, cho Công việc bếp. */
export async function onShiftUsers(): Promise<{ userId: number; name: string; since: string; shiftName: string | null }[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT x.UserId, x.PunchAt, s.Name AS ShiftName, ISNULL(NULLIF(u.FullName, ''), u.Username) AS Name FROM (
       SELECT UserId, Kind, PunchAt, ShiftId, ROW_NUMBER() OVER (PARTITION BY UserId ORDER BY PunchAt DESC, Id DESC) AS rn
       FROM HrPunches WHERE IsVoid = 0 AND PunchAt > DATEADD(HOUR, -${OPEN_WINDOW_HOURS}, SYSUTCDATETIME())
     ) x JOIN Users u ON u.Id = x.UserId LEFT JOIN HrShifts s ON s.Id = x.ShiftId
     WHERE x.rn = 1 AND x.Kind = 'in'`
  );
  return rows.map((r) => ({
    userId: Number(r.UserId),
    name: String(r.Name || '').trim(),
    since: new Date(r.PunchAt).toISOString(),
    shiftName: r.ShiftName || null,
  }));
}
