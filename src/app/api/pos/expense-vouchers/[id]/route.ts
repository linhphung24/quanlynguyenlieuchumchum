import { NextRequest, NextResponse } from 'next/server';
import { authedUser, getRights } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { canApproveExpense } from '@/lib/constants';
import { ShiftError } from '@/lib/pos/shifts';
import {
  approveExpenseVoucher,
  cancelExpenseVoucher,
  getExpenseVoucher,
  rejectExpenseVoucher,
  unapproveExpenseVoucher,
} from '@/lib/pos/expenseVouchers';
import { ceilMoney } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const FEATURE = 'Menu_POSShifts';
const vnd = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  if (!canApproveExpense(a.role) && !(await getRights(req, FEATURE)).view) {
    return NextResponse.json({ error: 'Tài khoản không có quyền xem phiếu chi bán hàng' }, { status: 403 });
  }
  const v = await getExpenseVoucher(parseInt(params.id, 10) || 0);
  if (!v) return NextResponse.json({ error: 'Không tìm thấy phiếu chi' }, { status: 404 });
  return NextResponse.json({ voucher: v, user: a.user });
}

/**
 * POST { action: 'approve', note? }   → Kế toán / Quản lý duyệt: sinh phiếu chi PC-xxxx trong Thu chi tiền mặt
 * POST { action: 'reject', reason }   → từ chối (không vào sổ quỹ; tiền vẫn tính đã chi trong ca)
 * POST { action: 'unapprove' }        → bỏ duyệt / bỏ từ chối (xoá phiếu chi PC đã sinh)
 * POST { action: 'cancel', reason? }  → người lập (hoặc người duyệt) huỷ phiếu chờ duyệt khi ca còn mở
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const id = parseInt(params.id, 10) || 0;
  const approver = canApproveExpense(a.role);
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    if (action === 'cancel') {
      if (!approver && !(await getRights(req, FEATURE)).create) {
        return NextResponse.json({ error: 'Tài khoản không có quyền huỷ phiếu chi' }, { status: 403 });
      }
      const v = await cancelExpenseVoucher(id, a.user, approver, String(body.reason || '').trim());
      await logAudit(a.user, a.user, 'DELETE', 'PosExpenseVouchers', String(id), `Huỷ phiếu chi bán hàng ${v.Code} ${vnd(v.Amount)}`);
      return NextResponse.json({ success: true, voucher: v });
    }

    if (!approver) {
      return NextResponse.json({ error: 'Chỉ Kế toán / Quản lý được duyệt phiếu chi bán hàng' }, { status: 403 });
    }

    if (action === 'approve') {
      const note = String(body.note || '').trim();
      const v = await approveExpenseVoucher(id, a.user, note);
      await logAudit(
        a.user,
        a.user,
        'UPDATE',
        'PosExpenseVouchers',
        String(id),
        `Duyệt phiếu chi bán hàng ${v.Code} ${vnd(v.Amount)} → phiếu chi ${v.CashVoucherCode || ''}${note ? ` — ${note}` : ''}`
      );
      return NextResponse.json({ success: true, voucher: v });
    }

    if (action === 'reject') {
      const v = await rejectExpenseVoucher(id, a.user, String(body.reason || ''));
      await logAudit(a.user, a.user, 'UPDATE', 'PosExpenseVouchers', String(id), `Từ chối phiếu chi bán hàng ${v.Code} ${vnd(v.Amount)} — ${v.ReviewNote}`);
      return NextResponse.json({ success: true, voucher: v });
    }

    if (action === 'unapprove') {
      const v = await unapproveExpenseVoucher(id, a.user);
      await logAudit(a.user, a.user, 'UPDATE', 'PosExpenseVouchers', String(id), `Bỏ duyệt phiếu chi bán hàng ${v.Code} — về chờ duyệt`);
      return NextResponse.json({ success: true, voucher: v });
    }

    return NextResponse.json({ error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof ShiftError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[expense-vouchers] action', error);
    return NextResponse.json({ error: error.message || 'Lỗi xử lý phiếu chi' }, { status: 500 });
  }
}
