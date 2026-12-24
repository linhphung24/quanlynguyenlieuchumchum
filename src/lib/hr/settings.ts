/**
 * Quy định chấm công / lương (bảng key/value HrSettings, key `rules`) + ngày lễ + khoá bảng công theo tháng.
 * Sửa ở web: Nhân sự → Ca làm & Địa điểm → tab Quy định / Ngày lễ.
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureHrSchema, parseJson } from './schema';
import { isDateStr } from './time';

export interface HrRules {
  /** Phạt mỗi lần đi muộn / về sớm (không có đơn được duyệt). */
  lateFine: number;
  earlyFine: number;
  /** Thưởng mỗi ngày lễ (ngày lễ có đánh dấu "có thưởng") trong tháng. */
  holidayBonus: number;
  /** Thưởng tháng sinh nhật (ngày sinh lấy ở hồ sơ tài khoản). */
  birthdayBonus: number;
  /** Loại hợp đồng được thưởng lễ / sinh nhật. */
  bonusEmploymentTypes: string[];
  /** Phép năm cơ bản (Bộ luật Lao động 2019 Điều 113: 12 ngày). */
  annualLeaveDays: number;
  /** Cứ đủ N năm làm việc được cộng 1 ngày phép (Điều 114: 5 năm). 0 = không cộng. */
  leaveSeniorityYears: number;
  /** Loại hợp đồng có phép năm. */
  leaveEmploymentTypes: string[];
  /** Ngày công chuẩn / tháng cho lương tháng. */
  standardDays: number;
  /** Làm tròn giờ part-time (lương theo giờ) mỗi ngày: số phút + kiểu làm tròn. 0 = không làm tròn. */
  roundMinutes: number;
  roundMode: 'down' | 'nearest' | 'up';
  /** Hệ số làm thêm giờ ngày thường. */
  otMultiplier: number;
  /** ── Thiết lập phiếu lương ── */
  /** Số giờ / công (đơn giá giờ = đơn giá ngày / số giờ). */
  hoursPerDay: number;
  /** Phụ cấp cố định theo tháng cộng vào lương rồi chia theo ngày công (false = trả đủ tháng, dòng riêng). */
  prorateFixedAllowances: boolean;
  /** Đơn giá ngày / giờ (tăng ca, ngày lễ) tính trên lương + phụ cấp cố định (false = chỉ lương). */
  rateIncludesAllowances: boolean;
  /** Hệ số làm thêm giờ ngày lễ. */
  otHolidayMultiplier: number;
  /** Hệ số công đi làm vào ngày lễ (ngày lễ nghỉ vẫn được trả 1 ngày lương). */
  holidayWorkMultiplier: number;
  /** Lương theo giờ (part-time): cộng thêm N × đơn giá cho giờ làm ngày lễ (giờ đó vẫn nằm trong tổng giờ 100% → 2 = tổng 300%). */
  hourlyHolidayExtra: number;
  /** Phiếu lương hiện cả các dòng 0 đ (thưởng, thuế TNCN, phạt). */
  showZeroLines: boolean;
  /** Ghi chú cuối phiếu lương. */
  payslipNote: string;
  /** Tỷ lệ BHXH + BHYT + BHTN người lao động đóng (% lương đóng bảo hiểm). */
  insuranceRate: number;
  /** Tự tính thuế TNCN theo biểu luỹ tiến (dòng "Thuế TNCN" nhập tay ở Bảng lương sẽ thay số tự tính). */
  autoTax: boolean;
  /** Giảm trừ gia cảnh bản thân / mỗi người phụ thuộc (đ / tháng). */
  taxSelfDeduction: number;
  taxDependentDeduction: number;
  /** Ăn ca + tăng ca cũng chia theo công thực tế / công chuẩn (giống file Excel lương cũ của tiệm). */
  prorateMealOt: boolean;
  /** Thưởng, lương ngày lễ, lương bổ sung tính vào thu nhập chịu thuế (đúng Luật Thuế TNCN). false = cách HappyTime cũ (bỏ qua). */
  taxBonusHoliday: boolean;
  /** Mức tiền ăn giữa ca chi bằng tiền được miễn thuế / tháng (NĐ 253/2026: 1.200.000 từ 01/7/2026). 0 = không giới hạn. */
  mealTaxFreeCap: number;
  /** Phần tiền tăng ca / làm ngày lễ trả cao hơn ngày thường được miễn thuế. */
  otPremiumTaxFree: boolean;
  /** Loại hợp đồng khấu trừ 10% (không HĐLĐ / HĐ dưới 3 tháng) thay cho biểu luỹ tiến. */
  casualTaxTypes: string[];
  /** Ngưỡng khấu trừ 10% mỗi lần trả (NĐ 253/2026: 5.000.000 từ 01/7/2026). */
  casualTaxThreshold: number;
  /** Nhắc chấm công qua thông báo đẩy. */
  remindEnabled: boolean;
  remindBeforeMin: number;
  remindAfterMin: number;
  /** Trưởng tổ (Công việc bếp) được duyệt đơn của thành viên tổ. */
  leaderApproves: boolean;
  /**
   * Làm nối nhiều ca trong ngày (vd ca 5 + ca 6) mà chỉ chấm vào đầu / ra cuối: ca sau vẫn tính đủ công
   * nếu thiếu ≤ N phút (phần thiếu tính thành về sớm). Thiếu nhiều hơn = không tính ca đó.
   */
  shiftToleranceMin: number;
  /**
   * Tự chấm RA khi hết ca mà quên chấm — chỉ áp cho lượt VÀO chấm từ điện thoại đã được quản lý xác minh.
   * Chạy sau giờ hết ca `autoOutDelayMin` phút, giờ ra ghi = giờ hết ca.
   */
  autoOutEnabled: boolean;
  autoOutDelayMin: number;
  /**
   * Bằng chứng còn ở cửa hàng lúc hết ca (app bị đánh thức bằng thông báo ngầm, tự đọc Wi-Fi / GPS gửi về):
   * 'wifi' = chỉ nhận Wi-Fi của địa điểm · 'wifi_gps' = Wi-Fi hoặc GPS trong bán kính. Không có bằng chứng → không tự chấm ra.
   */
  autoOutPresence: 'wifi' | 'wifi_gps';
  /** Bắt đầu kiểm tra trước giờ hết ca bao nhiêu phút. */
  autoOutCheckBeforeMin: number;
  /** Chỉ cho chấm công trên app từ điện thoại đã được quản lý xác minh. */
  requireVerifiedDevice: boolean;
}

