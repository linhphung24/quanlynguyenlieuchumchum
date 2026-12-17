import { NextRequest, NextResponse } from 'next/server';
import { submitPresence } from '@/lib/hr/presence';
import { shopRateOk } from '@/lib/shop/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * CÔNG KHAI (middleware): app bị đánh thức bằng thông báo ngầm lúc hết ca gửi kết quả kiểm tra còn ở cửa hàng.
 * Body: { token, deviceId, wifiSsid?, wifiBssid?, lat?, lng?, accuracy?, mocked?, error? } — token ký HMAC trong thông báo.
 */
export async function POST(req: NextRequest) {
  try {
    if (!shopRateOk(req, 'hr-presence', 60, 10 * 60_000)) return NextResponse.json({ error: 'Quá nhiều yêu cầu' }, { status: 429 });
    const b = await req.json().catch(() => ({}));
    const num = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));
    const r = await submitPresence({
      token: String(b.token || ''),
      deviceId: b.deviceId ? String(b.deviceId) : null,
      wifiSsid: b.wifiSsid ? String(b.wifiSsid) : null,
      wifiBssid: b.wifiBssid ? String(b.wifiBssid) : null,
      lat: num(b.lat),
      lng: num(b.lng),
      accuracy: num(b.accuracy),
      mocked: b.mocked === true || b.mocked === '1',
      error: b.error ? String(b.error) : null,
    });
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi' }, { status: e?.status || 500 });
  }
}
