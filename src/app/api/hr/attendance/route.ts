import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { listPunches, summarizeDays, todayBoard } from '@/lib/hr/punch';
import { isDateStr, vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/**
 * Nhật ký chấm công (quản lý, quyền Xem `Menu_HR`).
 * ?board=1 → bảng hôm nay (ai đang trong ca); ngược lại ?from&to&userId → lượt chấm + tổng hợp theo ngày.
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    if (q.get('board') === '1') return NextResponse.json({ board: await todayBoard(), today: vnDateStr() });
    const today = vnDateStr();
    const from = isDateStr(q.get('from')) ? q.get('from')! : today;
    const to = isDateStr(q.get('to')) ? q.get('to')! : today;
    if (from > to) return NextResponse.json({ error: 'Từ ngày phải trước Đến ngày' }, { status: 400 });
    const punches = await listPunches({ from, to, userId: Number(q.get('userId')) || null, includeVoid: true });
    return NextResponse.json({ punches, days: summarizeDays(punches), from, to });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi tải nhật ký' }, { status: e?.status || 500 });
  }
}
