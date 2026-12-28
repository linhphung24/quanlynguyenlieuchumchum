import { NextRequest, NextResponse } from 'next/server';
import { authenticate } from '@/lib/users/userService';
import { issueTokens, parseMobileApp } from '@/lib/mobile/mobileAuthService';
import { isAuthTokenConfigured } from '@/lib/authToken';
import { logAudit } from '@/lib/audit';
import { clearLoginFailures, loginBlocked, recordLoginFailure } from '@/lib/loginRateLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Đăng nhập app điện thoại: { username, password, deviceName?, app?: 'chat'|'tasks'|'hub' } → access + refresh token */
export async function POST(req: NextRequest) {
  try {
    if (!isAuthTokenConfigured()) {
      return NextResponse.json({ error: 'Server chưa bật đăng nhập cho app (thiếu AUTH_JWT_SECRET)' }, { status: 503 });
    }
    const { username, password, deviceName, app } = await req.json().catch(() => ({}));
    if (!username || !password) return NextResponse.json({ error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' }, { status: 400 });
    const blocked = loginBlocked(req, String(username));
    if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });
    const user = await authenticate(String(username), String(password));
    if (!user) {
      recordLoginFailure(req, String(username));
      return NextResponse.json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' }, { status: 401 });
    }
    clearLoginFailures(req, String(username));
    const tokens = await issueTokens(user, deviceName ? String(deviceName) : null, parseMobileApp(app));
    await logAudit(user.Username, tokens.user.DisplayName, 'LOGIN', 'MobileApp', String(user.Id), `Đăng nhập app điện thoại${deviceName ? ` (${deviceName})` : ''}`).catch(() => {});
    return NextResponse.json(tokens);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status || 500 });
  }
}
