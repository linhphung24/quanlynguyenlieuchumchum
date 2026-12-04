import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { listEmployees, listLocations, listShifts, saveEmployee, stripSalary } from '@/lib/hr/config';
import { leaveBalance } from '@/lib/hr/requests';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/** Nhân viên: GET (xem `Menu_HR`) kèm ca + địa điểm; lương chỉ trả cho người có quyền xem `Menu_Payroll`. ?leave=<userId> → phép năm. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const leaveOf = Number(req.nextUrl.searchParams.get('leave'));
    if (leaveOf) return NextResponse.json({ balance: await leaveBalance(leaveOf, Number(vnDateStr().slice(0, 4))) });
    const pay = await getRights(req, 'Menu_Payroll');
    const [employees, shifts, locations] = await Promise.all([listEmployees(), listShifts(), listLocations()]);
    return NextResponse.json({
      employees: pay.view ? employees : employees.map(stripSalary),
      shifts,
      locations,
      canSalary: pay.edit,
      canSeeSalary: pay.view,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const userId = Number(body?.UserId);
    if (!userId) return NextResponse.json({ error: 'Thiếu UserId' }, { status: 400 });
    const pay = await getRights(req, 'Menu_Payroll');
    const emp = await saveEmployee(userId, body, a.user, { canSalary: pay.edit });
    return NextResponse.json({ employee: pay.view ? emp : stripSalary(emp) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}
