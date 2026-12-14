import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { executeQuery } from '@/lib/db';
import { TASK_FEATURE } from '@/lib/production/actorRights';
import { getFgStock } from '@/lib/production/finishedGoods';
import { canUseStore } from '@/lib/stores';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — danh sách sản phẩm (Menu bán, đang bán) để chọn khi lên việc / sửa đơn trong app Bếp.
 * Gọn nhẹ: Id, Code, Name, Category, Unit, Price. Món chọn từ đây gắn `menuItemId` → kho thành phẩm khớp đúng món.
 * ?stockOf=<Id kho> → kèm `stock` = tồn kho thành phẩm tại kho đó (chuyển hàng: xem kho đi còn bao nhiêu).
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const rows = await executeQuery<any>(
      `SELECT Id, Code, Name, Category, Unit, Price FROM PosMenuItems
       WHERE IsActive = 1 ORDER BY Category, SortOrder, Name`
    );
    const stockOf = Number(req.nextUrl.searchParams.get('stockOf')) || 0;
    const stock = new Map<number, number>();
    if (stockOf && (await canUseStore(req, stockOf))) {
      for (const r of await getFgStock({ storeId: stockOf })) stock.set(r.MenuItemId, r.Qty);
    }
    return NextResponse.json({
      items: rows.map((r) => ({
        ...(stockOf ? { stock: stock.get(Number(r.Id)) ?? 0 } : {}),
        id: Number(r.Id),
        code: r.Code || '',
        name: r.Name || '',
        category: r.Category || '',
        unit: r.Unit || '',
        price: Number(r.Price) || 0,
      })),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
