import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { listCandidateUsers, listGroups, saveGroup } from '@/lib/production/groups';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — nhóm nhân sự đang dùng (để chọn khi giao việc).
 * ?manage=1 (Quản trị, quyền xem Quy trình sản xuất): cả nhóm ngừng dùng + danh sách tài khoản để thêm vào nhóm.
 */
export async function GET(req: NextRequest) {
  const manage = req.nextUrl.searchParams.get('manage') === '1';
  const a = await requirePermission(req, manage ? 'Menu_Workflows' : 'Menu_ProductionTasks', 'view');
  if (a instanceof NextResponse) return a;
  try {
    if (manage) {
      const r = await getRights(req, 'Menu_Workflows');
      const users = await getRights(req, 'Menu_Users');
      return NextResponse.json({
        groups: await listGroups({ includeInactive: true }),
        users: await listCandidateUsers(),
        rights: { create: r.create, edit: r.edit, delete: r.delete, createUser: users.create },
      });
    }
    return NextResponse.json({ groups: await listGroups() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** POST { name, description?, color?, members?: [{userId, isLeader?}] } */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Workflows', 'create');
  if (a instanceof NextResponse) return a;
  try {
    const group = await saveGroup(null, await req.json(), a.user);
    return NextResponse.json({ success: true, group });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
