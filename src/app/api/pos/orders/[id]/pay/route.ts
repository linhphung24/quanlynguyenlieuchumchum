import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { getSafeHeaderUser } from '@/lib/serverUtils';
import { getOpenShiftId } from '@/lib/pos/shifts';
import { deductFgForPosOrder } from '@/lib/pos/fgSale';
import { autoIssueForPosOrder } from '@/lib/einvoice/store';
import { checkPosOrderSellable, getOrderShortages, getOrderUnitConflicts, shortageMessage, unitConflictMessage } from '@/lib/pos/sellCheck';

/** GET — kiểm tra trước khi mở popup thanh toán: có ca mở + đủ hàng kho thành phẩm. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const orderId = parseInt(params.id, 10);
    if (!orderId) return NextResponse.json({ error: 'Mã đơn không hợp lệ' }, { status: 400 });
    return NextResponse.json(await checkPosOrderSellable(orderId));
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const orderId = parseInt(params.id, 10);
    if (!orderId) {
      return NextResponse.json({ error: 'Mã đơn không hợp lệ' }, { status: 400 });
    }

    const body = await req.json();
    const {
      paymentMethod = 'cash', // 'cash' | 'qr_transfer' | 'card'
      cashReceived = 0,
      cashChange = 0,
      transactionRef = '',
    } = body;

    const orderRows = await executeQuery<any>(`SELECT * FROM PosOrders WHERE Id = @OrderId`, {
      OrderId: { type: sql.Int, value: orderId },
    });
    if (orderRows.length === 0) {
      return NextResponse.json({ error: 'Không tìm thấy đơn hàng' }, { status: 404 });
    }
    const order = orderRows[0];

    if (order.PaymentStatus === 'paid') {
      return NextResponse.json({ success: true, message: 'Đơn hàng đã được thanh toán trước đó' });
    }

    if (order.OrderStatus === 'cancelled' || order.PaymentStatus === 'cancelled') {
      return NextResponse.json({ error: 'Đơn hàng đã bị huỷ, không thể thanh toán' }, { status: 400 });
    }

    const finalAmount = order.FinalAmount;

    // Đơn thuộc ca ĐANG MỞ lúc thanh toán (tiền vào két ca nào thì tính cho ca đó).
    // Chưa mở ca → KHÔNG cho thanh toán tại quầy (webhook QR ngân hàng vẫn ghi nhận vì khách đã chuyển tiền).
    // Mỗi cửa hàng có ca riêng → ca đang mở của cửa hàng của đơn
    const openShiftId = await getOpenShiftId(Number(order.StoreId) || 1);
    if (!openShiftId) {
      return NextResponse.json(
        { error: 'Chưa mở ca bán hàng — mở ca ở trang Ca bán hàng trước khi thanh toán', code: 'no_shift' },
        { status: 400 }
      );
    }

    // Món đang theo dõi tồn kho thành phẩm chỉ bán tối đa số còn bán được (dùng chung với web)
    const shortages = await getOrderShortages(orderId);
    if (shortages.length) {
      return NextResponse.json({ error: shortageMessage(shortages), code: 'out_of_stock', shortages }, { status: 409 });
    }
    // Chiếc bánh đã quét tem mà vừa có khách đặt trên web / đã bán → chặn (khách quầy muốn lấy thì huỷ đơn web trước)
    const unitConflicts = await getOrderUnitConflicts(orderId);
    if (unitConflicts.length) {
      return NextResponse.json({ error: unitConflictMessage(unitConflicts), code: 'unit_reserved', unitConflicts }, { status: 409 });
    }

    // 1. Update Order status — "giành" bằng điều kiện PaymentStatus để webhook QR + nút thanh toán
    //    chạy cùng lúc không ghi 2 lần (tích điểm 2 lần...)
    const affected = await executeNonQuery(
      `UPDATE PosOrders SET
        PaymentMethod = @PaymentMethod,
        CashReceived = @CashReceived,
        CashChange = @CashChange,
        PaymentStatus = 'paid',
        OrderStatus = 'completed',
        TransactionRef = @TransactionRef,
        ShiftId = @ShiftId,
        PaidAt = GETDATE(),
        UpdatedAt = GETDATE()
      WHERE Id = @OrderId AND PaymentStatus = 'unpaid' AND OrderStatus <> 'cancelled'`,
      {
        PaymentMethod: { type: sql.NVarChar(20), value: paymentMethod },
        CashReceived: { type: sql.Decimal(18, 2), value: cashReceived },
        CashChange: { type: sql.Decimal(18, 2), value: cashChange },
        TransactionRef: { type: sql.NVarChar(100), value: transactionRef || null },
        ShiftId: { type: sql.Int, value: openShiftId },
        OrderId: { type: sql.Int, value: orderId },
      }
    );
    if (!affected) {
      return NextResponse.json({ success: true, message: 'Đơn hàng đã được thanh toán trước đó' });
    }

    // 2. Free Table
    if (order.TableId) {
      await executeNonQuery(
        `UPDATE PosTables 
         SET Status = 'available', CurrentOrderId = NULL 
         WHERE Id = @TableId AND CurrentOrderId = @OrderId`,
        {
          TableId: { type: sql.Int, value: order.TableId },
          OrderId: { type: sql.Int, value: orderId },
        }
      );
    }

    // 2.5 Accumulate Customer Loyalty Points & Total Spent
    let targetCustomerId = order.CustomerId;
    if (!targetCustomerId && order.CustomerPhone) {
      const matchCust = await executeQuery<any>(
        `SELECT TOP 1 Id FROM Customers WHERE Phone = @Phone`,
        { Phone: { type: sql.NVarChar(20), value: String(order.CustomerPhone).trim() } }
      );
      if (matchCust.length > 0) {
        targetCustomerId = matchCust[0].Id;
      }
    }

    if (targetCustomerId) {
      try {
        const custRows = await executeQuery<any>(
          `SELECT * FROM Customers WHERE Id = @CustId`,
          { CustId: { type: sql.Int, value: targetCustomerId } }
        );

        if (custRows.length > 0) {
          const cust = custRows[0];
          // 1 point per 10.000 VND spent
          const pointsEarned = Math.max(0, Math.floor(Number(finalAmount) / 10000));
          const pointsUsed = Number(order.PointsUsed) || 0;
          const newTotalSpent = Number(cust.TotalSpent || 0) + Number(finalAmount);
          const newPoints = Math.max(0, Number(cust.Points || 0) + pointsEarned - pointsUsed);

          // Auto-promote VIP / Diamond tier based on cumulative spending
          let newRank = cust.Rank || 'regular';
          if (newTotalSpent >= 5000000) {
            newRank = 'diamond';
          } else if (newTotalSpent >= 2000000) {
            newRank = 'vip';
          } else if (newTotalSpent >= 500000 && newRank === 'regular') {
            newRank = 'member';
          }

          await executeNonQuery(
            `UPDATE Customers SET
              Points = @Points,
              TotalSpent = @TotalSpent,
              [Rank] = @Rank,
              UpdatedAt = GETDATE()
            WHERE Id = @CustId`,
            {
              Points: { type: sql.Int, value: newPoints },
              TotalSpent: { type: sql.Decimal(18, 2), value: newTotalSpent },
              Rank: { type: sql.NVarChar(20), value: newRank },
              CustId: { type: sql.Int, value: targetCustomerId },
            }
          );

          // Log Points Earned
          if (pointsEarned > 0) {
            await executeNonQuery(
              `INSERT INTO CustomerPointsLog (CustomerId, OrderId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt)
               VALUES (@CustomerId, @OrderId, @PointDelta, @CurrentPoints, @Reason, @CreatedBy, GETDATE())`,
              {
                CustomerId: { type: sql.Int, value: targetCustomerId },
                OrderId: { type: sql.Int, value: orderId },
                PointDelta: { type: sql.Int, value: pointsEarned },
                CurrentPoints: { type: sql.Int, value: newPoints },
                Reason: { type: sql.NVarChar(255), value: `Tích điểm đơn hàng #${order.OrderCode}` },
                CreatedBy: { type: sql.NVarChar(100), value: order.CreatedBy || 'Thu ngân POS' },
              }
            );
          }

          // Log Points Used
          if (pointsUsed > 0) {
            await executeNonQuery(
              `INSERT INTO CustomerPointsLog (CustomerId, OrderId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt)
               VALUES (@CustomerId, @OrderId, @PointDelta, @CurrentPoints, @Reason, @CreatedBy, GETDATE())`,
              {
                CustomerId: { type: sql.Int, value: targetCustomerId },
                OrderId: { type: sql.Int, value: orderId },
                PointDelta: { type: sql.Int, value: -pointsUsed },
                CurrentPoints: { type: sql.Int, value: newPoints },
                Reason: { type: sql.NVarChar(255), value: `Dùng điểm giảm giá đơn #${order.OrderCode}` },
                CreatedBy: { type: sql.NVarChar(100), value: order.CreatedBy || 'Thu ngân POS' },
              }
            );
          }

          // Update PointsEarned and CustomerId on Order
          await executeNonQuery(
            `UPDATE PosOrders SET
              PointsEarned = @PointsEarned,
              CustomerId = @CustomerId
            WHERE Id = @OrderId`,
            {
              PointsEarned: { type: sql.Int, value: pointsEarned },
              CustomerId: { type: sql.Int, value: targetCustomerId },
              OrderId: { type: sql.Int, value: orderId },
            }
          );
        }
      } catch (custErr) {
        console.error('Error accumulating customer points:', custErr);
      }
    }

    // POS tách khỏi kho nguyên liệu: thanh toán KHÔNG tạo phiếu xuất kho, KHÔNG trừ lô FIFO / tồn NVL.
    // Xuất NVL cho sản xuất lập bằng phiếu xuất kho ở phân hệ Kho.

    // Doanh thu ca tính lại từ PosOrders (lib/pos/shifts.ts) — không cộng dồn bộ đếm PosShifts nữa.

    // Trừ kho THÀNH PHẨM (bánh bán tại quầy). Lỗi không ảnh hưởng thanh toán.
    await deductFgForPosOrder(orderId, getSafeHeaderUser(req, order.CreatedBy || 'Thu ngân POS'));

    // Hóa đơn máy tính tiền bán lẻ: phát hành nền NGAY, không chờ — lỗi MISA không ảnh hưởng thanh toán.
    // Đơn có MST công ty → không phát hành, chờ duyệt ở "Duyệt đơn bán & HĐĐT" (lib/einvoice/review.ts).
    void autoIssueForPosOrder(orderId, getSafeHeaderUser(req, order.CreatedBy || 'Thu ngân POS'));

    return NextResponse.json({
      success: true,
      message: 'Thanh toán thành công',
      orderId,
      finalAmount,
      paymentMethod,
    });
  } catch (error: any) {
    console.error('Error processing POS order payment:', error);
    return NextResponse.json({ error: error.message || 'Lỗi thanh toán đơn hàng' }, { status: 500 });
  }
}
