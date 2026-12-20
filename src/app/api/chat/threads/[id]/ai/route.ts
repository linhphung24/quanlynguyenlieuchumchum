import { NextRequest, NextResponse } from 'next/server';
import { denyThread } from '@/lib/chat/access';
import { requestUser } from '@/lib/chat/common';
import { AiError } from '@/lib/ai/client';
import { extractOrder, suggestReply } from '@/lib/ai/chatAssist';

export const dynamic = 'force-dynamic';

/**
 * Trợ lý AI trong Hộp thư (chỉ tạo NHÁP, không gửi tin / không lưu đơn):
 *  {action:'suggest', draft?, hint?} → { reply }
 *  {action:'order'} → { order } để điền sẵn form Tạo đơn
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    if (!id) return NextResponse.json({ error: 'Thiếu hội thoại' }, { status: 400 });
    const denied = await denyThread(req, id);
    if (denied) return denied;
    const { user } = requestUser(req);
    const body = await req.json().catch(() => ({}));
    if (body.action === 'suggest') {
      const r = await suggestReply(id, user, { draft: body.draft, hint: body.hint });
      return NextResponse.json(r);
    }
    if (body.action === 'order') {
      const order = await extractOrder(id, user);
      return NextResponse.json({ order });
    }
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[ai] chat:', e);
    return NextResponse.json({ error: e.message || 'Lỗi trợ lý AI' }, { status: 500 });
  }
}
