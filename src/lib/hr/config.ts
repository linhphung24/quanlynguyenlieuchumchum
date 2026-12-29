/**
 * Cấu hình chấm công: địa điểm, ca làm việc, thiết lập từng nhân viên.
 * Quản lý ở web: phân hệ Nhân sự → Nhân viên chấm công / Ca & địa điểm. Quyền `Menu_HR` (xem / sửa).
 */
import crypto from 'crypto';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { UNASSIGNED_ROLE } from '@/lib/constants';
import { ensureProfileColumns } from '@/lib/users/profileService';
import { ensureGroupSchema } from '@/lib/production/groups';
import { ensureHrSchema, parseIdList, parseJson } from './schema';
import { isDateStr, isHhmm } from './time';
import { HrProfileExt, normalizeProfile } from './profileShape';
import { findOverlap, overlapMessage } from './shiftOverlap';

/** `photo` = chụp ảnh khuôn mặt ở bất cứ đâu (không cần trong vùng) — quản lý xem lại ảnh + vị trí. */
export type PunchMethod = 'gps' | 'wifi' | 'qr' | 'photo';
export const PUNCH_METHODS: PunchMethod[] = ['gps', 'wifi', 'qr', 'photo'];

export interface WifiEntry {
  ssid: string;
  /** Địa chỉ MAC của bộ phát (chính xác hơn tên Wi-Fi). Trống = chỉ so tên. */
  bssid: string;
}

