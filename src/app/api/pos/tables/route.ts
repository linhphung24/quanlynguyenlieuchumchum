import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery } from '@/lib/db';
import {
  getAllFloors,
  getAllTables,
  saveTable,
  deleteTable,
  toggleTableActive,
  batchCreateTables,
} from '@/services/posTableService';
import { getCurrentUser, getSafeHeaderRole } from '@/lib/serverUtils';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { ensureShiftSchema } from '@/lib/pos/shifts';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const isManage = searchParams.get('manage') === '1' || searchParams.get('all') === '1';

    // Mỗi cửa hàng có sơ đồ tầng / bàn riêng
    await ensureShiftSchema();
    const storeId = await resolveStoreId(req, { sales: true });
    if (isManage) {
      const floors = await getAllFloors(true, storeId);
      const tables = await getAllTables(undefined, true, storeId);
      return NextResponse.json({ floors, tables, storeId });
    }

    // Default POS screen query: active only
    const floors = await executeQuery<any>(
      `SELECT * FROM PosFloors WHERE IsActive = 1 AND StoreId = ${Number(storeId)} ORDER BY SortOrder ASC`
    );

    const tables = await executeQuery<any>(`
      SELECT 
        t.*,
        o.OrderCode,
        o.Subtotal,
        o.DiscountAmount,
        o.FinalAmount,
        o.PaymentStatus,
        o.CreatedAt as OrderCreatedAt,
        o.CustomerId,
        o.CustomerCode,
        o.CustomerName,
        o.CustomerPhone,
        o.PointsEarned,
        o.PointsUsed,
        o.PointsDiscount,
        o.Note,
        o.OrderType
      FROM PosTables t
      LEFT JOIN PosOrders o ON t.CurrentOrderId = o.Id
      WHERE t.IsActive = 1 AND t.FloorId IN (SELECT Id FROM PosFloors WHERE StoreId = ${Number(storeId)})
      ORDER BY t.FloorId ASC, t.SortOrder ASC
    `);

    // Fetch details for currently open orders
    const activeOrderIds = tables
      .filter((t) => t.CurrentOrderId)
      .map((t) => t.CurrentOrderId);

    let orderDetailsMap: Record<number, any[]> = {};
    if (activeOrderIds.length > 0) {
      const details = await executeQuery<any>(`
        SELECT * FROM PosOrderDetails 
        WHERE OrderId IN (${activeOrderIds.join(',')})
        ORDER BY Id ASC
      `);
      for (const d of details) {
        if (!orderDetailsMap[d.OrderId]) orderDetailsMap[d.OrderId] = [];
        orderDetailsMap[d.OrderId].push(d);
      }
    }

    const tablesWithOrder = tables.map((t) => {
      let order = null;
      if (t.CurrentOrderId) {
        order = {
          Id: t.CurrentOrderId,
          OrderCode: t.OrderCode,
          Subtotal: t.Subtotal,
          DiscountAmount: t.DiscountAmount,
          FinalAmount: t.FinalAmount,
          PaymentStatus: t.PaymentStatus,
          CreatedAt: t.OrderCreatedAt,
          CustomerId: t.CustomerId,
          CustomerCode: t.CustomerCode,
          CustomerName: t.CustomerName,
          CustomerPhone: t.CustomerPhone,
          PointsEarned: t.PointsEarned,
          PointsUsed: t.PointsUsed,
          PointsDiscount: t.PointsDiscount,
          Note: t.Note,
          OrderType: t.OrderType,
          Details: orderDetailsMap[t.CurrentOrderId] || [],
        };
      }
      return {
        ...t,
        CurrentOrder: order,
      };
    });

    return NextResponse.json({ floors, tables: tablesWithOrder });
  } catch (error: any) {
    const se = storeErrorResponse(error);
    if (se) return se;
    console.error('Error fetching POS tables:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy danh sách bàn' }, { status: 500 });
  }
}

