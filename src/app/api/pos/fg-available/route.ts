import { NextRequest, NextResponse } from 'next/server';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { getPosStock } from '@/lib/pos/sellCheck';
import { getOpenShift } from '@/lib/pos/shifts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — tồn kho THÀNH PHẨM còn bán được tại quầy, dùng CHUNG số với cửa hàng online:
 *   còn bán = tồn (FgMovements) − hàng hết hạn − đang giữ cho đơn web / đơn đặt chưa trừ kho.
 * → Khách đặt web xong là POS thấy giảm ngay; POS bán xong (trừ FgMovements) web cũng giảm.
 * Chỉ trả món ĐANG THEO DÕI TỒN (đã từng nhập dương) — giống điều kiện trừ kho khi thanh toán POS (lib/pos/fgSale.ts).
 * Kèm trạng thái ca (`shiftOpen`) — chưa mở ca thì khung bán hàng chặn thêm món / thanh toán.
 * Cần đăng nhập (middleware).
 */
export async function GET(req: NextRequest) {
  try {
    const storeId = await resolveStoreId(req, { sales: true });
    const [stock, shift] = await Promise.all([getPosStock(storeId), getOpenShift(storeId)]);
    return NextResponse.json({ stock, shiftOpen: !!shift, shiftCode: shift?.ShiftCode ?? null, storeId });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message, stock: {} }, { status: 500 });
  }
}
