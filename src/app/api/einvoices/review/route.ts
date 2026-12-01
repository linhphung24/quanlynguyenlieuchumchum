import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { canReviewSales } from '@/lib/constants';
import { approveOrders, listReviewOrders, setSkip } from '@/lib/einvoice/review';
import { getEInvoiceSettings } from '@/lib/einvoice/store';
import { getMeInvoiceConfig } from '@/lib/einvoice/meinvoice';
import { sendDraftForPosOrder } from '@/lib/einvoice/draft';
import { publicOrigin } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function guard(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return { error: NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 }) };
  if (!canReviewSales(a.role)) {
    return { error: NextResponse.json({ error: 'Chỉ Quản lý, Kế toán hoặc Thủ kho được duyệt đơn bán / hóa đơn' }, { status: 403 }) };
  }
  return { a };
}

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD — đơn POS đã thanh toán + trạng thái duyệt hóa đơn. */
export async function GET(req: NextRequest) {
  const g = guard(req);
  if (g.error) return g.error;
  try {
    const q = req.nextUrl.searchParams;
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const from = DATE_RE.test(q.get('from') || '') ? q.get('from')! : today;
    const to = DATE_RE.test(q.get('to') || '') ? q.get('to')! : today;
    const [orders, settings] = await Promise.all([listReviewOrders({ from, to }), getEInvoiceSettings()]);
    return NextResponse.json({ orders, einvoiceReady: settings.enabled && !!getMeInvoiceConfig() && !!settings.invSeries });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * POST { action: 'approve', orderIds: number[] } — duyệt + phát hành (tối đa 100 đơn / lần, tuần tự)
 * POST { action: 'skip', orderId, reason }       — đánh dấu không xuất hóa đơn
 * POST { action: 'unskip', orderId }
 * POST { action: 'send_draft', orderId }          — lập lại hóa đơn nháp (dữ liệu đơn mới nhất) và gửi Zalo khách
 */
export async function POST(req: NextRequest) {
  const g = guard(req);
  if (g.error) return g.error;
  const user = g.a!.user;
  try {
    const b = await req.json();
    if (b.action === 'approve') {
      const ids = Array.isArray(b.orderIds) ? b.orderIds : [];
      if (!ids.length) return NextResponse.json({ error: 'Chọn đơn cần duyệt' }, { status: 400 });
      const results = await approveOrders(ids, user);
      return NextResponse.json({ success: true, results });
    }
    if (b.action === 'skip' || b.action === 'unskip') {
      await setSkip(Number(b.orderId) || 0, b.action === 'skip' ? String(b.reason || '') : null, user);
      return NextResponse.json({ success: true });
    }
    if (b.action === 'send_draft') {
      const r = await sendDraftForPosOrder(Number(b.orderId) || 0, user, publicOrigin(req));
      if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
      return NextResponse.json({ success: true, message: r.message });
    }
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
