import { NextRequest, NextResponse } from 'next/server';
import { getUnitsInfo, listUnits } from '@/lib/production/fgUnits';
import { parseUnitBarcode, unitBarcode } from '@/lib/production/unitCode';
import { getStore, resolveStoreId, storeErrorResponse } from '@/lib/stores';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Tem TỪNG CHIẾC bánh bày tủ (cần đăng nhập — middleware):
 *  - `?code=U0000123` → trạng thái chiếc (khung bán hàng POS quét tem: chiếc đã có khách đặt web → chặn bán)
 *  - không có code → danh sách chiếc đang bày + đang giữ (trang In tem mã vạch → tab "Tem từng chiếc")
 */
export async function GET(req: NextRequest) {
  try {
    const code = req.nextUrl.searchParams.get('code');
    if (code) {
      const id = parseUnitBarcode(code);
      if (!id) return NextResponse.json({ error: 'Không phải tem chiếc bánh' }, { status: 400 });
      const [unit] = await getUnitsInfo([id]);
      if (!unit) return NextResponse.json({ error: `Không tìm thấy chiếc bánh có tem ${unitBarcode(id)}` }, { status: 404 });
      // Chiếc bánh đang ở kho khác (chưa chuyển đến cửa hàng này) → khung bán hàng báo, không thêm
      const here = await resolveStoreId(req, { sales: true });
      const otherStore = unit.storeId && unit.storeId !== here ? (await getStore(unit.storeId))?.Name || 'kho khác' : null;
      return NextResponse.json({ unit, otherStore });
    }
    const units = await listUnits({ status: 'open', storeId: await resolveStoreId(req, { sales: true }) });
    return NextResponse.json({
      units: units.map((u) => ({
        id: u.Id,
        code: unitBarcode(u.Id),
        menuItemId: u.MenuItemId,
        itemName: u.ItemName,
        photoUrl: u.PhotoUrl,
        status: u.Status,
        orderCode: u.OrderCode || null,
        taskCode: u.TaskCode,
        createdAt: u.CreatedAt,
      })),
    });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
