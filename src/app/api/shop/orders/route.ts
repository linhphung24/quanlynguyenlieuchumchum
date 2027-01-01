import { NextRequest, NextResponse } from 'next/server';
import { placeWebOrder, ShopError } from '@/lib/shop/orders';
import { shopRateOk } from '@/lib/shop/rateLimit';
import { recordConsent } from '@/lib/shop/consentLog';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';
import { attachOrderToAccount, getShopCustomer } from '@/lib/shop/customerAuth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** CÔNG KHAI — khách đặt hàng. Giá + tồn kiểm tra lại phía server. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
  // Ô ẩn chống bot: người thật không thấy nên luôn để trống
  if (body.website) return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
  if (body.agree !== true) return NextResponse.json({ error: CONSENT_REQUIRED }, { status: 400 });
  if (!shopRateOk(req, 'order', 6, 30 * 60_000)) {
    return NextResponse.json({ error: 'Bạn đặt quá nhiều đơn trong thời gian ngắn, vui lòng nhắn page của tiệm hoặc thử lại sau' }, { status: 429 });
  }
  try {
    // Khách đã đăng nhập → đơn vào lịch sử mua hàng của tài khoản (không bắt buộc đăng nhập với bánh có sẵn)
    const account = await getShopCustomer(req).catch(() => null);
    const { id, ...r } = await placeWebOrder(body, account);
    if (account) await attachOrderToAccount(id, account.Id).catch((e) => console.error('[shop] gắn đơn vào tài khoản lỗi', e));
    await recordConsent('order', 'ChatOrders', id, r.phone);
    return NextResponse.json({ ok: true, ...r });
  } catch (e: any) {
    if (e instanceof ShopError) return NextResponse.json({ error: e.message, ...(e.extra || {}) }, { status: e.status });
    console.error('[shop] đặt hàng lỗi', e);
    return NextResponse.json({ error: 'Chưa đặt được đơn, vui lòng thử lại hoặc nhắn page của tiệm' }, { status: 500 });
  }
}