export interface HrLocation {
  Id: number;
  Name: string;
  Address: string;
  Lat: number | null;
  Lng: number | null;
  RadiusM: number;
  Wifi: WifiEntry[];
  Methods: PunchMethod[];
  RequireSelfie: boolean;
  IsActive: boolean;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

/** fixed = ca có giờ vào/ra (tính đi muộn, về sớm) · flex = ca tính giờ (part-time, chấm lúc nào cũng được). */
export type ShiftKind = 'fixed' | 'flex';

export interface HrShift {
  Id: number;
  Code: string;
  Name: string;
  Kind: ShiftKind;
  StartTime: string | null;
  EndTime: string | null;
  BreakMinutes: number;
  /**
   * Nghỉ giữa ca (HH:mm, cả 2 cùng có hoặc cùng null). Có khung nghỉ → nhân viên chấm ra / vào lại giữa ca được:
   * ra trước giờ nghỉ mới tính về sớm, vào lại tính muộn so với giờ hết nghỉ. Người không chấm giữa ca vẫn đủ công.
   */
  BreakStart: string | null;
  BreakEnd: string | null;
  /** Số công của ca (1 = 1 ngày công, 0.5 = nửa công). */
  WorkUnits: number;
  LateGraceMin: number;
  EarlyGraceMin: number;
  /** Được chấm vào sớm tối đa bao nhiêu phút trước giờ vào ca. */
  CheckinBeforeMin: number;
  /** Ngày áp dụng: 1 = Thứ 2 … 7 = Chủ nhật. */
  WeekDays: number[];
  Color: string;
  IsActive: boolean;
  /**
   * Ca KHÔNG cần chấm công (vd hành chính 08:00–17:00): ngày áp dụng ca (xếp lịch hoặc ca mặc định của NV)
   * đã qua / hôm nay → tự tính đủ WorkUnits, không vắng, không muộn / sớm. Có chấm công cũng không ảnh hưởng.
   */
  NoPunch: boolean;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

export const EMPLOYMENT_TYPES = ['fulltime', 'parttime', 'probation', 'seasonal', 'intern', 'collaborator', 'apprentice', 'outsourced'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export interface HrEmployee {
  UserId: number;
  Username: string;
  FullName: string;
  Name: string;
  Role: string;
  Position: string;
  Phone: string;
  AvatarUrl: string | null;
  /** Đã có dòng thiết lập trong HrEmployees chưa. */
  Configured: boolean;
  /** Không phải nhân sự (tài khoản máy chung...) → không có trong bảng công, bảng lương, gắn mã chấm công. */
  NotStaff: boolean;
  Enabled: boolean;
  EmployeeCode: string;
  Department: string;
  EmploymentType: EmploymentType;
  StartDate: string | null;
  ShiftIds: number[];
  /** null = chấm được ở mọi địa điểm đang dùng. */
  LocationIds: number[] | null;
  Note: string;
  /** Tổ (nhóm nhân sự của Công việc bếp) có người này. */
  Groups: string[];
  UpdatedBy: string | null;
  UpdatedAt: string | null;
  // ── Hồ sơ (giai đoạn 3) ──
  Birthday: string | null;
  Email: string;
  Address: string;
  Gender: string;
  IdNumber: string;
  IdIssueDate: string | null;
  IdIssuePlace: string;
  TaxCode: string;
  BankName: string;
  BankAccount: string;
  BankHolder: string;
  EmergencyName: string;
  EmergencyPhone: string;
  ContractNo: string;
  ContractStart: string | null;
  ContractEnd: string | null;
  /** Ngày nghỉ việc (có giá trị → không tính lương các tháng sau). */
  EndDate: string | null;
  /** Hồ sơ mở rộng (JSON `HrEmployees.Profile`). */
  Profile: HrProfileExt;
  // ── Lương (chỉ trả khi người xem có quyền Bảng lương) ──
  Salary?: EmployeeSalary;
}

export type SalaryType = 'monthly' | 'daily' | 'hourly';
export interface Allowance {
  name: string;
  amount: number;
  /** month = cố định / tháng (có đi làm), day = theo ngày công. */
  per: 'month' | 'day';
  /** Không tính thu nhập chịu thuế TNCN (mặc định: phụ cấp theo ngày — ăn ca). */
  taxFree?: boolean;
}
export interface EmployeeSalary {
  SalaryType: SalaryType;
  /** Lương tháng (monthly) hoặc lương / ngày công (daily). */
  BaseSalary: number;
  /** Lương / giờ (hourly; part-time). */
  HourlyRate: number;
  Allowances: Allowance[];
  /** Lương đóng bảo hiểm (0 = không đóng). */
  InsuranceSalary: number;
  /** Số người phụ thuộc (giảm trừ gia cảnh thuế TNCN). */
  Dependents: number;
  /** Đóng bảo hiểm nhân thọ / tháng (trừ vào thực lĩnh). */
  LifeInsurance: number;
}

export function parseSalary(r: any): EmployeeSalary {
  const type: SalaryType = r.SalaryType === 'daily' || r.SalaryType === 'hourly' ? r.SalaryType : 'monthly';
  return {
    SalaryType: type,
    BaseSalary: Number(r.BaseSalary) || 0,
    HourlyRate: Number(r.HourlyRate) || 0,
    Allowances: parseJson<Allowance[]>(r.Allowances, [])
      .map((a) => {
        const per = (a?.per === 'day' ? 'day' : 'month') as 'day' | 'month';
        return {
          name: String(a?.name || '').slice(0, 60),
          amount: Math.max(0, Number(a?.amount) || 0),
          per,
          taxFree: a?.taxFree === undefined || a?.taxFree === null ? per === 'day' : !!a.taxFree,
        };
      })
      .filter((a) => a.name && a.amount > 0),
    InsuranceSalary: Number(r.InsuranceSalary) || 0,
    Dependents: Math.max(0, Math.min(20, Math.round(Number(r.Dependents) || 0))),
    LifeInsurance: Math.max(0, Number(r.LifeInsurance) || 0),
  };
}

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const int = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const iso = (v: any) => (v ? new Date(v).toISOString() : null);

// ───────────────────────── Địa điểm ─────────────────────────

const normBssid = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/-/g, ':')
    .slice(0, 30);

function mapLocation(r: any): HrLocation {
  const methods = parseJson<string[]>(r.Methods, ['gps']).filter((m): m is PunchMethod => (PUNCH_METHODS as string[]).includes(m));
  return {
    Id: Number(r.Id),
    Name: r.Name || '',
    Address: r.Address || '',
    Lat: r.Lat === null || r.Lat === undefined ? null : Number(r.Lat),
    Lng: r.Lng === null || r.Lng === undefined ? null : Number(r.Lng),
    RadiusM: Number(r.RadiusM) || 100,
    Wifi: parseJson<WifiEntry[]>(r.Wifi, []).map((w) => ({ ssid: str(w?.ssid, 100), bssid: normBssid(w?.bssid) })),
    Methods: methods.length ? methods : ['gps'],
    RequireSelfie: !!r.RequireSelfie,
    IsActive: !!r.IsActive,
    UpdatedBy: r.UpdatedBy || r.CreatedBy || null,
    UpdatedAt: iso(r.UpdatedAt || r.CreatedAt),
  };
}

export async function listLocations(opts: { includeInactive?: boolean } = {}): Promise<HrLocation[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT * FROM HrLocations ${opts.includeInactive ? '' : 'WHERE IsActive = 1'} ORDER BY IsActive DESC, Name`
  );
  return rows.map(mapLocation);
}

/** Khoá ký mã QR của địa điểm (không bao giờ trả ra API). */
export async function getLocationSecret(id: number): Promise<{ location: HrLocation; secret: string } | null> {
  await ensureHrSchema();
  const rows = await executeQuery<any>('SELECT * FROM HrLocations WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return rows[0] ? { location: mapLocation(rows[0]), secret: String(rows[0].QrSecret) } : null;
}

export async function saveLocation(input: any, actor: string): Promise<HrLocation> {
  await ensureHrSchema();
  const id = Number(input?.Id) || 0;
  const name = str(input?.Name, 100);
  if (!name) throw httpError('Nhập tên địa điểm');
  const methods = (Array.isArray(input?.Methods) ? input.Methods : []).filter((m: any) => (PUNCH_METHODS as string[]).includes(m));
  if (!methods.length) throw httpError('Chọn ít nhất 1 cách chấm công (GPS / Wi-Fi / QR / chụp ảnh)');
  const lat = input?.Lat === '' || input?.Lat === null || input?.Lat === undefined ? null : Number(input.Lat);
  const lng = input?.Lng === '' || input?.Lng === null || input?.Lng === undefined ? null : Number(input.Lng);
  if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng!) || Math.abs(lng!) > 180))) {
    throw httpError('Toạ độ không hợp lệ (vĩ độ, kinh độ dạng số thập phân)');
  }
  if (methods.includes('gps') && lat === null) throw httpError('Chấm bằng GPS cần nhập toạ độ của tiệm');
  const wifi: WifiEntry[] = (Array.isArray(input?.Wifi) ? input.Wifi : [])
    .map((w: any) => ({ ssid: str(w?.ssid, 100), bssid: normBssid(w?.bssid) }))
    .filter((w: WifiEntry) => w.ssid || w.bssid)
    .slice(0, 20);
  if (methods.includes('wifi') && !wifi.length) throw httpError('Chấm bằng Wi-Fi cần khai báo ít nhất 1 Wi-Fi của tiệm');
  const P = {
    Id: { type: sql.Int, value: id },
    Name: { type: sql.NVarChar(100), value: name },
    Address: { type: sql.NVarChar(300), value: str(input?.Address, 300) || null },
    Lat: { type: sql.Float, value: lat },
    Lng: { type: sql.Float, value: lng },
    RadiusM: { type: sql.Int, value: int(input?.RadiusM, 20, 2000, 100) },
    Wifi: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(wifi) },
    Methods: { type: sql.NVarChar(100), value: JSON.stringify(methods) },
    RequireSelfie: { type: sql.Bit, value: input?.RequireSelfie === false ? 0 : 1 },
    IsActive: { type: sql.Bit, value: input?.IsActive === false ? 0 : 1 },
    By: { type: sql.NVarChar(100), value: actor },
  };
  let newId = id;
  if (id) {
    const rows = await executeQuery<any>(
      `UPDATE HrLocations SET Name=@Name, Address=@Address, Lat=@Lat, Lng=@Lng, RadiusM=@RadiusM, Wifi=@Wifi, Methods=@Methods,
         RequireSelfie=@RequireSelfie, IsActive=@IsActive, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME()
       OUTPUT inserted.Id WHERE Id=@Id`,
      P
    );
    if (!rows.length) throw httpError('Không tìm thấy địa điểm', 404);
  } else {
    const rows = await executeQuery<any>(
      `INSERT INTO HrLocations (Name, Address, Lat, Lng, RadiusM, Wifi, Methods, RequireSelfie, IsActive, QrSecret, CreatedBy)
       OUTPUT inserted.Id VALUES (@Name, @Address, @Lat, @Lng, @RadiusM, @Wifi, @Methods, @RequireSelfie, @IsActive, @Secret, @By)`,
      { ...P, Secret: { type: sql.VarChar(64), value: crypto.randomBytes(24).toString('hex') } }
    );
    newId = Number(rows[0].Id);
  }
  await logAudit(actor, actor, id ? 'update' : 'create', 'HrLocation', String(newId), `${name} · ${methods.join('+')}`);
  return (await getLocationSecret(newId))!.location;
}

/** Đổi khoá QR → mọi mã QR cũ (ảnh chụp lại, in ra) hết hiệu lực. */
export async function rotateLocationSecret(id: number, actor: string) {
  await ensureHrSchema();
  await executeNonQuery('UPDATE HrLocations SET QrSecret=@S, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE Id=@Id', {
    Id: { type: sql.Int, value: id },
    S: { type: sql.VarChar(64), value: crypto.randomBytes(24).toString('hex') },
    By: { type: sql.NVarChar(100), value: actor },
  });
  await logAudit(actor, actor, 'update', 'HrLocation', String(id), 'Đổi khoá mã QR chấm công');
}

/** Xoá địa điểm: đã có lượt chấm → chỉ ngừng dùng. */
export async function deleteLocation(id: number, actor: string): Promise<'deleted' | 'deactivated'> {
  await ensureHrSchema();
  const used = await executeQuery<any>('SELECT TOP 1 1 AS X FROM HrPunches WHERE LocationId = @Id', { Id: { type: sql.Int, value: id } });
  if (used.length) {
    await executeNonQuery('UPDATE HrLocations SET IsActive = 0, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE Id=@Id', {
      Id: { type: sql.Int, value: id },
      By: { type: sql.NVarChar(100), value: actor },
    });
    await logAudit(actor, actor, 'update', 'HrLocation', String(id), 'Ngừng dùng địa điểm chấm công');
    return 'deactivated';
  }
  await executeNonQuery('DELETE FROM HrLocations WHERE Id=@Id', { Id: { type: sql.Int, value: id } });
  await logAudit(actor, actor, 'delete', 'HrLocation', String(id), 'Xoá địa điểm chấm công');
  return 'deleted';
}

// ───────────────────────── Ca làm việc ─────────────────────────

function mapShift(r: any): HrShift {
  const days = parseIdList(r.WeekDays)?.filter((d) => d >= 1 && d <= 7) ?? [1, 2, 3, 4, 5, 6, 7];
  return {
    Id: Number(r.Id),
    Code: r.Code || '',
    Name: r.Name || '',
    Kind: r.Kind === 'flex' ? 'flex' : 'fixed',
    StartTime: r.StartTime ? String(r.StartTime).trim() : null,
    EndTime: r.EndTime ? String(r.EndTime).trim() : null,
    BreakMinutes: Number(r.BreakMinutes) || 0,
    BreakStart: r.BreakStart && r.BreakEnd ? String(r.BreakStart).trim() : null,
    BreakEnd: r.BreakStart && r.BreakEnd ? String(r.BreakEnd).trim() : null,
    WorkUnits: Number(r.WorkUnits) || 0,
    LateGraceMin: Number(r.LateGraceMin) || 0,
    EarlyGraceMin: Number(r.EarlyGraceMin) || 0,
    CheckinBeforeMin: Number(r.CheckinBeforeMin) || 0,
    WeekDays: days.sort((a, b) => a - b),
    Color: r.Color || 'orange',
    IsActive: !!r.IsActive,
    NoPunch: r.Kind !== 'flex' && !!r.NoPunch,
    UpdatedBy: r.UpdatedBy || r.CreatedBy || null,
    UpdatedAt: iso(r.UpdatedAt || r.CreatedAt),
  };
}

export async function listShifts(opts: { includeInactive?: boolean } = {}): Promise<HrShift[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT * FROM HrShifts ${opts.includeInactive ? '' : 'WHERE IsActive = 1'} ORDER BY IsActive DESC, Kind, StartTime, Name`
  );
  return rows.map(mapShift);
}

/** Số phút làm việc chuẩn của ca cố định (đã trừ nghỉ giữa ca; ca qua nửa đêm tính đúng). */
export function shiftMinutes(s: Pick<HrShift, 'StartTime' | 'EndTime' | 'BreakMinutes'>): number {
  if (!s.StartTime || !s.EndTime) return 0;
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let d = toMin(s.EndTime) - toMin(s.StartTime);
  if (d <= 0) d += 24 * 60;
  return Math.max(0, d - (s.BreakMinutes || 0));
}

export async function saveShift(input: any, actor: string): Promise<HrShift> {
  await ensureHrSchema();
  const id = Number(input?.Id) || 0;
  const name = str(input?.Name, 100);
  const code = str(input?.Code, 20).toUpperCase();
  if (!name) throw httpError('Nhập tên ca');
  if (!code) throw httpError('Nhập mã ca (vd HC, SANG, PT)');
  const kind: ShiftKind = input?.Kind === 'flex' ? 'flex' : 'fixed';
  const start = kind === 'fixed' ? input?.StartTime : null;
  const end = kind === 'fixed' ? input?.EndTime : null;
  if (kind === 'fixed' && (!isHhmm(start) || !isHhmm(end))) throw httpError('Nhập giờ vào / giờ ra dạng HH:mm');
  if (kind === 'fixed' && start === end) throw httpError('Giờ vào và giờ ra không được trùng nhau');
  const days = (Array.isArray(input?.WeekDays) ? input.WeekDays : []).map(Number).filter((d: number) => d >= 1 && d <= 7);
  if (!days.length) throw httpError('Chọn ít nhất 1 ngày áp dụng');
  // Nghỉ giữa ca: cả 2 giờ cùng có, nằm trong ca → số phút nghỉ = độ dài khung nghỉ
  let breakStart: string | null = null;
  let breakEnd: string | null = null;
  if (kind === 'fixed' && (input?.BreakStart || input?.BreakEnd)) {
    if (!isHhmm(input?.BreakStart) || !isHhmm(input?.BreakEnd)) throw httpError('Nhập giờ nghỉ giữa ca dạng HH:mm (cả bắt đầu và kết thúc)');
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const rel = (t: string) => (toMin(t) - toMin(start) + 1440) % 1440;
    const span = rel(end) || 1440;
    const bs = rel(input.BreakStart);
    const be = rel(input.BreakEnd);
    if (!(bs > 0 && be > bs && be < span)) throw httpError('Giờ nghỉ giữa ca phải nằm trong ca và giờ kết thúc sau giờ bắt đầu');
    breakStart = input.BreakStart;
    breakEnd = input.BreakEnd;
    input = { ...input, BreakMinutes: be - bs };
  }
  const dup = await executeQuery<any>('SELECT Id FROM HrShifts WHERE Code = @Code AND Id <> @Id', {
    Code: { type: sql.NVarChar(20), value: code },
    Id: { type: sql.Int, value: id },
  });
  if (dup.length) throw httpError(`Mã ca "${code}" đã có`);
  const units = Math.min(3, Math.max(0, Math.round(Number(input?.WorkUnits ?? 1) * 100) / 100));
  const P = {
    Id: { type: sql.Int, value: id },
    Code: { type: sql.NVarChar(20), value: code },
    Name: { type: sql.NVarChar(100), value: name },
    Kind: { type: sql.VarChar(10), value: kind },
    StartTime: { type: sql.Char(5), value: start },
    EndTime: { type: sql.Char(5), value: end },
    BreakMinutes: { type: sql.Int, value: kind === 'fixed' ? int(input?.BreakMinutes, 0, 600, 0) : 0 },
    BreakStart: { type: sql.Char(5), value: breakStart },
    BreakEnd: { type: sql.Char(5), value: breakEnd },
    WorkUnits: { type: sql.Decimal(4, 2), value: Number.isFinite(units) ? units : 1 },
    LateGraceMin: { type: sql.Int, value: int(input?.LateGraceMin, 0, 120, 5) },
    EarlyGraceMin: { type: sql.Int, value: int(input?.EarlyGraceMin, 0, 120, 5) },
    CheckinBeforeMin: { type: sql.Int, value: int(input?.CheckinBeforeMin, 0, 360, 60) },
    WeekDays: { type: sql.VarChar(30), value: JSON.stringify(Array.from(new Set(days)).sort()) },
    Color: { type: sql.VarChar(20), value: str(input?.Color, 20) || 'orange' },
    NoPunch: { type: sql.Bit, value: kind === 'fixed' && input?.NoPunch ? 1 : 0 },
    IsActive: { type: sql.Bit, value: input?.IsActive === false ? 0 : 1 },
    By: { type: sql.NVarChar(100), value: actor },
  };
  let newId = id;
  if (id) {
    const rows = await executeQuery<any>(
      `UPDATE HrShifts SET Code=@Code, Name=@Name, Kind=@Kind, StartTime=@StartTime, EndTime=@EndTime, BreakMinutes=@BreakMinutes, BreakStart=@BreakStart, BreakEnd=@BreakEnd,
         WorkUnits=@WorkUnits, LateGraceMin=@LateGraceMin, EarlyGraceMin=@EarlyGraceMin, CheckinBeforeMin=@CheckinBeforeMin,
         WeekDays=@WeekDays, Color=@Color, IsActive=@IsActive, NoPunch=@NoPunch, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME()
       OUTPUT inserted.Id WHERE Id=@Id`,
      P
    );
    if (!rows.length) throw httpError('Không tìm thấy ca', 404);
  } else {
    const rows = await executeQuery<any>(
      `INSERT INTO HrShifts (Code, Name, Kind, StartTime, EndTime, BreakMinutes, BreakStart, BreakEnd, WorkUnits, LateGraceMin, EarlyGraceMin, CheckinBeforeMin, WeekDays, Color, IsActive, NoPunch, CreatedBy)
       OUTPUT inserted.Id VALUES (@Code, @Name, @Kind, @StartTime, @EndTime, @BreakMinutes, @BreakStart, @BreakEnd, @WorkUnits, @LateGraceMin, @EarlyGraceMin, @CheckinBeforeMin, @WeekDays, @Color, @IsActive, @NoPunch, @By)`,
      P
    );
    newId = Number(rows[0].Id);
  }
  await logAudit(actor, actor, id ? 'update' : 'create', 'HrShift', String(newId), `${code} ${name} ${start || ''}-${end || ''}${breakStart ? ` nghỉ ${breakStart}-${breakEnd}` : ''}${kind === 'fixed' && input?.NoPunch ? ' · không cần chấm công' : ''}`);
  const rows = await executeQuery<any>('SELECT * FROM HrShifts WHERE Id=@Id', { Id: { type: sql.Int, value: newId } });
  return mapShift(rows[0]);
}

export async function deleteShift(id: number, actor: string): Promise<'deleted' | 'deactivated'> {
  await ensureHrSchema();
  const used = await executeQuery<any>('SELECT TOP 1 1 AS X FROM HrPunches WHERE ShiftId = @Id', { Id: { type: sql.Int, value: id } });
  if (used.length) {
    await executeNonQuery('UPDATE HrShifts SET IsActive = 0, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE Id=@Id', {
      Id: { type: sql.Int, value: id },
      By: { type: sql.NVarChar(100), value: actor },
    });
    await logAudit(actor, actor, 'update', 'HrShift', String(id), 'Ngừng dùng ca');
    return 'deactivated';
  }
  await executeNonQuery('DELETE FROM HrShifts WHERE Id=@Id', { Id: { type: sql.Int, value: id } });
  await logAudit(actor, actor, 'delete', 'HrShift', String(id), 'Xoá ca');
  return 'deleted';
}

// ───────────────────────── Nhân viên ─────────────────────────

function mapEmployee(r: any, groups: Map<number, string[]>): HrEmployee {
  const configured = r.HrUserId !== null && r.HrUserId !== undefined;
  const type = (EMPLOYMENT_TYPES as readonly string[]).includes(r.EmploymentType) ? (r.EmploymentType as EmploymentType) : 'fulltime';
  return {
    UserId: Number(r.Id),
    Username: r.Username || '',
    FullName: r.FullName || '',
    Name: String(r.FullName || r.Username || '').trim(),
    Role: r.Role || '',
    Position: r.Position || '',
    Phone: r.Phone || '',
    AvatarUrl: r.AvatarUrl || null,
    Configured: configured,
    NotStaff: !!r.HrExcluded,
    Enabled: configured && !!r.Enabled && !r.HrExcluded,
    EmployeeCode: r.EmployeeCode || '',
    Department: r.Department || '',
    EmploymentType: type,
    StartDate: r.StartDate ? new Date(r.StartDate).toISOString().slice(0, 10) : null,
    ShiftIds: parseIdList(r.ShiftIds) || [],
    LocationIds: parseIdList(r.LocationIds),
    Note: r.Note || '',
    Groups: groups.get(Number(r.Id)) || [],
    UpdatedBy: r.HrUpdatedBy || null,
    UpdatedAt: iso(r.HrUpdatedAt),
    Birthday: d10(r.Birthday),
    Email: r.Email || '',
    Address: r.Address || '',
    Gender: r.Gender || '',
    IdNumber: r.IdNumber || '',
    IdIssueDate: d10(r.IdIssueDate),
    IdIssuePlace: r.IdIssuePlace || '',
    TaxCode: r.TaxCode || '',
    BankName: r.BankName || '',
    BankAccount: r.BankAccount || '',
    BankHolder: r.BankHolder || '',
    EmergencyName: r.EmergencyName || '',
    EmergencyPhone: r.EmergencyPhone || '',
    ContractNo: r.ContractNo || '',
    ContractStart: d10(r.ContractStart),
    ContractEnd: d10(r.ContractEnd),
    EndDate: d10(r.EndDate),
    Profile: normalizeProfile(parseJson(r.Profile, {})),
    Salary: parseSalary(r),
  };
}

const d10 = (v: any): string | null => (v ? new Date(v).toISOString().slice(0, 10) : null);

async function loadGroupNames(): Promise<Map<number, string[]>> {
  await ensureGroupSchema();
  const rows = await executeQuery<any>(
    `SELECT m.UserId, g.Name FROM ProductionGroupMembers m JOIN ProductionGroups g ON g.Id = m.GroupId WHERE g.IsActive = 1 ORDER BY g.Name`
  );
  const map = new Map<number, string[]>();
  for (const r of rows) {
    const k = Number(r.UserId);
    map.set(k, [...(map.get(k) || []), r.Name]);
  }
  return map;
}

const EMP_SELECT = `SELECT u.Id, u.Username, u.FullName, u.Role, u.HrExcluded, u.Position, u.Phone, u.AvatarUrl, u.Birthday, u.Email, u.Address,
    e.UserId AS HrUserId, e.Enabled, e.EmployeeCode, e.Department, e.EmploymentType, e.StartDate, e.ShiftIds, e.LocationIds, e.Note,
    e.UpdatedBy AS HrUpdatedBy, e.UpdatedAt AS HrUpdatedAt,
    e.SalaryType, e.BaseSalary, e.HourlyRate, e.Allowances, e.InsuranceSalary, e.Gender, e.IdNumber, e.IdIssueDate, e.IdIssuePlace,
    e.TaxCode, e.BankName, e.BankAccount, e.BankHolder, e.EmergencyName, e.EmergencyPhone, e.ContractNo, e.ContractStart, e.ContractEnd, e.EndDate, e.Profile, e.Dependents, e.LifeInsurance
  FROM Users u LEFT JOIN HrEmployees e ON e.UserId = u.Id`;

/** Bỏ thông tin lương khi người xem không có quyền Bảng lương. */
export function stripSalary(e: HrEmployee): HrEmployee {
  const { Salary: _s, ...rest } = e;
  void _s;
  return rest;
}

export async function listEmployees(): Promise<HrEmployee[]> {
  await Promise.all([ensureHrSchema(), ensureProfileColumns()]);
  const [rows, groups] = await Promise.all([executeQuery<any>(`${EMP_SELECT} ORDER BY u.FullName, u.Username`), loadGroupNames()]);
  return rows.map((r) => mapEmployee(r, groups));
}

export async function getEmployee(userId: number): Promise<HrEmployee | null> {
  await Promise.all([ensureHrSchema(), ensureProfileColumns()]);
  const rows = await executeQuery<any>(`${EMP_SELECT} WHERE u.Id = @Id`, { Id: { type: sql.Int, value: userId } });
  if (!rows[0]) return null;
  return mapEmployee(rows[0], await loadGroupNames());
}

/** Có được chấm công không (đã thiết lập + bật) — dùng cho ô Chấm công trên app. */
export async function isAttendanceEnabled(userId: number): Promise<boolean> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    'SELECT e.Enabled, u.HrExcluded FROM HrEmployees e JOIN Users u ON u.Id = e.UserId WHERE e.UserId = @Id',
    { Id: { type: sql.Int, value: userId } }
  );
  return !!rows[0]?.Enabled && !rows[0]?.HrExcluded;
}

