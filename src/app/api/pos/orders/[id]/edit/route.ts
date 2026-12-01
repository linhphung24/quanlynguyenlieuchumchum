import { NextRequest, NextResponse } from 'next/server';
import { authedUser, getRights } from '@/lib/serverAuth';
import { canReviewSales } from '@/lib/constants';
import { PaidEditError, editPaidOrder, getPaidOrderForEdit } from '@/lib/pos/paidEdit';

export const dynamic = 'force-dynamic';

/**
 * Sửa đơn POS đã thanh toán — CHỈ Quản lý / Kế toán / Thủ kho (+ admin), kiểm tra theo vai trò (`canReviewSales`).
 * Xem đơn: các vai trò trên hoặc ai xem được Chốt ca.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const reviewer = canReviewSales(a.role);
  if (!reviewer && !(await getRights(req, 'Menu_POSShifts')).view) {
    return NextResponse.json({ error: 'Tài khoản không có quyền xem đơn' }, { status: 403 });
  }
  try {
    const data = await getPaidOrderForEdit(parseInt(params.id, 10) || 0);
    if (!data) return NextResponse.json({ error: 'Không tìm thấy đơn hàng' }, { status: 404 });
    return NextResponse.json({ ...data, rights: { edit: reviewer, editClosedShift: reviewer } });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** POST { reason, paymentMethod?, cashReceived?, items?: [{ menuItemId, quantity, discountPercent?, note? }] } */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  if (!canReviewSales(a.role)) {
    return NextResponse.json({ error: 'Chỉ Quản lý, Kế toán hoặc Thủ kho được sửa đơn đã thanh toán' }, { status: 403 });
  }
  try {
    const b = await req.json();
    const r = await editPaidOrder({
      orderId: parseInt(params.id, 10) || 0,
      reason: String(b.reason || ''),
      paymentMethod: b.paymentMethod,
      cashReceived: b.cashReceived,
      items: Array.isArray(b.items) ? b.items : undefined,
      user: a.user,
      canEditClosedShift: true,
    });
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    if (e instanceof PaidEditError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[pos] sửa đơn đã thanh toán lỗi', e);
    return NextResponse.json({ error: e.message || 'Lỗi sửa đơn' }, { status: 500 });
  }
}
