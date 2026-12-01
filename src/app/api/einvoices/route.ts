import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { canReviewSales } from '@/lib/constants';
import { issueInvoice, listEInvoices, loadChatSource, loadPosSource, InvoiceSourceData } from '@/lib/einvoice/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_EInvoices';

/** GET ?from&to&status&sourceType&search — danh sách hóa đơn điện tử */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const invoices = await listEInvoices({
      from: q.get('from') || undefined,
      to: q.get('to') || undefined,
      status: q.get('status') || undefined,
      sourceType: q.get('sourceType') || undefined,
      search: q.get('search') || undefined,
    });
    return NextResponse.json({ invoices });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * POST — lập + phát hành hóa đơn
 *  { source: 'pos' | 'chat', sourceId, buyer }            — từ đơn có sẵn (dòng hàng/tổng tiền lấy từ đơn, không nhận từ client)
 *  { source: 'manual', code?, lines: [{name,unit,qty,price,discount?}], total?, buyer } — lập tay (đơn sỉ...)
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'create');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    let src: InvoiceSourceData;
    // Hóa đơn đơn POS chỉ phát hành qua DUYỆT TAY (Quản lý / Kế toán / Thủ kho) — chặn đường tắt
    if (body.source === 'pos' && !canReviewSales(a.role)) {
      return NextResponse.json({ error: 'Hóa đơn bán tại quầy chỉ Quản lý, Kế toán hoặc Thủ kho duyệt phát hành' }, { status: 403 });
    }
    if (body.source === 'pos' || body.source === 'chat') {
      const id = Number(body.sourceId);
      if (!id) return NextResponse.json({ error: 'Thiếu mã đơn' }, { status: 400 });
      src = body.source === 'pos' ? await loadPosSource(id) : await loadChatSource(id);
      src.buyer = body.buyer || src.buyer;
    } else if (body.source === 'manual') {
      const lines = (Array.isArray(body.lines) ? body.lines : []).map((l: any) => ({
        name: String(l.name || ''),
        unit: String(l.unit || ''),
        qty: Number(l.qty) || 0,
        price: Number(l.price) || 0,
        discount: Number(l.discount) || 0,
      }));
      const sum = lines.reduce((s: number, l: any) => s + Math.max(0, Math.round(l.qty * l.price) - Math.round(l.discount)), 0);
      src = {
        sourceType: 'manual',
        sourceId: null,
        sourceCode: String(body.code || '').trim().slice(0, 50) || null,
        lines,
        total: body.total != null && body.total !== '' ? Number(body.total) : sum,
        buyer: body.buyer || {},
      };
    } else {
      return NextResponse.json({ error: 'Nguồn hóa đơn không hợp lệ' }, { status: 400 });
    }
    const invoice = await issueInvoice(src, a.user);
    return NextResponse.json({ success: invoice?.Status === 'published', invoice });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