export async function saveEmployee(userId: number, input: any, actor: string, opts: { canSalary?: boolean } = {}): Promise<HrEmployee> {
  await ensureHrSchema();
  const before = await getEmployee(userId);
  if (!before) throw httpError('Không tìm thấy tài khoản', 404);
  const shiftIds = parseIdList(Array.isArray(input?.ShiftIds) ? input.ShiftIds : []) || [];
  const locationIds = input?.LocationIds === null || input?.LocationIds === undefined ? null : parseIdList(input.LocationIds) || [];
  const type = (EMPLOYMENT_TYPES as readonly string[]).includes(input?.EmploymentType) ? input.EmploymentType : 'fulltime';
  const enabled = input?.Enabled === undefined ? true : !!input.Enabled;
  if (enabled && !shiftIds.length) throw httpError('Chọn ít nhất 1 ca làm việc cho nhân viên');
  if (shiftIds.length) {
    const ok = await executeQuery<any>(`SELECT Id FROM HrShifts WHERE Id IN (${shiftIds.join(',')})`);
    if (ok.length !== shiftIds.length) throw httpError('Có ca không tồn tại');
    const p = findOverlap((await listShifts({ includeInactive: true })).filter((s) => shiftIds.includes(s.Id)), true);
    if (p) throw httpError(overlapMessage(p));
  }
  const P = {
    U: { type: sql.Int, value: userId },
    Enabled: { type: sql.Bit, value: enabled ? 1 : 0 },
    Code: { type: sql.NVarChar(30), value: str(input?.EmployeeCode, 30) || null },
    Dept: { type: sql.NVarChar(100), value: str(input?.Department, 100) || null },
    Type: { type: sql.VarChar(20), value: type },
    Start: { type: sql.Date, value: isDateStr(input?.StartDate) ? input.StartDate : null },
    Shifts: { type: sql.NVarChar(500), value: JSON.stringify(shiftIds) },
    Locs: { type: sql.NVarChar(500), value: locationIds === null ? null : JSON.stringify(locationIds) },
    Note: { type: sql.NVarChar(500), value: str(input?.Note, 500) || null },
    By: { type: sql.NVarChar(100), value: actor },
  };
  await executeNonQuery(
    `IF EXISTS (SELECT 1 FROM HrEmployees WHERE UserId=@U)
       UPDATE HrEmployees SET Enabled=@Enabled, EmployeeCode=@Code, Department=@Dept, EmploymentType=@Type, StartDate=@Start,
         ShiftIds=@Shifts, LocationIds=@Locs, Note=@Note, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE UserId=@U
     ELSE
       INSERT INTO HrEmployees (UserId, Enabled, EmployeeCode, Department, EmploymentType, StartDate, ShiftIds, LocationIds, Note, UpdatedBy, UpdatedAt)
       VALUES (@U, @Enabled, @Code, @Dept, @Type, @Start, @Shifts, @Locs, @Note, @By, SYSUTCDATETIME())`,
    P
  );
  await saveProfileAndSalary(userId, input, actor, !!opts.canSalary, before);
  const after = (await getEmployee(userId))!;
  const changes: string[] = [];
  if (before.Enabled !== after.Enabled) changes.push(after.Enabled ? 'bật chấm công' : 'tắt chấm công');
  if (before.ShiftIds.join(',') !== after.ShiftIds.join(',')) changes.push(`ca: [${before.ShiftIds}] → [${after.ShiftIds}]`);
  if (JSON.stringify(before.LocationIds) !== JSON.stringify(after.LocationIds)) changes.push('đổi địa điểm');
  if (before.Department !== after.Department) changes.push(`bộ phận: ${before.Department || '—'} → ${after.Department || '—'}`);
  if (before.EmploymentType !== after.EmploymentType) changes.push(`loại: ${before.EmploymentType} → ${after.EmploymentType}`);
  if (before.Configured && (before.StartDate !== after.StartDate || before.EndDate !== after.EndDate)) {
    changes.push(`vào làm ${before.StartDate || '—'} → ${after.StartDate || '—'}; nghỉ việc ${before.EndDate || '—'} → ${after.EndDate || '—'}`);
    // Sửa ngày trong form hồ sơ cũng ghi lịch sử trạng thái
    const kind: StatusKind = after.EndDate && after.EndDate !== before.EndDate ? 'resign' : before.EndDate && !after.EndDate ? (after.StartDate !== before.StartDate ? 'rejoin' : 'cancel') : 'start';
    const eff = kind === 'resign' ? after.EndDate : kind === 'cancel' ? before.EndDate : after.StartDate;
    if (eff) {
      await executeNonQuery(
        `INSERT INTO HrStatusHistory (UserId, Kind, EffectiveDate, Reason, PrevStartDate, PrevEndDate, CreatedBy)
         VALUES (@U, @K, @D, @R, @PS, @PE, @By)`,
        {
          U: { type: sql.Int, value: userId },
          K: { type: sql.VarChar(10), value: kind },
          D: { type: sql.Date, value: eff },
          R: { type: sql.NVarChar(500), value: 'Sửa trong hồ sơ nhân viên' },
          PS: { type: sql.Date, value: before.StartDate },
          PE: { type: sql.Date, value: before.EndDate },
          By: { type: sql.NVarChar(100), value: actor },
        }
      );
    }
  }
  await logAudit(actor, actor, before.Configured ? 'update' : 'create', 'HrEmployee', String(userId), `${after.Name}${changes.length ? ' | ' + changes.join('; ') : ''}`);
  return after;
}

