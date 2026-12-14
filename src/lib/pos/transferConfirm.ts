/**
 * Xác nhận đơn POS đã thanh toán bằng chuyển khoản — dùng chung cho webhook dịch vụ đối soát
 * (SePay / Casso / PayOS: /api/pos/payments/webhook) và SMS ngân hàng chuyển tiếp từ iPhone (/api/payments/bank-sms).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { getOpenShiftId } from '@/lib/pos/shifts';
import { deductFgForPosOrder } from '@/lib/pos/fgSale';
import { autoIssueForPosOrder } from '@/lib/einvoice/store';

export type PosTransferResult =
  | { status: 'paid'; orderId: number; orderCode: string }
  | { status: 'already_paid'; orderId: number; orderCode: string }
  | { status: 'underpaid'; orderId: number; orderCode: string; due: number }
  | { status: 'not_found' };

/** Đơn POS chưa thanh toán theo mã ORD-yyyymmdd-nnnn */
export async function findUnpaidPosOrder(orderCode: string) {
  const rows = await executeQuery<any>(
    `SELECT TOP 1 * FROM PosOrders WHERE OrderCode = @C AND PaymentStatus = 'unpaid' AND OrderStatus <> 'cancelled'`,
    { C: { type: sql.NVarChar(50), value: orderCode } }
  );
  return rows[0] || null;
}

/** Ghi nhận tiền về cho 1 đơn POS (đã tìm được). "Giành" bằng WHERE PaymentStatus='unpaid' → không ghi 2 lần. */
export async function confirmPosOrderTransfer(order: any, amount: number, reference: string, by: string): Promise<PosTransferResult> {
  const orderId = Number(order.Id);
  const orderCode = String(order.OrderCode || '');
  const due = Number(order.FinalAmount) || 0;
  if (amount < due) return { status: 'underpaid', orderId, orderCode, due };

  // Đơn thuộc ca đang mở lúc tiền về (NULL nếu không có ca mở)
  const openShiftId = await getOpenShiftId(Number(order.StoreId) || 1);
  const affected = await executeNonQuery(
    `UPDATE PosOrders SET
       PaymentMethod = 'qr_transfer', CashReceived = @Amt, CashChange = 0,
       PaymentStatus = 'paid', OrderStatus = 'completed', TransactionRef = @Ref,
       ShiftId = @Shift, PaidAt = GETDATE(), UpdatedAt = GETDATE()
     WHERE Id = @Id AND PaymentStatus = 'unpaid' AND OrderStatus <> 'cancelled'`,
    {
      Id: { type: sql.Int, value: orderId },
      Amt: { type: sql.Decimal(18, 2), value: amount },
      Ref: { type: sql.NVarChar(200), value: reference.slice(0, 200) },
      Shift: { type: sql.Int, value: openShiftId },
    }
  );
  if (!affected) return { status: 'already_paid', orderId, orderCode };

  if (order.TableId) {
    await executeNonQuery(
      `UPDATE PosTables SET Status = 'available', CurrentOrderId = NULL WHERE Id = @T AND CurrentOrderId = @Id`,
      { T: { type: sql.Int, value: Number(order.TableId) }, Id: { type: sql.Int, value: orderId } }
    );
  }
  // POS tách khỏi kho nguyên liệu; chỉ trừ kho thành phẩm (lỗi không làm hỏng xác nhận)
  await deductFgForPosOrder(orderId, order.CreatedBy || by);
  // Hóa đơn máy tính tiền bán lẻ: phát hành nền
  void autoIssueForPosOrder(orderId, order.CreatedBy || by);
  console.log(`[pos-transfer] Đơn ${orderCode} đã thanh toán tự động (${by})`);
  return { status: 'paid', orderId, orderCode };
}
