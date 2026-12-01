/**
 * Phiên đăng nhập bản web: token đã ký (lib/authToken) nằm trong cookie httpOnly — JavaScript trên trang không đọc được,
 * trình duyệt tự gửi kèm mọi request /api/*. src/middleware.ts xác thực cookie và ghi đè x-user / x-user-role.
 */
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, WEB_SESSION_TTL_SEC, signAccessToken } from '@/lib/authToken';
import { User } from '@/types';

export function sessionName(u: Pick<User, 'FullName' | 'Username'>) {
  return u.FullName || u.Username;
}

function isHttps(req: NextRequest) {
  return (req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')) === 'https';
}

export async function setSessionCookie(res: NextResponse, req: NextRequest, user: User) {
  const { token } = await signAccessToken(
    { sub: user.Id, name: sessionName(user), username: user.Username, role: user.Role },
    WEB_SESSION_TTL_SEC
  );
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttps(req),
    sameSite: 'lax',
    path: '/',
    maxAge: WEB_SESSION_TTL_SEC,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}