/** Hồ sơ (CCCD, ngân hàng...; hợp đồng ghi riêng ở lib/hr/contracts.ts) + ngày sinh / SĐT / địa chỉ trên Users + lương (khi có quyền). */
async function saveProfileAndSalary(userId: number, input: any, actor: string, canSalary: boolean, before: HrEmployee) {
  const date = (v: unknown) => (isDateStr(v) ? v : null);
  const has = (k: string) => input && Object.prototype.hasOwnProperty.call(input, k);
  if (['Gender', 'IdNumber', 'BankAccount', 'EmergencyName', 'EndDate'].some(has)) {
    await executeNonQuery(
      `UPDATE HrEmployees SET Gender=@G, IdNumber=@IdN, IdIssueDate=@IdD, IdIssuePlace=@IdP, TaxCode=@Tax, BankName=@BN, BankAccount=@BA,
         BankHolder=@BH, EmergencyName=@EN, EmergencyPhone=@EP, EndDate=@End
       WHERE UserId=@U`,
      {
        U: { type: sql.Int, value: userId },
        G: { type: sql.VarChar(10), value: ['male', 'female', 'other'].includes(input.Gender) ? input.Gender : null },
        IdN: { type: sql.NVarChar(20), value: str(input.IdNumber, 20) || null },
        IdD: { type: sql.Date, value: date(input.IdIssueDate) },
        IdP: { type: sql.NVarChar(100), value: str(input.IdIssuePlace, 100) || null },
        Tax: { type: sql.NVarChar(20), value: str(input.TaxCode, 20) || null },
        BN: { type: sql.NVarChar(100), value: str(input.BankName, 100) || null },
        BA: { type: sql.NVarChar(30), value: str(input.BankAccount, 30) || null },
        BH: { type: sql.NVarChar(100), value: str(input.BankHolder, 100) || null },
        EN: { type: sql.NVarChar(100), value: str(input.EmergencyName, 100) || null },
        EP: { type: sql.NVarChar(20), value: str(input.EmergencyPhone, 20) || null },
        End: { type: sql.Date, value: date(input.EndDate) },
      }
    );
  }
  if (has('Profile')) {
    await executeNonQuery('UPDATE HrEmployees SET Profile=@P WHERE UserId=@U', {
      U: { type: sql.Int, value: userId },
      P: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(normalizeProfile(input.Profile)) },
    });
  }
  if (has('Email') || has('Position') || has('AvatarUrl')) {
    const avatar = has('AvatarUrl')
      ? typeof input.AvatarUrl === 'string' && input.AvatarUrl.startsWith('/api/chat/files/') ? input.AvatarUrl.slice(0, 500) : null
      : before.AvatarUrl;
    await executeNonQuery('UPDATE Users SET Email=@E, Position=@Pos, AvatarUrl=@Av WHERE Id=@U', {
      U: { type: sql.Int, value: userId },
      E: { type: sql.NVarChar(200), value: has('Email') ? str(input.Email, 200) || null : before.Email || null },
      Pos: { type: sql.NVarChar(100), value: has('Position') ? str(input.Position, 100) || null : before.Position || null },
      Av: { type: sql.NVarChar(500), value: avatar },
    });
  }
  if (has('Birthday') || has('Phone') || has('Address')) {
    await executeNonQuery('UPDATE Users SET Birthday=@B, Phone=@P, Address=@A WHERE Id=@U', {
      U: { type: sql.Int, value: userId },
      B: { type: sql.Date, value: has('Birthday') ? date(input.Birthday) : before.Birthday },
      P: { type: sql.NVarChar(30), value: has('Phone') ? str(input.Phone, 20) || null : before.Phone || null },
      A: { type: sql.NVarChar(500), value: has('Address') ? str(input.Address, 300) || null : before.Address || null },
    });
  }
  if (canSalary && input?.Salary && typeof input.Salary === 'object') {
    const sal = parseSalary(input.Salary);
    await executeNonQuery(
      `UPDATE HrEmployees SET SalaryType=@T, BaseSalary=@B, HourlyRate=@H, Allowances=@A, InsuranceSalary=@I, Dependents=@Dep, LifeInsurance=@Life WHERE UserId=@U`,
      {
        U: { type: sql.Int, value: userId },
        T: { type: sql.VarChar(10), value: sal.SalaryType },
        B: { type: sql.Decimal(18, 0), value: Math.round(sal.BaseSalary) },
        H: { type: sql.Decimal(18, 0), value: Math.round(sal.HourlyRate) },
        A: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(sal.Allowances) },
        I: { type: sql.Decimal(18, 0), value: Math.round(sal.InsuranceSalary) },
        Dep: { type: sql.Int, value: sal.Dependents },
        Life: { type: sql.Decimal(18, 0), value: Math.round(sal.LifeInsurance) },
      }
    );
    const b = before.Salary;
    if (b && (b.SalaryType !== sal.SalaryType || b.BaseSalary !== sal.BaseSalary || b.HourlyRate !== sal.HourlyRate || b.InsuranceSalary !== sal.InsuranceSalary)) {
      await logAudit(actor, actor, 'update', 'HrSalary', String(userId),
        `${before.Name}: ${b.SalaryType} ${b.BaseSalary}/${b.HourlyRate} BH ${b.InsuranceSalary} → ${sal.SalaryType} ${sal.BaseSalary}/${sal.HourlyRate} BH ${sal.InsuranceSalary}`);
    }
  }
}