export const DEFAULT_RULES: HrRules = {
  lateFine: 50000,
  earlyFine: 50000,
  holidayBonus: 500000,
  birthdayBonus: 500000,
  bonusEmploymentTypes: ['fulltime', 'probation', 'parttime', 'seasonal'],
  annualLeaveDays: 12,
  leaveSeniorityYears: 5,
  leaveEmploymentTypes: ['fulltime'],
  standardDays: 26,
  roundMinutes: 15,
  roundMode: 'down',
  otMultiplier: 1.5,
  hoursPerDay: 8,
  prorateFixedAllowances: true,
  rateIncludesAllowances: true,
  otHolidayMultiplier: 2,
  holidayWorkMultiplier: 3,
  hourlyHolidayExtra: 2,
  showZeroLines: true,
  payslipNote: '',
  insuranceRate: 10.5,
  autoTax: true,
  taxSelfDeduction: 15_500_000,
  taxDependentDeduction: 6_200_000,
  prorateMealOt: false,
  taxBonusHoliday: true,
  mealTaxFreeCap: 1_200_000,
  otPremiumTaxFree: true,
  casualTaxTypes: ['seasonal', 'collaborator'],
  casualTaxThreshold: 5_000_000,
  remindEnabled: true,
  remindBeforeMin: 10,
  remindAfterMin: 30,
  leaderApproves: true,
  shiftToleranceMin: 30,
  autoOutEnabled: true,
  autoOutDelayMin: 15,
  autoOutPresence: 'wifi',
  autoOutCheckBeforeMin: 15,
  requireVerifiedDevice: false,
};

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const TYPES = ['fulltime', 'parttime', 'probation', 'seasonal', 'intern', 'collaborator', 'apprentice', 'outsourced'];

