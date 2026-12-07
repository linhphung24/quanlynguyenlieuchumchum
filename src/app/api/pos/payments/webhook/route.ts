import { NextRequest, NextResponse } from 'next/server';
import { executeQuery } from '@/lib/db';
import { confirmPosOrderTransfer, findUnpaidPosOrder } from '@/lib/pos/transferConfirm';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    console.log('[POS Payment Webhook Received]:', JSON.stringify(body));

    // Handle SePay payload format or Casso or PayOS
    // SePay format: { id, gateway, transferType: 'in', transferAmount, content, referenceCode }
    // Casso format: { data: [{ amount, description, tid, ... }] }
    // PayOS format: { data: { orderCode, amount, description, reference, ... } }

    let amount = 0;
    let content = '';
    let referenceCode = '';

    if (body.transferType === 'in' || body.transferAmount !== undefined) {
      // SePay
      amount = Number(body.transferAmount || 0);
      content = String(body.content || '');
      referenceCode = String(body.referenceCode || body.id || '');
    } else if (body.data && Array.isArray(body.data) && body.data.length > 0) {
      // Casso
      const item = body.data[0];
      amount = Number(item.amount || 0);
      content = String(item.description || '');
      referenceCode = String(item.tid || '');
    } else if (body.data && body.data.orderCode) {
      // PayOS
      amount = Number(body.data.amount || 0);
      content = String(body.data.description || '');
      referenceCode = String(body.data.reference || '');
    } else {
      amount = Number(body.amount || 0);
      content = String(body.content || body.description || '');
      referenceCode = String(body.referenceCode || body.id || '');
    }

    if (amount <= 0 || !content) {
      return NextResponse.json({ success: false, message: 'Dữ liệu webhook không hợp lệ' }, { status: 400 });
    }

    // Mã đơn trong nội dung CK: "CCB ORD-20261006-0001" — ngân hàng có thể bỏ dấu "-" → so trên chuỗi chỉ còn chữ + số
    const compact = content.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const m = compact.match(/ORD(\d{8})(\d{4})/);
    let targetOrder = m ? await findUnpaidPosOrder(`ORD-${m[1]}-${m[2]}`) : null;

    // Dự phòng: "CCB 12" = Id đơn
    if (!targetOrder) {
      const idMatch = content.toUpperCase().match(/CCB\s*(\d+)/);
      if (idMatch) {
        const rows = await executeQuery<any>(
          `SELECT TOP 1 * FROM PosOrders WHERE Id = ${parseInt(idMatch[1], 10)} AND PaymentStatus = 'unpaid' AND OrderStatus <> 'cancelled'`
        );
        targetOrder = rows[0] || null;
      }
    }

    if (!targetOrder) {
      console.warn(`[POS Webhook] Không tìm thấy đơn hàng tương ứng với nội dung: "${content}"`);
      return NextResponse.json({ success: false, message: 'Không tìm thấy đơn hàng chờ thanh toán' });
    }

    const r = await confirmPosOrderTransfer(targetOrder, amount, referenceCode, 'Chuyển khoản tự động');
    if (r.status === 'underpaid') {
      console.warn(`[POS Webhook] Số tiền chuyển ${amount} nhỏ hơn số tiền đơn ${r.due}`);
      return NextResponse.json({ success: false, message: 'Số tiền chuyển không đủ' }, { status: 400 });
    }
    if (r.status === 'already_paid') {
      return NextResponse.json({ success: true, message: 'Đơn hàng đã được thanh toán trước đó', orderCode: r.orderCode });
    }
    return NextResponse.json({
      success: true,
      message: 'Xác nhận thanh toán tự động thành công',
      orderCode: targetOrder.OrderCode,
    });
  } catch (error: any) {
    console.error('Error handling payment webhook:', error);
    return NextResponse.json({ error: error.message || 'Lỗi xử lý webhook' }, { status: 500 });
  }
}
