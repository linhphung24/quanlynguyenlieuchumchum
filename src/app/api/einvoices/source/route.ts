import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { buildInvoiceData } from '@/lib/einvoice/build';
import { getCurrentForSource, getEInvoiceSettings, loadChatSource, loadPosSource } from '@/lib/einvoice/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?type=pos|chat&id= — dữ liệu xem trước để lập hóa đơn từ đơn + hóa đơn hiện có của đơn (nếu có) */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_EInvoices', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const type = q.get('type');
    const id = Number(q.get('id'));
    if ((type !== 'pos' && type !== 'chat') || !id) return NextResponse.json({ error: 'Tham số không hợp lệ' }, { status: 400 });
    const [settings, current] = await Promise.all([getEInvoiceSettings(), getCurrentForSource(type, id)]);
    let source = null;
    let preview = null;
    let sourceError: string | null = null;
    try {
      source = type === 'pos' ? await loadPosSource(id) : await loadChatSource(id);
      preview = buildInvoiceData(source.lines, source.total, settings.vatRate);
    } catch (e: any) {
      sourceError = e.message;
    }
    return NextResponse.json({ source, preview, sourceError, current, enabled: settings.enabled, vatRate: settings.vatRate });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
