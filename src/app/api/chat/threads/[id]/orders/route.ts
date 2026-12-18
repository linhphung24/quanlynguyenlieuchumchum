import { NextRequest, NextResponse } from 'next/server';
import { denyThread } from '@/lib/chat/access';
import { getThreadPhoneOrders } from '@/lib/chat/phoneOrders';

export const dynamic = 'force-dynamic';

/** Đơn khách đã đặt khớp SĐT của hội thoại (SĐT liên hệ / khách đã gắn) + đơn tạo từ hội thoại này */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    if (!id) return NextResponse.json({ error: 'Thiếu hội thoại' }, { status: 400 });
    const denied = await denyThread(req, id);
    if (denied) return denied;
    const data = await getThreadPhoneOrders(id);
    if (!data) return NextResponse.json({ error: 'Không tìm thấy hội thoại' }, { status: 404 });
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
