import { NextRequest, NextResponse } from 'next/server';
import { getPermissionsByRole } from '@/lib/services/permissionService';
import { isAuthTokenConfigured } from '@/lib/authToken';
import { setSessionCookie } from '@/lib/webSession';
import { clearLoginFailures, loginBlocked, recordLoginFailure } from '@/lib/loginRateLimit';
import { forgetDevice, loginWithPin } from '@/lib/users/quickLoginService';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Đăng nhập nhanh trên máy đã ghi nhớ: `{ token, pin }` → cookie phiên web như đăng nhập mật khẩu.
 * Route công khai (middleware). Chặn dò: 5 lần sai / máy → thu hồi token máy (quickLoginService),
 * cộng bộ đếm chung theo IP của lib/loginRateLimit.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isAuthTokenConfigured()) {
      return NextResponse.json({ error: 'Server chưa cấu hình AUTH_JWT_SECRET — liên hệ quản trị viên.' }, { status: 503 });
    }
    const { token, pin } = await req.json().catch(() => ({}));
    if (!token || !pin) return NextResponse.json({ error: 'Vui lòng nhập mã PIN.' }, { status: 400 });

    const key = `pin#${String(token).slice(0, 16)}`;
    const blocked = loginBlocked(req, key);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });

    const r = await loginWithPin(String(token), String(pin));
    if (!r.ok) {
      if (r.code === 'wrong_pin') recordLoginFailure(req, key);
      return NextResponse.json({ error: r.error, code: r.code, left: r.left }, { status: 401 });
    }
    clearLoginFailures(req, key);

    const permissions = await getPermissionsByRole(r.user.Role);
    const res = NextResponse.json({ user: r.user, permissions, card: r.card });
    await setSessionCookie(res, req, r.user);
    return res;
  } catch (err: any) {
    console.error('PIN login error:', err);
    return NextResponse.json({ error: err.message || 'Lỗi hệ thống khi đăng nhập.' }, { status: 500 });
  }
}

/** Bỏ ghi nhớ người dùng trên máy này: `{ token }` */
export async function DELETE(req: NextRequest) {
  try {
    const { token } = await req.json().catch(() => ({}));
    if (token) await forgetDevice(String(token));
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
