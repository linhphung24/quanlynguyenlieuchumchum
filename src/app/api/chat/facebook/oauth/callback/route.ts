import { NextRequest, NextResponse } from 'next/server';
import { completeFbOAuth } from '@/lib/chat/facebook';
import { callbackHtml, publicOrigin, verifyState } from '@/lib/chat/common';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const html = (body: string) => new NextResponse(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) {
    return html(callbackHtml(false, 'Đã huỷ kết nối Facebook', sp.get('error_description') || sp.get('error') || '', origin));
  }
  const st = await verifyState<{ user: string }>(sp.get('state'));
  if (!st) return html(callbackHtml(false, 'Phiên kết nối không hợp lệ', 'Link đã hết hạn (15 phút). Hãy bấm Kết nối lại.', origin));
  const code = sp.get('code');
  if (!code) return html(callbackHtml(false, 'Thiếu mã xác thực', 'Facebook không trả về mã xác thực.', origin));

  try {
    const r = await completeFbOAuth(
      code,
      `${origin}/api/chat/facebook/oauth/callback`,
      `${origin}/api/chat/facebook/webhook`,
      st.user
    );
    await logAudit(st.user, st.user, 'CONNECT', 'ChatAccounts', 'facebook', `Kết nối Facebook: ${r.connected.join(', ')}`);
    const warn = r.failed.length ? ` Lỗi đăng ký nhận tin: ${r.failed.join('; ')}.` : '';
    return html(
      callbackHtml(
        true,
        'Đã kết nối Facebook Messenger',
        `Các Page: ${r.connected.join(', ')}. Bấm "Đồng bộ" để tải tin nhắn cũ.${warn}${r.note}`,
        origin
      )
    );
  } catch (e: any) {
    return html(callbackHtml(false, 'Kết nối Facebook thất bại', e.message, origin));
  }
}
