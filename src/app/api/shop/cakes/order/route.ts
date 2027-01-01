import { NextRequest, NextResponse } from 'next/server';
import { ShopError } from '@/lib/shop/orders';
import { shopRateOk } from '@/lib/shop/rateLimit';
import { recordConsent } from '@/lib/shop/consentLog';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';
import { getShopCustomer } from '@/lib/shop/customerAuth';
import { placeCakeOrder } from '@/lib/shop/cakes';
import { extOf, saveUpload } from '@/lib/chat/files';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/**
 * CÔNG KHAI nhưng BẮT BUỘC đăng nhập tài khoản khách. multipart: `data` (JSON CakeOrderInput) + `photos` (≤ 3 ảnh tham khảo),
 * hoặc JSON thuần (không ảnh).
 */
export async function POST(req: NextRequest) {
  const account = await getShopCustomer(req).catch(() => null);
  if (!account) return NextResponse.json({ error: 'Vui lòng đăng nhập để đặt bánh', code: 'login_required' }, { status: 401 });
  if (!account.PhoneVerifiedAt) {
    return NextResponse.json({ error: 'Vui lòng xác minh số điện thoại (mã gửi qua Zalo) trước khi đặt bánh', code: 'verify_required' }, { status: 403 });
  }
  if (!shopRateOk(req, 'cake-order', 6, 30 * 60_000)) {
    return NextResponse.json({ error: 'Bạn đặt quá nhiều đơn trong thời gian ngắn, vui lòng nhắn page của tiệm hoặc thử lại sau' }, { status: 429 });
  }
  try {
    let input: Record<string, unknown> = {};
    const files: File[] = [];
    if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
      const fd = await req.formData();
      input = JSON.parse(String(fd.get('data') || '{}'));
      for (const f of fd.getAll('photos')) if (f && typeof f !== 'string') files.push(f);
    } else {
      input = (await req.json().catch(() => ({}))) || {};
    }
    if (input.agree !== true) throw new ShopError(CONSENT_REQUIRED);
    if (files.length > MAX_PHOTOS) throw new ShopError(`Gửi tối đa ${MAX_PHOTOS} ảnh tham khảo`);
    const IMG = ['jpg', 'jpeg', 'png', 'webp'];
    for (const f of files) {
      if (f.size > MAX_PHOTO_BYTES) throw new ShopError('Mỗi ảnh tối đa 8 MB');
      const ext = extOf(f.name || '') || (f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : f.type === 'image/jpeg' ? 'jpg' : '');
      if (!IMG.includes(ext)) throw new ShopError('Chỉ nhận ảnh JPG, PNG hoặc WEBP');
    }
    const photos: { url: string; name: string }[] = [];
    for (const f of files) {
      const stored = await saveUpload(Buffer.from(await f.arrayBuffer()), f.name || 'anh.jpg', f.type);
      if (stored.kind !== 'image' || !IMG.includes(stored.ext)) throw new ShopError('Chỉ nhận ảnh JPG, PNG hoặc WEBP');
      photos.push({ url: stored.path, name: (f.name || 'anh').slice(0, 80) });
    }
    const { id, ...r } = await placeCakeOrder(account, input, photos);
    await recordConsent('order', 'ChatOrders', id, r.phone);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof ShopError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof SyntaxError) return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    console.error('[shop-cake] đặt bánh lỗi', e);
    return NextResponse.json({ error: 'Chưa đặt được bánh, vui lòng thử lại hoặc nhắn page của tiệm' }, { status: 500 });
  }
}
