import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { deleteWorkflow, saveWorkflow } from '@/lib/production/workflows';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_Workflows';

/** PUT { name, kind, description?, isDefault?, isActive?, steps } — việc đang chạy giữ bản chụp bước cũ. */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const workflow = await saveWorkflow({ ...body, id: parseInt(params.id, 10) }, a.user);
    return NextResponse.json({ success: true, workflow });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** Xoá (chưa có việc dùng) hoặc ngừng dùng (đã có việc). */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'delete');
  if (a instanceof NextResponse) return a;
  try {
    const r = await deleteWorkflow(parseInt(params.id, 10), a.user);
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