export function normalizeRules(raw: any): HrRules {
  const d = DEFAULT_RULES;
  const r = raw && typeof raw === 'object' ? raw : {};
  const types = (v: unknown, def: string[]) => (Array.isArray(v) ? v.filter((t) => TYPES.includes(t)) : def);
  return {
    lateFine: num(r.lateFine, d.lateFine, 0, 10_000_000),
    earlyFine: num(r.earlyFine, d.earlyFine, 0, 10_000_000),
    holidayBonus: num(r.holidayBonus, d.holidayBonus, 0, 100_000_000),
    birthdayBonus: num(r.birthdayBonus, d.birthdayBonus, 0, 100_000_000),
    bonusEmploymentTypes: types(r.bonusEmploymentTypes, d.bonusEmploymentTypes),
    annualLeaveDays: num(r.annualLeaveDays, d.annualLeaveDays, 0, 60),
    leaveSeniorityYears: num(r.leaveSeniorityYears, d.leaveSeniorityYears, 0, 50),
    leaveEmploymentTypes: types(r.leaveEmploymentTypes, d.leaveEmploymentTypes),
    standardDays: num(r.standardDays, d.standardDays, 1, 31),
    roundMinutes: num(r.roundMinutes, d.roundMinutes, 0, 60),
    roundMode: r.roundMode === 'up' || r.roundMode === 'nearest' ? r.roundMode : 'down',
    otMultiplier: num(r.otMultiplier, d.otMultiplier, 1, 5),
    hoursPerDay: num(r.hoursPerDay, d.hoursPerDay, 1, 24),
    prorateFixedAllowances: r.prorateFixedAllowances === undefined ? d.prorateFixedAllowances : !!r.prorateFixedAllowances,
    rateIncludesAllowances: r.rateIncludesAllowances === undefined ? d.rateIncludesAllowances : !!r.rateIncludesAllowances,
    otHolidayMultiplier: num(r.otHolidayMultiplier, d.otHolidayMultiplier, 1, 5),
    holidayWorkMultiplier: num(r.holidayWorkMultiplier, d.holidayWorkMultiplier, 1, 5),
    hourlyHolidayExtra: num(r.hourlyHolidayExtra, d.hourlyHolidayExtra, 0, 5),
    showZeroLines: r.showZeroLines === undefined ? d.showZeroLines : !!r.showZeroLines,
    payslipNote: typeof r.payslipNote === 'string' ? r.payslipNote.slice(0, 500) : d.payslipNote,
    insuranceRate: num(r.insuranceRate, d.insuranceRate, 0, 50),
    autoTax: r.autoTax === undefined ? d.autoTax : !!r.autoTax,
    taxSelfDeduction: num(r.taxSelfDeduction, d.taxSelfDeduction, 0, 1_000_000_000),
    taxDependentDeduction: num(r.taxDependentDeduction, d.taxDependentDeduction, 0, 1_000_000_000),
    prorateMealOt: !!r.prorateMealOt,
    taxBonusHoliday: r.taxBonusHoliday === undefined ? d.taxBonusHoliday : !!r.taxBonusHoliday,
    mealTaxFreeCap: num(r.mealTaxFreeCap, d.mealTaxFreeCap, 0, 100_000_000),
    otPremiumTaxFree: r.otPremiumTaxFree === undefined ? d.otPremiumTaxFree : !!r.otPremiumTaxFree,
    casualTaxTypes: types(r.casualTaxTypes, d.casualTaxTypes),
    casualTaxThreshold: num(r.casualTaxThreshold, d.casualTaxThreshold, 0, 1_000_000_000),
    remindEnabled: r.remindEnabled === undefined ? d.remindEnabled : !!r.remindEnabled,
    remindBeforeMin: num(r.remindBeforeMin, d.remindBeforeMin, 0, 120),
    remindAfterMin: num(r.remindAfterMin, d.remindAfterMin, 5, 240),
    leaderApproves: r.leaderApproves === undefined ? d.leaderApproves : !!r.leaderApproves,
    shiftToleranceMin: num(r.shiftToleranceMin, d.shiftToleranceMin, 0, 240),
    autoOutEnabled: r.autoOutEnabled === undefined ? d.autoOutEnabled : !!r.autoOutEnabled,
    autoOutDelayMin: num(r.autoOutDelayMin, d.autoOutDelayMin, 5, 180),
    autoOutPresence: r.autoOutPresence === 'wifi_gps' ? 'wifi_gps' : 'wifi',
    autoOutCheckBeforeMin: num(r.autoOutCheckBeforeMin, d.autoOutCheckBeforeMin, 5, 60),
    requireVerifiedDevice: !!r.requireVerifiedDevice,
  };
}

