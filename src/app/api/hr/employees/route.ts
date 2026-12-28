import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { createEmployee, getEmployee, renameEmployeeAccount, listEmployees, listLocations, listShifts, listStatusHistory, saveEmployee, setEmployeeStatus, setNotStaff, stripSalary } from '@/lib/hr/config';
import { isPayUnlocked, payJson, payLockedResponse, requirePay } from '@/lib/hr/payLock';
import { leaveBalance } from '@/lib/hr/requests';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/**
 * Nhân viên: GET (xem `Menu_HR`) kèm ca + địa điểm; lương chỉ trả cho người có quyền xem `Menu_Payroll`.
 * Lương còn phải mở khoá bằng mật khẩu (payLock) — chưa mở thì danh sách không có trường Salary; ?salary=<userId> → lương 1 người.
 * ?leave=<userId> → phép năm; ?history=<userId> → lịch sử vào làm / nghỉ việc.
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const salaryOf = Number(req.nextUrl.searchParams.get('salary'));
    if (salaryOf) {
      const p = await requirePay(req, 'view');
      if (p instanceof NextResponse) return p;
      return payJson(req, a.userId, { salary: (await getEmployee(salaryOf))?.Salary || null });
    }
    const historyOf = Number(req.nextUrl.searchParams.get('history'));
    if (historyOf) return NextResponse.json({ history: await listStatusHistory(historyOf) });
    const leaveOf = Number(req.nextUrl.searchParams.get('leave'));
    if (leaveOf) return NextResponse.json({ balance: await leaveBalance(leaveOf, Number(vnDateStr().slice(0, 4))) });
    const pay = await getRights(req, 'Menu_Payroll');
    const [employees, shifts, locations] = await Promise.all([listEmployees(), listShifts(), listLocations()]);
    return NextResponse.json({
      employees: pay.view && isPayUnlocked(req) ? employees : employees.map(stripSalary),
      shifts,
      locations,
      canSalary: pay.edit,
      canSeeSalary: pay.view,
      canCreate: (await getRights(req, 'Menu_HR')).create && (await getRights(req, 'Menu_Users')).create,
      canEditUsername: (await getRights(req, 'Menu_Users')).edit,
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
    if (body?.Salary && pay.edit && !isPayUnlocked(req)) return payLockedResponse();
    if (body?.FullName !== undefined || body?.Username !== undefined) {
      await renameEmployeeAccount(userId, { FullName: body.FullName, Username: body.Username }, a.user, {
        canUsername: (await getRights(req, 'Menu_Users')).edit,
        actorRole: a.role,
      });
    }
    const emp = await saveEmployee(userId, body, a.user, { canSalary: pay.edit });
    return NextResponse.json({ employee: pay.view && isPayUnlocked(req) ? emp : stripSalary(emp) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

/** Thêm nhân viên mới (tạo tài khoản đăng nhập + hồ sơ): cần quyền Thêm ở Nhân sự VÀ Người dùng. */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'create');
  if (a instanceof NextResponse) return a;
  const u = await requirePermission(req, 'Menu_Users', 'create');
  if (u instanceof NextResponse) return u;
  try {
    const body = await req.json();
    const pay = await getRights(req, 'Menu_Payroll');
    if (body?.Salary && pay.edit && !isPayUnlocked(req)) return payLockedResponse();
    const emp = await createEmployee(body, a.user, { canSalary: pay.edit, actorRole: a.role });
    return NextResponse.json({ employee: pay.view && isPayUnlocked(req) ? emp : stripSalary(emp) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

/**
 * Cập nhật trạng thái làm việc `{ UserId, action: 'working'|'resign'|'cancel', date, reason }` — quyền Sửa `Menu_HR`.
 * `{ action: 'not_staff', userIds: number[], value: boolean }` = đánh dấu / bỏ đánh dấu "không phải nhân sự".
 */
export async function PATCH(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    if (body?.action === 'not_staff') {
      const ids = Array.isArray(body.userIds) ? body.userIds : [body.UserId];
      return NextResponse.json({ changed: await setNotStaff(ids, !!body.value, a.user) });
    }
    const userId = Number(body?.UserId);
    if (!userId) return NextResponse.json({ error: 'Thiếu UserId' }, { status: 400 });
    const emp = await setEmployeeStatus(userId, body, a.user);
    const pay = await getRights(req, 'Menu_Payroll');
    return NextResponse.json({ employee: pay.view && isPayUnlocked(req) ? emp : stripSalary(emp), history: await listStatusHistory(userId) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}
