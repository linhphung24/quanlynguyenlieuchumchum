import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const customerId = parseInt(params.id, 10);
    if (!customerId) {
      return NextResponse.json({ error: 'Mã khách hàng không hợp lệ' }, { status: 400 });
    }

    const customerRows = await executeQuery<any>(
      `SELECT * FROM Customers WHERE Id = @Id`,
      { Id: { type: sql.Int, value: customerId } }
    );

    if (customerRows.length === 0) {
      return NextResponse.json({ error: 'Không tìm thấy khách hàng' }, { status: 404 });
    }

    const customer = customerRows[0];

    // Get order history
    const orders = await executeQuery<any>(
      `SELECT TOP 20 Id, OrderCode, TableName, OrderType, Subtotal, DiscountAmount, FinalAmount,
              PaymentMethod, PaymentStatus, OrderStatus, PaidAt, CreatedAt, PointsEarned, PointsUsed, Note
       FROM PosOrders
       WHERE CustomerId = @CustomerId
       ORDER BY Id DESC`,
      { CustomerId: { type: sql.Int, value: customerId } }
    );

    // Get point transaction history
    const pointLogs = await executeQuery<any>(
      `SELECT TOP 50 Id, CustomerId, OrderId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt
       FROM CustomerPointsLog
       WHERE CustomerId = @CustomerId
       ORDER BY Id DESC`,
      { CustomerId: { type: sql.Int, value: customerId } }
    );

    return NextResponse.json({
      success: true,
      customer,
      orders,
      pointLogs,
    });
  } catch (error: any) {
    console.error('Error fetching customer detail:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy chi tiết khách hàng' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const customerId = parseInt(params.id, 10);
    if (!customerId) {
      return NextResponse.json({ error: 'Mã khách hàng không hợp lệ' }, { status: 400 });
    }

    const body = await req.json();
    let {
      name = '',
      phone = '',
      email = '',
      address = '',
      birthday = null,
      rank = 'regular',
      notes = '',
      isActive = true,
      updatedBy = 'Admin',
    } = body;

    name = String(name).trim();
    phone = String(phone).trim();
    if (!name) {
      return NextResponse.json({ error: 'Họ tên không được để trống' }, { status: 400 });
    }
    if (!phone) {
      return NextResponse.json({ error: 'Số điện thoại không được để trống' }, { status: 400 });
    }

    // Check duplicate phone with others
    const dupCheck = await executeQuery<any>(
      `SELECT TOP 1 Id FROM Customers WHERE Phone = @Phone AND Id <> @Id`,
      {
        Phone: { type: sql.NVarChar(20), value: phone },
        Id: { type: sql.Int, value: customerId },
      }
    );
    if (dupCheck.length > 0) {
      return NextResponse.json(
        { error: `Số điện thoại "${phone}" đã được sử dụng bởi khách hàng khác!` },
        { status: 409 }
      );
    }

    await executeNonQuery(
      `UPDATE Customers SET
        Name = @Name,
        Phone = @Phone,
        Email = @Email,
        Address = @Address,
        Birthday = @Birthday,
        [Rank] = @Rank,
        Notes = @Notes,
        IsActive = @IsActive,
        UpdatedBy = @UpdatedBy,
        UpdatedAt = GETDATE()
      WHERE Id = @Id`,
      {
        Id: { type: sql.Int, value: customerId },
        Name: { type: sql.NVarChar(100), value: name },
        Phone: { type: sql.NVarChar(20), value: phone },
        Email: { type: sql.NVarChar(100), value: email || null },
        Address: { type: sql.NVarChar(255), value: address || null },
        Birthday: { type: sql.Date, value: birthday || null },
        Rank: { type: sql.NVarChar(20), value: rank || 'regular' },
        Notes: { type: sql.NVarChar(sql.MAX), value: notes || null },
        IsActive: { type: sql.Bit, value: isActive ? 1 : 0 },
        UpdatedBy: { type: sql.NVarChar(100), value: updatedBy },
      }
    );

    const updatedRows = await executeQuery<any>(
      `SELECT * FROM Customers WHERE Id = @Id`,
      { Id: { type: sql.Int, value: customerId } }
    );

    return NextResponse.json({
      success: true,
      customer: updatedRows[0],
      message: 'Cập nhật thông tin khách hàng thành công',
    });
  } catch (error: any) {
    console.error('Error updating customer:', error);
    return NextResponse.json({ error: error.message || 'Lỗi cập nhật khách hàng' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const customerId = parseInt(params.id, 10);
    if (!customerId) {
      return NextResponse.json({ error: 'Mã khách hàng không hợp lệ' }, { status: 400 });
    }

    // Check if customer has orders
    const orderCountRows = await executeQuery<any>(
      `SELECT COUNT(*) AS Total FROM PosOrders WHERE CustomerId = @CustomerId`,
      { CustomerId: { type: sql.Int, value: customerId } }
    );
    const orderCount = orderCountRows[0]?.Total || 0;

    if (orderCount > 0) {
      // Soft delete to protect financial order integrity
      await executeNonQuery(
        `UPDATE Customers SET IsActive = 0, UpdatedAt = GETDATE() WHERE Id = @Id`,
        { Id: { type: sql.Int, value: customerId } }
      );
      return NextResponse.json({
        success: true,
        softDeleted: true,
        message: 'Khách hàng đã có đơn hàng lịch sử nên được chuyển sang trạng thái Ngưng hoạt động (lưu trữ lịch sử an toàn)',
      });
    }

    // Otherwise permanent delete
    await executeNonQuery(`DELETE FROM Customers WHERE Id = @Id`, {
      Id: { type: sql.Int, value: customerId },
    });

    return NextResponse.json({
      success: true,
      message: 'Đã xóa khách hàng thành công',
    });
  } catch (error: any) {
    console.error('Error deleting customer:', error);
    return NextResponse.json({ error: error.message || 'Lỗi xóa khách hàng' }, { status: 500 });
  }
}
