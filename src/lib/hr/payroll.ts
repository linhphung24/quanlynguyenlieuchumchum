/**
 * Bảng lương tháng: tính từ bảng công + thiết lập lương từng người + quy định + thưởng / khấu trừ / tạm ứng nhập tay.
 * Trạng thái: draft (tính lại được) → published (khoá bảng công, nhân viên xem phiếu lương trên app) → paid (đã chi, có thể ghi phiếu chi).
 * Phiếu lương lưu bản chụp chi tiết (Detail JSON) → sửa quy định / lương sau không làm đổi phiếu đã công bố.
 */
import { executeQuery, executeNonQuery, getDbPool, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { saveVoucher } from '@/services/cashVoucherService';
import { ensureHrSchema, parseJson } from './schema';
import { HrEmployee, listEmployees } from './config';
import { computeTimesheet, TsRow } from './timesheet';
import { getRules, HrRules, monthRange, setMonthLock } from './settings';
import { notifyHrUsers } from './push';
import { vnDateStr } from './time';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const round = (n: number) => Math.round(n);

export const ADJ_KINDS = { bonus: 'Thưởng / lương bổ sung', deduction: 'Phạt / khấu trừ', advance: 'Tạm ứng', tax: 'Thuế TNCN' } as const;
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
  // Phụ cấp theo ngày (ăn ca...) × số ngày đi làm thực tế
  const dayCount = t.units > 0 ? t.units + t.business : t.workDays;
  for (const a of dayAllowances) earn('meal', `Phụ cấp ${a.name}`, a.amount * dayCount, `${fmtN(dayCount)} ngày × ${fmtN(a.amount)}`);

  if (otNormalHours > 0) {
    earn('ot', 'Lương tăng ca (OT)', otNormalHours * hourlyRate * rules.otMultiplier, `${fmtN(otNormalHours)} giờ × ${fmtN(round(hourlyRate))}${rules.otMultiplier !== 1 ? ` × ${fmtN(rules.otMultiplier * 100)}%` : ''}`);
  }

  // Lương ngày lễ: ngày lễ nghỉ hưởng lương (lương tháng) + công đi làm ngày lễ + tăng ca ngày lễ
  const holidayParts: string[] = [];
  let holidayPay = 0;
  const paidHolidays = sal.SalaryType === 'monthly' ? t.holidayPaidDays : 0;
  if (paidHolidays) {
    holidayPay += paidHolidays * dailyRate;
    holidayParts.push(`${fmtN(paidHolidays)} ngày × ${fmtN(round(dailyRate))}`);
  }
  if (holidayWorkUnits) {
    holidayPay += holidayWorkUnits * dailyRate * rules.holidayWorkMultiplier;
    holidayParts.push(`${fmtN(holidayWorkUnits)} công đi làm × ${fmtN(rules.holidayWorkMultiplier * 100)}%`);
  }
  if (otHolidayHours) {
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
  for (const a of adjustments.filter((x) => x.Kind === 'bonus')) earn('bonus', `Lương bổ sung / Thưởng: ${a.Note}`, a.Amount);
  if (lines.length === before) earn('bonus', 'Lương bổ sung / Tiền thưởng', 0, undefined, true);

  // Giảm trừ
  if (sal.InsuranceSalary && rules.insuranceRate) {
    deduct('insurance', 'BHXH, BHYT, BHTN', (sal.InsuranceSalary * rules.insuranceRate) / 100, `${fmtN(rules.insuranceRate)}% × ${fmtN(sal.InsuranceSalary)}`);
  } else deduct('insurance', 'BHXH, BHYT, BHTN', 0, sal.InsuranceSalary ? undefined : 'Chưa khai báo lương đóng bảo hiểm', true);
  const taxes = adjustments.filter((x) => x.Kind === 'tax');
  for (const a of taxes) deduct('tax', 'Thuế TNCN', a.Amount, a.Note || undefined);
  if (!taxes.length) deduct('tax', 'Thuế TNCN', 0, undefined, true);
  const fineStart = lines.length;
  if (t.lateCount && rules.lateFine) deduct('fine', 'Trừ đi muộn', t.lateCount * rules.lateFine, `${t.lateCount} lần × ${fmtN(rules.lateFine)}`);
  if (t.earlyCount && rules.earlyFine) deduct('fine', 'Trừ về sớm', t.earlyCount * rules.earlyFine, `${t.earlyCount} lần × ${fmtN(rules.earlyFine)}`);
  for (const a of adjustments.filter((x) => x.Kind === 'deduction')) deduct('fine', `Phạt / khấu trừ: ${a.Note}`, a.Amount);
  if (lines.length === fineStart) deduct('fine', 'Trừ đi muộn / về sớm / phạt vi phạm', 0, undefined, true);
  for (const a of adjustments.filter((x) => x.Kind === 'advance')) deduct('advance', `Tạm ứng: ${a.Note}`, a.Amount);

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
    ? (await executeQuery<any>('SELECT * FROM HrPayslips WHERE PayrollId = @P ORDER BY UserName', { P: { type: sql.Int, value: payroll.Id } })).map(mapPayslip)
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
    if (!emp?.Configured) continue;
    if (emp.StartDate && emp.StartDate > to) continue;
    if (emp.EndDate && emp.EndDate < from) continue;
    out.push({ emp, ts });
  }
  return out;
}

/** Xem trước (không lưu) — dùng khi bảng lương chưa tính hoặc đang nháp. */
export async function previewPayroll(month: string): Promise<Omit<Payslip, 'Id' | 'PayrollId' | 'EmployeeStatus' | 'EmployeeNote' | 'EmployeeAt'>[]> {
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
  await executeNonQuery(`UPDATE HrPayrolls SET Status = 'draft' WHERE Id = @Id AND Status = 'published'`, { Id: { type: sql.Int, value: p.Id } });
  await logAudit(actor, actor, 'update', 'HrPayroll', month, 'Huỷ công bố bảng lương (bảng công vẫn khoá)');
  return getPayroll(month);
}

/** Đánh dấu đã chi lương; `createVoucher` → ghi 1 phiếu chi tiền mặt (mỗi người 1 dòng định khoản Nợ 334 / Có 1111). */
export async function markPaid(month: string, actor: string, createVoucher: boolean) {
  const r = await getPayroll(month);
  if (!r.payroll || r.payroll.Status !== 'published') throw httpError('Chỉ chi lương khi bảng lương đã công bố');
  let voucherId: number | null = null;
  if (createVoucher) {
    const rows = r.payslips.filter((s) => s.Net > 0);
    if (!rows.length) throw httpError('Không có phiếu lương nào thực lĩnh > 0');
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
        { name: 'ăn ca', amount: 35_000, per: 'day' },
      ],
    },
  } as unknown as HrEmployee;
  const totals = {
    units: 25, hours: 200, minutes: 12000, roundedMinutes: 12000, paidLeave: 0, unpaidLeave: 0, business: 0, holidayPaidDays: 1, bonusHolidays: 0,
    lateCount: 0, earlyCount: 0, lateMinutes: 0, earlyMinutes: 0, excused: 0, otMinutes: 28 * 60, otHolidayMinutes: 3.5 * 60, holidayWorkUnits: 0,
    absent: 0, missingOut: 0, workDays: 25,
  };
  const ts = { UserId: 0, Name: emp.Name, EmployeeCode: 'NV001', Department: 'Bán hàng', EmploymentType: 'fulltime', Enabled: true, days: [], totals } as TsRow;
  return computePayslip(emp, ts, rules, [], month);
}