export async function getRules(): Promise<HrRules & { UpdatedBy?: string | null; UpdatedAt?: string | null }> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(`SELECT Value, UpdatedBy, UpdatedAt FROM HrSettings WHERE [Key] = 'rules'`);
  return {
    ...normalizeRules(parseJson(rows[0]?.Value, {})),
    UpdatedBy: rows[0]?.UpdatedBy || null,
    UpdatedAt: rows[0]?.UpdatedAt ? new Date(rows[0].UpdatedAt).toISOString() : null,
  };
}

export async function saveRules(input: any, actor: string): Promise<HrRules> {
  await ensureHrSchema();
  const before = await getRules();
  const rules = normalizeRules({ ...before, ...input });
  await executeNonQuery(
    `IF EXISTS (SELECT 1 FROM HrSettings WHERE [Key] = 'rules')
       UPDATE HrSettings SET Value = @V, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = 'rules'
     ELSE INSERT INTO HrSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('rules', @V, @By, SYSUTCDATETIME())`,
    { V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(rules) }, By: { type: sql.NVarChar(100), value: actor } }
  );
  const changed = (Object.keys(rules) as (keyof HrRules)[])
    .filter((k) => JSON.stringify(rules[k]) !== JSON.stringify((before as any)[k]))
    .map((k) => `${k}: ${JSON.stringify((before as any)[k])} → ${JSON.stringify(rules[k])}`);
  await logAudit(actor, actor, 'update', 'HrRules', 'rules', changed.join('; ') || 'Không đổi');
  return rules;
}

// ───────────────────────── Ngày lễ ─────────────────────────

export interface HrHoliday {
  Id: number;
  Date: string;
  Name: string;
  /** Nghỉ có hưởng lương (nhân viên lương tháng không đi làm vẫn được tính công). */
  Paid: boolean;
  /** Có thưởng ngày lễ. */
  Bonus: boolean;
}

const dateOnly = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : '');

export async function listHolidays(from: string, to: string): Promise<HrHoliday[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>('SELECT * FROM HrHolidays WHERE HolidayDate BETWEEN @F AND @T ORDER BY HolidayDate', {
    F: { type: sql.Date, value: from },
    T: { type: sql.Date, value: to },
  });
  return rows.map((r) => ({ Id: Number(r.Id), Date: dateOnly(r.HolidayDate), Name: r.Name, Paid: !!r.Paid, Bonus: !!r.Bonus }));
}

