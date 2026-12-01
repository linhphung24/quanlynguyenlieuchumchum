import { NextResponse } from 'next/server';
import { executeQuery } from '@/lib/db';
import { getShopItems } from '@/lib/shop/catalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — tồn kho THÀNH PHẨM còn bán được tại quầy, dùng CHUNG số với cửa hàng online:
 *   còn bán = tồn (FgMovements) − hàng hết hạn − đang giữ cho đơn web / đơn đặt chưa trừ kho.
 * → Khách đặt web xong là POS thấy giảm ngay; POS bán xong (trừ FgMovements) web cũng giảm.
 * Chỉ trả món ĐANG THEO DÕI TỒN (đã từng nhập dương) — giống điều kiện trừ kho khi thanh toán POS (lib/pos/fgSale.ts).
 * Cần đăng nhập (middleware).
 */
export async function GET() {
  try {
    const [items, tracked] = await Promise.all([
      getShopItems(),
      executeQuery<{ MenuItemId: number }>('SELECT DISTINCT MenuItemId FROM FgMovements WHERE Qty > 0'),
    ]);
    const ids = new Set(tracked.map((r) => Number(r.MenuItemId)));
    const stock: Record<number, { onHand: number; reserved: number; available: number }> = {};
    for (const i of items) {
      if (!ids.has(i.id)) continue;
      stock[i.id] = { onHand: i.onHand, reserved: i.reserved, available: i.available };
    }
    return NextResponse.json({ stock });
  } catch (e: any) {
    return NextResponse.json({ error: e.message, stock: {} }, { status: 500 });
  }
}
