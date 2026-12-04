import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { deleteShift, listShifts, saveShift } from '@/lib/hr/config';

export const dynamic = 'force-dynamic';

/** Ca làm việc. GET (xem `Menu_HR`, kèm ca ngừng dùng), POST lưu (sửa), DELETE ?id= (sửa; đã có lượt chấm → ngừng dùng). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ shifts: await listShifts({ includeInactive: true }) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ shift: await saveShift(await req.json(), a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ result: await deleteShift(Number(req.nextUrl.searchParams.get('id')), a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}
