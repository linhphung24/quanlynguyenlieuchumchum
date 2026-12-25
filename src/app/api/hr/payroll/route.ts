import { NextRequest, NextResponse } from 'next/server';
import { getRights } from '@/lib/serverAuth';
import { payJson, requirePay } from '@/lib/hr/payLock';
import { hrError } from '@/lib/hr/apiUtil';
import {
  computePayroll, deleteAdjustment, getPayroll, markPaid, previewPayroll, publishPayroll, saveAdjustment, setTransferred,
  unpublishPayroll,
} from '@/lib/hr/payroll';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/** Bảng lương ?month — chưa tính thì trả `preview` (tính thử, không lưu). */
export async function GET(req: NextRequest) {
  const a = await requirePay(req, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const month = req.nextUrl.searchParams.get('month') || vnDateStr().slice(0, 7);
    const data = await getPayroll(month);
    const preview = data.payroll ? null : await previewPayroll(month);
    return payJson(req, a.userId, { ...data, preview, rights: await getRights(req, 'Menu_Payroll') });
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
    const a = await requirePay(req, need);
    if (a instanceof NextResponse) return a;
    switch (action) {
      case 'compute':
        return payJson(req, a.userId, await computePayroll(month, a.user));
      case 'publish':
        return payJson(req, a.userId, await publishPayroll(month, a.user));
      case 'unpublish':
        return payJson(req, a.userId, await unpublishPayroll(month, a.user));
      case 'mark_paid':
        return payJson(req, a.userId, await markPaid(month, a.user, !!body.createVoucher));
      case 'transferred':
      case 'untransferred':
        return payJson(
          req,
          a.userId,
          await setTransferred(month, Number(body.userId), action === 'transferred', { amount: Number(body.amount), account: String(body.account || '') }, a.user)
        );
      case 'adjustment':
        await saveAdjustment(body.adjustment, a.user);
        return payJson(req, a.userId, { ok: true });
      case 'delete_adjustment':
        await deleteAdjustment(Number(body.id), a.user);
        return payJson(req, a.userId, { ok: true });
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return hrError(e);
  }
}
