import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, sql } from '@/lib/db';
import { getPermissionsByRole } from '@/lib/services/permissionService';
import { clearSessionCookie, setSessionCookie } from '@/lib/webSession';
import { User } from '@/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Kiểm tra + gia hạn phiên web. Middleware đã xác thực cookie; ở đây đọc lại người dùng từ DB để
 * cập nhật vai trò / quyền mới nhất (đổi quyền có hiệu lực mà không cần đăng xuất) rồi cấp cookie mới.
 * Tài khoản đã bị xoá → 401 + xoá cookie.
 */
export async function GET(req: NextRequest) {
  try {
    const id = Number(req.headers.get('x-user-id')) || 0;
    const rows = id
      ? await executeQuery<any>('SELECT Id, Username, FullName, Role FROM Users WHERE Id = @Id', { Id: { type: sql.Int, value: id } })
      : [];
    const r = rows[0];
    if (!r) {
      const res = NextResponse.json({ error: 'Phiên đăng nhập không còn hiệu lực' }, { status: 401 });
      clearSessionCookie(res);
      return res;
    }
    const user: User = { Id: Number(r.Id), Username: r.Username || '', FullName: r.FullName || '', Role: r.Role || 'staff' } as User;
    const permissions = await getPermissionsByRole(user.Role);
    const res = NextResponse.json({ user, permissions });
    await setSessionCookie(res, req, user);
    return res;
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