/**
 * Thêm nhân viên mới = tạo tài khoản đăng nhập (`Users`) rồi lưu hồ sơ `HrEmployees`.
 * Quyền kiểm tra ở route (Thêm `Menu_HR` + Thêm `Menu_Users`).
 */
export async function createEmployee(input: any, actor: string, opts: { canSalary?: boolean; actorRole: string }): Promise<HrEmployee> {
  const acc = input?.Account || {};
  const username = str(acc.Username, 50);
  const fullName = str(input?.FullName, 255);
  if (!fullName) throw httpError('Nhập họ và tên');
  if (!/^[A-Za-z0-9._@-]{3,50}$/.test(username)) throw httpError('Tên đăng nhập 3–50 ký tự, chỉ gồm chữ không dấu, số và . _ @ -');
  const role = str(acc.Role, 20) || UNASSIGNED_ROLE;
  if (role === 'admin' && opts.actorRole !== 'admin') throw httpError('Chỉ quản trị viên được tạo tài khoản quản trị', 403);
  // Kiểm tra trước khi tạo tài khoản → lỗi hồ sơ không để lại tài khoản "mồ côi"
  if (input?.Enabled !== false && !(parseIdList(Array.isArray(input?.ShiftIds) ? input.ShiftIds : []) || []).length) {
    throw httpError('Chọn ít nhất 1 ca làm việc (hoặc tích "Không yêu cầu chấm công")');
  }
  {
    const ids = parseIdList(Array.isArray(input?.ShiftIds) ? input.ShiftIds : []) || [];
    const p = findOverlap((await listShifts({ includeInactive: true })).filter((s) => ids.includes(s.Id)), true);
    if (p) throw httpError(overlapMessage(p));
  }
  const dup = await executeQuery<any>('SELECT Id FROM Users WHERE Username = @U', { U: { type: sql.NVarChar(50), value: username } });
  if (dup.length) throw httpError(`Tên đăng nhập "${username}" đã có`);
  const { saveUser } = await import('@/lib/users/userService');
  await saveUser({ Username: username, FullName: fullName, Role: role as any }, String(acc.Password || ''), actor);
  const rows = await executeQuery<any>('SELECT Id FROM Users WHERE Username = @U', { U: { type: sql.NVarChar(50), value: username } });
  const id = Number(rows[0]?.Id);
  if (!id) throw httpError('Không tạo được tài khoản', 500);
  return saveEmployee(id, input, actor, { canSalary: opts.canSalary });
}

