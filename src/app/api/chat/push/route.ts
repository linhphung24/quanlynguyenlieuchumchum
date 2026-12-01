import { NextRequest, NextResponse } from 'next/server';
import { requestUser } from '@/lib/chat/common';
import {
  deletePushSubscription,
  describePushError,
  getPushSubscription,
  getVapid,
  PushMode,
  savePushSubscription,
  sendTestPush,
  startPushListener,
} from '@/lib/chat/push';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?endpoint= → { publicKey, subscription: { UserName, Mode } | null } */
export async function GET(req: NextRequest) {
  try {
    startPushListener();
    const { publicKey } = await getVapid();
    const endpoint = req.nextUrl.searchParams.get('endpoint');
    const subscription = endpoint ? await getPushSubscription(endpoint) : null;
    return NextResponse.json({ publicKey, subscription });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * POST { subscription, mode } → bật / cập nhật thông báo cho thiết bị này
 * POST { action: 'test', endpoint } → gửi thông báo thử
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = requestUser(req);
    const body = await req.json().catch(() => ({}));
    if (body?.action === 'test') {
      const r = await sendTestPush(String(body.endpoint || ''));
      if (!r.sent) {
        const err = r.errors[0];
        return NextResponse.json(
          { error: describePushError(err), pushStatus: err?.status ?? null, expired: !!r.removed },
          { status: err?.status === 404 || err?.status === 410 ? 410 : 502 }
        );
      }
      return NextResponse.json({ success: true });
    }
    if (!user || user === 'system') return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
    const mode: PushMode = body?.mode === 'mine' ? 'mine' : 'all';
    await savePushSubscription(body?.subscription, user, mode, req.headers.get('user-agent'));
    startPushListener();
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE { endpoint } → tắt thông báo trên thiết bị này */
export async function DELETE(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (!body?.endpoint) return NextResponse.json({ error: 'Thiếu endpoint' }, { status: 400 });
    await deletePushSubscription(String(body.endpoint));
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
