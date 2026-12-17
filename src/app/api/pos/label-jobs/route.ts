import { NextRequest, NextResponse } from 'next/server';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { authedUser, requirePermission } from '@/lib/serverAuth';
import { countPendingLabelJobs, listLabelJobs, setLabelJobsStatus } from '@/lib/production/labelJobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Tem chờ in từ quy trình sản xuất (lib/production/labelJobs.ts) — trang POS "In tem mã vạch".
 * GET ?status=pending (mặc định) | done&days=3 · ?count=1 = chỉ đếm (badge).
 * POST { action: 'printed' | 'dismiss' | 'reopen', ids: number[] } — quyền xem Bàn & Đơn POS (Menu_POSTables).
 */
export async function GET(req: NextRequest) {
  try {
    if (!authedUser(req).userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
    const storeId = await resolveStoreId(req);
    const sp = req.nextUrl.searchParams;
    if (sp.get('count') === '1') return NextResponse.json(await countPendingLabelJobs(storeId));
    const status = sp.get('status') === 'done' ? 'done' : 'pending';
    const jobs = await listLabelJobs(storeId, status, Number(sp.get('days')) || 3);
    return NextResponse.json({ jobs });
  } catch (e: any) {
    return storeErrorResponse(e) || NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const a = await requirePermission(req, 'Menu_POSTables', 'view');
    if (a instanceof NextResponse) return a;
    const storeId = await resolveStoreId(req);
    const body = await req.json().catch(() => ({}));
    const map = { printed: 'printed', dismiss: 'dismissed', reopen: 'pending' } as const;
    const status = map[body?.action as keyof typeof map];
    if (!status) return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    const changed = await setLabelJobsStatus(ids, status, storeId, a.user);
    return NextResponse.json({ changed });
  } catch (e: any) {
    return storeErrorResponse(e) || NextResponse.json({ error: e.message }, { status: 500 });
  }
}
