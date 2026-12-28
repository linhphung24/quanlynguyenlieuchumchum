import { NextRequest, NextResponse } from 'next/server';
import { getAllUsers, saveUser, deleteUser } from '@/lib/users/userService';
import { executeQuery, sql } from '@/lib/db';
import { requirePermission } from '@/lib/serverAuth';

async function roleOf(id: number): Promise<string | null> {
  const rows = await executeQuery<{ Role: string }>('SELECT Role FROM Users WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return rows[0]?.Role ?? null;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, 'Menu_Users', 'view');
    if (auth instanceof NextResponse) return auth;
    const users = await getAllUsers();
    return NextResponse.json({ users });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { user, password } = body;
    const isNew = !user?.Id;
    const auth = await requirePermission(req, 'Menu_Users', isNew ? 'create' : 'edit');
    if (auth instanceof NextResponse) return auth;

    // Chỉ admin được tạo / sửa tài khoản admin hoặc nâng người khác lên admin
    if (auth.role !== 'admin' && (user?.Role === 'admin' || (!isNew && (await roleOf(Number(user.Id))) === 'admin'))) {
      return NextResponse.json({ error: 'Chỉ quản trị viên được tạo hoặc sửa tài khoản quản trị' }, { status: 403 });
    }

    await saveUser(user, password, auth.user);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get('id'));
    if (!id) return NextResponse.json({ error: 'Missing ID' }, { status: 400 });
    const auth = await requirePermission(req, 'Menu_Users', 'delete');
    if (auth instanceof NextResponse) return auth;
    if (id === auth.userId) return NextResponse.json({ error: 'Không thể xoá tài khoản đang đăng nhập' }, { status: 400 });
    if (auth.role !== 'admin' && (await roleOf(id)) === 'admin') {
      return NextResponse.json({ error: 'Chỉ quản trị viên được xoá tài khoản quản trị' }, { status: 403 });
    }

    await deleteUser(id, auth.user);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