export async function saveHoliday(input: any, actor: string): Promise<void> {
  await ensureHrSchema();
  if (!isDateStr(input?.Date)) throw Object.assign(new Error('Chọn ngày lễ'), { status: 400 });
  const name = String(input?.Name || '').trim().slice(0, 100);
  if (!name) throw Object.assign(new Error('Nhập tên ngày lễ'), { status: 400 });
  await executeNonQuery(
    `IF EXISTS (SELECT 1 FROM HrHolidays WHERE HolidayDate = @D)
       UPDATE HrHolidays SET Name = @N, Paid = @P, Bonus = @B WHERE HolidayDate = @D
     ELSE INSERT INTO HrHolidays (HolidayDate, Name, Paid, Bonus, CreatedBy) VALUES (@D, @N, @P, @B, @By)`,
    {
      D: { type: sql.Date, value: input.Date },
      N: { type: sql.NVarChar(100), value: name },
      P: { type: sql.Bit, value: input?.Paid === false ? 0 : 1 },
      B: { type: sql.Bit, value: input?.Bonus === false ? 0 : 1 },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  await logAudit(actor, actor, 'update', 'HrHoliday', input.Date, name);
}

export async function deleteHoliday(id: number, actor: string): Promise<void> {
  await ensureHrSchema();
  await executeNonQuery('DELETE FROM HrHolidays WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  await logAudit(actor, actor, 'delete', 'HrHoliday', String(id), 'Xoá ngày lễ');
}

/** Ngày lễ dương lịch cố định của Việt Nam (âm lịch — Tết, Giỗ Tổ — phải thêm tay theo từng năm). */
export const FIXED_VN_HOLIDAYS = [
  { md: '01-01', name: 'Tết Dương lịch' },
  { md: '04-30', name: 'Ngày Giải phóng miền Nam' },
  { md: '05-01', name: 'Quốc tế Lao động' },
  { md: '09-02', name: 'Quốc khánh' },
];

// ───────────────────────── Khoá bảng công ─────────────────────────

export async function lockedMonths(): Promise<{ YearMonth: string; LockedBy: string; LockedAt: string }[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>('SELECT * FROM HrTimesheetLocks ORDER BY YearMonth DESC');
  return rows.map((r) => ({ YearMonth: String(r.YearMonth), LockedBy: r.LockedBy, LockedAt: new Date(r.LockedAt).toISOString() }));
}

export async function isMonthLocked(dateOrMonth: string): Promise<boolean> {
  await ensureHrSchema();
  const rows = await executeQuery<any>('SELECT 1 AS X FROM HrTimesheetLocks WHERE YearMonth = @M', {
    M: { type: sql.Char(7), value: dateOrMonth.slice(0, 7) },
  });
  return rows.length > 0;
}

/** Ném lỗi nếu 1 trong các ngày thuộc tháng đã khoá bảng công. */
export async function assertNotLocked(dates: string[]): Promise<void> {
  const months = Array.from(new Set(dates.filter(Boolean).map((d) => d.slice(0, 7))));
  for (const m of months) {
    if (await isMonthLocked(m)) {
      throw Object.assign(new Error(`Bảng công tháng ${m.slice(5)}/${m.slice(0, 4)} đã khoá — mở khoá trước khi thay đổi`), { status: 409 });
    }
  }
}

export async function setMonthLock(month: string, locked: boolean, actor: string): Promise<void> {
  await ensureHrSchema();
  if (!/^\d{4}-\d{2}$/.test(month)) throw Object.assign(new Error('Tháng không hợp lệ'), { status: 400 });
  if (locked) {
    await executeNonQuery(
      `IF NOT EXISTS (SELECT 1 FROM HrTimesheetLocks WHERE YearMonth = @M) INSERT INTO HrTimesheetLocks (YearMonth, LockedBy) VALUES (@M, @By)`,
      { M: { type: sql.Char(7), value: month }, By: { type: sql.NVarChar(100), value: actor } }
    );
  } else {
    const paid = await executeQuery<any>(`SELECT 1 AS X FROM HrPayrolls WHERE YearMonth = @M AND Status IN ('published','paid')`, {
      M: { type: sql.Char(7), value: month },
    });
    if (paid.length) throw Object.assign(new Error('Bảng lương tháng này đã công bố — huỷ công bố bảng lương trước'), { status: 409 });
    await executeNonQuery('DELETE FROM HrTimesheetLocks WHERE YearMonth = @M', { M: { type: sql.Char(7), value: month } });
  }
  await logAudit(actor, actor, 'update', 'HrTimesheet', month, locked ? 'Khoá bảng công' : 'Mở khoá bảng công');
}

export function monthRange(month: string): { from: string; to: string; days: number } {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}`, days };
}
