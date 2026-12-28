import { NextRequest, NextResponse } from 'next/server';
import {
  getSupplierDebtSummary,
  getSupplierDebtDetail,
  getUnlinkedDebtDocs,
  linkDebtDocToSupplier,
} from '@/lib/services/debtService';
import { requirePermission } from '@/lib/serverAuth';
import { getCurrentUser } from '@/lib/serverUtils';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const supplierId = searchParams.get('supplierId');
    const keyword = searchParams.get('keyword') || '';

    // Phiếu nhập / phiếu chi-thu TK 331 chưa gắn được NCC nào → không vào công nợ
    if (searchParams.get('unlinked') === '1') {
      return NextResponse.json({ docs: await getUnlinkedDebtDocs() });
    }

    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const defaultFrom = new Date(y, m, 1).toISOString().split('T')[0];
    const defaultTo = new Date(y, m + 1, 0).toISOString().split('T')[0];

    const fromDate = searchParams.get('fromDate') || defaultFrom;
    const toDate = searchParams.get('toDate') || defaultTo;

    if (supplierId) {
      const detail = await getSupplierDebtDetail(Number(supplierId), fromDate, toDate);
      if (!detail) {
        return NextResponse.json({ error: 'Không tìm thấy thông tin nhà cung cấp' }, { status: 404 });
      }
      return NextResponse.json({ detail });
    }

    const result = await getSupplierDebtSummary(fromDate, toDate, keyword);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Error fetching debts:', err);
    return NextResponse.json({ error: err.message || 'Lỗi lấy dữ liệu công nợ' }, { status: 500 });
  }
}

/** POST { action: 'link', kind: 'invoice'|'voucher', id, supplierId } — gắn chứng từ vào NCC trong danh mục. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action !== 'link') {
      return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
    const kind = body.kind === 'voucher' ? 'voucher' : body.kind === 'invoice' ? 'invoice' : null;
    const id = Number(body.id);
    const supplierId = Number(body.supplierId);
    if (!kind || !id || !supplierId) {
      return NextResponse.json({ error: 'Thiếu chứng từ hoặc nhà cung cấp' }, { status: 400 });
    }
    const auth = await requirePermission(req, kind === 'invoice' ? 'Menu_Invoices_Import' : 'Menu_Vouchers_Chi', 'edit');
    if (auth instanceof NextResponse) return auth;
    const result = await linkDebtDocToSupplier(kind, id, supplierId, getCurrentUser(req, body, 'system'));
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Không gắn được nhà cung cấp' }, { status: 400 });
  }
}
