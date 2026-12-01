import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { executeQuery } from '@/lib/db';
import { TASK_FEATURE } from '@/lib/production/actorRights';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — danh sách sản phẩm (Menu bán, đang bán) để chọn khi lên việc / sửa đơn trong app Bếp.
 * Gọn nhẹ: Id, Code, Name, Category, Unit, Price. Món chọn từ đây gắn `menuItemId` → kho thành phẩm khớp đúng món.
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const rows = await executeQuery<any>(
      `SELECT Id, Code, Name, Category, Unit, Price FROM PosMenuItems
       WHERE IsActive = 1 ORDER BY Category, SortOrder, Name`
    );
    return NextResponse.json({
      items: rows.map((r) => ({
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
