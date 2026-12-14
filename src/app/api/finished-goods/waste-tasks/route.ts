import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { listWasteTasks } from '@/lib/production/wasteTasks';
import { resolveStoreId } from '@/lib/stores';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?from&to&status=pending|done|cancelled — lịch sử việc Hủy hàng (ảnh, người hủy). Quyền xem Kho thành phẩm. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const sp = req.nextUrl.searchParams;
    const st = sp.get('status');
    const tasks = await listWasteTasks({
      storeId: await resolveStoreId(req),
      from: sp.get('from'),
      to: sp.get('to'),
      status: st === 'pending' || st === 'done' || st === 'cancelled' ? st : null,
    });
    return NextResponse.json({ tasks });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
