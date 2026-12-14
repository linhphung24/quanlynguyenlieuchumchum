import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { listTransfers } from '@/lib/production/transfers';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET ?from&to&status=open|done|discrepancy|cancelled&store=all
 * Lịch sử chuyển hàng thành phẩm giữa các kho (thay phiếu xuất kho giấy — in biên bản giao nhận từ đây khi cần).
 * Mặc định: phiếu có kho đi HOẶC kho đến = cửa hàng đang chọn; ?store=all = mọi kho.
 * Quyền xem Công việc bếp hoặc Kho thành phẩm.
 */
export async function GET(req: NextRequest) {
  let a = await requirePermission(req, 'Menu_ProductionTasks', 'view');
  if (a instanceof NextResponse) a = await requirePermission(req, 'Menu_FinishedGoods', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const sp = req.nextUrl.searchParams;
    const st = sp.get('status');
    const transfers = await listTransfers({
      storeId: sp.get('store') === 'all' ? null : await resolveStoreId(req),
      from: sp.get('from'),
      to: sp.get('to'),
      status: st === 'open' || st === 'done' || st === 'discrepancy' || st === 'cancelled' ? st : null,
    });
    return NextResponse.json({ transfers });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
