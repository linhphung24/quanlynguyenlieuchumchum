import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const customerId = parseInt(params.id, 10);
    if (!customerId) {
      return NextResponse.json({ error: 'Mã khách hàng không hợp lệ' }, { status: 400 });
    }

    const body = await req.json();
    const { delta = 0, reason = '', createdBy = 'Quản trị viên' } = body;

    const pointDelta = parseInt(delta, 10);
    if (isNaN(pointDelta) || pointDelta === 0) {
      return NextResponse.json({ error: 'Số điểm thay đổi phải khác 0' }, { status: 400 });
    }

    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason) {
      return NextResponse.json({ error: 'Vui lòng nhập lý do điều chỉnh điểm' }, { status: 400 });
    }

    const customerRows = await executeQuery<any>(
      `SELECT * FROM Customers WHERE Id = @Id`,
      { Id: { type: sql.Int, value: customerId } }
    );
    if (customerRows.length === 0) {
      return NextResponse.json({ error: 'Không tìm thấy khách hàng' }, { status: 404 });
    }

    const customer = customerRows[0];
    const newPoints = Math.max(0, (customer.Points || 0) + pointDelta);

    // Update Points
    await executeNonQuery(
      `UPDATE Customers SET Points = @NewPoints, UpdatedAt = GETDATE() WHERE Id = @Id`,
      {
        NewPoints: { type: sql.Int, value: newPoints },
        Id: { type: sql.Int, value: customerId },
      }
    );

    // Insert Log
    await executeNonQuery(
      `INSERT INTO CustomerPointsLog (CustomerId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt)
       VALUES (@CustomerId, @PointDelta, @CurrentPoints, @Reason, @CreatedBy, GETDATE())`,
      {
        CustomerId: { type: sql.Int, value: customerId },
        PointDelta: { type: sql.Int, value: pointDelta },
        CurrentPoints: { type: sql.Int, value: newPoints },
        Reason: { type: sql.NVarChar(255), value: trimmedReason },
        CreatedBy: { type: sql.NVarChar(100), value: createdBy },
      }
    );

    return NextResponse.json({
      success: true,
      newPoints,
      message: `Đã ${pointDelta > 0 ? 'cộng' : 'trừ'} ${Math.abs(pointDelta)} điểm thành công`,
    });
  } catch (error: any) {
    console.error('Error adjusting points:', error);
    return NextResponse.json({ error: error.message || 'Lỗi điều chỉnh điểm' }, { status: 500 });
  }
}
