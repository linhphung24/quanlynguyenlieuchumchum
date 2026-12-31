/**
 * Bảng công tháng — tính trực tiếp từ lượt chấm + đơn đã duyệt + lịch xếp ca + ngày lễ (không lưu bảng riêng).
 * Công: mỗi ca cố định có đủ cặp vào → ra = số công của ca (đi muộn / về sớm KHÔNG trừ công, chỉ tính phạt).
 *   Làm nối ca (vd ca 5 + 6, chỉ chấm vào đầu / ra cuối): ca khác trong ngày được tính nếu giờ làm phủ ca đó, thiếu ≤ `shiftToleranceMin`.
 *   Ca có khung nghỉ giữa ca: ra nghỉ trưa mà không vào lại → về sớm tính tới giờ hết ca.
 * Giờ: tổng các cặp vào → ra trong ngày, làm tròn theo quy định (dùng cho lương theo giờ / part-time).
 * Vắng: ngày ĐÃ XẾP CA (HrSchedules) đã qua mà không chấm, không có đơn, không phải lễ.
 * Ca "không cần chấm công" (`HrShift.NoPunch`): ngày áp dụng ca tự tính đủ công + giờ chuẩn, không vắng / muộn / sớm.
 */
import { shiftsOverlapTime } from './shiftOverlap';
import { ensureHrSchema } from './schema';
import { HrEmployee, HrShift, listEmployees, listShifts, shiftMinutes } from './config';
import { earlyMinutesFor, listPunches, overlapWorkMinutes, Punch, shiftsForDate, slotOf, slotWorkMinutes } from './punch';
import { approvedRequests } from './requests';
import type { HrRequest } from './requestTypes';
import { listSchedules } from './schedules';
import { getRules, HrRules, isMonthLocked, listHolidays, monthRange } from './settings';
import { addDays, vnDateStr, vnTimeStr } from './time';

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
  /** Ca đã xếp trong ngày nhưng không làm (vd xếp ca 5 + 6, chỉ làm ca 5). */
  missingShifts: string[];
  /** Giờ vào đầu tiên / giờ ra cuối cùng trong ngày (HH:mm giờ VN) — kiểu xem "Chi tiết". */
  firstIn: string | null;
  lastOut: string | null;
  /** Có lượt chấm (kể cả thiếu giờ ra). */
  punched: boolean;
  /** Có đơn đã duyệt trong ngày (nghỉ, công tác, đi muộn/về sớm, làm thêm, quên chấm). */
  hasRequest: boolean;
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
  /** Phút làm (đã làm tròn) vào ngày lễ — lương theo giờ được cộng thêm `hourlyHolidayExtra` (đã gồm trong roundedMinutes). */
  holidayMinutes: number;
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