// ───────────────────────── Trạng thái làm việc (vào làm / nghỉ việc) ─────────────────────────

export type StatusKind = 'start' | 'rejoin' | 'resign' | 'cancel';
export const STATUS_KIND_LABELS: Record<StatusKind, string> = {
  start: 'Bắt đầu đi làm',
  rejoin: 'Đi làm lại',
  resign: 'Nghỉ việc',
  cancel: 'Huỷ nghỉ việc',
};

export interface HrStatusEntry {
  Id: number;
  Kind: StatusKind;
  KindLabel: string;
  EffectiveDate: string;
  Reason: string;
  PrevStartDate: string | null;
  PrevEndDate: string | null;
  CreatedBy: string;
  CreatedAt: string;
}

export async function listStatusHistory(userId: number): Promise<HrStatusEntry[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>('SELECT * FROM HrStatusHistory WHERE UserId = @U ORDER BY CreatedAt DESC, Id DESC', {
    U: { type: sql.Int, value: userId },
  });
  return rows.map((r) => {
    const kind = (r.Kind in STATUS_KIND_LABELS ? r.Kind : 'start') as StatusKind;
    return {
      Id: Number(r.Id),
      Kind: kind,
      KindLabel: STATUS_KIND_LABELS[kind],
      EffectiveDate: d10(r.EffectiveDate) || '',
      Reason: r.Reason || '',
      PrevStartDate: d10(r.PrevStartDate),
      PrevEndDate: d10(r.PrevEndDate),
      CreatedBy: r.CreatedBy || '',
      CreatedAt: new Date(r.CreatedAt).toISOString(),
    };
  });
}

