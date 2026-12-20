import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { buildProductionPlan } from '@/lib/ai/productionPlan';

export const dynamic = 'force-dynamic';

/** GET ?target=today|tomorrow&ai=0|1: gợi ý số bánh bán sẵn nên làm theo món (thống kê + lời giải thích AI tuỳ chọn). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const url = new URL(req.url);
    const target = url.searchParams.get('target') === 'today' ? 'today' : 'tomorrow';
    const plan = await buildProductionPlan(await resolveStoreId(req), target, a.user, url.searchParams.get('ai') !== '0');
    return NextResponse.json(plan);
  } catch (e) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
