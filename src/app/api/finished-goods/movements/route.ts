import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { listFgMovements, type FgKind } from '@/lib/production/finishedGoods';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?menuItemId=&from=YYYY-MM-DD&to=YYYY-MM-DD&limit= — sổ chi tiết phát sinh kho thành phẩm (mới nhất trước). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const movements = await listFgMovements({
      storeId: await resolveStoreId(req),
      menuItemId: Number(q.get('menuItemId')) || undefined,
      from: q.get('from') || undefined,
      to: q.get('to') || undefined,
      limit: Number(q.get('limit')) || undefined,
      kind: (q.get('kind') as FgKind) || undefined,
    });
    return NextResponse.json({ movements });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
