import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { getFgStock } from '@/lib/production/finishedGoods';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?search=&category=&inStock=1 — tồn kho thành phẩm theo món Menu bán. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const items = await getFgStock({
      storeId: await resolveStoreId(req),
      search: q.get('search') || undefined,
      category: q.get('category') || undefined,
      onlyInStock: q.get('inStock') === '1',
    });
    return NextResponse.json({ items });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
