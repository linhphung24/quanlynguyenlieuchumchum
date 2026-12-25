import { NextRequest, NextResponse } from 'next/server';
import { getRights } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { payJson, requirePay } from '@/lib/hr/payLock';
import { vnDateStr } from '@/lib/hr/time';
import {
  addChanges, createForm, deleteChange, deleteForm, getForm, insuranceMonth, saveForm, saveInsuranceConfig, savePayment, setFormStatus,
} from '@/lib/hr/insurance';

export const dynamic = 'force-dynamic';

/** BHXH ?month=YYYY-MM | ?form=<id> (nội dung 1 tờ khai). Quyền `Menu_Payroll` + đã mở khoá phần lương. */
export async function GET(req: NextRequest) {
  const a = await requirePay(req, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const form = Number(req.nextUrl.searchParams.get('form'));
    if (form) return payJson(req, a.userId, { form: await getForm(form) });
    const data = await insuranceMonth(req.nextUrl.searchParams.get('month') || vnDateStr().slice(0, 7));
    return payJson(req, a.userId, { ...data, rights: await getRights(req, 'Menu_Payroll') });
  } catch (e) {
    return hrError(e);
  }
}

/** Ghi biến động, lập tờ khai: quyền Thêm. Cấu hình, đã nộp, trạng thái tờ khai, xoá: quyền Sửa. */
export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    const action = String(b?.action || '');
    const a = await requirePay(req, ['add_changes', 'create_form', 'save_form'].includes(action) ? 'create' : 'edit');
    if (a instanceof NextResponse) return a;
    const ok = (data: unknown = { ok: true }) => payJson(req, a.userId, data);
    switch (action) {
      case 'save_config':
        await saveInsuranceConfig(b.config, a.user);
        return ok();
      case 'add_changes':
        return ok({ added: await addChanges(b.month, b.items, a.user) });
      case 'delete_change':
        await deleteChange(Number(b.id), a.user);
        return ok();
      case 'payment':
        await savePayment(b.month, b.payment ?? null, a.user);
        return ok();
      case 'create_form':
        return ok({ id: await createForm(b.type, b.month, Array.isArray(b.userIds) ? b.userIds : [], a.user) });
      case 'save_form':
        await saveForm(Number(b.id), b, a.user);
        return ok();
      case 'form_status':
        await setFormStatus(Number(b.id), b.status, b, a.user);
        return ok();
      case 'delete_form':
        await deleteForm(Number(b.id), a.user);
        return ok();
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return hrError(e);
  }
}
