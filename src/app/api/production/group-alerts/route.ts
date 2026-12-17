import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { getGroupAlertConfig, runGroupAlerts, saveGroupAlertConfig, testGroupAlert } from '@/lib/production/groupAlerts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET — cấu hình nhắc nhở nhóm Zalo chung + danh sách nhóm Zalo trong Hộp thư (quyền xem Quy trình sản xuất). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Workflows', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const { listZaloGroups } = await import('@/lib/hr/zaloGroup');
    const r = await getRights(req, 'Menu_Workflows');
    return NextResponse.json({ config: await getGroupAlertConfig(), zaloGroups: await listZaloGroups(), canEdit: r.edit });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PUT { enabled, threadId, shipReminder, remindBeforeMin, repeatMin, overdue, overdueScope } */
export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Workflows', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ success: true, config: await saveGroupAlertConfig(await req.json(), a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST { action: 'test', threadId } = gửi tin thử · { action: 'run' } = quét & gửi ngay theo cấu hình đã lưu */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Workflows', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'test') {
      await testGroupAlert(Number(body.threadId), a.user);
      return NextResponse.json({ success: true });
    }
    if (body.action === 'run') return NextResponse.json({ success: true, result: await runGroupAlerts() });
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
