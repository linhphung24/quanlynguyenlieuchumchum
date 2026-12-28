/**
 * Bảng lương tháng: tính từ bảng công + thiết lập lương từng người + quy định + thưởng / khấu trừ / tạm ứng nhập tay.
 * Trạng thái: draft (tính lại được) → published (khoá bảng công, nhân viên xem phiếu lương trên app) → paid (đã chi, có thể ghi phiếu chi).
 * Phiếu lương lưu bản chụp chi tiết (Detail JSON) → sửa quy định / lương sau không làm đổi phiếu đã công bố.
 */
import { executeQuery, executeNonQuery, getDbPool, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { saveVoucher } from '@/lib/services/cashVoucherService';
import { ensureHrSchema, parseJson } from './schema';
import { HrEmployee, listEmployees } from './config';
import { computeTimesheet, TsRow } from './timesheet';
import { getRules, HrRules, monthRange, setMonthLock } from './settings';
import { notifyHrUsers } from './push';
import { vnDateStr } from './time';
import { findBank, transferText, vietQrPayload } from '@/lib/vietqr';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const round = (n: number) => Math.round(n);

export const ADJ_KINDS = {
  bonus: 'Tiền thưởng',
  supplement: 'Lương bổ sung tháng trước',
  deduction: 'Phạt vi phạm / khấu trừ',
  advance: 'Tạm ứng',
  tax: 'Thuế TNCN (nhập tay)',
} as const;

/**
 * Biểu thuế TNCN luỹ tiến từng phần — Luật Thuế TNCN 109/2025/QH15, áp dụng cho tiền lương từ kỳ tính thuế 2026:
 * đến 10tr 5% · 10–30tr 10% · 30–60tr 20% · 60–100tr 30% · trên 100tr 35% (thu nhập tính thuế / tháng).
 * Công thức Excel rút gọn tương ứng ở payrollExcel.ts (PIT_EXCEL) — sửa thì sửa cả 2.
 */
export const PIT_BRACKETS: [number, number][] = [
  [10_000_000, 0.05],
  [30_000_000, 0.1],
  [60_000_000, 0.2],
  [100_000_000, 0.3],
  [Infinity, 0.35],
];
/** Thuế suất khấu trừ lao động không HĐLĐ / HĐ dưới 3 tháng. */
export const CASUAL_TAX_RATE = 0.1;
export function progressiveTax(taxable: number): number {
  let tax = 0;
  let prev = 0;
  for (const [cap, rate] of PIT_BRACKETS) {
    if (taxable <= prev) break;
    tax += (Math.min(taxable, cap) - prev) * rate;
    prev = cap;
  }
  return Math.round(tax);
}

/**
 * Số liệu từng cột của bảng lương (xuất Excel có công thức) — chụp lúc tính phiếu.
 * Công thức tương ứng ở `src/components/hr/payrollExcel.ts` — sửa cách tính thì sửa CẢ 2.
 */
export interface PaySheetData {
  bankAccount: string;
  bankName: string;
  probationDays: number;
  /** Lương thành phần (cột "Lương đóng BHXH*" ở file cũ) = BaseSalary. */
  componentSalary: number;
  fixed: { name: string; amount: number; taxFree: boolean }[];
  /** Ăn ca (phụ cấp theo ngày) chưa chia công. */
  mealRaw: number;
  mealTaxFree: number;
  /** Lương tăng ca ngày thường chưa chia công. */
  otRaw: number;
  workPay: number;
  holidayPay: number;
  insuranceSalary: number;
  insurance: number;
  lateEarlyFine: number;
  otherFine: number;
  supplement: number;
  bonus: number;
  dependents: number;
  familyDeduction: number;
  taxFree: number;
  /** Thu nhập chịu thuế trước giảm trừ (gồm thưởng / ngày lễ nếu bật). Phiếu trước 12/2026 không có. */
  taxIncome?: number;
  /** Phần tăng ca / ngày lễ cao hơn ngày thường được miễn thuế (đã gồm trong taxFree). */
  premiumFree?: number;
  /** Khấu trừ 10% (lao động thời vụ / cộng tác viên) thay biểu luỹ tiến. */
  casual?: boolean;
  /** Thu nhập tính thuế (sau giảm trừ) — có thể âm. Lao động thời vụ: số tiền trả trong tháng. */
  taxable: number;
  tax: number;
  taxManual: boolean;
  advance: number;
  lifeInsurance: number;
  rules: {
    hoursPerDay: number;
    otMultiplier: number;
    otHolidayMultiplier: number;
    holidayWorkMultiplier: number;
    insuranceRate: number;
    lateFine: number;
    earlyFine: number;
    taxSelfDeduction: number;
    taxDependentDeduction: number;
    prorateMealOt: boolean;
    prorateFixedAllowances: boolean;
    rateIncludesAllowances: boolean;
    autoTax: boolean;
    taxBonusHoliday?: boolean;
    mealTaxFreeCap?: number;
    otPremiumTaxFree?: boolean;
    casualTaxThreshold?: number;
  };
}
export type AdjKind = keyof typeof ADJ_KINDS;

/** Mã dòng phiếu lương — dùng để xếp vào đúng mục khi hiển thị. */
export type PayCode = 'base' | 'meal' | 'allowance' | 'ot' | 'holiday' | 'bonus' | 'insurance' | 'tax' | 'fine' | 'advance' | 'deduction';

export interface PayLine {
  group: 'earn' | 'deduct';
  /** Phiếu tính trước bản 2 không có mã. */
  code?: PayCode;
  label: string;
  amount: number;
  note?: string;
}

export interface PayslipDetail {
  /** 2 = bố cục 4 mục (chỉ tiêu chung / thu nhập / giảm trừ / thực nhận). */
  version?: number;
  month: string;
  name: string;
  employeeCode: string;
  department: string;
  position?: string;
  salaryType: string;
  baseSalary: number;
  hourlyRate: number;
  insuranceSalary?: number;
  fixedAllowances?: { name: string; amount: number }[];
  standardDays: number;
  /** Công thực tế (ngày thường + phép + công tác). */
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
  /** Có từ bản thuế TNCN tự tính (12/2026). */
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

const isoOrNull = (v: any) => (v ? new Date(v).toISOString() : null);
function mapPayroll(r: any): Payroll {
  return {
    Id: Number(r.Id),
    YearMonth: String(r.YearMonth),
    Status: r.Status,
    TotalNet: Number(r.TotalNet) || 0,
    CashVoucherId: r.CashVoucherId ? Number(r.CashVoucherId) : null,
    ComputedBy: r.ComputedBy || null,
    ComputedAt: isoOrNull(r.ComputedAt),
    PublishedBy: r.PublishedBy || null,
    PublishedAt: isoOrNull(r.PublishedAt),
    PaidBy: r.PaidBy || null,
    PaidAt: isoOrNull(r.PaidAt),
  };
}
function mapPayslip(r: any): Payslip {
  return {
    Id: Number(r.Id),
    PayrollId: Number(r.PayrollId),
    UserId: Number(r.UserId),
    UserName: r.UserName,
    Gross: Number(r.Gross) || 0,
    Deductions: Number(r.Deductions) || 0,
    Net: Number(r.Net) || 0,
    Detail: parseJson<PayslipDetail>(r.Detail, {} as PayslipDetail),
    EmployeeStatus: r.EmployeeStatus === 'confirmed' || r.EmployeeStatus === 'feedback' ? r.EmployeeStatus : null,
    EmployeeNote: r.EmployeeNote || null,
    EmployeeAt: isoOrNull(r.EmployeeAt),
    TransferredAt: isoOrNull(r.TransferredAt),
    TransferredBy: r.TransferredBy || null,
    TransferInfo: r.TransferInfo || null,
  };
}

// ───────────────────────── Tính 1 phiếu ─────────────────────────

/**
 * Bố cục phiếu (mẫu tiệm): 1. Chỉ tiêu chung · 2. Thu nhập · 3. Giảm trừ · 4. Thực nhận.
 * Lương tháng: (lương + phụ cấp cố định) ÷ công chuẩn × công thực tế; ngày lễ, tăng ca thường / lễ, phụ cấp theo ngày tách dòng riêng.
 * Đơn giá ngày = (lương [+ phụ cấp cố định]) ÷ công chuẩn, đơn giá giờ = đơn giá ngày ÷ số giờ / công (Quy định → Thiết lập phiếu lương).
 */
export function computePayslip(emp: HrEmployee, ts: TsRow, rules: HrRules, adjustments: PayAdjustment[], month: string): PayslipDetail {
  const sal = emp.Salary!;
  const t = ts.totals;
  const lines: PayLine[] = [];
  const warnings: string[] = [];
  const add = (group: PayLine['group'], code: PayCode, label: string, amount: number, note?: string, keepZero = false) => {
    if (!amount && !(keepZero && rules.showZeroLines)) return;
    lines.push({ group, code, label, amount: round(amount), note });
  };
  const earn = (code: PayCode, label: string, amount: number, note?: string, keepZero = false) => add('earn', code, label, amount, note, keepZero);
  const deduct = (code: PayCode, label: string, amount: number, note?: string, keepZero = false) => add('deduct', code, label, amount, note, keepZero);

  const fixedAllowances = sal.Allowances.filter((a) => a.per === 'month');
  const dayAllowances = sal.Allowances.filter((a) => a.per === 'day');
  const fixedTotal = fixedAllowances.reduce((s, a) => s + a.amount, 0);
  const holidayWorkUnits = t.holidayWorkUnits || 0;
  // Công thực tế = công đi làm ngày thường + phép + công tác (công đi làm ngày lễ tính ở dòng Lương ngày lễ)
  const actualDays = Math.round((t.units - holidayWorkUnits + t.paidLeave + t.business) * 100) / 100;
  const otHolidayHours = Math.round(((t.otHolidayMinutes || 0) / 60) * 100) / 100;
  const otNormalHours = Math.round(((t.otMinutes - (t.otHolidayMinutes || 0)) / 60) * 100) / 100;
  const hpd = rules.hoursPerDay || 8;
  const isHourly = sal.SalaryType === 'hourly';
  const holidayHours = Math.round(((t.holidayMinutes || 0) / 60) * 100) / 100;
  const paidHolidays = sal.SalaryType === 'monthly' ? t.holidayPaidDays : 0;

  let dailyRate = 0;
  let hourlyRate = 0;
  if (sal.SalaryType === 'monthly') {
    const monthly = sal.BaseSalary + (rules.prorateFixedAllowances ? fixedTotal : 0);
    earn(
      'base',
      rules.prorateFixedAllowances && fixedTotal ? 'Lương & phụ cấp cố định theo ngày công' : 'Lương theo ngày công',
      (monthly * actualDays) / rules.standardDays,
      `${fmtN(monthly)} ÷ ${rules.standardDays} × ${fmtN(actualDays)}`,
      true,
    );
    dailyRate = (sal.BaseSalary + (rules.rateIncludesAllowances ? fixedTotal : 0)) / rules.standardDays;
    hourlyRate = dailyRate / hpd;
    if (!sal.BaseSalary) warnings.push('Chưa khai báo lương tháng');
  } else if (sal.SalaryType === 'daily') {
    earn('base', 'Lương theo ngày công', sal.BaseSalary * actualDays, `${fmtN(actualDays)} công × ${fmtN(sal.BaseSalary)}`, true);
    dailyRate = sal.BaseSalary;
    hourlyRate = dailyRate / hpd;
    if (!sal.BaseSalary) warnings.push('Chưa khai báo lương / ngày công');
  } else {
    earn('base', 'Lương theo giờ', sal.HourlyRate * t.hours, `${fmtN(t.hours)} giờ (làm tròn ${rules.roundMinutes ? rules.roundMinutes + ' phút' : 'không'}) × ${fmtN(sal.HourlyRate)}`, true);
    hourlyRate = sal.HourlyRate;
    dailyRate = hourlyRate * hpd;
    if (!sal.HourlyRate) warnings.push('Chưa khai báo lương / giờ');
  }

  // Phụ cấp cố định không chia theo công → trả đủ tháng (khi có đi làm)
  const workedSomething = t.workDays > 0 || actualDays > 0;
  if (!(sal.SalaryType === 'monthly' && rules.prorateFixedAllowances)) {
    for (const a of fixedAllowances) if (workedSomething) earn('allowance', `Phụ cấp ${a.name}`, a.amount);
  }
  // Ăn ca + tăng ca: mặc định trả đủ; "chia theo công" (giống file Excel cũ) → × công hưởng lương (gồm ngày lễ) / công chuẩn
  const payDays = Math.round((actualDays + paidHolidays + holidayWorkUnits) * 100) / 100;
  const mealOtFactor = sal.SalaryType === 'monthly' && rules.prorateMealOt ? payDays / rules.standardDays : 1;
  const factorNote = mealOtFactor !== 1 ? ` × ${fmtN(payDays)}/${rules.standardDays}` : '';
  // Phụ cấp theo ngày (ăn ca...) × số ngày đi làm thực tế
  const dayCount = t.units > 0 ? t.units + t.business : t.workDays;
  let mealRaw = 0;
  let mealTaxFree = 0;
  for (const a of dayAllowances) {
    const raw = a.amount * dayCount;
    mealRaw += raw;
    if (a.taxFree) mealTaxFree += raw;
    earn('meal', `Phụ cấp ${a.name}`, raw * mealOtFactor, `${fmtN(dayCount)} ngày × ${fmtN(a.amount)}${factorNote}`);
  }

  const otRaw = otNormalHours > 0 ? otNormalHours * hourlyRate * rules.otMultiplier : 0;
  if (otRaw) {
    earn('ot', 'Lương tăng ca (OT)', otRaw * mealOtFactor, `${fmtN(otNormalHours)} giờ × ${fmtN(round(hourlyRate))}${rules.otMultiplier !== 1 ? ` × ${fmtN(rules.otMultiplier * 100)}%` : ''}${factorNote}`);
  }
  const workPay = lines.filter((l) => l.group === 'earn' && ['base', 'allowance', 'meal', 'ot'].includes(l.code || '')).reduce((a, l) => a + l.amount, 0);

  // Lương ngày lễ: ngày lễ nghỉ hưởng lương (lương tháng) + công đi làm ngày lễ + tăng ca ngày lễ
  const holidayParts: string[] = [];
  let holidayPay = 0;
  if (paidHolidays) {
    holidayPay += paidHolidays * dailyRate;
    holidayParts.push(`${fmtN(paidHolidays)} ngày × ${fmtN(round(dailyRate))}`);
  }
  if (holidayWorkUnits) {
    holidayPay += holidayWorkUnits * dailyRate * rules.holidayWorkMultiplier;
    holidayParts.push(`${fmtN(holidayWorkUnits)} công đi làm × ${fmtN(rules.holidayWorkMultiplier * 100)}%`);
  }
  if (isHourly) {
    // Giờ làm ngày lễ đã trả 100% ở dòng Lương theo giờ → chỉ cộng thêm phần chênh; đơn làm thêm ngày lễ nằm trong giờ chấm công nên không tính lần 2
    if (holidayHours && rules.hourlyHolidayExtra) {
      holidayPay += holidayHours * hourlyRate * rules.hourlyHolidayExtra;
      holidayParts.push(`${fmtN(holidayHours)} giờ × ${fmtN(round(hourlyRate))} × ${fmtN(rules.hourlyHolidayExtra * 100)}% cộng thêm`);
    }
  } else if (otHolidayHours) {
    holidayPay += otHolidayHours * hourlyRate * rules.otHolidayMultiplier;
    holidayParts.push(`${fmtN(otHolidayHours)} giờ OT × ${fmtN(round(hourlyRate))} × ${fmtN(rules.otHolidayMultiplier * 100)}%`);
  }
  earn('holiday', 'Lương ngày lễ', holidayPay, holidayParts.join(' + ') || undefined);

  const bonusOk = rules.bonusEmploymentTypes.includes(emp.EmploymentType);
  const before = lines.length;
  if (bonusOk && t.bonusHolidays && rules.holidayBonus) earn('bonus', 'Thưởng ngày lễ', t.bonusHolidays * rules.holidayBonus, `${t.bonusHolidays} ngày lễ × ${fmtN(rules.holidayBonus)}`);
  if (bonusOk && rules.birthdayBonus && emp.Birthday && emp.Birthday.slice(5, 7) === month.slice(5, 7)) {
    earn('bonus', 'Thưởng sinh nhật', rules.birthdayBonus, `Sinh nhật ${emp.Birthday.slice(8, 10)}/${emp.Birthday.slice(5, 7)}`);
  }
  if (bonusOk && !emp.Birthday) warnings.push('Chưa có ngày sinh (thưởng sinh nhật)');
  for (const a of adjustments.filter((x) => x.Kind === 'bonus')) earn('bonus', `Thưởng: ${a.Note}`, a.Amount);
  const bonusTotal = lines.slice(before).reduce((a, l) => a + l.amount, 0);
  const supplement = adjustments.filter((x) => x.Kind === 'supplement').reduce((a, x) => a + x.Amount, 0);
  for (const a of adjustments.filter((x) => x.Kind === 'supplement')) earn('bonus', `Lương bổ sung tháng trước: ${a.Note}`, a.Amount);
  if (lines.length === before) earn('bonus', 'Lương bổ sung / Tiền thưởng', 0, undefined, true);

  // Giảm trừ
  const insurance = sal.InsuranceSalary && rules.insuranceRate ? round((sal.InsuranceSalary * rules.insuranceRate) / 100) : 0;
  if (insurance) {
    deduct('insurance', 'BHXH, BHYT, BHTN', insurance, `${fmtN(rules.insuranceRate)}% × ${fmtN(sal.InsuranceSalary)}`);
  } else deduct('insurance', 'BHXH, BHYT, BHTN', 0, sal.InsuranceSalary ? undefined : 'Không đóng bảo hiểm', true);

  // Thuế TNCN (Luật 109/2025/QH15 + NĐ 253/2026):
  //   Thu nhập chịu thuế = lương ngày công (lương + phụ cấp + ăn ca + tăng ca) [+ lương ngày lễ + thưởng + lương bổ sung nếu taxBonusHoliday]
  //   − ăn ca (tối đa mealTaxFreeCap) − phụ cấp tích miễn thuế − phần tăng ca / ngày lễ cao hơn ngày thường (otPremiumTaxFree).
  //   Thu nhập tính thuế = chịu thuế − BHXH − giảm trừ gia cảnh → biểu luỹ tiến 5 bậc.
  //   Loại HĐ trong casualTaxTypes: khấu trừ 10% trên tổng tiền trả khi ≥ casualTaxThreshold (cam kết 08 → nhập tay thuế 0).
  const fixedTaxFree = fixedAllowances.filter((a) => a.taxFree).reduce((s, a) => s + a.amount, 0);
  const mealPaidFree = mealTaxFree * mealOtFactor;
  const mealFree = rules.mealTaxFreeCap > 0 ? Math.min(mealPaidFree, rules.mealTaxFreeCap) : mealPaidFree;
  const premiumFree = rules.otPremiumTaxFree
    ? (otNormalHours > 0 ? otNormalHours * hourlyRate * Math.max(0, rules.otMultiplier - 1) * mealOtFactor : 0) +
      (rules.taxBonusHoliday
        ? isHourly
          ? holidayPay
          : holidayWorkUnits * dailyRate * Math.max(0, rules.holidayWorkMultiplier - 1) + otHolidayHours * hourlyRate * Math.max(0, rules.otHolidayMultiplier - 1)
        : 0)
    : 0;
  const taxFree = round(mealFree + (workedSomething ? fixedTaxFree : 0) + premiumFree);
  const taxIncome = round(workPay + (rules.taxBonusHoliday ? holidayPay + bonusTotal + supplement : 0));
  const familyDeduction = rules.taxSelfDeduction + (sal.Dependents || 0) * rules.taxDependentDeduction;
  const casual = rules.casualTaxTypes.includes(emp.EmploymentType);
  const payment = round(workPay + holidayPay + bonusTotal + supplement);
  const taxable = casual ? payment : round(taxIncome - taxFree - insurance - familyDeduction);
  const taxes = adjustments.filter((x) => x.Kind === 'tax');
  let tax = 0;
  if (taxes.length) {
    for (const a of taxes) deduct('tax', 'Thuế TNCN', a.Amount, a.Note || 'Nhập tay');
    tax = taxes.reduce((a, x) => a + x.Amount, 0);
  } else if (rules.autoTax && casual) {
    tax = payment >= rules.casualTaxThreshold ? round(payment * CASUAL_TAX_RATE) : 0;
    deduct('tax', 'Thuế TNCN', tax, tax ? `Khấu trừ 10% × ${fmtN(payment)}` : `Dưới ${fmtN(rules.casualTaxThreshold)} — không khấu trừ`, true);
  } else if (rules.autoTax) {
    tax = taxable > 0 ? progressiveTax(taxable) : 0;
    deduct('tax', 'Thuế TNCN', tax, `Thu nhập tính thuế ${fmtN(taxable)}${sal.Dependents ? ` (${sal.Dependents} người phụ thuộc)` : ''}`, true);
  } else deduct('tax', 'Thuế TNCN', 0, undefined, true);
  const fineStart = lines.length;
  const lateEarlyFine = t.lateCount * rules.lateFine + t.earlyCount * rules.earlyFine;
  if (t.lateCount && rules.lateFine) deduct('fine', 'Trừ đi muộn', t.lateCount * rules.lateFine, `${t.lateCount} lần × ${fmtN(rules.lateFine)}`);
  if (t.earlyCount && rules.earlyFine) deduct('fine', 'Trừ về sớm', t.earlyCount * rules.earlyFine, `${t.earlyCount} lần × ${fmtN(rules.earlyFine)}`);
  for (const a of adjustments.filter((x) => x.Kind === 'deduction')) deduct('fine', `Phạt vi phạm: ${a.Note}`, a.Amount);
  if (lines.length === fineStart) deduct('fine', 'Trừ đi muộn / về sớm / phạt vi phạm', 0, undefined, true);
  const otherFine = adjustments.filter((x) => x.Kind === 'deduction').reduce((a, x) => a + x.Amount, 0);
  for (const a of adjustments.filter((x) => x.Kind === 'advance')) deduct('advance', `Tạm ứng: ${a.Note}`, a.Amount);
  if (sal.LifeInsurance) deduct('deduction', 'Đóng bảo hiểm nhân thọ', sal.LifeInsurance);

  if (t.missingOut) warnings.push(`${t.missingOut} ngày thiếu giờ ra (không tính công)`);
  const gross = lines.filter((l) => l.group === 'earn').reduce((s, l) => s + l.amount, 0);
  const deductions = lines.filter((l) => l.group === 'deduct').reduce((s, l) => s + l.amount, 0);
  if (gross - deductions < 0) warnings.push('Thực lĩnh âm');
  return {
    version: 2,
    month,
    name: emp.Name,
    employeeCode: emp.EmployeeCode,
    department: emp.Department,
    position: emp.Position || '',
    salaryType: sal.SalaryType,
    baseSalary: sal.BaseSalary,
    hourlyRate: sal.HourlyRate,
    insuranceSalary: sal.InsuranceSalary,
    fixedAllowances: fixedAllowances.map((a) => ({ name: a.name, amount: a.amount })),
    standardDays: rules.standardDays,
    actualDays,
    units: t.units,
    paidLeave: t.paidLeave,
    unpaidLeave: t.unpaidLeave,
    business: t.business,
    holidayPaidDays: paidHolidays,
    holidayWorkUnits,
    hours: t.hours,
    otHours: Math.round((t.otMinutes / 60) * 100) / 100,
    otNormalHours,
    otHolidayHours,
    dailyRate: round(dailyRate),
    hourlyEquiv: round(hourlyRate),
    lateCount: t.lateCount,
    earlyCount: t.earlyCount,
    absent: t.absent,
    lines,
    gross,
    deductions,
    net: gross - deductions,
    warnings,
    note: rules.payslipNote || '',
    sheet: {
      bankAccount: emp.BankAccount || '',
      bankName: emp.BankName || '',
      probationDays: emp.EmploymentType === 'probation' ? actualDays : 0,
      componentSalary: sal.SalaryType === 'monthly' ? sal.BaseSalary : 0,
      fixed: fixedAllowances.map((a) => ({ name: a.name, amount: a.amount, taxFree: !!a.taxFree })),
      mealRaw: round(mealRaw),
      mealTaxFree: round(mealTaxFree),
      otRaw: round(otRaw),
      workPay,
      holidayPay: round(holidayPay),
      insuranceSalary: sal.InsuranceSalary,
      insurance,
      lateEarlyFine,
      otherFine,
      supplement,
      bonus: bonusTotal,
      dependents: sal.Dependents || 0,
      familyDeduction,
      taxFree: casual ? 0 : taxFree,
      taxIncome: casual ? payment : taxIncome,
      premiumFree: round(premiumFree),
      casual,
      taxable,
      tax,
      taxManual: taxes.length > 0,
      advance: adjustments.filter((x) => x.Kind === 'advance').reduce((a, x) => a + x.Amount, 0),
      lifeInsurance: sal.LifeInsurance || 0,
      rules: {
        hoursPerDay: hpd,
        otMultiplier: rules.otMultiplier,
        otHolidayMultiplier: rules.otHolidayMultiplier,
        holidayWorkMultiplier: rules.holidayWorkMultiplier,
        insuranceRate: rules.insuranceRate,
        lateFine: rules.lateFine,
        earlyFine: rules.earlyFine,
        taxSelfDeduction: rules.taxSelfDeduction,
        taxDependentDeduction: rules.taxDependentDeduction,
        prorateMealOt: rules.prorateMealOt,
        prorateFixedAllowances: rules.prorateFixedAllowances,
        rateIncludesAllowances: rules.rateIncludesAllowances,
        autoTax: rules.autoTax,
        taxBonusHoliday: rules.taxBonusHoliday,
        mealTaxFreeCap: rules.mealTaxFreeCap,
        otPremiumTaxFree: rules.otPremiumTaxFree,
        casualTaxThreshold: rules.casualTaxThreshold,
      },
    },
  };
}

const fmtN = (n: number) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

// ───────────────────────── Bảng lương ─────────────────────────

async function payrollRow(month: string): Promise<Payroll | null> {
  const rows = await executeQuery<any>('SELECT * FROM HrPayrolls WHERE YearMonth = @M', { M: { type: sql.Char(7), value: month } });
  return rows[0] ? mapPayroll(rows[0]) : null;
}

export async function listAdjustments(month: string, userId?: number): Promise<PayAdjustment[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT a.*, ISNULL(NULLIF(u.FullName, ''), u.Username) AS UserName FROM HrPayAdjustments a LEFT JOIN Users u ON u.Id = a.UserId
     WHERE a.YearMonth = @M ${userId ? 'AND a.UserId = @U' : ''} ORDER BY a.CreatedAt`,
    { M: { type: sql.Char(7), value: month }, U: { type: sql.Int, value: userId || 0 } }
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    YearMonth: String(r.YearMonth),
    UserId: Number(r.UserId),
    UserName: r.UserName || '',
    Kind: r.Kind,
    Amount: Number(r.Amount) || 0,
    Note: r.Note || '',
    CreatedBy: r.CreatedBy,
    CreatedAt: new Date(r.CreatedAt).toISOString(),
  }));
}

export async function getPayroll(month: string) {
  await ensureHrSchema();
  const payroll = await payrollRow(month);
  const payslips = payroll
    ? (
        await executeQuery<any>(
          `SELECT s.*, CASE WHEN ISNULL(e.BankAccount, '') = '' THEN 0 ELSE 1 END AS HasBank
           FROM HrPayslips s LEFT JOIN HrEmployees e ON e.UserId = s.UserId WHERE s.PayrollId = @P ORDER BY s.UserName`,
          { P: { type: sql.Int, value: payroll.Id } }
        )
      ).map((r) => ({ ...mapPayslip(r), HasBank: !!r.HasBank }))
    : [];
  return { month, payroll, payslips, adjustments: await listAdjustments(month) };
}

async function assertDraft(month: string) {
  const p = await payrollRow(month);
  if (p && p.Status !== 'draft') throw httpError('Bảng lương đã công bố — huỷ công bố trước khi thay đổi', 409);
  return p;
}

/** Nhân viên tính lương tháng: đã thiết lập, còn làm trong tháng (theo ngày vào / nghỉ việc), đang bật hoặc có chấm công. */
function payrollEmployees(employees: HrEmployee[], rows: TsRow[], month: string): { emp: HrEmployee; ts: TsRow }[] {
  const { from, to } = monthRange(month);
  const out: { emp: HrEmployee; ts: TsRow }[] = [];
  for (const ts of rows) {
    const emp = employees.find((e) => e.UserId === ts.UserId);
    if (!emp?.Configured || emp.NotStaff) continue;
    if (emp.StartDate && emp.StartDate > to) continue;
    if (emp.EndDate && emp.EndDate < from) continue;
    out.push({ emp, ts });
  }
  return out;
}

/** Xem trước (không lưu) — dùng khi bảng lương chưa tính hoặc đang nháp. */
export async function previewPayroll(month: string): Promise<Pick<Payslip, 'UserId' | 'UserName' | 'Gross' | 'Deductions' | 'Net' | 'Detail'>[]> {
  const [ts, employees, rules, adjs] = await Promise.all([computeTimesheet(month), listEmployees(), getRules(), listAdjustments(month)]);
  return payrollEmployees(employees, ts.rows, month).map(({ emp, ts: row }) => {
    const d = computePayslip(emp, row, rules, adjs.filter((a) => a.UserId === emp.UserId), month);
    return { UserId: emp.UserId, UserName: emp.Name, Gross: d.gross, Deductions: d.deductions, Net: d.net, Detail: d };
  });
}

export async function computePayroll(month: string, actor: string) {
  await ensureHrSchema();
  const existing = await assertDraft(month);
  const [ts, employees, rules, adjs] = await Promise.all([computeTimesheet(month), listEmployees(), getRules(), listAdjustments(month)]);
  const slips = payrollEmployees(employees, ts.rows, month).map(({ emp, ts: row }) => ({
    emp,
    detail: computePayslip(emp, row, rules, adjs.filter((a) => a.UserId === emp.UserId), month),
  }));
  const total = slips.reduce((s, x) => s + x.detail.net, 0);
  const pool = await getDbPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const q = () => new sql.Request(tx);
    let id = existing?.Id || 0;
    if (!id) {
      const r = await q().input('M', sql.Char(7), month).input('By', sql.NVarChar(100), actor).input('T', sql.Decimal(18, 0), total)
        .query(`INSERT INTO HrPayrolls (YearMonth, Status, TotalNet, ComputedBy, ComputedAt) OUTPUT inserted.Id VALUES (@M, 'draft', @T, @By, SYSUTCDATETIME())`);
      id = Number(r.recordset[0].Id);
    } else {
      await q().input('Id', sql.Int, id).input('By', sql.NVarChar(100), actor).input('T', sql.Decimal(18, 0), total)
        .query(`UPDATE HrPayrolls SET TotalNet = @T, ComputedBy = @By, ComputedAt = SYSUTCDATETIME() WHERE Id = @Id AND Status = 'draft'`);
      await q().input('Id', sql.Int, id).query('DELETE FROM HrPayslips WHERE PayrollId = @Id');
    }
    for (const s of slips) {
      await q()
        .input('P', sql.Int, id)
        .input('U', sql.Int, s.emp.UserId)
        .input('N', sql.NVarChar(100), s.emp.Name)
        .input('G', sql.Decimal(18, 0), s.detail.gross)
        .input('D', sql.Decimal(18, 0), s.detail.deductions)
        .input('Net', sql.Decimal(18, 0), s.detail.net)
        .input('J', sql.NVarChar(sql.MAX), JSON.stringify(s.detail))
        .query(`INSERT INTO HrPayslips (PayrollId, UserId, UserName, Gross, Deductions, Net, Detail) VALUES (@P, @U, @N, @G, @D, @Net, @J)`);
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback().catch(() => {});
    throw e;
  }
  await logAudit(actor, actor, 'update', 'HrPayroll', month, `Tính bảng lương: ${slips.length} người, thực lĩnh ${fmtN(total)}`);
  return getPayroll(month);
}

export async function publishPayroll(month: string, actor: string) {
  const p = await payrollRow(month);
  if (!p) throw httpError('Chưa tính bảng lương');
  if (p.Status !== 'draft') throw httpError('Bảng lương đã công bố');
  // Tính lại lần cuối để khớp bảng công hiện tại, rồi khoá bảng công
  await computePayroll(month, actor);
  await setMonthLock(month, true, actor);
  await executeNonQuery(`UPDATE HrPayrolls SET Status = 'published', PublishedBy = @By, PublishedAt = SYSUTCDATETIME() WHERE Id = @Id AND Status = 'draft'`, {
    Id: { type: sql.Int, value: p.Id },
    By: { type: sql.NVarChar(100), value: actor },
  });
  await logAudit(actor, actor, 'update', 'HrPayroll', month, 'Công bố bảng lương (khoá bảng công)');
  const r = await getPayroll(month);
  const label = `${month.slice(5)}/${month.slice(0, 4)}`;
  void notifyHrUsers(r.payslips.map((s) => s.UserId), `Phiếu lương tháng ${label}`, 'Đã có phiếu lương — mở app để xem và xác nhận', { hr: 'payslip', month });
  return r;
}

export async function unpublishPayroll(month: string, actor: string) {
  const p = await payrollRow(month);
  if (!p || p.Status !== 'published') throw httpError('Bảng lương không ở trạng thái đã công bố');
  // Tính lại bảng lương sẽ tạo lại phiếu → mất dấu "đã chuyển" và số tiền có thể đổi so với số đã chuyển
  const done = await executeQuery<any>(
    `UPDATE HrPayrolls SET Status = 'draft' OUTPUT inserted.Id WHERE Id = @Id AND Status = 'published'
       AND NOT EXISTS (SELECT 1 FROM HrPayslips WHERE PayrollId = @Id AND TransferredAt IS NOT NULL)`,
    { Id: { type: sql.Int, value: p.Id } }
  );
  if (!done.length) throw httpError('Đã có nhân viên được chuyển lương — bỏ xác nhận chuyển khoản trước khi huỷ công bố', 409);
  await logAudit(actor, actor, 'update', 'HrPayroll', month, 'Huỷ công bố bảng lương (bảng công vẫn khoá)');
  return getPayroll(month);
}

// ───────────────────────── Chuyển khoản lương ─────────────────────────

/** Tài khoản nhận lương hiện tại (hồ sơ nhân viên) + mã QR VietQR của 1 phiếu. Chỉ khi bảng lương đã công bố. */
export async function getTransfer(month: string, userId: number) {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT s.*, p.Status AS PayrollStatus, e.BankName, e.BankAccount, e.BankHolder
     FROM HrPayslips s JOIN HrPayrolls p ON p.Id = s.PayrollId LEFT JOIN HrEmployees e ON e.UserId = s.UserId
     WHERE p.YearMonth = @M AND s.UserId = @U`,
    { M: { type: sql.Char(7), value: month }, U: { type: sql.Int, value: userId } }
  );
  if (!rows.length) throw httpError('Không tìm thấy phiếu lương', 404);
  const r = rows[0];
  if (r.PayrollStatus === 'draft') throw httpError('Công bố bảng lương trước khi chuyển khoản', 409);
  const slip = mapPayslip(r);
  const account = String(r.BankAccount || '').replace(/[^0-9A-Za-z]/g, '');
  const bank = findBank(r.BankName || '');
  const content = transferText(`LUONG T${month.slice(5)} ${month.slice(0, 4)} ${slip.UserName}`);
  const amount = Math.round(slip.Net);
  return {
    userId,
    amount,
    account,
    bankName: bank?.name || String(r.BankName || ''),
    holder: transferText(r.BankHolder || slip.UserName, 100),
    content,
    payload: account && bank && amount > 0 ? vietQrPayload({ bin: bank.bin, account, amount, content }) : null,
    bankUnknown: !!r.BankName && !bank,
  };
}

/** Xác nhận / bỏ xác nhận đã chuyển lương cho 1 người. `amount` + `account` = số người bấm đang thấy → lệch thì từ chối. */
export async function setTransferred(month: string, userId: number, done: boolean, seen: { amount: number; account: string }, actor: string) {
  const t = await getTransfer(month, userId);
  if (done) {
    if (t.amount <= 0) throw httpError('Phiếu lương này không có tiền phải chuyển');
    if (!t.account) throw httpError('Nhân viên chưa có số tài khoản trong hồ sơ');
    if (t.amount !== Number(seen.amount) || t.account !== String(seen.account || ''))
      throw httpError('Số tiền hoặc tài khoản vừa thay đổi — tải lại rồi kiểm tra', 409);
  }
  const rows = await executeQuery<any>(
    `UPDATE s SET TransferredAt = ${done ? 'SYSUTCDATETIME()' : 'NULL'}, TransferredBy = @By, TransferInfo = @Info
     OUTPUT inserted.UserName, inserted.Net
     FROM HrPayslips s JOIN HrPayrolls p ON p.Id = s.PayrollId
     WHERE p.YearMonth = @M AND s.UserId = @U AND s.TransferredAt IS ${done ? '' : 'NOT '}NULL
       AND (p.Status = 'published' OR (p.Status = 'paid' AND p.CashVoucherId IS NULL))`,
    {
      M: { type: sql.Char(7), value: month },
      U: { type: sql.Int, value: userId },
      By: { type: sql.NVarChar(100), value: done ? actor : null },
      Info: { type: sql.NVarChar(300), value: done ? `${t.bankName} · ${t.account} · ${t.holder}` : null },
    }
  );
  if (!rows.length)
    throw httpError(
      done ? 'Phiếu này đã được xác nhận chuyển trước đó, hoặc đã nằm trong phiếu chi tiền mặt' : 'Không bỏ xác nhận được — bảng lương đã chi kèm phiếu chi tiền mặt',
      409
    );
  await logAudit(
    actor, actor, 'update', 'HrPayslip', `${month}/${userId}`,
    done
      ? `Xác nhận đã chuyển lương ${month} cho ${rows[0].UserName}: ${fmtN(rows[0].Net)} → ${t.bankName} ${t.account}`
      : `Bỏ xác nhận đã chuyển lương ${month} của ${rows[0].UserName}`
  );
  return getPayroll(month);
}

/**
 * Đánh dấu đã chi lương; `createVoucher` → ghi 1 phiếu chi tiền mặt (mỗi người 1 dòng định khoản Nợ 334 / Có 1111).
 * Người đã chuyển khoản KHÔNG nằm trong phiếu chi tiền mặt.
 */
export async function markPaid(month: string, actor: string, createVoucher: boolean) {
  const r = await getPayroll(month);
  if (!r.payroll || r.payroll.Status !== 'published') throw httpError('Chỉ chi lương khi bảng lương đã công bố');
  let voucherId: number | null = null;
  if (createVoucher) {
    const rows = r.payslips.filter((s) => s.Net > 0 && !s.TransferredAt);
    if (!rows.length) throw httpError('Không còn ai nhận tiền mặt — bỏ tích lập phiếu chi tiền mặt');
    const total = rows.reduce((s, x) => s + x.Net, 0);
    const label = `${month.slice(5)}/${month.slice(0, 4)}`;
    voucherId = await saveVoucher(
      {
        Type: 'chi',
        VoucherDate: vnDateStr(),
        Partner: 'Nhân viên',
        Reason: `Chi lương tháng ${label}`,
        Amount: total,
        PaymentMethod: 'Tiền mặt',
        Note: `Bảng lương tháng ${label} — ${rows.length} người`,
      },
      rows.map((s) => ({ Description: `Lương tháng ${label} — ${s.UserName}`, DebitAccount: '334', CreditAccount: '1111', Amount: s.Net })),
      actor
    );
  }
  await executeNonQuery(
    `UPDATE HrPayrolls SET Status = 'paid', PaidBy = @By, PaidAt = SYSUTCDATETIME(), CashVoucherId = @V WHERE Id = @Id AND Status = 'published'`,
    { Id: { type: sql.Int, value: r.payroll.Id }, By: { type: sql.NVarChar(100), value: actor }, V: { type: sql.Int, value: voucherId } }
  );
  await logAudit(actor, actor, 'update', 'HrPayroll', month, `Đã chi lương${voucherId ? ` — phiếu chi #${voucherId}` : ''}`);
  return getPayroll(month);
}

export async function saveAdjustment(input: any, actor: string): Promise<void> {
  await ensureHrSchema();
  const month = String(input?.YearMonth || '');
  if (!/^\d{4}-\d{2}$/.test(month)) throw httpError('Tháng không hợp lệ');
  await assertDraft(month);
  const kind = String(input?.Kind || '') as AdjKind;
  if (!(kind in ADJ_KINDS)) throw httpError('Chọn loại: thưởng / phạt / tạm ứng / thuế TNCN');
  const amount = Math.round(Number(input?.Amount) || 0);
  if (amount <= 0) throw httpError('Số tiền phải lớn hơn 0');
  const note = String(input?.Note || '').trim().slice(0, 300);
  if (!note) throw httpError('Nhập nội dung');
  const userId = Number(input?.UserId);
  if (!userId) throw httpError('Chọn nhân viên');
  await executeNonQuery(
    `INSERT INTO HrPayAdjustments (YearMonth, UserId, Kind, Amount, Note, CreatedBy) VALUES (@M, @U, @K, @A, @N, @By)`,
    {
      M: { type: sql.Char(7), value: month },
      U: { type: sql.Int, value: userId },
      K: { type: sql.VarChar(12), value: kind },
      A: { type: sql.Decimal(18, 0), value: amount },
      N: { type: sql.NVarChar(300), value: note },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  await logAudit(actor, actor, 'create', 'HrPayAdjustment', `${month}/${userId}`, `${ADJ_KINDS[kind]} ${fmtN(amount)} — ${note}`);
}

export async function deleteAdjustment(id: number, actor: string): Promise<void> {
  await ensureHrSchema();
  const rows = await executeQuery<any>('SELECT YearMonth FROM HrPayAdjustments WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  if (!rows[0]) throw httpError('Không tìm thấy', 404);
  await assertDraft(String(rows[0].YearMonth));
  await executeNonQuery('DELETE FROM HrPayAdjustments WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  await logAudit(actor, actor, 'delete', 'HrPayAdjustment', String(id), 'Xoá thưởng / khấu trừ');
}

// ───────────────────────── Phiếu lương của tôi ─────────────────────────

export async function myPayslips(userId: number) {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT TOP 24 s.*, p.YearMonth, p.Status AS PayrollStatus FROM HrPayslips s JOIN HrPayrolls p ON p.Id = s.PayrollId
     WHERE s.UserId = @U AND p.Status IN ('published','paid') ORDER BY p.YearMonth DESC`,
    { U: { type: sql.Int, value: userId } }
  );
  return rows.map((r) => ({ ...mapPayslip(r), YearMonth: String(r.YearMonth), PayrollStatus: r.PayrollStatus as string }));
}

export async function respondPayslip(id: number, userId: number, action: 'confirm' | 'feedback', note: string, actor: string) {
  await ensureHrSchema();
  const text = String(note || '').trim().slice(0, 500);
  if (action === 'feedback' && !text) throw httpError('Nhập nội dung phản hồi');
  const rows = await executeQuery<any>(
    `UPDATE s SET EmployeeStatus = @S, EmployeeNote = @N, EmployeeAt = SYSUTCDATETIME()
     OUTPUT inserted.UserName FROM HrPayslips s JOIN HrPayrolls p ON p.Id = s.PayrollId
     WHERE s.Id = @Id AND s.UserId = @U AND p.Status IN ('published','paid')`,
    {
      Id: { type: sql.Int, value: id },
      U: { type: sql.Int, value: userId },
      S: { type: sql.VarChar(10), value: action === 'confirm' ? 'confirmed' : 'feedback' },
      N: { type: sql.NVarChar(500), value: text || null },
    }
  );
  if (!rows.length) throw httpError('Không tìm thấy phiếu lương', 404);
  await logAudit(actor, actor, 'update', 'HrPayslip', String(id), action === 'confirm' ? 'Xác nhận phiếu lương' : `Phản hồi phiếu lương: ${text}`);
}

/** Phiếu lương đã công bố mà nhân viên chưa xác nhận / phản hồi (ô Chấm công trên Dashboard app). */
export async function countUnconfirmedPayslips(userId: number): Promise<number> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT COUNT(*) AS N FROM HrPayslips s JOIN HrPayrolls p ON p.Id = s.PayrollId
     WHERE s.UserId = @U AND p.Status IN ('published','paid') AND s.EmployeeStatus IS NULL`,
    { U: { type: sql.Int, value: userId } }
  );
  return Number(rows[0]?.N) || 0;
}

// ───────────────────────── Phiếu mẫu (xem trước thiết lập) ─────────────────────────

/** Phiếu lương mẫu để xem trước "Thiết lập phiếu lương": lương 5,4tr + phụ cấp cố định 1,6tr + ăn ca 35k/ngày, 25 công, 1 ngày lễ, OT 24,5 + 3,5 giờ lễ. */
export function samplePayslip(rules: HrRules, month: string): PayslipDetail {
  const emp = {
    UserId: 0, Name: 'Nguyễn Văn A', EmployeeCode: 'NV001', Department: 'Bán hàng', Position: 'Nhân viên bán hàng', EmploymentType: 'fulltime', Birthday: null,
    Salary: {
      SalaryType: 'monthly', BaseSalary: 5_400_000, HourlyRate: 0, InsuranceSalary: 5_400_000,
      Allowances: [
        { name: 'cố định (điện thoại, xăng xe)', amount: 1_600_000, per: 'month' },
        { name: 'ăn ca', amount: 35_000, per: 'day', taxFree: true },
      ],
      Dependents: 0, LifeInsurance: 0,
    },
  } as unknown as HrEmployee;
  const totals = {
    units: 25, hours: 200, minutes: 12000, roundedMinutes: 12000, paidLeave: 0, unpaidLeave: 0, business: 0, holidayPaidDays: 1, bonusHolidays: 0,
    lateCount: 0, earlyCount: 0, lateMinutes: 0, earlyMinutes: 0, excused: 0, otMinutes: 28 * 60, otHolidayMinutes: 3.5 * 60, holidayWorkUnits: 0, holidayMinutes: 0,
    absent: 0, missingOut: 0, workDays: 25,
  };
  const ts = { UserId: 0, Name: emp.Name, EmployeeCode: 'NV001', Department: 'Bán hàng', EmploymentType: 'fulltime', Enabled: true, days: [], totals } as TsRow;
  return computePayslip(emp, ts, rules, [], month);
}
