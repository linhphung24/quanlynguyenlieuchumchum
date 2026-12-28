import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { isPayUnlocked, payLockedResponse, setPayCookies } from '@/lib/hr/payLock';
import { deleteContract, expiringContracts, listContracts, saveContract, stripContractSalary, terminateContract } from '@/lib/hr/contracts';
import { listEmployees } from '@/lib/hr/config';
import { getInsuranceConfig } from '@/lib/hr/insurance';

export const dynamic = 'force-dynamic';

/**
 * Hợp đồng nhân sự (xem `Menu_HR`). ?expiring=1 → chỉ hợp đồng cần xử lý (menu web, app).
 * Mức lương chỉ có khi được xem Bảng lương và đã mở khoá phần lương.
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    if (req.nextUrl.searchParams.get('expiring')) {
      return NextResponse.json({ contracts: (await expiringContracts()).map(stripContractSalary) });
    }
    const [contracts, employees, rights, pay, unit] = await Promise.all([listContracts(), listEmployees(), getRights(req, 'Menu_HR'), getRights(req, 'Menu_Payroll'), getInsuranceConfig()]);
    const open = pay.view && isPayUnlocked(req);
    return NextResponse.json({
      contracts: open ? contracts : contracts.map(stripContractSalary),
      employees: employees
        .filter((e) => e.Configured && !e.NotStaff)
        .map((e) => ({
          UserId: e.UserId, Name: e.Name, EmployeeCode: e.EmployeeCode, Department: e.Department, Position: e.Position, EmploymentType: e.EmploymentType,
          StartDate: e.StartDate, EndDate: e.EndDate, Birthday: e.Birthday, Gender: e.Gender, IdNumber: e.IdNumber, IdIssueDate: e.IdIssueDate,
          IdIssuePlace: e.IdIssuePlace, Address: e.Address, Phone: e.Phone, Nationality: e.Profile.nationality,
        })),
      // Người ký phía công ty trên bản in (khai ở Bảo hiểm xã hội → Thông tin đơn vị)
      signer: { name: unit.representative, title: unit.representativeTitle },
      rights,
      canSeeSalary: pay.view,
      canSalary: pay.edit,
    });
  } catch (e) {
    return hrError(e);
  }
}

/** { action: 'save', contract } (thêm / sửa) | { action: 'terminate', id, date|null, reason } (sửa) | { action: 'delete', id } (xoá) */
export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    const need = b?.action === 'delete' ? 'delete' : b?.action === 'save' && !Number(b?.contract?.Id) ? 'create' : 'edit';
    const a = await requirePermission(req, 'Menu_HR', need);
    if (a instanceof NextResponse) return a;
    switch (b?.action) {
      case 'save': {
        const c = b.contract || {};
        const hasPay = c.BaseSalary !== undefined || c.InsuranceSalary !== undefined || c.AllowanceText !== undefined || !!c.ApplySalary;
        const pay = await getRights(req, 'Menu_Payroll');
        if (hasPay && !pay.edit) return NextResponse.json({ error: 'Cần quyền Sửa Bảng lương để nhập mức lương' }, { status: 403 });
        if (hasPay && !isPayUnlocked(req)) return payLockedResponse();
        const res = NextResponse.json({ id: await saveContract(c, a.user, hasPay) });
        if (hasPay) setPayCookies(res, req, a.userId);
        return res;
      }
      case 'terminate':
        await terminateContract(Number(b.id), b.date ?? null, String(b.reason || ''), a.user);
        return NextResponse.json({ ok: true });
      case 'delete':
        await deleteContract(Number(b.id), a.user);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return hrError(e);
  }
}
