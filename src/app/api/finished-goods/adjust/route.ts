import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { adjustFgStock } from '@/lib/production/finishedGoods';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST { menuItemId, mode: 'count' (kiểm kê — qty = số đếm thực tế) | 'waste' (huỷ — qty = số huỷ), note? } */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    const r = await adjustFgStock({ menuItemId: b.menuItemId, mode: b.mode === 'waste' ? 'waste' : 'count', qty: b.qty, note: b.note }, a.user);
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
