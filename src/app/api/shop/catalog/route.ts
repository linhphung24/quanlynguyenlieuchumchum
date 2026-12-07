import { NextResponse } from 'next/server';
import { publicCatalog } from '@/lib/shop/catalog';
import { getShopSettings } from '@/lib/shop/settings';
import { effectivePayMode, getBankAccount } from '@/lib/shop/payment';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** CÔNG KHAI — thông tin tiệm + món đang bán online kèm số lượng còn đặt được. */
export async function GET() {
  try {
    const [s, bank] = await Promise.all([getShopSettings(), getBankAccount()]);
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
    };
    const items = s.enabled ? await publicCatalog() : [];
    return NextResponse.json({ shop, items, serverTime: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    console.error('[shop] catalog lỗi', e);
    return NextResponse.json({ error: 'Không tải được danh sách sản phẩm, vui lòng thử lại' }, { status: 500 });
  }
}