// Action: Move table, merge table, or create new table
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');
    const { action, sourceTableId, targetTableId } = body;

    // 1. Move table
    if (action === 'move') {
      const sourceTable = await executeQuery<any>(
        `SELECT * FROM PosTables WHERE Id = ${sourceTableId}`
      );
      const targetTable = await executeQuery<any>(
        `SELECT * FROM PosTables WHERE Id = ${targetTableId}`
      );

      if (!sourceTable[0] || !sourceTable[0].CurrentOrderId) {
        return NextResponse.json({ error: 'Bàn nguồn không có đơn hàng' }, { status: 400 });
      }
      if (targetTable[0].Status !== 'available' && targetTable[0].CurrentOrderId) {
        return NextResponse.json({ error: 'Bàn đích đang có khách, vui lòng chọn gộp bàn' }, { status: 400 });
      }

      const orderId = sourceTable[0].CurrentOrderId;

      await executeNonQuery(
        `UPDATE PosOrders SET TableId = ${targetTableId}, TableName = N'${targetTable[0].Name}' WHERE Id = ${orderId}`
      );
      await executeNonQuery(
        `UPDATE PosTables SET Status = 'occupied', CurrentOrderId = ${orderId} WHERE Id = ${targetTableId}`
      );
      await executeNonQuery(
        `UPDATE PosTables SET Status = 'available', CurrentOrderId = NULL WHERE Id = ${sourceTableId}`
      );

      return NextResponse.json({ success: true, message: 'Chuyển bàn thành công' });
    }

    // 2. Merge table
    if (action === 'merge') {
      const sourceTable = await executeQuery<any>(
        `SELECT * FROM PosTables WHERE Id = ${sourceTableId}`
      );
      const targetTable = await executeQuery<any>(
        `SELECT * FROM PosTables WHERE Id = ${targetTableId}`
      );

      if (!sourceTable[0]?.CurrentOrderId || !targetTable[0]?.CurrentOrderId) {
        return NextResponse.json({ error: 'Cả 2 bàn đều phải có đơn hàng để gộp' }, { status: 400 });
      }

      const sOrderId = sourceTable[0].CurrentOrderId;
      const tOrderId = targetTable[0].CurrentOrderId;

      await executeNonQuery(
        `UPDATE PosOrderDetails SET OrderId = ${tOrderId} WHERE OrderId = ${sOrderId}`
      );

      const sumResult = await executeQuery<any>(
        `SELECT SUM(Subtotal) as Total FROM PosOrderDetails WHERE OrderId = ${tOrderId}`
      );
      const newTotal = sumResult[0]?.Total || 0;

      await executeNonQuery(
        `UPDATE PosOrders SET Subtotal = ${newTotal}, FinalAmount = ${newTotal} - DiscountAmount + VatAmount WHERE Id = ${tOrderId}`
      );

      await executeNonQuery(
        `UPDATE PosOrders SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled' WHERE Id = ${sOrderId}`
      );

      await executeNonQuery(
        `UPDATE PosTables SET Status = 'available', CurrentOrderId = NULL WHERE Id = ${sourceTableId}`
      );

      return NextResponse.json({ success: true, message: 'Gộp bàn thành công' });
    }

    // 2.5 Clear / Free table
    if (action === 'clear' || action === 'free') {
      const tableId = Number(body.tableId || body.sourceTableId);
      if (!tableId) {
        return NextResponse.json({ error: 'Mã bàn không hợp lệ' }, { status: 400 });
      }

      const tableRows = await executeQuery<any>(
        `SELECT CurrentOrderId FROM PosTables WHERE Id = ${tableId}`
      );
      const currOrderId = tableRows[0]?.CurrentOrderId;
      if (currOrderId) {
        await executeNonQuery(
          `UPDATE PosOrders SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE() WHERE Id = ${currOrderId}`
        );
        await executeNonQuery(
          `DELETE FROM PosOrderDetails WHERE OrderId = ${currOrderId}`
        );
      }

      await executeNonQuery(
        `UPDATE PosOrders SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE() WHERE TableId = ${tableId} AND OrderStatus = 'serving'`
      );

      await executeNonQuery(
        `UPDATE PosTables SET Status = 'available', CurrentOrderId = NULL WHERE Id = ${tableId}`
      );

      return NextResponse.json({ success: true, message: 'Đã trả bàn về trạng thái trống' });
    }

    // 3. Batch create tables
    if (action === 'batch_create') {
      const userRole = getSafeHeaderRole(req, '');
      if (userRole === 'staff' || userRole === 'banhang') {
        return NextResponse.json(
          { error: 'Nhân viên bán hàng không có quyền tạo bàn hàng loạt' },
          { status: 403 }
        );
      }

      const result = await batchCreateTables(body.params, currentUser);
      return NextResponse.json({ success: true, ...result });
    }

    // 4. Create single table
    if (action === 'create' || body.table) {
      const userRole = getSafeHeaderRole(req, '');
      if (userRole === 'staff' || userRole === 'banhang') {
        return NextResponse.json(
          { error: 'Nhân viên bán hàng không có quyền thêm bàn mới' },
          { status: 403 }
        );
      }

      const tableData = body.table || body;
      const newId = await saveTable(tableData, currentUser);
      return NextResponse.json({ success: true, id: newId });
    }

    return NextResponse.json({ error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error: any) {
    console.error('Error handling table POST action:', error);
    return NextResponse.json({ error: error.message || 'Lỗi xử lý bàn' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const userRole = getSafeHeaderRole(req, '');
    if (userRole === 'staff' || userRole === 'banhang') {
      return NextResponse.json(
        { error: 'Nhân viên bán hàng không có quyền chỉnh sửa bàn' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');

    // Quick toggle active
    if (body.toggleActive !== undefined && body.id) {
      await toggleTableActive(Number(body.id), Boolean(body.isActive), currentUser);
      return NextResponse.json({ success: true });
    }

    const tableData = body.table || body;
    if (!tableData || !tableData.Id) {
      return NextResponse.json({ error: 'Dữ liệu bàn không hợp lệ' }, { status: 400 });
    }

    const id = await saveTable(tableData, currentUser);
    return NextResponse.json({ success: true, id });
  } catch (error: any) {
    console.error('Error updating table:', error);
    return NextResponse.json({ error: error.message || 'Lỗi cập nhật bàn' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userRole = getSafeHeaderRole(req, '');
    if (userRole === 'staff' || userRole === 'banhang') {
      return NextResponse.json(
        { error: 'Nhân viên bán hàng không có quyền xóa bàn' },
        { status: 403 }
      );
    }

    const { searchParams } = req.nextUrl;
    let id = parseInt(searchParams.get('id') || '', 10);

    if (!id) {
      try {
        const body = await req.json();
        id = Number(body.id);
      } catch {}
    }

    if (!id) {
      return NextResponse.json({ error: 'Thiếu ID bàn cần xóa' }, { status: 400 });
    }

    const currentUser = getCurrentUser(req, null, 'system');
    const result = await deleteTable(id, currentUser);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error deleting table:', error);
    return NextResponse.json({ error: error.message || 'Lỗi xóa bàn' }, { status: 500 });
  }
}
