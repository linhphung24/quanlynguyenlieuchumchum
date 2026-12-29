import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { executeQuery } from '@/lib/db';
import { getPermissionsByRole } from '@/lib/services/permissionService';
import { listGroups } from '@/lib/production/groups';
import { onShiftUsers } from '@/lib/hr/punch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Danh sách người nhận việc được (vai trò có quyền SỬA Công việc sản xuất — thợ bánh, quản lý).
 * Tên trả về = FullName || Username, đúng với tên ghi vào AssignedTo khi người đó đăng nhập.
 * Kèm `groups` (nhóm nhân sự đang dùng) để giao việc theo nhóm, `onShift` = tên người đang trong ca (chấm công vào, chưa ra).
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_ProductionTasks', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const users = await executeQuery<any>('SELECT Username, FullName, Role FROM Users ORDER BY FullName, Username');
    const roleOk = new Map<string, boolean>();
    const out: { name: string; role: string }[] = [];
    /** Mọi tài khoản XEM được Công việc (gồm nhân viên quầy) — chọn người chịu vi phạm */
    const viewOk = new Map<string, boolean>();
    const people: string[] = [];
    for (const u of users) {
      const role = String(u.Role || '');
      if (!roleOk.has(role)) {
        const perms = role === 'admin' ? null : await getPermissionsByRole(role);
        roleOk.set(role, role === 'admin' || !!perms?.['Menu_ProductionTasks']?.canEdit);
        viewOk.set(role, role === 'admin' || !!perms?.['Menu_ProductionTasks']?.canView);
      }
      const name = String(u.FullName || u.Username || '').trim();
      if (name && viewOk.get(role) && !people.includes(name)) people.push(name);
      if (!roleOk.get(role)) continue;
      if (name && !out.some((x) => x.name === name)) out.push({ name, role });
    }
    const groups = (await listGroups()).map((g) => ({ id: g.Id, name: g.Name, members: g.Members.map((m) => m.name) }));
    const onShift = (await onShiftUsers().catch(() => [])).map((u) => u.name).filter(Boolean);
    return NextResponse.json({ workers: out, people, groups, onShift });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
