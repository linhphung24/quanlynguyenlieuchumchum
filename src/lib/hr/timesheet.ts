/**
 * Bảng công tháng — tính trực tiếp từ lượt chấm + đơn đã duyệt + lịch xếp ca + ngày lễ (không lưu bảng riêng).
 * Công: mỗi ca cố định có đủ cặp vào → ra = số công của ca (đi muộn / về sớm KHÔNG trừ công, chỉ tính phạt).
 * Giờ: tổng các cặp vào → ra trong ngày, làm tròn theo quy định (dùng cho lương theo giờ / part-time).
 * Vắng: ngày ĐÃ XẾP CA (HrSchedules) đã qua mà không chấm, không có đơn, không phải lễ.
 */
import { ensureHrSchema } from './schema';
import { HrEmployee, HrShift, listEmployees, listShifts } from './config';
import { listPunches, Punch } from './punch';
import { approvedRequests, HrRequest } from './requests';
import { listSchedules } from './schedules';
import { getRules, HrRules, isMonthLocked, listHolidays, monthRange } from './settings';
import { addDays, vnDateStr } from './time';

export interface TsDay {
  date: string;
  /** Ký hiệu hiển thị: số công, "4.5h", P, P½, KP, CT, L, V, ? (thiếu giờ ra), "" */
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
}

export interface TsTotals {
  units: number;
  hours: number;
  minutes: number;
  roundedMinutes: number;
  paidLeave: number;
  unpaidLeave: number;
  business: number;
  /** Ngày lễ có lương không đi làm (chỉ tính cho lương tháng). */
  holidayPaidDays: number;
  /** Ngày lễ có thưởng trong tháng (nhân viên đã vào làm trước ngày đó). */
  bonusHolidays: number;
  lateCount: number;
  earlyCount: number;
  lateMinutes: number;
  earlyMinutes: number;
  excused: number;
  otMinutes: number;
  /** Phần làm thêm giờ rơi vào ngày lễ (đã gồm trong otMinutes). */
  otHolidayMinutes: number;
  /** Công đi làm vào ngày lễ (đã gồm trong units). */
  holidayWorkUnits: number;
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

export function roundMinutes(m: number, rules: Pick<HrRules, 'roundMinutes' | 'roundMode'>): number {
  const step = rules.roundMinutes;
  if (!step || m <= 0) return Math.max(0, m);
  const f = rules.roundMode === 'up' ? Math.ceil : rules.roundMode === 'nearest' ? Math.round : Math.floor;
  return f(m / step) * step;
}

const minutesBetween = (a: string, b: string) => Math.max(0, Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 60_000));

