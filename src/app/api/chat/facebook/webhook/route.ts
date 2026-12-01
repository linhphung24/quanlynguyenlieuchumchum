import { NextRequest, NextResponse } from 'next/server';
import { getAccountByExternal } from '@/lib/chat/store';
import { getFbAppCreds, handleFbMessagingEvent, verifyFbSignature } from '@/lib/chat/facebook';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Meta xác minh webhook bằng hub.challenge */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  try {
    const { verifyToken } = await getFbAppCreds();
    if (sp.get('hub.mode') === 'subscribe' && verifyToken && sp.get('hub.verify_token') === verifyToken) {
      return new NextResponse(sp.get('hub.challenge') || '', { status: 200 });
    }
  } catch (e) {
    console.error('[fb-webhook] verify', e);
  }
  return new NextResponse('Forbidden', { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  try {
    const { appSecret } = await getFbAppCreds();
    if (!verifyFbSignature(raw, req.headers.get('x-hub-signature-256'), appSecret)) {
      return new NextResponse('Invalid signature', { status: 401 });
    }
    const body = JSON.parse(raw);
    if (body.object !== 'page') return NextResponse.json({ ok: true });
    for (const entry of body.entry || []) {
      const account = await getAccountByExternal('facebook', String(entry.id));
      if (!account || !account.IsActive) continue;
      for (const ev of entry.messaging || []) {
        await handleFbMessagingEvent(account, ev).catch((e) => console.error('[fb-webhook] event', e));
      }
    }
  } catch (e) {
    console.error('[fb-webhook]', e);
  }
  // Luôn trả 200 để Meta không tắt webhook
  return NextResponse.json({ ok: true });
}
