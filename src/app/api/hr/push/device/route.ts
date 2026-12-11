import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { appPlatform } from '@/lib/chat/fcm';
import { deleteHrDevice, isFcmConfigured, saveHrDevice } from '@/lib/hr/push';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Thiết bị nhận thông báo Nhân sự (nhắc chấm công, kết quả duyệt đơn, phiếu lương). POST { token, platform, deviceName? } */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const body = await req.json().catch(() => ({}));
    const token = String(body?.token || '');
    if (!token) return NextResponse.json({ error: 'Thiếu token' }, { status: 400 });
    await saveHrDevice(token, appPlatform(body?.platform), a.userId, body?.deviceName ? String(body.deviceName) : null);
    return NextResponse.json({ success: true, fcmConfigured: isFcmConfigured() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE { token } — gỡ khi đăng xuất. */
export async function DELETE(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.token) await deleteHrDevice(String(body.token));
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
