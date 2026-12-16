/**
 * Số liệu trang Tổng quan Nhân sự (web) — giống "Bảng tổng quan" của HappyTime.
 * Chấm công hôm nay % = số người có lượt chấm hôm nay / số người CÓ CA hôm nay (trừ người nghỉ có đơn, trừ ngày lễ).
 */
import { executeQuery } from '@/lib/db';
import { ensureHrSchema } from './schema';
import { listEmployees, listShifts } from './config';
import { listPunches, shiftsForDate, onShiftUsers } from './punch';
import { listSchedules } from './schedules';
import { approvedRequests } from './requests';
import { listHolidays, monthRange } from './settings';
import { addDays, vnDateStr } from './time';

export async function hrDashboard() {
  await ensureHrSchema();
  const today = vnDateStr();
  const month = today.slice(0, 7);
  const { from, to } = monthRange(month);
  const in30 = addDays(today, 30);
  const [employees, shifts, schedules, punches, leaves, holidays, onShift, pending, payrolls] = await Promise.all([
    listEmployees(),
    listShifts(),
    listSchedules(today, today),
    listPunches({ from: today, to: today }),
    approvedRequests(today, today),
    listHolidays(today, today),
    onShiftUsers(),
    executeQuery<any>(`SELECT Type, COUNT(*) AS N FROM HrRequests WHERE Status = 'pending' GROUP BY Type`),
    executeQuery<any>(`SELECT TOP 1 YearMonth, Status, TotalNet FROM HrPayrolls ORDER BY YearMonth DESC`),
  ]);

  const active = employees.filter((e) => e.Configured && !e.NotStaff && (!e.EndDate || e.EndDate >= today));
  const enabled = active.filter((e) => e.Enabled);
  const punchedIds = new Set(punches.map((p) => p.UserId));
  const isHoliday = holidays.length > 0;

  // Ai có ca hôm nay
  let expected = 0;
  let present = 0;
  if (!isHoliday) {
    for (const e of enabled) {
      const sched = new Map<string, number[]>();
      const ids = schedules.filter((s) => s.UserId === e.UserId).map((s) => s.ShiftId);
      if (ids.length) sched.set(today, ids);
      const has = shiftsForDate(shifts, e.ShiftIds, sched, today).some((s) => s.Kind === 'fixed' && !s.NoPunch);
      const onLeave = leaves.some((r) => r.UserId === e.UserId && ['leave', 'unpaid', 'business'].includes(r.Type) && !r.HalfDay);
      if (!has || onLeave) continue;
      expected++;
      if (punchedIds.has(e.UserId)) present++;
    }
  }
  const lateToday = new Set(punches.filter((p) => p.Kind === 'in' && p.LateMinutes > 0).map((p) => p.UserId)).size;

  const birthdays = active
    .filter((e) => e.Birthday && e.Birthday.slice(5, 7) === month.slice(5, 7))
    .map((e) => ({ UserId: e.UserId, Name: e.Name, Birthday: e.Birthday!, Department: e.Department }))
    .sort((a, b) => a.Birthday.slice(8).localeCompare(b.Birthday.slice(8)));
  const contracts = active
    .filter((e) => e.ContractEnd && e.ContractEnd >= today && e.ContractEnd <= in30)
    .map((e) => ({ UserId: e.UserId, Name: e.Name, ContractEnd: e.ContractEnd!, ContractNo: e.ContractNo }))
    .sort((a, b) => a.ContractEnd.localeCompare(b.ContractEnd));
  const pendingByType: Record<string, number> = {};
  for (const r of pending) pendingByType[r.Type] = Number(r.N) || 0;

  return {
    today,
    totalEmployees: active.length,
    attendanceEnabled: enabled.length,
    pendingRequests: Object.values(pendingByType).reduce((a, b) => a + b, 0),
    pendingByType,
    attendance: { expected, present, percent: expected ? Math.round((present / expected) * 1000) / 10 : null, holiday: holidays[0]?.Name || null },
    onShiftNow: onShift.length,
    lateToday,
    contractsExpiring: contracts,
    newHires: active.filter((e) => e.StartDate && e.StartDate >= from && e.StartDate <= to).length,
    leavers: employees.filter((e) => e.Configured && e.EndDate && e.EndDate >= from && e.EndDate <= to).length,
    birthdays,
    lastPayroll: payrolls[0] ? { month: String(payrolls[0].YearMonth), status: payrolls[0].Status, total: Number(payrolls[0].TotalNet) || 0 } : null,
  };
}
