import { NextResponse } from 'next/server';
import { getShopSettings } from '@/lib/shop/settings';
import { publicCakeCatalog } from '@/lib/shop/cakes';
import { cakeTimingRules } from '@/lib/shop/cakeTiming';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** CÔNG KHAI — thông tin tiệm + danh mục + mẫu bánh đặt (giá theo size). */
export async function GET() {
  try {
    const s = await getShopSettings();
    const shop = {
      enabled: s.enabled && s.cakeEnabled,
      name: s.name,
      notice: s.notice,
      phone: s.phone,
      address: s.address,
      openTime: s.openTime,
      closeTime: s.closeTime,
      allowDelivery: s.allowDelivery,
      shippingFee: s.shippingFee,
      leadDays: s.cakeLeadDays,
      maxDays: s.cakeMaxDays,
      timing: cakeTimingRules(s),
      contactUrl: s.cakeContactUrl,
    };
    const catalog = shop.enabled ? await publicCakeCatalog() : { categories: [], designs: [], hasUncategorized: false };
    return NextResponse.json({ shop, ...catalog, serverTime: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[shop-cake] catalog lỗi', e);
    return NextResponse.json({ error: 'Không tải được mẫu bánh, vui lòng thử lại' }, { status: 500 });
  }
}