/** Dựng bảng công 1 người từ dữ liệu đã nạp. Export để kiểm thử (tests/attendance.test.mjs). */
export function buildRow(
  emp: HrEmployee,
  dates: string[],
  today: string,
  punches: Punch[],
  requests: HrRequest[],
  schedules: Map<string, number[]>,
  holidays: Map<string, { name: string; paid: boolean; bonus: boolean }>,
  shiftById: Map<number, HrShift>,
  rules: HrRules,
  allShifts: HrShift[]
): TsRow {
  const totals: TsTotals = {
    units: 0, hours: 0, minutes: 0, roundedMinutes: 0, paidLeave: 0, unpaidLeave: 0, business: 0, holidayPaidDays: 0,
    bonusHolidays: 0, lateCount: 0, earlyCount: 0, lateMinutes: 0, earlyMinutes: 0, excused: 0, otMinutes: 0, otHolidayMinutes: 0, holidayWorkUnits: 0, holidayMinutes: 0,
    absent: 0, missingOut: 0, workDays: 0,
  };
  const days: TsDay[] = [];
  for (const date of dates) {
    // Bản sao để chỉnh số phút về sớm (không đụng dữ liệu gốc)
    const list = punches
      .filter((p) => p.WorkDate === date)
      .sort((a, b) => a.PunchAt.localeCompare(b.PunchAt))
      .map((p) => ({ ...p }));
    const reqs = requests.filter((r) => r.FromDate <= date && r.ToDate >= date);
    const hol = holidays.get(date) || null;
    const leaveReq = reqs.find((r) => r.Type === 'leave' || r.Type === 'unpaid' || r.Type === 'business') || null;

    // Cặp vào → ra
    let minutes = 0;
    let open: Punch | null = null;
    const doneShifts = new Set<number>();
    const pairs: { a: Date; b: Date; sid: number | null; out: Punch }[] = [];
    for (const p of list) {
      if (p.Kind === 'in') open = p;
      else if (open) {
        minutes += minutesBetween(open.PunchAt, p.PunchAt);
        const sid = open.ShiftId ?? p.ShiftId;
        if (sid) doneShifts.add(sid);
        pairs.push({ a: new Date(open.PunchAt), b: new Date(p.PunchAt), sid: sid ?? null, out: p });
        open = null;
      }
    }

    // Ra nghỉ giữa ca mà không vào lại (ngày đã qua / đã hết ca) → về sớm tính tới giờ hết ca.
    // Có đơn nghỉ nửa ngày → giữ cách tính cũ (nghỉ buổi chiều có phép).
    if (!(leaveReq && leaveReq.HalfDay)) {
      for (const pr of pairs) {
        const s = pr.sid ? shiftById.get(pr.sid) : null;
        if (!s?.BreakStart || !s.BreakEnd) continue;
        const slot = slotOf(s, date);
        if (!slot.breakEnd || !slot.end || pr.b >= slot.breakEnd) continue;
        const cameBack = list.some((q) => q.Kind === 'in' && new Date(q.PunchAt) > pr.b && q.ShiftId === s.Id);
        if (cameBack || (date >= today && Date.now() < slot.end.getTime())) continue;
        pr.out.EarlyMinutes = earlyMinutesFor({ ...slot, breakStart: null, breakEnd: null }, pr.b);
      }
    }

    // Làm nối ca: ca cố định khác trong ngày mà giờ làm phủ đủ (thiếu ≤ dung sai) → tính công ca đó
    const dayShifts = shiftsForDate(allShifts, emp.ShiftIds, schedules, date).filter((s) => s.Kind === 'fixed');
    for (const s of dayShifts) {
      if (doneShifts.has(s.Id) || !pairs.length) continue;
      // Ca trùng giờ với ca đã tính (cấu hình cũ trước khi chặn) → không cộng công 2 lần
      if (Array.from(doneShifts).some((id) => { const d = shiftById.get(id); return !!d && shiftsOverlapTime(d, s); })) continue;
      const slot = slotOf(s, date);
      const need = slotWorkMinutes(slot);
      if (!need) continue;
      const worked = pairs.reduce((sum, pr) => sum + overlapWorkMinutes(slot, pr.a, pr.b), 0);
      if (worked >= need - rules.shiftToleranceMin) doneShifts.add(s.Id);
    }
    // Ca không cần chấm công (vd hành chính 8h–17h): ngày áp dụng ca, đang làm việc, đã qua (hoặc hôm nay đã hết ca),
    // không phải ngày lễ, không nghỉ cả ngày → tự tính công. Ca mặc định đã ngừng dùng thì không tính (ca XẾP lịch vẫn tính).
    const inEmployment = (!emp.StartDate || emp.StartDate <= date) && (!emp.EndDate || emp.EndDate >= date);
    const scheduledIds = schedules.get(date) || null;
    const autoShifts = dayShifts.filter((s) => {
      if (!s.NoPunch || !inEmployment || hol) return false;
      if (!scheduledIds && !s.IsActive) return false;
      if (leaveReq && !leaveReq.HalfDay) return false;
      if (date > today) return false;
      if (date === today) {
        const end = slotOf(s, date).end;
        if (!end || Date.now() < end.getTime()) return false;
      }
      return true;
    });
    for (const s of autoShifts) doneShifts.add(s.Id);
    // Không chấm gì → giờ làm = giờ chuẩn của ca (kiểu xem "Số giờ")
    if (!list.length) for (const s of autoShifts) minutes += shiftMinutes(s) / (leaveReq?.HalfDay ? 2 : 1);
    const noPunchIds = new Set(dayShifts.filter((s) => s.NoPunch).map((s) => s.Id));
    // Lượt chấm thuộc ca không cần chấm công → không tính muộn / sớm
    for (const p of list) if (p.ShiftId && noPunchIds.has(p.ShiftId)) {
      p.LateMinutes = 0;
      p.EarlyMinutes = 0;
    }
    // Ca đã xếp (lịch) mà không làm — chỉ báo khi ngày đã qua và có đi làm
    const missingShifts =
      list.length && date < today
        ? (schedules.get(date) || [])
            .filter((id) => id > 0 && !doneShifts.has(id) && shiftById.get(id)?.Kind === 'fixed')
            .map((id) => shiftById.get(id)!.Name)
        : [];
    let units = 0;
    for (const sid of Array.from(doneShifts)) {
      const s = shiftById.get(sid);
      if (s?.Kind === 'fixed') units += s.WorkUnits;
    }
    // Nghỉ nửa ngày có phép trong ngày ca tự tính công → trừ phần nghỉ (phép tính riêng ở cột Phép)
    if (autoShifts.length && leaveReq?.HalfDay && !list.length) units = Math.max(0, units - 0.5);
    units = Math.round(units * 100) / 100;
    const missingOut = !!open && date < today;

    const lateMinutes = list.filter((p) => p.Kind === 'in').reduce((s, p) => s + p.LateMinutes, 0);
    const earlyMinutes = list.filter((p) => p.Kind === 'out').reduce((s, p) => s + p.EarlyMinutes, 0);
    const lateExcused = lateMinutes > 0 && reqs.some((r) => r.Type === 'late_early' && r.PunchKind === 'in');
    const earlyExcused = earlyMinutes > 0 && reqs.some((r) => r.Type === 'late_early' && r.PunchKind === 'out');

    const leave = leaveReq ? (leaveReq.Type === 'leave' ? 'P' : leaveReq.Type === 'unpaid' ? 'KP' : 'CT') : null;
    const leaveDays = leaveReq ? (leaveReq.HalfDay ? 0.5 : 1) : 0;
    const otMinutes = reqs.filter((r) => r.Type === 'overtime').reduce((s, r) => s + (r.Minutes || 0), 0);
    // Ngày xếp ca thật (bỏ qua ngày nghỉ ShiftId = 0)
    const scheduled = (schedules.get(date) || []).some((id) => id > 0);
    const absent = scheduled && date < today && !list.length && !leaveReq && !hol && !autoShifts.length;
    const holidayPaid = !!hol?.paid && inEmployment && !list.length && !leaveReq;
    const rounded = roundMinutes(minutes, rules);

    let code = '';
    if (units > 0) code = String(units).replace('.', ',');
    else if (minutes > 0) code = `${Math.round((rounded / 60) * 100) / 100}h`.replace('.', ',');
    if (leave) code = code ? `${code}+${leave}${leaveDays === 0.5 ? '½' : ''}` : `${leave}${leaveDays === 0.5 ? '½' : ''}`;
    if (!code && hol) code = 'L';
    if (!code && absent) code = 'V';
    if (missingOut) code = `${code || ''}?`;
    else if (missingShifts.length && !leaveReq) code = `${code}!`;

    days.push({
      date, code, units, minutes, roundedMinutes: rounded, lateMinutes, earlyMinutes,
      late: lateMinutes > 0 && !lateExcused, early: earlyMinutes > 0 && !earlyExcused, lateExcused, earlyExcused,
      leave, leaveDays, holiday: hol?.name || null, holidayPaid, otMinutes, scheduled, absent, missingOut,
      shifts: Array.from(new Set(list.map((p) => p.ShiftName).filter((x): x is string => !!x))),
      missingShifts,
      firstIn: (() => {
        const p = list.find((x) => x.Kind === 'in');
        return p ? vnTimeStr(new Date(p.PunchAt)) : null;
      })(),
      lastOut: (() => {
        const p = [...list].reverse().find((x) => x.Kind === 'out');
        return p ? vnTimeStr(new Date(p.PunchAt)) : null;
      })(),
      punched: list.length > 0,
      auto: autoShifts.length > 0,
      hasRequest: reqs.length > 0 || list.some((p) => p.Source === 'request'),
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
      totals.holidayMinutes += rounded;
    }
    if (absent) totals.absent += 1;
    if (missingOut) totals.missingOut += 1;
    if (list.length || autoShifts.length) totals.workDays += 1;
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
    .filter((e) => (opts.userId ? e.UserId === opts.userId : !e.NotStaff && (e.Enabled || usersWithPunch.has(e.UserId))))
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
        rules,
        shifts
      );
    });
  return { month, from, to, dates, locked, holidays: holidayList, rules, rows };
}
