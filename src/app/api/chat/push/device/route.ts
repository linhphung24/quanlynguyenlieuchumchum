import { NextRequest, NextResponse } from 'next/server';
import { requestUser } from '@/lib/chat/common';
import { appPlatform, isFcmConfigured } from '@/lib/chat/fcm';
import {
  deletePushSubscription,
  fcmEndpoint,
  getPushSubscription,
  PushMode,
  savePushDevice,
  sendTestPush,
  startPushListener,
} from '@/lib/chat/push';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?token= → { fcmConfigured, subscription: { Mode } | null } */
export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get('token');
    const subscription = token ? await getPushSubscription(fcmEndpoint(token)) : null;
    return NextResponse.json({ fcmConfigured: isFcmConfigured(), subscription });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * POST { token, platform: 'android'|'ios', mode?, deviceName? } → đăng ký / cập nhật thiết bị
 * POST { action: 'test', token } → gửi thông báo thử
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = requestUser(req);
    if (!user || user === 'system') return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const token = String(body?.token || '');
    if (body?.action === 'test') {
      const r = await sendTestPush(fcmEndpoint(token));
      if (!r.sent) return NextResponse.json({ error: 'Firebase từ chối gửi tới thiết bị này (mã thông báo hết hạn) — đăng xuất rồi đăng nhập lại app' }, { status: 410 });
      return NextResponse.json({ success: true });
    }
    const platform = appPlatform(body?.platform);
    const mode: PushMode = body?.mode === 'mine' ? 'mine' : 'all';
    await savePushDevice(token, platform, user, mode, body?.deviceName ? String(body.deviceName) : null);
    startPushListener();
    return NextResponse.json({ success: true, fcmConfigured: isFcmConfigured() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE { token } → gỡ thiết bị (gọi khi đăng xuất app) */
export async function DELETE(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.token) await deletePushSubscription(fcmEndpoint(String(body.token)));
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
