import { NextResponse } from 'next/server';
import { publicCatalog } from '@/lib/shop/catalog';
import { getShopSettings, preorderRules } from '@/lib/shop/settings';
import { publicCakeCatalog } from '@/lib/shop/cakes';
import { SITE_CONTENT } from '@/lib/site/content';
import { effectivePayMode, getBankAccount } from '@/lib/shop/payment';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** CÔNG KHAI — thông tin tiệm + món đang bán online kèm số lượng còn đặt được. */
export async function GET() {
  try {
    const [s, bank] = await Promise.all([getShopSettings(), getBankAccount()]);
    const preorder = preorderRules(s);
    const noCakes = { designs: [] };
    const cakes = s.enabled && s.cakeEnabled ? await publicCakeCatalog().catch(() => noCakes) : noCakes;
    const shop = {
      enabled: s.enabled,
      name: s.name,
      tagline: s.tagline,
      notice: s.notice,
      phone: s.phone,
      address: s.address,
      openTime: s.openTime,
      closeTime: s.closeTime,
      leadMinutes: s.leadMinutes,
      maxDays: s.maxDays,
      allowDelivery: s.allowDelivery,
      shippingFee: s.shippingFee,
      maxQtyPerItem: s.maxQtyPerItem,
      cakeCategory: s.cakeCategory,
      // Chưa cấu hình tài khoản ngân hàng ở POS → chỉ thanh toán khi nhận
      payMode: effectivePayMode(s, bank),
      payTimeoutMinutes: s.payTimeoutMinutes,
      cakeContactUrl: s.cakeContactUrl,
      snackContactUrl: s.snackContactUrl,
      preorder,
      // Có mẫu bánh đang nhận đặt → khối Bánh sinh nhật dẫn sang /dat-banh, chưa có thì chỉ dẫn sang page
      hasCakeDesigns: cakes.designs.length > 0,
    };
    const items = s.enabled ? await publicCatalog(preorder.enabled ? s.preorderCategories : []) : [];
    return NextResponse.json({ shop, items, heroCodes: [SITE_CONTENT.heroItem, ...SITE_CONTENT.featured], serverTime: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    console.error('[shop] catalog lỗi', e);
    return NextResponse.json({ error: 'Không tải được danh sách sản phẩm, vui lòng thử lại' }, { status: 500 });
  }
}
