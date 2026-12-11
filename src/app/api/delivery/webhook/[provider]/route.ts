import { NextRequest, NextResponse } from 'next/server';
import { handleAhamoveWebhook, handleLalamoveWebhook, verifyWebhookKey } from '@/lib/delivery/bookings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Webhook công khai của Ahamove / Lalamove (khai báo trong middleware.ts).
 * Xác thực bằng khoá bí mật trong URL (?key=) — Ahamove cũng nhận header apikey / Bearer cùng giá trị.
 * Luôn trả 200 khi khoá đúng (Lalamove gọi thử URL lúc đăng ký, lỗi xử lý không làm hãng gửi lại vô hạn).
 */
export async function POST(req: NextRequest, { params }: { params: { provider: string } }) {
  const key =
    req.nextUrl.searchParams.get('key') ||
    req.headers.get('apikey') ||
    (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') ||
    null;
  if (!(await verifyWebhookKey(key))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  try {
    if (params.provider === 'ahamove') return NextResponse.json(await handleAhamoveWebhook(body));
    if (params.provider === 'lalamove') return NextResponse.json(await handleLalamoveWebhook(body));
    return NextResponse.json({ error: 'unknown provider' }, { status: 404 });
  } catch (e) {
    console.error(`[delivery] webhook ${params.provider} lỗi`, e);
    return NextResponse.json({ ok: false });
  }
}

export async function GET(req: NextRequest) {
  const ok = await verifyWebhookKey(req.nextUrl.searchParams.get('key'));
  return NextResponse.json({ ok }, { status: ok ? 200 : 401 });
}
