import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import {
  computePayroll, deleteAdjustment, getPayroll, markPaid, previewPayroll, publishPayroll, saveAdjustment, setTransferred,
  unpublishPayroll,
} from '@/lib/hr/payroll';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/** Bảng lương ?month — chưa tính thì trả `preview` (tính thử, không lưu). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Payroll', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const month = req.nextUrl.searchParams.get('month') || vnDateStr().slice(0, 7);
    const data = await getPayroll(month);
    const preview = data.payroll ? null : await previewPayroll(month);
    return NextResponse.json({ ...data, preview, rights: await getRights(req, 'Menu_Payroll') });
  } catch (e) {
    return hrError(e);
  }
}

/**
 * compute (thêm) | adjustment / delete_adjustment (thêm) | publish / unpublish / mark_paid {createVoucher} (sửa)
 * | transferred {userId, amount, account} / untransferred {userId} (sửa) — đã chuyển khoản lương từng người.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || '');
    const month = String(body?.month || '');
    const need = ['publish', 'unpublish', 'mark_paid', 'transferred', 'untransferred'].includes(action) ? 'edit' : 'create';
    const a = await requirePermission(req, 'Menu_Payroll', need);
    if (a instanceof NextResponse) return a;
    switch (action) {
      case 'compute':
        return NextResponse.json(await computePayroll(month, a.user));
      case 'publish':
        return NextResponse.json(await publishPayroll(month, a.user));
      case 'unpublish':
        return NextResponse.json(await unpublishPayroll(month, a.user));
      case 'mark_paid':
        return NextResponse.json(await markPaid(month, a.user, !!body.createVoucher));
      case 'transferred':
      case 'untransferred':
        return NextResponse.json(
          await setTransferred(month, Number(body.userId), action === 'transferred', { amount: Number(body.amount), account: String(body.account || '') }, a.user)
        );
      case 'adjustment':
        await saveAdjustment(body.adjustment, a.user);
        return NextResponse.json({ ok: true });
      case 'delete_adjustment':
        await deleteAdjustment(Number(body.id), a.user);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return hrError(e);
  }
}
