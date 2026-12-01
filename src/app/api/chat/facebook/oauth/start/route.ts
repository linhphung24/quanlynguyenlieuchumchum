import { NextRequest, NextResponse } from 'next/server';
import { buildFbOAuthUrl, getFbAppCreds } from '@/lib/chat/facebook';
import { isManagerRole, publicOrigin, requestUser, signState } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin kết nối kênh' }, { status: 403 });
    const { appId, appSecret } = await getFbAppCreds();
    if (!appId || !appSecret) {
      return NextResponse.json({ error: 'Nhập App ID và App Secret của Facebook App rồi bấm Lưu trước' }, { status: 400 });
    }
    const state = await signState({ user, ch: 'facebook' });
    const url = buildFbOAuthUrl(appId, `${publicOrigin(req)}/api/chat/facebook/oauth/callback`, state);
    return NextResponse.json({ url });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
