import { NextRequest, NextResponse } from 'next/server';
import { completeZaloOAuth } from '@/lib/chat/zaloOA';
import { callbackHtml, publicOrigin, verifyState } from '@/lib/chat/common';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const origin = publicOrigin(req);
  const sp = req.nextUrl.searchParams;
  const reply = (ok: boolean, title: string, detail: string) => {
    const res = new NextResponse(callbackHtml(ok, title, detail, origin), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    res.cookies.set('zalo_cv', '', { path: '/api/chat/zalo-oa', maxAge: 0 });
    return res;
  };

  const st = await verifyState<{ user: string }>(sp.get('state'));
  if (!st) return reply(false, 'Phiên kết nối không hợp lệ', 'Link đã hết hạn (15 phút). Hãy bấm Kết nối lại.');
  const code = sp.get('code');
  if (!code) return reply(false, 'Đã huỷ cấp quyền Zalo OA', sp.get('error_description') || 'Không nhận được mã xác thực.');
  const verifier = req.cookies.get('zalo_cv')?.value;
  if (!verifier) return reply(false, 'Thiếu mã PKCE', 'Hãy mở trang cấp quyền từ chính ứng dụng (cùng trình duyệt) rồi thử lại.');

  try {
    const r = await completeZaloOAuth(code, verifier, st.user);
    await logAudit(st.user, st.user, 'CONNECT', 'ChatAccounts', String(r.accountId), `Kết nối Zalo OA: ${r.name}`);
    return reply(true, 'Đã kết nối Zalo OA', `OA "${r.name}" đã sẵn sàng. Bấm "Đồng bộ" để tải danh bạ follower và tin nhắn cũ.`);
  } catch (e: any) {
    return reply(false, 'Kết nối Zalo OA thất bại', e.message);
  }
}
