import { NextRequest, NextResponse } from 'next/server';
import { buildZaloOAuthUrl, codeChallengeS256, genCodeVerifier, getZaloAppCreds } from '@/lib/chat/zaloOA';
import { isManagerRole, publicOrigin, requestUser, signState } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin kết nối kênh' }, { status: 403 });
    const { appId, appSecret } = await getZaloAppCreds();
    if (!appId || !appSecret) {
      return NextResponse.json({ error: 'Nhập App ID và Secret Key của Zalo App rồi bấm Lưu trước' }, { status: 400 });
    }
    const verifier = genCodeVerifier();
    const state = await signState({ user, ch: 'zalo_oa' });
    const url = buildZaloOAuthUrl(appId, `${publicOrigin(req)}/api/chat/zalo-oa/oauth/callback`, codeChallengeS256(verifier), state);
    const res = NextResponse.json({ url });
    res.cookies.set('zalo_cv', verifier, {
      httpOnly: true,
      secure: publicOrigin(req).startsWith('https'),
      sameSite: 'lax',
      path: '/api/chat/zalo-oa',
      maxAge: 15 * 60,
    });
    return res;
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
