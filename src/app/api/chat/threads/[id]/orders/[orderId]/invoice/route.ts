import { NextRequest, NextResponse } from 'next/server';
import { denyThread } from '@/lib/chat/access';
import { publicOrigin, requestUser } from '@/lib/chat/common';
import { getOrderInvoice, InvoiceChangedError, sendOrderInvoice } from '@/lib/chat/orderInvoice';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: { id: string; orderId: string } };
const NOT_FOUND = 'Không tìm thấy đơn này của khách trong hội thoại';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** GET: số liệu hóa đơn + QR chuyển khoản để xem trước */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const threadId = parseInt(params.id, 10);
    const orderId = parseInt(params.orderId, 10);
    if (!threadId || !orderId) return NextResponse.json({ error: NOT_FOUND }, { status: 400 });
    const denied = await denyThread(req, threadId);
    if (denied) return denied;
    const invoice = await getOrderInvoice(threadId, orderId);
    if (!invoice) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    return NextResponse.json({ invoice });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST multipart: image (ảnh hóa đơn đã xem trước), text, due, total → gửi vào hội thoại */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const threadId = parseInt(params.id, 10);
    const orderId = parseInt(params.orderId, 10);
    if (!threadId || !orderId) return NextResponse.json({ error: NOT_FOUND }, { status: 400 });
    const denied = await denyThread(req, threadId);
    if (denied) return denied;

    const fd = await req.formData();
    const image = fd.get('image');
    if (!image || typeof image === 'string' || image.type !== 'image/png' || image.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: 'Ảnh hóa đơn không hợp lệ' }, { status: 400 });
    }
    const text = String(fd.get('text') || '').replace(/\r\n/g, '\n').trim();
    if (text.length > 2000) return NextResponse.json({ error: 'Tin nhắn tối đa 2000 ký tự' }, { status: 400 });

    const r = await sendOrderInvoice({
      threadId,
      orderId,
      image: { data: Buffer.from(await image.arrayBuffer()), name: image.name || 'hoa-don.png', mime: 'image/png' },
      text,
      seenDue: Number(fd.get('due')),
      seenTotal: Number(fd.get('total')),
      user: requestUser(req).user,
      origin: publicOrigin(req),
    });
    if (!r) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e instanceof InvoiceChangedError ? 409 : 500 });
  }
}
