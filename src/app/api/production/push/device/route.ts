import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { appPlatform } from '@/lib/chat/fcm';
import { deleteProductionDevice, isFcmConfigured, saveProductionDevice, sendProductionTestPush } from '@/lib/production/push';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Thiết bị app "Chum Chum Bếp".
 * POST { token, platform: 'android'|'ios', deviceName? } → đăng ký / cập nhật
 * POST { action: 'test', token } → gửi thông báo thử
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_ProductionTasks', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    const token = String(body?.token || '');
    if (body?.action === 'test') {
      const sent = await sendProductionTestPush(token);
      if (!sent) return NextResponse.json({ error: 'Firebase từ chối gửi tới thiết bị này (mã thông báo hết hạn) — đăng xuất rồi đăng nhập lại app' }, { status: 410 });
      return NextResponse.json({ success: true });
    }
    await saveProductionDevice(token, appPlatform(body?.platform), a.user, body?.deviceName ? String(body.deviceName) : null);
    return NextResponse.json({ success: true, fcmConfigured: isFcmConfigured() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE { token } → gỡ thiết bị (gọi khi đăng xuất app) */
export async function DELETE(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.token) await deleteProductionDevice(String(body.token));
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
