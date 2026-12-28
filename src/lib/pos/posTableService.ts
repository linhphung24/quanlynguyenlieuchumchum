import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { PosFloor, PosTable } from '@/types';
import { logAudit } from '@/lib/audit';
import { ensureStoreColumns } from '@/lib/stores';

// ==========================================
// FLOORS SERVICE
// ==========================================

/** Tầng / khu vực bàn theo cửa hàng (storeId không gửi = mọi cửa hàng). */
export async function getAllFloors(includeInactive = true, storeId?: number | null): Promise<PosFloor[]> {
  await ensureStoreColumns('PosFloors');
  const conds: string[] = [];
  if (!includeInactive) conds.push('f.IsActive = 1');
  if (storeId) conds.push(`f.StoreId = ${Number(storeId)}`);
  const whereClause = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const query = `
    SELECT 
      f.Id,
      f.Name,
      f.SortOrder,
      f.IsActive,
      f.CreatedAt,
      f.StoreId,
      (SELECT COUNT(*) FROM PosTables t WHERE t.FloorId = f.Id) as TableCount
    FROM PosFloors f
    ${whereClause}
    ORDER BY f.SortOrder ASC, f.Id ASC
  `;

  const rows = await executeQuery<any>(query);
  return rows.map((r) => ({
    Id: Number(r.Id),
    Name: r.Name || '',
    SortOrder: Number(r.SortOrder ?? 1),
    IsActive: Boolean(r.IsActive),
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
    TableCount: Number(r.TableCount ?? 0),
    StoreId: Number(r.StoreId) || 1,
  }));
}

export async function getFloorById(id: number): Promise<PosFloor | null> {
  const query = `
    SELECT 
      f.Id,
      f.Name,
      f.SortOrder,
      f.IsActive,
      f.CreatedAt,
      (SELECT COUNT(*) FROM PosTables t WHERE t.FloorId = f.Id) as TableCount
    FROM PosFloors f
    WHERE f.Id = @Id
  `;
  const rows = await executeQuery<any>(query, {
    Id: { type: sql.Int, value: id },
  });

  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  return {
    Id: Number(r.Id),
    Name: r.Name || '',
    SortOrder: Number(r.SortOrder ?? 1),
    IsActive: Boolean(r.IsActive),
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
    TableCount: Number(r.TableCount ?? 0),
  };
}

export async function saveFloor(
  floor: Partial<PosFloor>,
  currentUser: string = 'system'
): Promise<number> {
  const name = (floor.Name || '').trim();
  if (!name) {
    throw new Error('Tên tầng/khu vực không được để trống');
  }

  const isActive = floor.IsActive !== undefined ? (floor.IsActive ? 1 : 0) : 1;
  await ensureStoreColumns('PosFloors');

  if (!floor.Id || floor.Id === 0) {
    // Generate next SortOrder if not set
    let sortOrder = floor.SortOrder;
    if (sortOrder === undefined || sortOrder === null) {
      const maxRows = await executeQuery<any>(
        'SELECT COALESCE(MAX(SortOrder), 0) + 1 as NextOrder FROM PosFloors'
      );
      sortOrder = maxRows[0]?.NextOrder ?? 1;
    }

    const insertSql = `
      INSERT INTO PosFloors (Name, SortOrder, IsActive, CreatedAt, StoreId)
      OUTPUT INSERTED.Id
      VALUES (@Name, @SortOrder, @IsActive, GETDATE(), @StoreId)
    `;

    const res = await executeQuery<any>(insertSql, {
      StoreId: { type: sql.Int, value: Number(floor.StoreId) || 1 },
      Name: { type: sql.NVarChar(100), value: name },
      SortOrder: { type: sql.Int, value: sortOrder },
      IsActive: { type: sql.Bit, value: isActive },
    });

    const newId = Number(res[0]?.Id);
    await logAudit(
      currentUser,
      currentUser,
      'CREATE',
      'PosFloor',
      String(newId),
      `Thêm tầng/khu vực mới: ${name}`
    );
    return newId;
  } else {
    const floorId = Number(floor.Id);
    const updateSql = `
      UPDATE PosFloors
      SET Name = @Name,
          SortOrder = @SortOrder,
          IsActive = @IsActive
      WHERE Id = @Id
    `;

    await executeNonQuery(updateSql, {
      Id: { type: sql.Int, value: floorId },
      Name: { type: sql.NVarChar(100), value: name },
      SortOrder: { type: sql.Int, value: Number(floor.SortOrder ?? 1) },
      IsActive: { type: sql.Bit, value: isActive },
    });

    await logAudit(
      currentUser,
      currentUser,
      'UPDATE',
      'PosFloor',
      String(floorId),
      `Cập nhật tầng/khu vực: ${name}`
    );
    return floorId;
  }
}

