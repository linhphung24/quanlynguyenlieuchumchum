import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { isTaskKind, listWorkflows, saveWorkflow } from '@/lib/production/workflows';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_Workflows';

/**
 * GET ?kind=order|retail|wholesale|ready &active=1
 * Ai xem được Công việc sản xuất (để chọn quy trình khi lên việc) hoặc trang Quy trình đều đọc được.
 */
export async function GET(req: NextRequest) {
  const [w, t] = await Promise.all([getRights(req, FEATURE), getRights(req, 'Menu_ProductionTasks')]);
  if (!w.view && !t.view && !(await getRights(req, 'Menu_ChatOrders')).view) {
    return NextResponse.json({ error: 'Tài khoản không có quyền thực hiện thao tác này' }, { status: 403 });
  }
  try {
    const q = req.nextUrl.searchParams;
    const kind = q.get('kind');
    const workflows = await listWorkflows({
      kind: isTaskKind(kind) ? kind : undefined,
      activeOnly: q.get('active') === '1',
    });
    return NextResponse.json({ workflows, rights: { create: w.create, edit: w.edit, delete: w.delete } });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** POST { name, kind, description?, isDefault?, isActive?, steps: WorkflowStep[] } */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'create');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const workflow = await saveWorkflow({ ...body, id: undefined }, a.user);
    return NextResponse.json({ success: true, workflow });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
