import { NextRequest, NextResponse } from 'next/server';
import { normalizePhone } from '@/lib/shop/orders';
import { getWebOrderPayment } from '@/lib/shop/payment';
import { shopRateOk } from '@/lib/shop/rateLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** CÔNG KHAI — màn QR hỏi mỗi vài giây: đơn đã nhận tiền chưa. GET ?code=&phone= */
export async function GET(req: NextRequest) {
  if (!shopRateOk(req, 'paystatus', 400, 10 * 60_000)) {
    return NextResponse.json({ error: 'Thử lại sau ít phút' }, { status: 429 });
  }
  const q = req.nextUrl.searchParams;
  const code = String(q.get('code') || '').trim().toUpperCase().slice(0, 30);
  const phone = normalizePhone(q.get('phone'));
  if (!code || !phone) return NextResponse.json({ error: 'Thiếu mã đơn / số điện thoại' }, { status: 400 });
  try {
    const r = await getWebOrderPayment(code, phone);
    if (!r) return NextResponse.json({ error: 'Không tìm thấy đơn' }, { status: 404 });
    return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[shop] pay-status lỗi', e);
    return NextResponse.json({ error: 'Lỗi máy chủ' }, { status: 500 });
  }
}
