import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { computeTimesheet } from '@/lib/hr/timesheet';
import { setMonthLock } from '@/lib/hr/settings';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/** Bảng công tháng ?month=YYYY-MM (quyền xem `Menu_HR`). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const month = req.nextUrl.searchParams.get('month') || vnDateStr().slice(0, 7);
    return NextResponse.json(await computeTimesheet(month));
  } catch (e) {
    return hrError(e);
  }
}

/** { action: 'lock' | 'unlock', month } — quyền sửa `Menu_HR`. */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    if (body?.action !== 'lock' && body?.action !== 'unlock') return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    await setMonthLock(String(body.month || ''), body.action === 'lock', a.user);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hrError(e);
  }
}
