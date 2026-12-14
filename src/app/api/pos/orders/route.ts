import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery, executeScalar, sql } from '@/lib/db';
import { calcLine } from '@/lib/pos/orderLines';
import { ensurePosOrderSchema } from '@/lib/pos/orderSchema';
import { ensureShiftSchema } from '@/lib/pos/shifts';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';

export async function POST(req: NextRequest) {
  try {
    await ensurePosOrderSchema();
    await ensureShiftSchema();
    const body = await req.json();
    const {
      tableId,
      orderType = 'dine_in',
      customerId = null,
      customerCode = null,
      customerName = '',
      customerPhone = '',
      note = '',
      pointsEarned = 0,
      pointsUsed = 0,
      pointsDiscount = 0,
      items = [],
      discountAmount = 0,
      vatAmount = 0,
      createdBy = 'Thu ngân',
    } = body;

    // 0. Cửa hàng của đơn: bàn thuộc tầng của cửa hàng nào thì đơn thuộc cửa hàng đó; mang về = cửa hàng đang chọn
    let storeId: number | null = null;
    if (tableId) {
      const st = await executeScalar<number>(
        `SELECT f.StoreId FROM PosTables t JOIN PosFloors f ON f.Id = t.FloorId WHERE t.Id = @T`,
        { T: { type: sql.Int, value: Number(tableId) } }
      ).catch(() => null);
      storeId = st ? Number(st) : null;
    }
    if (!storeId) storeId = await resolveStoreId(req, { sales: true });

    // 1. Ca đang mở của cửa hàng (giá trị tạm — ca thật gán lúc thanh toán)
    const openShift = await executeQuery<any>(
      `SELECT TOP 1 Id FROM PosShifts WHERE Status = 'open' AND StoreId = @St ORDER BY Id DESC`,
      { St: { type: sql.Int, value: storeId } }
    );
    const shiftId = openShift[0]?.Id || null;

    // If table order has 0 items: free the table and cancel current order
    if (tableId && (!items || items.length === 0)) {
      const parsedTableId = Number(tableId);
      const tableRows = await executeQuery<any>(
        `SELECT CurrentOrderId FROM PosTables WHERE Id = @TableId`,
        { TableId: { type: sql.Int, value: parsedTableId } }
      );
      const currOrderId = tableRows[0]?.CurrentOrderId;
      if (currOrderId) {
        await executeNonQuery(
          `UPDATE PosOrders 
           SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE()
           WHERE Id = @OrderId AND PaymentStatus <> 'paid'`,
          { OrderId: { type: sql.Int, value: Number(currOrderId) } }
        );
        await executeNonQuery(
          `DELETE FROM PosOrderDetails WHERE OrderId = @OrderId
             AND EXISTS (SELECT 1 FROM PosOrders WHERE Id = @OrderId AND PaymentStatus <> 'paid')`,
          { OrderId: { type: sql.Int, value: Number(currOrderId) } }
        );
      }

      await executeNonQuery(
        `UPDATE PosOrders 
         SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE() 
         WHERE TableId = @TableId AND OrderStatus = 'serving' AND PaymentStatus <> 'paid'`,
        { TableId: { type: sql.Int, value: parsedTableId } }
      );

      await executeNonQuery(
        `UPDATE PosTables 
         SET Status = 'available', CurrentOrderId = NULL 
         WHERE Id = @TableId`,
        { TableId: { type: sql.Int, value: parsedTableId } }
      );

      return NextResponse.json({
        success: true,
        cleared: true,
        order: null,
        message: 'Đã xóa toàn bộ món và trả bàn về trạng thái trống',
      });
    }

    if (!items || items.length === 0) {
      return NextResponse.json({ error: 'Vui lòng chọn ít nhất 1 món!' }, { status: 400 });
    }

    let orderId: number | null = null;
    let tableName: string | null = null;

    if (tableId) {
      const tableRows = await executeQuery<any>(
        `SELECT * FROM PosTables WHERE Id = @TableId`,
        { TableId: { type: sql.Int, value: Number(tableId) } }
      );
      if (tableRows.length > 0) {
        tableName = tableRows[0].Name;
        if (tableRows[0].CurrentOrderId) {
          // Chỉ ghi tiếp vào đơn CHƯA thanh toán — đơn đã thanh toán chỉ sửa qua "Sửa đơn đã thanh toán" (có lịch sử)
          const cur = await executeQuery<any>(`SELECT PaymentStatus, OrderStatus FROM PosOrders WHERE Id = @Id`, {
            Id: { type: sql.Int, value: Number(tableRows[0].CurrentOrderId) },
          });
          if (cur[0] && cur[0].PaymentStatus === 'unpaid' && cur[0].OrderStatus !== 'cancelled') {
            orderId = tableRows[0].CurrentOrderId;
          }
        }
      }
    }

    // Compute subtotal from items - safely handle both camelCase and PascalCase
    let subtotal = 0;
    const normalizedItems = (items || []).map((it: any) => {
      // Chiết khấu % từng món (lib/pos/orderLines.ts) — dòng cũ chỉ có Discount tiền thì giữ nguyên
      const line = calcLine({ ...it, Quantity: Number(it.Quantity ?? it.quantity ?? 1) || 1 });
      const qty = line.qty;
      const price = line.price;
      const discount = line.discount;
      const lineSubtotal = line.subtotal;
      subtotal += lineSubtotal;

      const menuItemId = it.MenuItemId ?? it.menuItemId ?? it.ProductId ?? it.productId ?? null;
      const productId = it.ProductId ?? it.productId ?? null;
      const productCode = String(it.ProductCode ?? it.productCode ?? '').trim();
      const productName = String(it.ProductName ?? it.productName ?? '').trim();
      const unit = String(it.Unit ?? it.unit ?? 'cái').trim();
      const note = it.Note ?? it.note ?? '';

      return {
        menuItemId: menuItemId ? Number(menuItemId) : null,
        productId: productId ? Number(productId) : null,
        productCode,
        productName,
        unit,
        quantity: qty,
        price,
        discount,
        discountPercent: line.percent,
        subtotal: lineSubtotal,
        note: note ? String(note).trim() : null,
      };
    });

    const parsedDiscount = Number(discountAmount) || 0;
    const parsedVat = Number(vatAmount) || 0;
    const finalAmount = Math.max(0, subtotal - parsedDiscount + parsedVat);

    if (!orderId) {
      // Generate OrderCode: ORD-YYYYMMDD-XXXX
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const prefix = `ORD-${yyyy}${mm}${dd}`;

      const countToday = await executeScalar<number>(
        `SELECT COUNT(*) FROM PosOrders WHERE OrderCode LIKE @Prefix`,
        { Prefix: { type: sql.NVarChar(50), value: `${prefix}%` } }
      );
      const seq = String((countToday || 0) + 1).padStart(4, '0');
      const orderCode = `${prefix}-${seq}`;

      // Insert new Order with strict parameterized values
      const insertResult = await executeQuery<any>(
        `INSERT INTO PosOrders (
          OrderCode, ShiftId, TableId, TableName, OrderType,
          CustomerId, CustomerCode, CustomerName, CustomerPhone,
          PointsEarned, PointsUsed, PointsDiscount, Note,
          Subtotal, DiscountAmount, VatAmount, FinalAmount, PaymentStatus, OrderStatus,
          CreatedBy, CreatedAt, StoreId
        )
        OUTPUT INSERTED.Id
        VALUES (
          @OrderCode, @ShiftId, @TableId, @TableName, @OrderType,
          @CustomerId, @CustomerCode, @CustomerName, @CustomerPhone,
          @PointsEarned, @PointsUsed, @PointsDiscount, @Note,
          @Subtotal, @DiscountAmount, @VatAmount, @FinalAmount, 'unpaid', 'serving',
          @CreatedBy, GETDATE(), @StoreId
        )`,
        {
          StoreId: { type: sql.Int, value: storeId },
          OrderCode: { type: sql.NVarChar(50), value: orderCode },
          ShiftId: { type: sql.Int, value: shiftId },
          TableId: { type: sql.Int, value: tableId ? Number(tableId) : null },
          TableName: { type: sql.NVarChar(100), value: tableName },
          OrderType: { type: sql.NVarChar(20), value: orderType },
          CustomerId: { type: sql.Int, value: customerId ? Number(customerId) : null },
          CustomerCode: { type: sql.NVarChar(50), value: customerCode || null },
          CustomerName: { type: sql.NVarChar(100), value: customerName },
          CustomerPhone: { type: sql.NVarChar(20), value: customerPhone },
          PointsEarned: { type: sql.Int, value: Number(pointsEarned) || 0 },
          PointsUsed: { type: sql.Int, value: Number(pointsUsed) || 0 },
          PointsDiscount: { type: sql.Decimal(18, 2), value: Number(pointsDiscount) || 0 },
          Note: { type: sql.NVarChar(sql.MAX), value: note || null },
          Subtotal: { type: sql.Decimal(18, 2), value: subtotal },
          DiscountAmount: { type: sql.Decimal(18, 2), value: parsedDiscount },
          VatAmount: { type: sql.Decimal(18, 2), value: parsedVat },
          FinalAmount: { type: sql.Decimal(18, 2), value: finalAmount },
          CreatedBy: { type: sql.NVarChar(100), value: createdBy },
        }
      );

      orderId = insertResult[0].Id;

      // Link order to table if applicable
      if (tableId) {
        await executeNonQuery(
          `UPDATE PosTables 
           SET Status = 'occupied', CurrentOrderId = @OrderId 
           WHERE Id = @TableId`,
          {
            OrderId: { type: sql.Int, value: orderId },
            TableId: { type: sql.Int, value: Number(tableId) },
          }
        );
      }
    } else {
      // Update existing order subtotal with strict parameterized values
      await executeNonQuery(
        `UPDATE PosOrders SET
          Subtotal = @Subtotal,
          DiscountAmount = @DiscountAmount,
          VatAmount = @VatAmount,
          FinalAmount = @FinalAmount,
          CustomerId = @CustomerId,
          CustomerCode = @CustomerCode,
          CustomerName = @CustomerName,
          CustomerPhone = @CustomerPhone,
          PointsEarned = @PointsEarned,
          PointsUsed = @PointsUsed,
          PointsDiscount = @PointsDiscount,
          Note = @Note,
          UpdatedAt = GETDATE()
        WHERE Id = @OrderId`,
        {
          Subtotal: { type: sql.Decimal(18, 2), value: subtotal },
          DiscountAmount: { type: sql.Decimal(18, 2), value: parsedDiscount },
          VatAmount: { type: sql.Decimal(18, 2), value: parsedVat },
          FinalAmount: { type: sql.Decimal(18, 2), value: finalAmount },
          CustomerId: { type: sql.Int, value: customerId ? Number(customerId) : null },
          CustomerCode: { type: sql.NVarChar(50), value: customerCode || null },
          CustomerName: { type: sql.NVarChar(100), value: customerName },
          CustomerPhone: { type: sql.NVarChar(20), value: customerPhone },
          PointsEarned: { type: sql.Int, value: Number(pointsEarned) || 0 },
          PointsUsed: { type: sql.Int, value: Number(pointsUsed) || 0 },
          PointsDiscount: { type: sql.Decimal(18, 2), value: Number(pointsDiscount) || 0 },
          Note: { type: sql.NVarChar(sql.MAX), value: note || null },
          OrderId: { type: sql.Int, value: orderId },
        }
      );

      // Delete old details and re-insert fresh
      await executeNonQuery(
        `DELETE FROM PosOrderDetails WHERE OrderId = @OrderId`,
        { OrderId: { type: sql.Int, value: orderId } }
      );

      // Ensure table status is occupied
      if (tableId) {
        await executeNonQuery(
          `UPDATE PosTables 
           SET Status = 'occupied', CurrentOrderId = @OrderId 
           WHERE Id = @TableId`,
          {
            OrderId: { type: sql.Int, value: orderId },
            TableId: { type: sql.Int, value: Number(tableId) },
          }
        );
      }
    }

    // Insert order details with parameterization
    const insertDetailSql = `
      INSERT INTO PosOrderDetails (
        OrderId, MenuItemId, ProductId, ProductCode, ProductName, Unit,
        Quantity, Price, Discount, DiscountPercent, Subtotal, Note, Status
      )
      VALUES (
        @OrderId, @MenuItemId, @ProductId, @ProductCode, @ProductName, @Unit,
        @Quantity, @Price, @Discount, @DiscountPercent, @Subtotal, @Note, 'served'
      )
    `;

    for (const it of normalizedItems) {
      await executeNonQuery(insertDetailSql, {
        OrderId: { type: sql.Int, value: orderId },
        MenuItemId: { type: sql.Int, value: it.menuItemId },
        ProductId: { type: sql.Int, value: it.productId },
        ProductCode: { type: sql.NVarChar(50), value: it.productCode || null },
        ProductName: { type: sql.NVarChar(255), value: it.productName || 'Món' },
        Unit: { type: sql.NVarChar(20), value: it.unit || 'cái' },
        Quantity: { type: sql.Decimal(18, 2), value: it.quantity },
        Price: { type: sql.Decimal(18, 2), value: it.price },
        Discount: { type: sql.Decimal(18, 2), value: it.discount },
        DiscountPercent: { type: sql.Decimal(5, 2), value: it.discountPercent },
        Subtotal: { type: sql.Decimal(18, 2), value: it.subtotal },
        Note: { type: sql.NVarChar(255), value: it.note },
      });
    }

    // Fetch complete saved order
    const savedOrder = await executeQuery<any>(
      `SELECT * FROM PosOrders WHERE Id = @OrderId`,
      { OrderId: { type: sql.Int, value: orderId } }
    );
    const details = await executeQuery<any>(
      `SELECT * FROM PosOrderDetails WHERE OrderId = @OrderId ORDER BY Id ASC`,
      { OrderId: { type: sql.Int, value: orderId } }
    );

    return NextResponse.json({
      success: true,
      order: {
        ...savedOrder[0],
        Details: details,
      },
    });
  } catch (error: any) {
    const se = storeErrorResponse(error);
    if (se) return se;
    console.error('Error saving POS order:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lưu đơn hàng' }, { status: 500 });
  }
}