export async function toggleFloorActive(
  id: number,
  isActive: boolean,
  currentUser: string = 'system'
): Promise<void> {
  await executeNonQuery(
    'UPDATE PosFloors SET IsActive = @IsActive WHERE Id = @Id',
    {
      Id: { type: sql.Int, value: id },
      IsActive: { type: sql.Bit, value: isActive ? 1 : 0 },
    }
  );
  await logAudit(
    currentUser,
    currentUser,
    'UPDATE',
    'PosFloor',
    String(id),
    `${isActive ? 'Kích hoạt' : 'Tắt'} hoạt động tầng ID: ${id}`
  );
}

export async function deleteFloor(
  id: number,
  currentUser: string = 'system'
): Promise<{ success: boolean; mode: 'deleted' | 'deactivated'; message: string }> {
  // 1. Check if any tables currently have active orders
  const activeOrders = await executeQuery<any>(
    'SELECT COUNT(*) as cnt FROM PosTables WHERE FloorId = @Id AND CurrentOrderId IS NOT NULL',
    { Id: { type: sql.Int, value: id } }
  );

  if (activeOrders[0]?.cnt > 0) {
    throw new Error(
      'Tầng này có bàn đang phục vụ khách với đơn hàng chưa thanh toán. Vui lòng thanh toán hoặc hủy đơn trước khi xóa.'
    );
  }

  // 2. Check if tables on this floor have past orders
  const historyOrders = await executeQuery<any>(
    `SELECT COUNT(*) as cnt FROM PosOrders WHERE TableId IN (SELECT Id FROM PosTables WHERE FloorId = @Id)`,
    { Id: { type: sql.Int, value: id } }
  );

  const floorObj = await getFloorById(id);
  const floorName = floorObj?.Name || `Tầng #${id}`;

  if (historyOrders[0]?.cnt > 0) {
    // Cannot delete physically due to foreign key references in historical orders.
    // Deactivate floor and its tables
    await executeNonQuery(
      'UPDATE PosFloors SET IsActive = 0 WHERE Id = @Id; UPDATE PosTables SET IsActive = 0 WHERE FloorId = @Id;',
      { Id: { type: sql.Int, value: id } }
    );
    await logAudit(
      currentUser,
      currentUser,
      'DEACTIVATE',
      'PosFloor',
      String(id),
      `Ngừng hoạt động tầng và bàn thuộc: ${floorName} (do có lịch sử đơn hàng)`
    );
    return {
      success: true,
      mode: 'deactivated',
      message: `Tầng "${floorName}" và các bàn trực thuộc đã được chuyển sang trạng thái "Ngừng hoạt động" để bảo toàn lịch sử hóa đơn.`,
    };
  }

  // 3. No order history at all, safe to delete physically
  await executeNonQuery('DELETE FROM PosTables WHERE FloorId = @Id', {
    Id: { type: sql.Int, value: id },
  });
  await executeNonQuery('DELETE FROM PosFloors WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });

  await logAudit(
    currentUser,
    currentUser,
    'DELETE',
    'PosFloor',
    String(id),
    `Xóa hoàn toàn tầng: ${floorName}`
  );

  return {
    success: true,
    mode: 'deleted',
    message: `Đã xóa thành công tầng "${floorName}" và các bàn trực thuộc.`,
  };
}

// ==========================================
// TABLES SERVICE
// ==========================================

export async function getAllTables(
  floorId?: number,
  includeInactive = true,
  storeId?: number | null
): Promise<PosTable[]> {
  await ensureStoreColumns('PosFloors');
  const conditions: string[] = [];
  if (storeId) conditions.push(`f.StoreId = ${Number(storeId)}`);
  if (!includeInactive) conditions.push('t.IsActive = 1');
  if (floorId) conditions.push(`t.FloorId = ${Number(floorId)}`);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const query = `
    SELECT 
      t.Id,
      t.FloorId,
      f.Name as FloorName,
      t.Code,
      t.Name,
      t.Capacity,
      t.Status,
      t.CurrentOrderId,
      t.SortOrder,
      t.IsActive,
      t.CreatedAt,
      o.OrderCode,
      o.FinalAmount
    FROM PosTables t
    JOIN PosFloors f ON t.FloorId = f.Id
    LEFT JOIN PosOrders o ON t.CurrentOrderId = o.Id
    ${whereClause}
    ORDER BY f.SortOrder ASC, t.SortOrder ASC, t.Id ASC
  `;

  const rows = await executeQuery<any>(query);
  return rows.map((r) => ({
    Id: Number(r.Id),
    FloorId: Number(r.FloorId),
    FloorName: r.FloorName || '',
    Code: r.Code || '',
    Name: r.Name || '',
    Capacity: Number(r.Capacity ?? 4),
    Status: r.Status as any,
    CurrentOrderId: r.CurrentOrderId ? Number(r.CurrentOrderId) : null,
    SortOrder: Number(r.SortOrder ?? 1),
    IsActive: Boolean(r.IsActive),
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
    CurrentOrder: r.CurrentOrderId
      ? ({
          Id: Number(r.CurrentOrderId),
          OrderCode: r.OrderCode,
          FinalAmount: Number(r.FinalAmount ?? 0),
        } as any)
      : null,
  }));
}

export async function getTableById(id: number): Promise<PosTable | null> {
  const query = `
    SELECT 
      t.Id,
      t.FloorId,
      f.Name as FloorName,
      t.Code,
      t.Name,
      t.Capacity,
      t.Status,
      t.CurrentOrderId,
      t.SortOrder,
      t.IsActive,
      t.CreatedAt,
      o.OrderCode,
      o.FinalAmount
    FROM PosTables t
    JOIN PosFloors f ON t.FloorId = f.Id
    LEFT JOIN PosOrders o ON t.CurrentOrderId = o.Id
    WHERE t.Id = @Id
  `;

  const rows = await executeQuery<any>(query, {
    Id: { type: sql.Int, value: id },
  });

  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  return {
    Id: Number(r.Id),
    FloorId: Number(r.FloorId),
    FloorName: r.FloorName || '',
    Code: r.Code || '',
    Name: r.Name || '',
    Capacity: Number(r.Capacity ?? 4),
    Status: r.Status as any,
    CurrentOrderId: r.CurrentOrderId ? Number(r.CurrentOrderId) : null,
    SortOrder: Number(r.SortOrder ?? 1),
    IsActive: Boolean(r.IsActive),
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
    CurrentOrder: r.CurrentOrderId
      ? ({
          Id: Number(r.CurrentOrderId),
          OrderCode: r.OrderCode,
          FinalAmount: Number(r.FinalAmount ?? 0),
        } as any)
      : null,
  };
}

export async function saveTable(
  table: Partial<PosTable>,
  currentUser: string = 'system'
): Promise<number> {
  const name = (table.Name || '').trim();
  if (!name) throw new Error('Tên bàn không được để trống');
  if (!table.FloorId) throw new Error('Vui lòng chọn tầng/khu vực cho bàn');

  const floorId = Number(table.FloorId);
  const capacity = Number(table.Capacity ?? 4) || 4;
  const isActive = table.IsActive !== undefined ? (table.IsActive ? 1 : 0) : 1;

  let code = (table.Code || '').trim().toUpperCase();

  // If code is empty, generate an automatic code
  if (!code) {
    const existingCount = await executeQuery<any>(
      'SELECT COUNT(*) as cnt FROM PosTables WHERE FloorId = @FloorId',
      { FloorId: { type: sql.Int, value: floorId } }
    );
    const nextNum = (existingCount[0]?.cnt || 0) + 1;
    code = `B${floorId}.${nextNum < 10 ? '0' + nextNum : nextNum}`;
  }

  const tableId = table.Id ? Number(table.Id) : 0;

  // Check unique code (excluding current table)
  const dupCheck = await executeQuery<any>(
    'SELECT Id, Name FROM PosTables WHERE Code = @Code AND Id <> @Id',
    {
      Code: { type: sql.NVarChar(50), value: code },
      Id: { type: sql.Int, value: tableId },
    }
  );

  if (dupCheck.length > 0) {
    throw new Error(
      `Mã bàn "${code}" đã tồn tại trên bàn "${dupCheck[0].Name}". Vui lòng chọn mã khác.`
    );
  }

  if (tableId === 0) {
    // Calculate next SortOrder on this floor if not set
    let sortOrder = table.SortOrder;
    if (sortOrder === undefined || sortOrder === null) {
      const maxRows = await executeQuery<any>(
        'SELECT COALESCE(MAX(SortOrder), 0) + 1 as NextOrder FROM PosTables WHERE FloorId = @FloorId',
        { FloorId: { type: sql.Int, value: floorId } }
      );
      sortOrder = maxRows[0]?.NextOrder ?? 1;
    }

    const insertSql = `
      INSERT INTO PosTables (FloorId, Code, Name, Capacity, Status, SortOrder, IsActive, CreatedAt)
      OUTPUT INSERTED.Id
      VALUES (@FloorId, @Code, @Name, @Capacity, 'available', @SortOrder, @IsActive, GETDATE())
    `;

    const res = await executeQuery<any>(insertSql, {
      FloorId: { type: sql.Int, value: floorId },
      Code: { type: sql.NVarChar(50), value: code },
      Name: { type: sql.NVarChar(100), value: name },
      Capacity: { type: sql.Int, value: capacity },
      SortOrder: { type: sql.Int, value: sortOrder },
      IsActive: { type: sql.Bit, value: isActive },
    });

    const newId = Number(res[0]?.Id);
    await logAudit(
      currentUser,
      currentUser,
      'CREATE',
      'PosTable',
      String(newId),
      `Thêm bàn mới: ${name} (${code}) tại tầng ID ${floorId}`
    );
    return newId;
  } else {
    const updateSql = `
      UPDATE PosTables
      SET FloorId = @FloorId,
          Code = @Code,
          Name = @Name,
          Capacity = @Capacity,
          SortOrder = @SortOrder,
          IsActive = @IsActive
      WHERE Id = @Id
    `;

    await executeNonQuery(updateSql, {
      Id: { type: sql.Int, value: tableId },
      FloorId: { type: sql.Int, value: floorId },
      Code: { type: sql.NVarChar(50), value: code },
      Name: { type: sql.NVarChar(100), value: name },
      Capacity: { type: sql.Int, value: capacity },
      SortOrder: { type: sql.Int, value: Number(table.SortOrder ?? 1) },
      IsActive: { type: sql.Bit, value: isActive },
    });

    // If table currently has active order, update TableName on order
    await executeNonQuery(
      `UPDATE PosOrders SET TableName = @Name WHERE TableId = @Id AND OrderStatus = 'serving'`,
      {
        Id: { type: sql.Int, value: tableId },
        Name: { type: sql.NVarChar(100), value: name },
      }
    );

    await logAudit(
      currentUser,
      currentUser,
      'UPDATE',
      'PosTable',
      String(tableId),
      `Cập nhật thông tin bàn: ${name} (${code})`
    );
    return tableId;
  }
}

export async function toggleTableActive(
  id: number,
  isActive: boolean,
  currentUser: string = 'system'
): Promise<void> {
  await executeNonQuery(
    'UPDATE PosTables SET IsActive = @IsActive WHERE Id = @Id',
    {
      Id: { type: sql.Int, value: id },
      IsActive: { type: sql.Bit, value: isActive ? 1 : 0 },
    }
  );
  await logAudit(
    currentUser,
    currentUser,
    'UPDATE',
    'PosTable',
    String(id),
    `${isActive ? 'Kích hoạt' : 'Tắt'} hoạt động bàn ID: ${id}`
  );
}

export async function deleteTable(
  id: number,
  currentUser: string = 'system'
): Promise<{ success: boolean; mode: 'deleted' | 'deactivated'; message: string }> {
  // 1. Check if table currently has an active customer / order
  const table = await getTableById(id);
  if (!table) throw new Error('Không tìm thấy bàn để xóa');

  if (table.CurrentOrderId || table.Status === 'occupied' || table.Status === 'billing') {
    throw new Error(
      `Bàn "${table.Name}" đang có khách hoặc đơn hàng đang phục vụ. Không thể xóa bàn này.`
    );
  }

  // 2. Check if table has any past order history
  const historyOrders = await executeQuery<any>(
    'SELECT COUNT(*) as cnt FROM PosOrders WHERE TableId = @Id',
    { Id: { type: sql.Int, value: id } }
  );

  if (historyOrders[0]?.cnt > 0) {
    // Has history -> soft deactivate
    await executeNonQuery(
      'UPDATE PosTables SET IsActive = 0 WHERE Id = @Id',
      { Id: { type: sql.Int, value: id } }
    );
    await logAudit(
      currentUser,
      currentUser,
      'DEACTIVATE',
      'PosTable',
      String(id),
      `Ngừng hoạt động bàn: ${table.Name} (${table.Code}) do có lịch sử đơn hàng`
    );
    return {
      success: true,
      mode: 'deactivated',
      message: `Bàn "${table.Name}" đã có lịch sử đơn hàng, hệ thống đã chuyển sang trạng thái "Ngừng hoạt động" để bảo toàn báo cáo doanh thu.`,
    };
  }

  // 3. No history -> hard delete
  await executeNonQuery('DELETE FROM PosTables WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });

  await logAudit(
    currentUser,
    currentUser,
    'DELETE',
    'PosTable',
    String(id),
    `Xóa hoàn toàn bàn: ${table.Name} (${table.Code})`
  );

  return {
    success: true,
    mode: 'deleted',
    message: `Đã xóa bàn "${table.Name}" thành công.`,
  };
}

export async function batchCreateTables(
  params: {
    floorId: number;
    namePrefix: string;
    codePrefix: string;
    startNum: number;
    count: number;
    capacity: number;
  },
  currentUser: string = 'system'
): Promise<{ createdCount: number }> {
  const { floorId, namePrefix, codePrefix, startNum, count, capacity } = params;
  if (!floorId) throw new Error('Vui lòng chọn tầng/khu vực');
  if (count <= 0 || count > 50) throw new Error('Số lượng bàn tạo hàng loạt từ 1 đến 50');

  let createdCount = 0;

  for (let i = 0; i < count; i++) {
    const num = startNum + i;
    const padded = num < 10 ? `0${num}` : `${num}`;
    const code = `${(codePrefix || 'B').trim()}${padded}`;
    const name = `${(namePrefix || 'Bàn ').trim()} ${padded}`;

    // Check if code exists, if so skip or adjust
    const exists = await executeQuery<any>(
      'SELECT Id FROM PosTables WHERE Code = @Code',
      { Code: { type: sql.NVarChar(50), value: code } }
    );

    if (!exists || exists.length === 0) {
      await executeNonQuery(
        `INSERT INTO PosTables (FloorId, Code, Name, Capacity, Status, SortOrder, IsActive, CreatedAt)
         VALUES (@FloorId, @Code, @Name, @Capacity, 'available', @SortOrder, 1, GETDATE())`,
        {
          FloorId: { type: sql.Int, value: floorId },
          Code: { type: sql.NVarChar(50), value: code },
          Name: { type: sql.NVarChar(100), value: name },
          Capacity: { type: sql.Int, value: capacity || 4 },
          SortOrder: { type: sql.Int, value: num },
        }
      );
      createdCount++;
    }
  }

  await logAudit(
    currentUser,
    currentUser,
    'BATCH_CREATE',
    'PosTable',
    String(floorId),
    `Tạo hàng loạt ${createdCount} bàn tại tầng ID ${floorId}`
  );

  return { createdCount };
}
