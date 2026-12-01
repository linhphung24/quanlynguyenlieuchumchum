import { NextRequest, NextResponse } from 'next/server';
import { lookupTaxCode } from '@/lib/einvoice/customerRequest';
import { shopRateOk } from '@/lib/shop/rateLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?mst= — tra tên + địa chỉ doanh nghiệp (API công khai, dùng ở trang khách xuất hóa đơn) */
export async function GET(req: NextRequest) {
  if (!shopRateOk(req, 'einv-mst', 30, 10 * 60_000)) return NextResponse.json({ error: 'Tra cứu quá nhiều lần, vui lòng nhập tay' }, { status: 429 });
  try {
    const data = await lookupTaxCode(req.nextUrl.searchParams.get('mst') || '');
    if (!data) return NextResponse.json({ error: 'Không tìm thấy mã số thuế này' }, { status: 404 });
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
