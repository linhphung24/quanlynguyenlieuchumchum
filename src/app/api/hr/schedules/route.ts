import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { listEmployees, listShifts, stripSalary } from '@/lib/hr/config';
import { copyWeek, listSchedules, saveSchedules } from '@/lib/hr/schedules';
import { listHolidays } from '@/lib/hr/settings';
import { approvedRequests } from '@/lib/hr/requests';
import { isDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/** Lịch xếp ca ?from&to (tối đa 42 ngày) + nhân viên + ca + ngày lễ + đơn nghỉ đã duyệt. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const from = req.nextUrl.searchParams.get('from') || '';
    const to = req.nextUrl.searchParams.get('to') || '';
    if (!isDateStr(from) || !isDateStr(to) || to < from) return NextResponse.json({ error: 'Khoảng ngày không hợp lệ' }, { status: 400 });
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 42) return NextResponse.json({ error: 'Tối đa 6 tuần' }, { status: 400 });
    const [entries, employees, shifts, holidays, requests] = await Promise.all([
      listSchedules(from, to),
      listEmployees(),
      listShifts({ includeInactive: true }),
      listHolidays(from, to),
      approvedRequests(from, to),
    ]);
    return NextResponse.json({
      entries,
      employees: employees.filter((e) => e.Configured && !e.NotStaff).map(stripSalary),
      shifts,
      holidays,
      leaves: requests.filter((r) => ['leave', 'unpaid', 'business'].includes(r.Type)),
    });
  } catch (e) {
    return hrError(e);
  }
}

/** { cells: [{userId, date, shiftIds}] } | { action: 'copy_week', fromMonday, toMonday, userIds? } */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    if (body?.action === 'copy_week') {
      const n = await copyWeek(String(body.fromMonday), String(body.toMonday), a.user, Array.isArray(body.userIds) ? body.userIds.map(Number) : undefined);
      return NextResponse.json({ ok: true, count: n });
    }
    if (!Array.isArray(body?.cells)) return NextResponse.json({ error: 'Thiếu dữ liệu' }, { status: 400 });
    return NextResponse.json({ ok: true, count: await saveSchedules(body.cells, a.user) });
  } catch (e) {
    return hrError(e);
  }
}
