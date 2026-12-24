import type { HrProfileExt } from '@/lib/hr/profileShape';
import type { PaySheetData } from '@/lib/hr/payroll';
export type { PaySheetData };
// Kiểu dữ liệu phía web — khớp src/lib/hr/config.ts + punch.ts
export type PunchMethod = 'gps' | 'wifi' | 'qr' | 'photo';

export interface HrLocation {
  Id: number;
  Name: string;
  Address: string;
  Lat: number | null;
  Lng: number | null;
  RadiusM: number;
  Wifi: { ssid: string; bssid: string }[];
  Methods: PunchMethod[];
  RequireSelfie: boolean;
  IsActive: boolean;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

export interface HrShift {
  Id: number;
  Code: string;
  Name: string;
  Kind: 'fixed' | 'flex';
  StartTime: string | null;
  EndTime: string | null;
  BreakMinutes: number;
  BreakStart: string | null;
  BreakEnd: string | null;
  WorkUnits: number;
  LateGraceMin: number;
  EarlyGraceMin: number;
  CheckinBeforeMin: number;
  WeekDays: number[];
  Color: string;
  IsActive: boolean;
  /** Ca không cần chấm công — ngày áp dụng tự tính đủ công. */
  NoPunch?: boolean;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

export type EmploymentType = 'fulltime' | 'parttime' | 'probation' | 'seasonal' | 'intern' | 'collaborator' | 'apprentice' | 'outsourced';

export interface HrEmployee {
  UserId: number;
  Username: string;
  FullName: string;
  Name: string;
  Role: string;
  Position: string;
  Phone: string;
  AvatarUrl: string | null;
  Configured: boolean;
  /** Không phải nhân sự (tài khoản máy chung...) → không có trong bảng công, bảng lương. */
  NotStaff?: boolean;
  Enabled: boolean;
  EmployeeCode: string;
  Department: string;
  EmploymentType: EmploymentType;
  StartDate: string | null;
  /** Ngày làm việc cuối (nghỉ việc). */
  EndDate?: string | null;
  ShiftIds: number[];
  LocationIds: number[] | null;
  Note: string;
  Groups: string[];
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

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
}

export interface AttendanceDay {
  UserId: number;
  UserName: string;
  WorkDate: string;
  FirstIn: string | null;
  LastOut: string | null;
  Minutes: number;
  LateMinutes: number;
  EarlyMinutes: number;
  Punches: number;
  Shifts: string[];
  MissingOut: boolean;
  OffShift: boolean;
}

export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  fulltime: 'Chính thức',
  parttime: 'Part-time',
  probation: 'Thử việc',
  seasonal: 'Thời vụ',
  intern: 'Thực tập',
  collaborator: 'Cộng tác viên',
  apprentice: 'Học việc',
  outsourced: 'Thuê ngoài',
};

/** Mô tả loại hình nhân sự (thẻ chọn ở hồ sơ nhân viên), theo thứ tự hiển thị. */
export const EMPLOYMENT_DESC: [EmploymentType, string][] = [
  ['probation', 'Đang trong thời gian thử việc trước khi ký hợp đồng chính thức.'],
  ['fulltime', 'Nhân sự chính thức của doanh nghiệp.'],
  ['intern', 'Sinh viên thực tập, học hỏi và tích luỹ kinh nghiệm thực tế.'],
  ['collaborator', 'Hợp tác không thường xuyên, theo thoả thuận hoặc theo việc.'],
  ['apprentice', 'Học nghề, được đào tạo trực tiếp tại tiệm trước khi làm chính thức.'],
  ['outsourced', 'Thuê ngoài qua đơn vị cung ứng lao động.'],
  ['seasonal', 'Làm theo mùa vụ hoặc một công việc trong thời gian ngắn.'],
  ['parttime', 'Làm bán thời gian, không theo giờ hành chính đầy đủ.'],
];

export const METHOD_LABELS: Record<PunchMethod | 'manual' | 'device' | 'auto', string> = {
  gps: 'GPS',
  wifi: 'Wi-Fi',
  qr: 'Mã QR',
  photo: 'Chụp ảnh',
  manual: 'Thủ công',
  device: 'Máy vân tay',
  auto: 'Tự chấm ra',
};

export const DEPARTMENT_SUGGESTIONS = ['Hành chính', 'Xưởng sản xuất', 'Bán hàng', 'Kho', 'Giao hàng'];

export const WEEKDAY_SHORT = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/** Giờ:phút theo giờ máy (trình duyệt ở VN). */
export const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';

export const fmtMinutes = (m: number) => {
  if (!m) return '0';
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}g${mm ? String(mm).padStart(2, '0') : ''}` : `${mm}p`;
};

export function shiftLabel(s: Pick<HrShift, 'Name' | 'Kind' | 'StartTime' | 'EndTime'>) {
  return s.Kind === 'flex' ? `${s.Name} (tính giờ)` : `${s.Name} ${s.StartTime}–${s.EndTime}`;
}

// ───────────────────────── Giai đoạn 2–3 ─────────────────────────

export type SalaryType = 'monthly' | 'daily' | 'hourly';
export interface Allowance {
  name: string;
  amount: number;
  per: 'month' | 'day';
  /** Không tính thuế TNCN. */
  taxFree?: boolean;
}
export interface EmployeeSalary {
  SalaryType: SalaryType;
  BaseSalary: number;
  HourlyRate: number;
  Allowances: Allowance[];
  InsuranceSalary: number;
  Dependents?: number;
  LifeInsurance?: number;
}
export const SALARY_TYPE_LABELS: Record<SalaryType, string> = {
  monthly: 'Lương tháng (theo công chuẩn)',
  daily: 'Lương theo ngày công',
  hourly: 'Lương theo giờ (part-time)',
};

/** Hồ sơ mở rộng (cùng object HrEmployee từ server). */
export interface HrEmployeeProfile {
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
  EndDate: string | null;
  Profile: HrProfileExt;
  Salary?: EmployeeSalary;
}

export interface HrRules {
  lateFine: number;
  earlyFine: number;
  holidayBonus: number;
  birthdayBonus: number;
  bonusEmploymentTypes: string[];
  annualLeaveDays: number;
  leaveSeniorityYears: number;
  leaveEmploymentTypes: string[];
  standardDays: number;
  roundMinutes: number;
  roundMode: 'down' | 'nearest' | 'up';
  otMultiplier: number;
  insuranceRate: number;
  autoTax: boolean;
  taxSelfDeduction: number;
  taxDependentDeduction: number;
  prorateMealOt: boolean;
  taxBonusHoliday: boolean;
  mealTaxFreeCap: number;
  otPremiumTaxFree: boolean;
  casualTaxTypes: string[];
  casualTaxThreshold: number;
  // ── Thiết lập phiếu lương ──
  hoursPerDay: number;
  prorateFixedAllowances: boolean;
  rateIncludesAllowances: boolean;
  otHolidayMultiplier: number;
  holidayWorkMultiplier: number;
  hourlyHolidayExtra: number;
  showZeroLines: boolean;
  payslipNote: string;
  remindEnabled: boolean;
  remindBeforeMin: number;
  remindAfterMin: number;
  leaderApproves: boolean;
  shiftToleranceMin: number;
  autoOutEnabled: boolean;
  autoOutDelayMin: number;
  autoOutPresence: 'wifi' | 'wifi_gps';
  autoOutCheckBeforeMin: number;
  requireVerifiedDevice: boolean;
}

export interface HrHoliday {
  Id: number;
  Date: string;
  Name: string;
  Paid: boolean;
  Bonus: boolean;
}

export type RequestType = 'leave' | 'unpaid' | 'late_early' | 'missing_punch' | 'shift_change' | 'overtime' | 'business';
export const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  leave: 'Nghỉ phép năm',
  unpaid: 'Nghỉ không lương',
  late_early: 'Xin đi muộn / về sớm',
  missing_punch: 'Quên chấm công',
  shift_change: 'Đổi ca',
  overtime: 'Làm thêm giờ',
  business: 'Công tác',
};
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  cancelled: 'Đã huỷ',
};

export interface HrRequest {
  Id: number;
  UserId: number;
  UserName: string;
  Type: RequestType;
  TypeLabel: string;
  FromDate: string;
  ToDate: string;
  HalfDay: boolean;
  Days: number;
  PunchKind: 'in' | 'out' | null;
  PunchTime: string | null;
  ShiftId: number | null;
  ShiftName: string | null;
  Minutes: number | null;
  Reason: string;
  Status: RequestStatus;
  DecidedBy: string | null;
  DecidedAt: string | null;
  DecisionNote: string | null;
  CreatedAt: string;
  Attachments?: string[];
  CreatedBy?: string | null;
  OtFrom?: string | null;
  OtTo?: string | null;
  BreakMinutes?: number | null;
}

export interface LeaveBalance {
  year: number;
  eligible: boolean;
  entitlement: number;
  used: number;
  pending: number;
  remaining: number;
  note: string;
}

export interface TsDay {
  date: string;
  code: string;
  units: number;
  minutes: number;
  roundedMinutes: number;
  lateMinutes: number;
  earlyMinutes: number;
  late: boolean;
  early: boolean;
  lateExcused: boolean;
  earlyExcused: boolean;
  leave: 'P' | 'KP' | 'CT' | null;
  leaveDays: number;
  holiday: string | null;
  holidayPaid: boolean;
  otMinutes: number;
  scheduled: boolean;
  absent: boolean;
  missingOut: boolean;
  shifts: string[];
  /** Ca đã xếp trong ngày nhưng không làm. */
  missingShifts?: string[];
  firstIn?: string | null;
  lastOut?: string | null;
  punched?: boolean;
  hasRequest?: boolean;
  /** Công tự tính từ ca không cần chấm công. */
  auto?: boolean;
}
export interface TsTotals {
  units: number;
  hours: number;
  minutes: number;
  roundedMinutes: number;
  paidLeave: number;
  unpaidLeave: number;
  business: number;
  holidayPaidDays: number;
  bonusHolidays: number;
  lateCount: number;
  earlyCount: number;
  lateMinutes: number;
  earlyMinutes: number;
  excused: number;
  otMinutes: number;
  absent: number;
  missingOut: number;
  workDays: number;
}
export interface TsRow {
  UserId: number;
  Name: string;
  EmployeeCode: string;
  Department: string;
  EmploymentType: string;
  Enabled: boolean;
  days: TsDay[];
  totals: TsTotals;
}

export type PayCode = 'base' | 'meal' | 'allowance' | 'ot' | 'holiday' | 'bonus' | 'insurance' | 'tax' | 'fine' | 'advance' | 'deduction';
export interface PayLine {
  group: 'earn' | 'deduct';
  code?: PayCode;
  label: string;
  amount: number;
  note?: string;
}
export interface PayslipDetail {
  version?: number;
  month: string;
  name: string;
  employeeCode: string;
  department: string;
  position?: string;
  salaryType: SalaryType;
  baseSalary: number;
  hourlyRate: number;
  insuranceSalary?: number;
  fixedAllowances?: { name: string; amount: number }[];
  standardDays: number;
  actualDays?: number;
  units: number;
  paidLeave: number;
  unpaidLeave: number;
  business: number;
  holidayPaidDays: number;
  holidayWorkUnits?: number;
  hours: number;
  otHours: number;
  otNormalHours?: number;
  otHolidayHours?: number;
  dailyRate?: number;
  hourlyEquiv?: number;
  lateCount: number;
  earlyCount: number;
  absent: number;
  lines: PayLine[];
  gross: number;
  deductions: number;
  net: number;
  warnings: string[];
  note?: string;
  sheet?: PaySheetData;
}
export interface Payslip {
  Id: number;
  PayrollId: number;
  UserId: number;
  UserName: string;
  Gross: number;
  Deductions: number;
  Net: number;
  Detail: PayslipDetail;
  EmployeeStatus: 'confirmed' | 'feedback' | null;
  EmployeeNote: string | null;
  EmployeeAt: string | null;
  /** Đã chuyển khoản lương (kế toán / quản lý bấm xác nhận); TransferInfo = tài khoản đã nhận lúc đó. */
  TransferredAt: string | null;
  TransferredBy: string | null;
  TransferInfo: string | null;
  /** Hồ sơ đã có số tài khoản nhận lương. */
  HasBank?: boolean;
}
export interface PayTransfer {
  userId: number;
  amount: number;
  account: string;
  bankName: string;
  holder: string;
  content: string;
  svg: string | null;
  bankUnknown: boolean;
}
export interface Payroll {
  Id: number;
  YearMonth: string;
  Status: 'draft' | 'published' | 'paid';
  TotalNet: number;
  CashVoucherId: number | null;
  ComputedBy: string | null;
  ComputedAt: string | null;
  PublishedBy: string | null;
  PublishedAt: string | null;
  PaidBy: string | null;
  PaidAt: string | null;
}
export type AdjKind = 'bonus' | 'supplement' | 'deduction' | 'advance' | 'tax';
export const ADJ_KIND_LABELS: Record<AdjKind, string> = {
  bonus: 'Tiền thưởng',
  supplement: 'Lương bổ sung tháng trước',
  deduction: 'Phạt vi phạm / khấu trừ',
  advance: 'Tạm ứng',
  tax: 'Thuế TNCN (nhập tay)',
};
export interface PayAdjustment {
  Id: number;
  YearMonth: string;
  UserId: number;
  UserName: string;
  Kind: AdjKind;
  Amount: number;
  Note: string;
  CreatedBy: string;
  CreatedAt: string;
}

/** Tháng hiện tại theo giờ máy, dạng YYYY-MM. */
export const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
export const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
/** Ngày dd/mm/yyyy → yyyy-mm-dd theo giờ máy (không dùng toISOString). */
export const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDaysStr = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + n));
};
export const mondayOf = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const wd = (dt.getDay() + 6) % 7;
  return localDate(new Date(y, m - 1, d - wd));
};
/** 1=T2..7=CN */
export const weekdayNum = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return ((new Date(y, m - 1, d).getDay() + 6) % 7) + 1;
};

// ───────────────────────── Trạng thái làm việc ─────────────────────────

/** working = đang làm · upcoming = chưa tới ngày vào làm · leaving = đã có ngày nghỉ việc (chưa qua) · resigned = đã nghỉ việc. */
export type WorkStatus = 'working' | 'upcoming' | 'leaving' | 'resigned';

/** `EndDate` = ngày làm việc CUỐI → qua ngày đó mới là "Đã nghỉ việc". */
export function workStatusOf(e: { StartDate: string | null; EndDate?: string | null }, today = localDate(new Date())): WorkStatus {
  if (e.EndDate && e.EndDate < today) return 'resigned';
  if (e.StartDate && e.StartDate > today) return 'upcoming';
  if (e.EndDate) return 'leaving';
  return 'working';
}

export const WORK_STATUS_LABELS: Record<WorkStatus, string> = {
  working: 'Đang làm việc',
  upcoming: 'Sắp vào làm',
  leaving: 'Sắp nghỉ việc',
  resigned: 'Đã nghỉ việc',
};

export interface HrStatusEntry {
  Id: number;
  Kind: 'start' | 'rejoin' | 'resign' | 'cancel';
  KindLabel: string;
  EffectiveDate: string;
  Reason: string;
  PrevStartDate: string | null;
  PrevEndDate: string | null;
  CreatedBy: string;
  CreatedAt: string;
}
