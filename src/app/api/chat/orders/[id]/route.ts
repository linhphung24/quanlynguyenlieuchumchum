import { NextRequest, NextResponse } from 'next/server';
import { updateChatOrderStatus, retryTrelloCard, OrderStatus } from '@/lib/chat/orders';
import { requestUser } from '@/lib/chat/common';
import { authedUser, getRights } from '@/lib/serverAuth';
import { executeQuery, sql } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PATCH { status } */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user } = requestUser(req);
    const body = await req.json();
    const order = await updateChatOrderStatus(parseInt(params.id, 10), body.status as OrderStatus, user);
    return NextResponse.json({ success: true, order });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST { action: 'retry-trello' } */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'confirm-payment') return confirmPaymentManually(req, parseInt(params.id, 10));
    if (body.action !== 'retry-trello') return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    const r = await retryTrelloCard(parseInt(params.id, 10));
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/**
 * Nhân viên xác nhận tay đơn web chuyển khoản đã nhận đủ tiền (SMS không về, vd OCB không báo giao dịch < 50.000đ).
 * Quản lý / admin hoặc quyền Sửa Đơn chat (giống nút Huỷ đơn ở trang Đơn đặt hàng web).
 */
async function confirmPaymentManually(req: NextRequest, id: number) {
  const a = authedUser(req);
  const rights = await getRights(req, 'Menu_ChatOrders');
  if (!(a.role === 'admin' || a.role === 'manager' || rights.edit)) {
    return NextResponse.json({ error: 'Không có quyền xác nhận thanh toán' }, { status: 403 });
  }
  const { ensurePaymentColumns, confirmWebOrderTransfer } = await import('@/lib/shop/payment');
  await ensurePaymentColumns();
  const rows = await executeQuery<any>('SELECT OrderCode, Total, Deposit, PaidAt, PayMethod, Status FROM ChatOrders WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });
  const o = rows[0];
  if (!o) return NextResponse.json({ error: 'Không tìm thấy đơn' }, { status: 404 });
  if (o.PaidAt) return NextResponse.json({ error: 'Đơn đã thanh toán' }, { status: 400 });
  if (o.Status === 'cancelled') return NextResponse.json({ error: 'Đơn đã huỷ' }, { status: 400 });
  const due = Math.max(0, (Number(o.Total) || 0) - (Number(o.Deposit) || 0));
  const r = await confirmWebOrderTransfer(o.OrderCode, due, `Xác nhận tay: ${a.user}`, a.user || 'Nhân viên');
  return NextResponse.json({ success: true, ...r });
}
