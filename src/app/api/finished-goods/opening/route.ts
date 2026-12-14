import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { saveOpeningStock } from '@/lib/production/finishedGoods';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST { lines: [{ menuItemId, qty }], note? } — khai báo tồn đầu kho thành phẩm (qty = số đang có thực tế). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    const r = await saveOpeningStock(Array.isArray(b.lines) ? b.lines : [], b.note || '', a.user, await resolveStoreId(req));
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
