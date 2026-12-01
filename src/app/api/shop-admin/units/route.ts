import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { closeUnit, listUnits, UNIT_STATUSES, UnitStatus } from '@/lib/production/fgUnits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_OnlineShop';

/** GET ?status=open|available|reserved|sold|removed — bánh bán sẵn chụp từng chiếc (mặc định đang bày + khách đã đặt). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const st = req.nextUrl.searchParams.get('status');
    const status = UNIT_STATUSES.includes(st as UnitStatus) ? (st as UnitStatus) : 'open';
    return NextResponse.json({ units: await listUnits({ status }) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PATCH { id, action: 'sold' (bán tại quầy, trừ 1 kho thành phẩm) | 'removed' (gỡ khỏi web), note? } */
export async function PATCH(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const id = Number(body?.id);
    if (!(id > 0)) return NextResponse.json({ error: 'Thiếu id' }, { status: 400 });
    if (body?.action !== 'sold' && body?.action !== 'removed') return NextResponse.json({ error: 'action không hợp lệ' }, { status: 400 });
    await closeUnit(id, body.action, a.user, body?.note);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
