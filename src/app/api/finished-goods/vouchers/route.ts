import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { backfillVouchers, listVouchers } from '@/lib/production/fgVouchers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Xem: quyền xem Kho thành phẩm HOẶC Công việc bếp (quầy bán hàng xem hàng bếp đã giao). */
async function canView(req: NextRequest) {
  const [fg, tasks] = await Promise.all([getRights(req, 'Menu_FinishedGoods'), getRights(req, 'Menu_ProductionTasks')]);
  return fg.view || tasks.view;
}

/** GET ?from&to&kind&status&search — phiếu xuất kho thành phẩm (lịch sử nhập hàng bán). */
export async function GET(req: NextRequest) {
  if (!(await canView(req))) return NextResponse.json({ error: 'Tài khoản không có quyền xem' }, { status: 403 });
  try {
    const q = req.nextUrl.searchParams;
    const vouchers = await listVouchers({
      from: q.get('from') || undefined,
      to: q.get('to') || undefined,
      kind: q.get('kind') || undefined,
      status: q.get('status') || undefined,
      search: q.get('search') || undefined,
    });
    const rights = await getRights(req, 'Menu_FinishedGoods');
    return NextResponse.json({ vouchers, canBackfill: rights.edit });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** POST { action: 'backfill', from, to } — lập phiếu còn thiếu cho việc đã hoàn thành trong kỳ. */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_FinishedGoods', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    if (b.action !== 'backfill' || !ymd.test(b.from || '') || !ymd.test(b.to || '')) {
      return NextResponse.json({ error: 'Yêu cầu không hợp lệ' }, { status: 400 });
    }
    return NextResponse.json({ success: true, ...(await backfillVouchers(b.from, b.to, a.user)) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
