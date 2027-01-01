import { NextRequest, NextResponse } from 'next/server';
import { AI_LIKE } from '@/lib/searchText';
import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim() || '';
    const rank = searchParams.get('rank')?.trim() || '';
    const birthdayMonth = searchParams.get('birthdayMonth');
    const onlyActive = searchParams.get('onlyActive') === 'true';
    const limit = parseInt(searchParams.get('limit') || '100', 10);

    const conditions: string[] = ['1=1'];
    const params: Record<string, { type: any; value: any }> = {};

    if (search) {
      conditions.push(`(c.Phone ${AI_LIKE} @Search OR c.Name ${AI_LIKE} @Search OR c.CustomerCode ${AI_LIKE} @Search)`);
      params.Search = { type: sql.NVarChar(100), value: `%${search}%` };
    }

    if (rank && rank !== 'all') {
      conditions.push('c.Rank = @Rank');
      params.Rank = { type: sql.NVarChar(20), value: rank };
    }

    if (birthdayMonth) {
      const monthNum = parseInt(birthdayMonth, 10);
      if (!isNaN(monthNum) && monthNum >= 1 && monthNum <= 12) {
        conditions.push('MONTH(c.Birthday) = @BirthdayMonth');
        params.BirthdayMonth = { type: sql.Int, value: monthNum };
      }
    }

    if (onlyActive) {
      conditions.push('c.IsActive = 1');
    }

    const whereClause = conditions.join(' AND ');

    const items = await executeQuery<any>(
      `SELECT TOP (@Limit)
         c.*,
         (SELECT COUNT(*) FROM PosOrders o WHERE o.CustomerId = c.Id) AS OrderCount
       FROM Customers c
       WHERE ${whereClause}
       ORDER BY c.Points DESC, c.TotalSpent DESC, c.Id DESC`,
      {
        ...params,
        Limit: { type: sql.Int, value: limit },
      }
    );

    // Get statistics
    const currentMonth = new Date().getMonth() + 1;
    const statsRows = await executeQuery<any>(`
      SELECT 
        COUNT(*) AS TotalCustomers,
        SUM(CASE WHEN [Rank] IN ('vip', 'diamond') THEN 1 ELSE 0 END) AS VipCount,
        SUM(Points) AS TotalPoints,
        SUM(CASE WHEN Birthday IS NOT NULL AND MONTH(Birthday) = ${currentMonth} THEN 1 ELSE 0 END) AS BirthdayThisMonth
      FROM Customers
      WHERE IsActive = 1
    `);

    const stats = statsRows[0] || {
      TotalCustomers: 0,
      VipCount: 0,
      TotalPoints: 0,
      BirthdayThisMonth: 0,
    };

    return NextResponse.json({
      success: true,
      items,
      stats: {
        totalCustomers: Number(stats.TotalCustomers) || 0,
        vipCount: Number(stats.VipCount) || 0,
        totalPoints: Number(stats.TotalPoints) || 0,
        birthdayThisMonth: Number(stats.BirthdayThisMonth) || 0,
      },
    });
  } catch (error: any) {
    console.error('Error fetching customers:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy danh sách khách hàng' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    let {
      customerCode = '',
      name = '',
      phone = '',
      email = '',
      address = '',
      birthday = null,
      rank = 'regular',
      points = 0,
      notes = '',
      createdBy = 'Thu ngân',
    } = body;

    name = String(name).trim();
    phone = String(phone).trim();
    if (!name) {
      return NextResponse.json({ error: 'Vui lòng nhập họ tên khách hàng' }, { status: 400 });
    }
    if (!phone) {
      return NextResponse.json({ error: 'Vui lòng nhập số điện thoại' }, { status: 400 });
    }

    // Check duplicate phone
    const existing = await executeQuery<any>(
      `SELECT TOP 1 Id, CustomerCode, Name FROM Customers WHERE Phone = @Phone`,
      { Phone: { type: sql.NVarChar(20), value: phone } }
    );
    if (existing.length > 0) {
      return NextResponse.json(
        {
          error: `Số điện thoại "${phone}" đã thuộc về khách hàng ${existing[0].Name} (${existing[0].CustomerCode})`,
          existingCustomer: existing[0],
        },
        { status: 409 }
      );
    }

    // Auto generate CustomerCode if not provided
    if (!customerCode) {
      const maxId = await executeScalar<number>(`SELECT ISNULL(MAX(Id), 0) FROM Customers`);
      const nextNum = (maxId || 0) + 1;
      customerCode = `KH${String(nextNum).padStart(4, '0')}`;
    }

    const initialPoints = Math.max(0, parseInt(points, 10) || 0);

    const insertResult = await executeQuery<any>(
      `INSERT INTO Customers (
        CustomerCode, Name, Phone, Email, Address, Birthday, [Rank],
        Points, TotalSpent, Notes, IsActive, CreatedBy, CreatedAt
      )
      OUTPUT INSERTED.*
      VALUES (
        @CustomerCode, @Name, @Phone, @Email, @Address, @Birthday, @Rank,
        @Points, 0, @Notes, 1, @CreatedBy, GETDATE()
      )`,
      {
        CustomerCode: { type: sql.NVarChar(50), value: customerCode },
        Name: { type: sql.NVarChar(100), value: name },
        Phone: { type: sql.NVarChar(20), value: phone },
        Email: { type: sql.NVarChar(100), value: email || null },
        Address: { type: sql.NVarChar(255), value: address || null },
        Birthday: { type: sql.Date, value: birthday || null },
        Rank: { type: sql.NVarChar(20), value: rank || 'regular' },
        Points: { type: sql.Int, value: initialPoints },
        Notes: { type: sql.NVarChar(sql.MAX), value: notes || null },
        CreatedBy: { type: sql.NVarChar(100), value: createdBy },
      }
    );

    const newCustomer = insertResult[0];

    // Log initial points if > 0
    if (initialPoints > 0) {
      await executeNonQuery(
        `INSERT INTO CustomerPointsLog (CustomerId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt)
         VALUES (@CustomerId, @PointDelta, @CurrentPoints, @Reason, @CreatedBy, GETDATE())`,
        {
          CustomerId: { type: sql.Int, value: newCustomer.Id },
          PointDelta: { type: sql.Int, value: initialPoints },
          CurrentPoints: { type: sql.Int, value: initialPoints },
          Reason: { type: sql.NVarChar(255), value: 'Điểm khởi tạo thành viên' },
          CreatedBy: { type: sql.NVarChar(100), value: createdBy },
        }
      );
    }

    return NextResponse.json({
      success: true,
      customer: newCustomer,
      message: 'Thêm khách hàng thành công',
    });
  } catch (error: any) {
    console.error('Error creating customer:', error);
    return NextResponse.json({ error: error.message || 'Lỗi thêm mới khách hàng' }, { status: 500 });
  }
}
