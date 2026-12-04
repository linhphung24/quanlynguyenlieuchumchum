import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { voidPunch } from '@/lib/hr/punch';

export const dynamic = 'force-dynamic';

/** { action: 'void', reason } — huỷ lượt chấm sai (quyền Sửa `Menu_HR`). */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action !== 'void') return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    return NextResponse.json({ punch: await voidPunch(Number(params.id), body.reason, a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi' }, { status: e?.status || 500 });
  }
}
