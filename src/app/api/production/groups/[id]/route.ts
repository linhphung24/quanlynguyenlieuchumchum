import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { deleteGroup, saveGroup } from '@/lib/production/groups';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PUT { name?, description?, color?, isActive?, members? } — sửa nhóm / thêm, bỏ thành viên. */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, 'Menu_Workflows', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const group = await saveGroup(parseInt(params.id, 10), await req.json(), a.user);
    return NextResponse.json({ success: true, group });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE — xoá nhóm (đã có việc → chỉ ngừng dùng). */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, 'Menu_Workflows', 'delete');
  if (a instanceof NextResponse) return a;
  try {
    const r = await deleteGroup(parseInt(params.id, 10), a.user);
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
