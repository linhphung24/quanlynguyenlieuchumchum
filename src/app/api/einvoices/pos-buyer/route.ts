import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { savePosBuyer } from '@/lib/einvoice/store';
import { clearCompanyRequest, requestCompanyInvoice } from '@/lib/einvoice/review';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * PUT { orderId, buyer | null } — thu ngân ghi thông tin hóa đơn công ty lên đơn POS TRƯỚC khi thanh toán.
 * Cùng mức quyền với các API POS khác (đã đăng nhập). Đơn có MST → thanh toán KHÔNG tự phát hành hóa đơn bán lẻ,
 * đơn vào hàng chờ "Duyệt đơn bán & HĐĐT" để kế toán duyệt xuất hóa đơn công ty.
 */
export async function PUT(req: NextRequest) {
  const me = authedUser(req);
  if (!me.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const body = await req.json();
    const orderId = Number(body.orderId);
    if (!orderId) return NextResponse.json({ error: 'Thiếu mã đơn' }, { status: 400 });
    if (body.buyer?.taxCode) {
      await requestCompanyInvoice(orderId, body.buyer, me.user); // lưu + đánh dấu "yêu cầu bởi thu ngân"
    } else {
      await savePosBuyer(orderId, null);
      await clearCompanyRequest(orderId);
    }
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
