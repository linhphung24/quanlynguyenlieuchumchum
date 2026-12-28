import { NextRequest, NextResponse } from 'next/server';
import { authenticate } from '@/lib/users/userService';
import { getPermissionsByRole } from '@/lib/services/permissionService';
import { isAuthTokenConfigured } from '@/lib/authToken';
import { setSessionCookie } from '@/lib/webSession';
import { clearLoginFailures, loginBlocked, recordLoginFailure } from '@/lib/loginRateLimit';
import { rememberDevice } from '@/lib/users/quickLoginService';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Đăng nhập bản web → đặt cookie phiên httpOnly (xem lib/webSession). */
export async function POST(req: NextRequest) {
  try {
    if (!isAuthTokenConfigured()) {
      return NextResponse.json({ error: 'Server chưa cấu hình AUTH_JWT_SECRET — liên hệ quản trị viên.' }, { status: 503 });
    }
    const { username, password, remember, pin, deviceName } = await req.json().catch(() => ({}));
    if (!username || !password) {
      return NextResponse.json({ error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' }, { status: 400 });
    }
    const blocked = loginBlocked(req, String(username));
    if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });

    const user = await authenticate(String(username), String(password));
    if (!user) {
      recordLoginFailure(req, String(username));
      return NextResponse.json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' }, { status: 401 });
    }
    clearLoginFailures(req, String(username));

    // "Ghi nhớ trên máy này" → cấp token đăng nhập nhanh bằng PIN (chưa có PIN thì bắt đặt trước khi vào)
    let quick: Awaited<ReturnType<typeof rememberDevice>> | null = null;
    if (remember) {
      try {
        quick = await rememberDevice(user.Id, pin ? String(pin) : null, String(deviceName || req.headers.get('user-agent') || ''));
      } catch (e: any) {
        if (e?.status === 400) return NextResponse.json({ error: e.message, code: e.code }, { status: 400 });
        throw e;
      }
    }

    const permissions = await getPermissionsByRole(user.Role);
    const res = NextResponse.json({ user, permissions, quick });
    await setSessionCookie(res, req, user);
    return res;
  } catch (err: any) {
    console.error('Login error:', err);
    return NextResponse.json({ error: err.message || 'Lỗi hệ thống khi đăng nhập.' }, { status: 500 });
  }
}
