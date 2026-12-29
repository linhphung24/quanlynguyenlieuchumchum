import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { createViolation, listViolations } from '@/lib/production/violations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_ProductionTasks';

/**
 * GET ?status=active|final|all|cancelled &taskId= &mine=1 (liên quan tổ của tôi / tôi) &days=
 * Trả kèm `canManage` (quyền Thêm Công việc = ghi / chốt / huỷ vi phạm).
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const s = q.get('status');
    const violations = await listViolations({
      status: s === 'final' || s === 'all' || s === 'cancelled' ? s : s === 'active' ? 'active' : q.get('taskId') ? 'all' : 'active',
      taskId: Number(q.get('taskId')) || undefined,
      relatedTo: q.get('mine') === '1' ? a.user : undefined,
      days: Number(q.get('days')) || undefined,
    });
    const r = await getRights(req, FEATURE);
    return NextResponse.json({ violations, canManage: !!r.create });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST { taskId, content, targets: [{type:'group'|'user', groupId?, user?, penalty?}] } (app cũ: penalty?, groupId?) — quản lý ghi vi phạm (mặc định lỗi thuộc tổ của việc). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'create');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    const violation = await createViolation(body, a.user);
    return NextResponse.json({ success: true, violation });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
