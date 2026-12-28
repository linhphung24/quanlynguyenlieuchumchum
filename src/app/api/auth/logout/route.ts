import { NextRequest, NextResponse } from 'next/server';
import { revokeRefreshToken } from '@/lib/mobile/mobileAuthService';
import { clearSessionCookie } from '@/lib/webSession';
import { clearPayCookies } from '@/lib/hr/payLock';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Đăng xuất: web → xoá cookie phiên; app điện thoại → { refreshToken } thu hồi phiên */
export async function POST(req: NextRequest) {
  try {
    const { refreshToken } = await req.json().catch(() => ({}));
    if (refreshToken) await revokeRefreshToken(String(refreshToken));
    const res = NextResponse.json({ success: true });
    clearSessionCookie(res);
    clearPayCookies(res);
    return res;
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
