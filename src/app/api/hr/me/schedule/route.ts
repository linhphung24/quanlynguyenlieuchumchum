import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { getEmployee, listShifts } from '@/lib/hr/config';
import { shiftsForDate } from '@/lib/hr/punch';
import { scheduledShifts } from '@/lib/hr/schedules';
import { listHolidays } from '@/lib/hr/settings';
import { approvedRequests } from '@/lib/hr/requests';
import { addDays, isDateStr, vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/** Lịch làm của tôi ?from (mặc định hôm nay) — 14 ngày: ca (xếp hoặc mặc định), lễ, nghỉ đã duyệt. */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const qFrom = req.nextUrl.searchParams.get('from') || '';
    const from = isDateStr(qFrom) ? qFrom : vnDateStr();
    const days = Math.min(42, Math.max(1, Number(req.nextUrl.searchParams.get('days')) || 14));
    const to = addDays(from, days - 1);
    const dates: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
    const emp = await getEmployee(a.userId);
    if (!emp?.Configured) return NextResponse.json({ days: [] });
    const [shifts, sched, holidays, reqs] = await Promise.all([
      listShifts({ includeInactive: true }),
      scheduledShifts(a.userId, dates),
      listHolidays(from, to),
      approvedRequests(from, to, a.userId),
    ]);
    return NextResponse.json({
      days: dates.map((date) => {
        const list = shiftsForDate(shifts, emp.ShiftIds, sched, date);
        const leave = reqs.find((r) => ['leave', 'unpaid', 'business'].includes(r.Type) && r.FromDate <= date && r.ToDate >= date);
        return {
          date,
          scheduled: sched.has(date),
          dayOff: (sched.get(date) || []).every((id) => id === 0) && sched.has(date),
          shifts: list.map((s) => ({ Id: s.Id, Name: s.Name, Kind: s.Kind, StartTime: s.StartTime, EndTime: s.EndTime })),
          holiday: holidays.find((h) => h.Date === date)?.Name || null,
          leave: leave ? { type: leave.Type, label: leave.TypeLabel, halfDay: leave.HalfDay } : null,
        };
      }),
    });
  } catch (e) {
    return hrError(e);
  }
}
