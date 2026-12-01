import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { lookupTaxCode } from '@/lib/einvoice/customerRequest';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET ?mst= — tra tên + địa chỉ doanh nghiệp cho nhân viên (form hóa đơn công ty ở POS, đơn chat, lập tay).
 * Cần đăng nhập; không dùng API công khai /api/hoa-don/lookup vì cả quầy chung 1 IP sẽ chạm giới hạn tần suất.
 */
export async function GET(req: NextRequest) {
  if (!authedUser(req).userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const data = await lookupTaxCode(req.nextUrl.searchParams.get('mst') || '');
    if (!data) return NextResponse.json({ error: 'Không tìm thấy mã số thuế này' }, { status: 404 });
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