/**
 * Đánh dấu tài khoản KHÔNG phải nhân sự (tài khoản máy chung, máy POS...) — cột `Users.HrExcluded`.
 * Không xoá gì: chỉ ẩn khỏi bảng công, bảng lương, lịch ca, gắn mã chấm công và chặn chấm công. Bỏ đánh dấu = như cũ.
 */
export async function setNotStaff(userIds: number[], notStaff: boolean, actor: string): Promise<number> {
  await ensureHrSchema();
  const ids = Array.from(new Set(userIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))).slice(0, 500);
  if (!ids.length) throw httpError('Chưa chọn tài khoản');
  const rows = await executeQuery<any>(
    `SELECT Id, ISNULL(NULLIF(FullName, ''), Username) AS Name FROM Users WHERE Id IN (${ids.join(',')}) AND HrExcluded <> @V`,
    { V: { type: sql.Bit, value: notStaff ? 1 : 0 } }
  );
  if (!rows.length) return 0;
  await executeNonQuery(`UPDATE Users SET HrExcluded = @V WHERE Id IN (${rows.map((r) => Number(r.Id)).join(',')})`, {
    V: { type: sql.Bit, value: notStaff ? 1 : 0 },
  });
  for (const r of rows) {
    await logAudit(actor, actor, 'update', 'HrEmployee', String(r.Id),
      `${r.Name} | ${notStaff ? 'Đánh dấu KHÔNG phải nhân sự (bỏ khỏi bảng công, bảng lương)' : 'Bỏ đánh dấu không phải nhân sự'}`);
  }
  return rows.length;
}

/**
 * Cập nhật trạng thái làm việc:
 *  - `working` + `date`: đi làm từ ngày `date` (ghi `StartDate`, xoá `EndDate`). Đang nghỉ việc → ghi "Đi làm lại".
 *  - `resign` + `date`: nghỉ việc, `date` = ngày làm việc CUỐI (`EndDate`). Sau ngày này không chấm công / gửi đơn được,
 *    không tính lương các tháng sau, không nhắc chấm công.
 *  - `cancel`: huỷ ngày nghỉ việc đã ghi (nhập nhầm / ở lại) — giữ nguyên ngày vào làm.
 * Mỗi lần ghi 1 dòng `HrStatusHistory` (kèm ngày cũ) + AuditLog.
 */
