import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { canReviewSales } from '@/lib/constants';
import {
  fetchMisaStatus,
  getEInvoice,
  getViewLink,
  issueInvoice,
  loadChatSource,
  loadPosSource,
  replaceInvoice,
  runPublish,
} from '@/lib/einvoice/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_EInvoices';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  const invoice = await getEInvoice(Number(params.id));
  if (!invoice) return NextResponse.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 });
  return NextResponse.json({ invoice });
}

/**
 * POST { action }
 *  view    — link xem/tải PDF trên meInvoice (quyền xem)
 *  status  — trạng thái trên MISA / cơ quan thuế (quyền xem)
 *  retry   — phát hành lại hóa đơn lỗi, giữ nguyên RefID (quyền thêm)
 *  replace — lập hóa đơn thay thế { buyer, note } (quyền thêm)
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  let body: any = {};
  try {
    body = await req.json();
  } catch {}
  const action = String(body.action || '');
  const a = await requirePermission(req, FEATURE, action === 'view' || action === 'status' ? 'view' : 'create');
  if (a instanceof NextResponse) return a;
  try {
    if (action === 'view') return NextResponse.json({ url: await getViewLink(id) });
    if (action === 'status') return NextResponse.json({ status: await fetchMisaStatus(id) });
    // Hóa đơn của đơn POS: phát hành lại / thay thế chỉ nhóm duyệt (Quản lý / Kế toán / Thủ kho)
    if (action === 'retry' || action === 'replace') {
      const inv = await getEInvoice(id);
      if (inv?.SourceType === 'pos' && !canReviewSales(a.role)) {
        return NextResponse.json({ error: 'Hóa đơn bán tại quầy chỉ Quản lý, Kế toán hoặc Thủ kho được phát hành lại / thay thế' }, { status: 403 });
      }
    }
    if (action === 'retry') {
      const cur = await getEInvoice(id);
      if (!cur) return NextResponse.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 });
      if (cur.Status !== 'error') return NextResponse.json({ error: 'Chỉ phát hành lại được hóa đơn đang lỗi' }, { status: 400 });
      // Có sửa người mua → đi qua issueInvoice (kiểm tra + cập nhật), không thì chỉ phát hành lại
      const invoice = body.buyer && cur.SourceType !== 'manual' && cur.SourceId && !cur.ReplacesId
        ? await issueInvoice(
            { ...(cur.SourceType === 'pos' ? await loadPosSource(cur.SourceId) : await loadChatSource(cur.SourceId)), buyer: body.buyer },
            a.user
          )
        : await runPublish(id);
      return NextResponse.json({ success: invoice?.Status === 'published', invoice });
    }
    if (action === 'replace') {
      const invoice = await replaceInvoice(id, body.buyer || {}, String(body.note || ''), a.user);
      return NextResponse.json({ success: invoice?.Status === 'published', invoice });
    }
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