function buildRow(
  emp: HrEmployee,
  dates: string[],
  today: string,
  punches: Punch[],
  requests: HrRequest[],
  schedules: Map<string, number[]>,
  holidays: Map<string, { name: string; paid: boolean; bonus: boolean }>,
  shiftById: Map<number, HrShift>,
  rules: HrRules
): TsRow {
  const totals: TsTotals = {
    units: 0, hours: 0, minutes: 0, roundedMinutes: 0, paidLeave: 0, unpaidLeave: 0, business: 0, holidayPaidDays: 0,
    bonusHolidays: 0, lateCount: 0, earlyCount: 0, lateMinutes: 0, earlyMinutes: 0, excused: 0, otMinutes: 0, otHolidayMinutes: 0, holidayWorkUnits: 0,
    absent: 0, missingOut: 0, workDays: 0,
  };
  const days: TsDay[] = [];
  for (const date of dates) {
    const list = punches.filter((p) => p.WorkDate === date).sort((a, b) => a.PunchAt.localeCompare(b.PunchAt));
    const reqs = requests.filter((r) => r.FromDate <= date && r.ToDate >= date);
    const hol = holidays.get(date) || null;

    // Cặp vào → ra
    let minutes = 0;
    let open: Punch | null = null;
    const doneShifts = new Set<number>();
    for (const p of list) {
      if (p.Kind === 'in') open = p;
      else if (open) {
        minutes += minutesBetween(open.PunchAt, p.PunchAt);
        const sid = open.ShiftId ?? p.ShiftId;
        if (sid) doneShifts.add(sid);
        open = null;
      }
    }
    let units = 0;
    for (const sid of Array.from(doneShifts)) {
      const s = shiftById.get(sid);
      if (s?.Kind === 'fixed') units += s.WorkUnits;
    }
    units = Math.round(units * 100) / 100;
    const missingOut = !!open && date < today;

    const lateMinutes = list.filter((p) => p.Kind === 'in').reduce((s, p) => s + p.LateMinutes, 0);
    const earlyMinutes = list.filter((p) => p.Kind === 'out').reduce((s, p) => s + p.EarlyMinutes, 0);
    const lateExcused = lateMinutes > 0 && reqs.some((r) => r.Type === 'late_early' && r.PunchKind === 'in');
    const earlyExcused = earlyMinutes > 0 && reqs.some((r) => r.Type === 'late_early' && r.PunchKind === 'out');

    const leaveReq = reqs.find((r) => r.Type === 'leave' || r.Type === 'unpaid' || r.Type === 'business') || null;
    const leave = leaveReq ? (leaveReq.Type === 'leave' ? 'P' : leaveReq.Type === 'unpaid' ? 'KP' : 'CT') : null;
    const leaveDays = leaveReq ? (leaveReq.HalfDay ? 0.5 : 1) : 0;
    const otMinutes = reqs.filter((r) => r.Type === 'overtime').reduce((s, r) => s + (r.Minutes || 0), 0);
    // Ngày xếp ca thật (bỏ qua ngày nghỉ ShiftId = 0)
    const scheduled = (schedules.get(date) || []).some((id) => id > 0);
    const absent = scheduled && date < today && !list.length && !leaveReq && !hol;
    const holidayPaid = !!hol?.paid && !list.length && !leaveReq;
    const rounded = roundMinutes(minutes, rules);

    let code = '';
    if (units > 0) code = String(units).replace('.', ',');
    else if (minutes > 0) code = `${Math.round((rounded / 60) * 100) / 100}h`.replace('.', ',');
    if (leave) code = code ? `${code}+${leave}${leaveDays === 0.5 ? '½' : ''}` : `${leave}${leaveDays === 0.5 ? '½' : ''}`;
    if (!code && hol) code = 'L';
    if (!code && absent) code = 'V';
    if (missingOut) code = `${code || ''}?`;

    days.push({
      date, code, units, minutes, roundedMinutes: rounded, lateMinutes, earlyMinutes,
      late: lateMinutes > 0 && !lateExcused, early: earlyMinutes > 0 && !earlyExcused, lateExcused, earlyExcused,
      leave, leaveDays, holiday: hol?.name || null, holidayPaid, otMinutes, scheduled, absent, missingOut,
      shifts: Array.from(new Set(list.map((p) => p.ShiftName).filter((x): x is string => !!x))),
    });

    totals.units += units;
    totals.minutes += minutes;
    totals.roundedMinutes += rounded;
    if (leave === 'P') totals.paidLeave += leaveDays;
    if (leave === 'KP') totals.unpaidLeave += leaveDays;
    if (leave === 'CT') totals.business += leaveDays;
    if (holidayPaid) totals.holidayPaidDays += 1;
    if (hol?.bonus && (!emp.StartDate || emp.StartDate <= date)) totals.bonusHolidays += 1;
    // Mỗi lượt vào muộn / ra sớm = 1 lần (ca gãy có thể muộn 2 lần / ngày)
    if (!lateExcused) totals.lateCount += list.filter((p) => p.Kind === 'in' && p.LateMinutes > 0).length;
    if (!earlyExcused) totals.earlyCount += list.filter((p) => p.Kind === 'out' && p.EarlyMinutes > 0).length;
    if (lateExcused || earlyExcused) totals.excused += (lateExcused ? 1 : 0) + (earlyExcused ? 1 : 0);
    totals.lateMinutes += lateExcused ? 0 : lateMinutes;
    totals.earlyMinutes += earlyExcused ? 0 : earlyMinutes;
    totals.otMinutes += otMinutes;
    if (hol) {
      totals.otHolidayMinutes += otMinutes;
      totals.holidayWorkUnits += units;
    }
    if (absent) totals.absent += 1;
    if (missingOut) totals.missingOut += 1;
    if (list.length) totals.workDays += 1;
  }
  totals.units = Math.round(totals.units * 100) / 100;
  totals.holidayWorkUnits = Math.round(totals.holidayWorkUnits * 100) / 100;
  totals.hours = Math.round((totals.roundedMinutes / 60) * 100) / 100;
  return {
    UserId: emp.UserId,
    Name: emp.Name,
    EmployeeCode: emp.EmployeeCode,
    Department: emp.Department,
    EmploymentType: emp.EmploymentType,
    Enabled: emp.Enabled,
    days,
    totals,
  };
}

export async function computeTimesheet(month: string, opts: { userId?: number | null } = {}) {
  await ensureHrSchema();
  if (!/^\d{4}-\d{2}$/.test(month)) throw Object.assign(new Error('Tháng không hợp lệ'), { status: 400 });
  const { from, to } = monthRange(month);
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const [employees, shifts, punches, requests, scheduleList, holidayList, rules, locked] = await Promise.all([
    listEmployees(),
    listShifts({ includeInactive: true }),
    listPunches({ from, to, userId: opts.userId }),
    approvedRequests(from, to, opts.userId),
    listSchedules(from, to, opts.userId),
    listHolidays(from, to),
    getRules(),
    isMonthLocked(month),
  ]);
  const shiftById = new Map(shifts.map((s) => [s.Id, s]));
  const holidays = new Map(holidayList.map((h) => [h.Date, { name: h.Name, paid: h.Paid, bonus: h.Bonus }]));
  const usersWithPunch = new Set(punches.map((p) => p.UserId));
  const today = vnDateStr();
  const rows = employees
    .filter((e) => (opts.userId ? e.UserId === opts.userId : e.Enabled || usersWithPunch.has(e.UserId)))
    .map((e) => {
      const sched = new Map<string, number[]>();
      for (const s of scheduleList) if (s.UserId === e.UserId) sched.set(s.WorkDate, [...(sched.get(s.WorkDate) || []), s.ShiftId]);
      return buildRow(
        e,
        dates,
        today,
        punches.filter((p) => p.UserId === e.UserId),
        requests.filter((r) => r.UserId === e.UserId),
        sched,
        holidays,
        shiftById,
        rules
      );
    });
  return { month, from, to, dates, locked, holidays: holidayList, rules, rows };
}