export async function setEmployeeStatus(userId: number, input: any, actor: string): Promise<HrEmployee> {
  await ensureHrSchema();
  const before = await getEmployee(userId);
  if (!before) throw httpError('Không tìm thấy tài khoản', 404);
  if (!before.Configured) throw httpError('Nhân viên chưa có hồ sơ nhân sự — mở "Sửa hồ sơ" để thiết lập trước');
  const action = String(input?.action || '');
  const reason = str(input?.reason, 500);
  const date = isDateStr(input?.date) ? String(input.date) : null;

  let kind: StatusKind;
  let start = before.StartDate;
  let end = before.EndDate;
  let effective: string;
  if (action === 'working') {
    if (!date) throw httpError('Chọn ngày bắt đầu đi làm');
    kind = before.EndDate ? 'rejoin' : 'start';
    if (kind === 'rejoin' && before.EndDate && date <= before.EndDate) {
      throw httpError(`Ngày đi làm lại phải sau ngày nghỉ việc ${before.EndDate.split('-').reverse().join('/')} — nếu ghi nhầm ngày nghỉ, chọn "Huỷ nghỉ việc"`);
    }
    start = date;
    end = null;
    effective = date;
  } else if (action === 'resign') {
    if (!date) throw httpError('Chọn ngày nghỉ việc');
    if (before.StartDate && date < before.StartDate) throw httpError('Ngày nghỉ việc không được trước ngày vào làm');
    if (!reason) throw httpError('Nhập lý do nghỉ việc');
    kind = 'resign';
    end = date;
    effective = date;
  } else if (action === 'cancel') {
    if (!before.EndDate) throw httpError('Nhân viên chưa có ngày nghỉ việc');
    kind = 'cancel';
    end = null;
    effective = before.EndDate;
  } else {
    throw httpError('Thao tác không hợp lệ');
  }

  await executeNonQuery(
    `UPDATE HrEmployees SET StartDate=@S, EndDate=@E, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE UserId=@U;
     INSERT INTO HrStatusHistory (UserId, Kind, EffectiveDate, Reason, PrevStartDate, PrevEndDate, CreatedBy)
     VALUES (@U, @K, @D, @R, @PS, @PE, @By);`,
    {
      U: { type: sql.Int, value: userId },
      S: { type: sql.Date, value: start },
      E: { type: sql.Date, value: end },
      K: { type: sql.VarChar(10), value: kind },
      D: { type: sql.Date, value: effective },
      R: { type: sql.NVarChar(500), value: reason || null },
      PS: { type: sql.Date, value: before.StartDate },
      PE: { type: sql.Date, value: before.EndDate },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  const vn = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—');
  await logAudit(actor, actor, 'update', 'HrEmployee', String(userId),
    `${before.Name} | ${STATUS_KIND_LABELS[kind]} ${vn(effective)} (vào làm ${vn(before.StartDate)} → ${vn(start)}; nghỉ việc ${vn(before.EndDate)} → ${vn(end)})${reason ? ` — ${reason}` : ''}`);
  return (await getEmployee(userId))!;
}

/**
 * Đổi họ tên / tên đăng nhập từ hồ sơ nhân viên. Tên hiển thị (FullName || Username) dùng để khớp người được giao việc bếp,
 * người phụ trách chat, thiết bị nhận thông báo → đổi tên thì cập nhật luôn các chỗ đó (chỗ nào lỗi bỏ qua).
 * Quyền: họ tên = Sửa `Menu_HR` (route); tên đăng nhập = thêm Sửa `Menu_Users` (`canUsername`). Chỉ admin sửa tài khoản admin.
 */
export async function renameEmployeeAccount(
  userId: number,
  input: { FullName?: unknown; Username?: unknown },
  actor: string,
  opts: { canUsername: boolean; actorRole: string }
): Promise<boolean> {
  const rows = await executeQuery<any>('SELECT Id, Username, FullName, Role FROM Users WHERE Id = @Id', { Id: { type: sql.Int, value: userId } });
  const u = rows[0];
  if (!u) throw httpError('Không tìm thấy tài khoản', 404);
  const oldFull = String(u.FullName || '');
  const oldUser = String(u.Username || '');
  const fullName = input.FullName === undefined ? oldFull : str(input.FullName, 255);
  const username = input.Username === undefined ? oldUser : str(input.Username, 50);
  if (fullName === oldFull && username === oldUser) return false;
  if (u.Role === 'admin' && opts.actorRole !== 'admin') throw httpError('Chỉ quản trị viên được sửa tài khoản quản trị', 403);
  if (!fullName) throw httpError('Nhập họ và tên');
  if (username !== oldUser) {
    if (!opts.canUsername) throw httpError('Cần quyền Sửa ở Quản trị → Người dùng để đổi tên đăng nhập', 403);
    if (!/^[A-Za-z0-9._@-]{3,50}$/.test(username)) throw httpError('Tên đăng nhập 3–50 ký tự, chỉ gồm chữ không dấu, số và . _ @ -');
    const dup = await executeQuery<any>('SELECT Id FROM Users WHERE Username = @U AND Id <> @Id', {
      U: { type: sql.NVarChar(50), value: username },
      Id: { type: sql.Int, value: userId },
    });
    if (dup.length) throw httpError(`Tên đăng nhập "${username}" đã có`);
  }
  await executeNonQuery('UPDATE Users SET FullName = @F, Username = @U, UpdatedBy = @By, UpdatedAt = GETDATE() WHERE Id = @Id', {
    F: { type: sql.NVarChar(255), value: fullName },
    U: { type: sql.NVarChar(50), value: username },
    By: { type: sql.NVarChar(100), value: actor },
    Id: { type: sql.Int, value: userId },
  });

  // Tên hiển thị đổi → cập nhật các chỗ lưu tên dạng chữ
  const oldName = oldFull || oldUser;
  const newName = fullName || username;
  if (oldName && oldName !== newName) {
    const N = { O: { type: sql.NVarChar(100), value: oldName }, N: { type: sql.NVarChar(100), value: newName } };
    const updates = [
      `UPDATE ProductionTasks SET AssignedTo = @N WHERE AssignedTo = @O AND Status NOT IN ('cancelled')`,
      `UPDATE ProductionTaskHelpers SET UserName = @N WHERE UserName = @O`,
      `UPDATE ProductionViolationTargets SET UserName = @N WHERE UserName = @O`,
      `UPDATE ProductionViolations SET ResponsibleUser = @N WHERE ResponsibleUser = @O`,
      `UPDATE ChatThreads SET AssignedTo = @N WHERE AssignedTo = @O`,
      `UPDATE ChatPushSubscriptions SET UserName = @N WHERE UserName = @O`,
      `UPDATE ProductionPushDevices SET UserName = @N WHERE UserName = @O`,
      `UPDATE HrPunches SET UserName = @N WHERE UserId = ${Number(userId)}`,
    ];
    for (const q of updates) await executeNonQuery(q, N).catch(() => {});
  }
  const changes: string[] = [];
  if (fullName !== oldFull) changes.push(`họ tên: ${oldFull || '—'} → ${fullName}`);
  if (username !== oldUser) changes.push(`tên đăng nhập: ${oldUser} → ${username}`);
  await logAudit(actor, actor, 'update', 'User', String(userId), `Sửa từ hồ sơ nhân viên | ${changes.join('; ')}`);
  return true;
}
