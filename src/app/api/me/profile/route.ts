import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { getProfile, updateProfile } from '@/lib/users/profileService';

export const dynamic = 'force-dynamic';

/** Hồ sơ của người đang đăng nhập (app điện thoại → Tài khoản của tôi). */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const profile = await getProfile(a.userId);
    if (!profile) return NextResponse.json({ error: 'Tài khoản không còn tồn tại' }, { status: 404 });
    return NextResponse.json({ profile });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi tải hồ sơ' }, { status: 500 });
  }
}

/** Tự sửa SĐT / email / ngày sinh / địa chỉ. Họ tên, vai trò, chức vụ do quản trị sửa ở trang Người dùng. */
export async function PUT(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const b = await req.json().catch(() => ({}));
    const profile = await updateProfile(
      a.userId,
      { Phone: b.Phone, Email: b.Email, Birthday: b.Birthday, Address: b.Address },
      a.user
    );
    return NextResponse.json({ profile });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi lưu hồ sơ' }, { status: e?.status || 500 });
  }
}
