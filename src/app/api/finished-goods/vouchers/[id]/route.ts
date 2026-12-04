import { NextRequest, NextResponse } from 'next/server';
import { getRights } from '@/lib/serverAuth';
import { getVoucher } from '@/lib/production/fgVouchers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const [fg, tasks] = await Promise.all([getRights(req, 'Menu_FinishedGoods'), getRights(req, 'Menu_ProductionTasks')]);
  if (!fg.view && !tasks.view) return NextResponse.json({ error: 'Tài khoản không có quyền xem' }, { status: 403 });
  const v = await getVoucher(Number(params.id));
  if (!v) return NextResponse.json({ error: 'Không tìm thấy phiếu' }, { status: 404 });
  return NextResponse.json({ voucher: v });
}
