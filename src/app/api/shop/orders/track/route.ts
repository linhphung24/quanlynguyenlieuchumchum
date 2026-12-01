import { NextRequest, NextResponse } from 'next/server';
import { trackWebOrder, ShopError } from '@/lib/shop/orders';
import { shopRateOk } from '@/lib/shop/rateLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** CÔNG KHAI — GET ?code=&phone= tra cứu trạng thái đơn web. */
export async function GET(req: NextRequest) {
  if (!shopRateOk(req, 'track', 40, 10 * 60_000)) {
    return NextResponse.json({ error: 'Tra cứu quá nhiều lần, vui lòng thử lại sau ít phút' }, { status: 429 });
  }
  try {
    const q = req.nextUrl.searchParams;
    const order = await trackWebOrder(q.get('code'), q.get('phone'));
    return NextResponse.json({ order }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    if (e instanceof ShopError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[shop] tra cứu đơn lỗi', e);
    return NextResponse.json({ error: 'Không tra cứu được đơn, vui lòng thử lại' }, { status: 500 });
  }
}
