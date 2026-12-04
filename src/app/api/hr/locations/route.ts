import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { deleteLocation, listLocations, rotateLocationSecret, saveLocation } from '@/lib/hr/config';

export const dynamic = 'force-dynamic';

/**
 * Địa điểm chấm công. GET (xem `Menu_HR`), POST lưu | { action: 'rotate_qr', id } (sửa), DELETE ?id= (sửa).
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ locations: await listLocations({ includeInactive: true }) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    if (body?.action === 'rotate_qr') {
      await rotateLocationSecret(Number(body.id), a.user);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ location: await saveLocation(body, a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ result: await deleteLocation(Number(req.nextUrl.searchParams.get('id')), a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}
