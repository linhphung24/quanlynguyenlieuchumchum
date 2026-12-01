import { NextRequest, NextResponse } from 'next/server';
import { getAccountByExternal } from '@/lib/chat/store';
import { getZaloAppCreds, handleZaloOAEvent, verifyZaloSignature } from '@/lib/chat/zaloOA';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  try {
    const ev = JSON.parse(raw);
    const { appId, oaSecret } = await getZaloAppCreds();
    if (!verifyZaloSignature(raw, req.headers.get('x-zevent-signature'), ev.app_id || appId, oaSecret, String(ev.timestamp || ''))) {
      console.warn('[zalo-oa-webhook] sai chữ ký');
      return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
    }
    // OA id: với tin từ khách là recipient, với tin OA gửi là sender, với follow là oa_id
    const oaId = String(ev.oa_id || (String(ev.event_name || '').startsWith('oa_send_') ? ev.sender?.id : ev.recipient?.id) || '');
    const account = oaId ? await getAccountByExternal('zalo_oa', oaId) : null;
    if (account && account.IsActive) {
      await handleZaloOAEvent(account, ev);
    } else {
      console.warn('[zalo-oa-webhook] không tìm thấy OA', oaId, ev.event_name);
    }
  } catch (e) {
    console.error('[zalo-oa-webhook]', e);
  }
  return NextResponse.json({ error: 0 });
}
