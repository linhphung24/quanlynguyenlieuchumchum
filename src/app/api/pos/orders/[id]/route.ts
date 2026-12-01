import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const orderId = parseInt(params.id, 10);
    if (!orderId) {
      return NextResponse.json({ error: 'Mã đơn không hợp lệ' }, { status: 400 });
    }

    const orderRows = await executeQuery<any>(
      `SELECT * FROM PosOrders WHERE Id = @OrderId`,
      { OrderId: { type: sql.Int, value: orderId } }
    );
    if (orderRows.length === 0) {
      return NextResponse.json({ error: 'Không tìm thấy đơn hàng' }, { status: 404 });
    }

    const details = await executeQuery<any>(
      `SELECT * FROM PosOrderDetails WHERE OrderId = @OrderId ORDER BY Id ASC`,
      { OrderId: { type: sql.Int, value: orderId } }
    );

    return NextResponse.json({
      ...orderRows[0],
      Details: details,
    });
  } catch (error: any) {
    console.error('Error getting POS order details:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy chi tiết đơn hàng' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const orderId = parseInt(params.id, 10) || 0;
    const { searchParams } = req.nextUrl;
    const tableIdParam = searchParams.get('tableId');
    const tableId = tableIdParam ? parseInt(tableIdParam, 10) : 0;

    if (!orderId && !tableId) {
      return NextResponse.json({ error: 'Mã đơn hoặc mã bàn không hợp lệ' }, { status: 400 });
    }

    let targetTableId: number | null = tableId > 0 ? tableId : null;

    if (orderId > 0) {
      const orderRows = await executeQuery<any>(
        `SELECT * FROM PosOrders WHERE Id = @OrderId`,
        { OrderId: { type: sql.Int, value: orderId } }
      );
      if (orderRows.length > 0) {
        // Đơn đã thanh toán: tiền đã vào két / tài khoản → không được huỷ (huỷ làm lệch doanh thu + két của ca)
        if (orderRows[0].PaymentStatus === 'paid') {
          return NextResponse.json(
            { error: 'Đơn đã thanh toán, không thể huỷ. Liên hệ quản lý nếu cần hoàn tiền.' },
            { status: 400 }
          );
        }
        if (!targetTableId && orderRows[0].TableId) {
          targetTableId = Number(orderRows[0].TableId);
        }
      }

      // Cancel order
      await executeNonQuery(
        `UPDATE PosOrders
         SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE()
         WHERE Id = @OrderId AND PaymentStatus <> 'paid'`,
        { OrderId: { type: sql.Int, value: orderId } }
      );
    }

    // Free the table
    if (targetTableId) {
      await executeNonQuery(
        `UPDATE PosTables 
         SET Status = 'available', CurrentOrderId = NULL 
         WHERE Id = @TableId`,
        { TableId: { type: sql.Int, value: targetTableId } }
      );

      // Cancel any remaining serving orders linked to this table
      await executeNonQuery(
        `UPDATE PosOrders 
         SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE()
         WHERE TableId = @TableId AND OrderStatus = 'serving' AND PaymentStatus <> 'paid'`,
        { TableId: { type: sql.Int, value: targetTableId } }
      );
    } else if (orderId > 0) {
      // Free any table holding this CurrentOrderId
      await executeNonQuery(
        `UPDATE PosTables 
         SET Status = 'available', CurrentOrderId = NULL 
         WHERE CurrentOrderId = @OrderId`,
        { OrderId: { type: sql.Int, value: orderId } }
      );
    }

    return NextResponse.json({ success: true, message: 'Đã hủy đơn hàng và trả bàn về trạng thái trống' });
  } catch (error: any) {
    console.error('Error cancelling POS order:', error);
    return NextResponse.json({ error: error.message || 'Lỗi hủy đơn hàng' }, { status: 500 });
  }
}

