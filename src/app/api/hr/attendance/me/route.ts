import { NextRequest, NextResponse } from 'next/server';
import { getRights } from '@/lib/serverAuth';
import { getMyAttendance } from '@/lib/hr/punch';
import { isApprover } from '@/lib/hr/requests';
import { actorOf } from '@/lib/hr/apiUtil';

export const dynamic = 'force-dynamic';

/**
 * Màn Chấm công của tôi (app): trạng thái, ca hôm nay, địa điểm, lượt chấm hôm nay, tổng hợp tháng (?month=YYYY-MM).
 * Kèm `approver` (duyệt được đơn của ai đó → app hiện tab Duyệt) và `canBoard` (xem bảng chấm công hôm nay — quyền xem `Menu_HR`).
 */
export async function GET(req: NextRequest) {
  const a = actorOf(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const [data, approver, rights] = await Promise.all([
      getMyAttendance(a.userId, req.nextUrl.searchParams.get('month') || undefined),
      isApprover(a).catch(() => false),
      getRights(req, 'Menu_HR'),
    ]);
    return NextResponse.json({ ...data, approver, canBoard: rights.view });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi tải chấm công' }, { status: e?.status || 500 });
  }
}
