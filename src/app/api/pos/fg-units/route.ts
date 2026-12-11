import { NextRequest, NextResponse } from 'next/server';
import { getUnitsInfo, listUnits } from '@/lib/production/fgUnits';
import { parseUnitBarcode, unitBarcode } from '@/lib/production/unitCode';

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
      return NextResponse.json({ unit });
    }
    const units = await listUnits({ status: 'open' });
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
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
