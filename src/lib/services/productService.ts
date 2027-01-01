import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { AI_LIKE } from '@/lib/searchText';
import { Product } from '@/types';
import { logAudit } from '@/lib/audit';

export async function getAllProducts(search: string = ''): Promise<Product[]> {
  let queryText = `
    WITH LatestAdj AS (
      SELECT
        s.ProductId,
        s.AdjQty,
        DATEFROMPARTS(s.Year, s.Month, 1) AS AdjDate,
        ROW_NUMBER() OVER (
          PARTITION BY s.ProductId
          ORDER BY s.Year DESC, s.Month DESC
        ) AS rn
      FROM StockOpeningAdj s
      WHERE s.ProductId IS NOT NULL
    ),
    LatestOpening AS (
      SELECT ProductId, AdjQty, AdjDate
      FROM LatestAdj
      WHERE rn = 1
    ),
    InvAgg AS (
      SELECT
        d.ProductId,
        SUM(CASE WHEN i.Type = 'in' AND (lo.AdjDate IS NULL OR i.InvDate >= lo.AdjDate) THEN d.Amount ELSE 0 END) AS TotalIn,
        SUM(CASE WHEN i.Type = 'out' AND (lo.AdjDate IS NULL OR i.InvDate >= lo.AdjDate) THEN d.Amount ELSE 0 END) AS TotalOut
      FROM InvoiceDetails d
      INNER JOIN Invoices i ON d.InvoiceId = i.Id AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
      LEFT JOIN LatestOpening lo ON lo.ProductId = d.ProductId
      WHERE d.ProductId IS NOT NULL
      GROUP BY d.ProductId
    )
    SELECT 
      p.*,
      ISNULL(lo.AdjQty, 0) + ISNULL(ia.TotalIn, 0) - ISNULL(ia.TotalOut, 0) AS RealtimeStock
    FROM Products p
    LEFT JOIN LatestOpening lo ON lo.ProductId = p.Id
    LEFT JOIN InvAgg ia ON ia.ProductId = p.Id
    WHERE p.IsActive = 1
  `;

  const params: Record<string, { type?: any; value: any }> = {};

  if (search.trim()) {
    queryText += ` AND (p.Name ${AI_LIKE} @Search OR p.Code ${AI_LIKE} @Search OR p.Barcode ${AI_LIKE} @Search)`;
    params.Search = { type: sql.NVarChar(255), value: `%${search.trim()}%` };
  }

  queryText += ` ORDER BY p.Category, p.Name`;

  const rows = await executeQuery<any>(queryText, params);

  return rows.map((row) => ({
    Id: row.Id,
    Code: row.Code || '',
    Name: row.Name || '',
    Category: row.Category || 'Khác',
    Unit: row.Unit || 'kg',
    CostPrice: Number(row.CostPrice) || 0,
    SellPrice: Number(row.SellPrice) || 0,
    StockQty: Number(row.RealtimeStock) || 0,
    MinStock: Number(row.MinStock) || 0,
    Supplier: row.Supplier || '',
    Barcode: row.Barcode || '',
    Description: row.Description || '',
    IsActive: Boolean(row.IsActive),
    IsAlertEnabled: row.IsAlertEnabled !== undefined && row.IsAlertEnabled !== null ? Boolean(row.IsAlertEnabled) : true,
    CreatedBy: row.CreatedBy || '',
    UpdatedBy: row.UpdatedBy || '',
    CreatedAt: row.CreatedAt ? new Date(row.CreatedAt).toISOString() : undefined,
    UpdatedAt: row.UpdatedAt ? new Date(row.UpdatedAt).toISOString() : undefined,
  }));
}

export async function saveProduct(
  p: Partial<Product>,
  currentUser: string = 'system'
): Promise<number> {
  const cleanName = (p.Name || '').trim();
  const cleanCode = (p.Code || '').trim() || null;
  const isAlertEnabled = p.IsAlertEnabled !== undefined ? (p.IsAlertEnabled ? 1 : 0) : 1;

  if (!p.Id || p.Id === 0) {
    const insertSql = `
      INSERT INTO Products (Code, Name, Category, Unit, CostPrice, SellPrice, StockQty, MinStock, Supplier, Barcode, Description, IsActive, IsAlertEnabled, CreatedBy, CreatedAt)
      OUTPUT INSERTED.Id
      VALUES (@Code, @Name, @Category, @Unit, @CostPrice, @SellPrice, @StockQty, @MinStock, @Supplier, @Barcode, @Description, 1, @IsAlertEnabled, @CreatedBy, GETDATE())
    `;

    const newId = await executeScalar<number>(insertSql, {
      Code: { type: sql.NVarChar(50), value: cleanCode },
      Name: { type: sql.NVarChar(255), value: cleanName },
      Category: { type: sql.NVarChar(100), value: p.Category || 'Khác' },
      Unit: { type: sql.NVarChar(50), value: p.Unit || 'kg' },
      CostPrice: { type: sql.Decimal(18, 2), value: p.CostPrice || 0 },
      SellPrice: { type: sql.Decimal(18, 2), value: p.SellPrice || 0 },
      StockQty: { type: sql.Decimal(18, 4), value: p.StockQty || 0 },
      MinStock: { type: sql.Decimal(18, 4), value: p.MinStock || 0 },
      Supplier: { type: sql.NVarChar(255), value: p.Supplier || '' },
      Barcode: { type: sql.NVarChar(100), value: p.Barcode || null },
      Description: { type: sql.NVarChar(sql.MAX), value: p.Description || '' },
      IsAlertEnabled: { type: sql.Bit, value: isAlertEnabled },
      CreatedBy: { type: sql.NVarChar(100), value: currentUser },
    });

    await logAudit(
      currentUser,
      currentUser,
      'CREATE',
      'Product',
      String(newId),
      `Thêm sản phẩm: ${cleanCode || ''} - ${cleanName}`
    );

    return newId || 0;
  } else {
    const oldRows = await executeQuery<any>(
      `SELECT Code, Name, Category, Unit, CostPrice, SellPrice, MinStock, Supplier FROM Products WHERE Id = @Id`,
      { Id: { type: sql.Int, value: p.Id } }
    );

    const updateSql = `
      DECLARE @OldName NVARCHAR(255);
      DECLARE @OldUnit NVARCHAR(50);
      SELECT @OldName = Name, @OldUnit = Unit FROM Products WHERE Id = @Id;
      
      UPDATE Products 
      SET Code = @Code, Name = @Name, Category = @Category, Unit = @Unit, 
          CostPrice = @CostPrice, SellPrice = @SellPrice, MinStock = @MinStock,
          Supplier = @Supplier, Barcode = @Barcode, Description = @Description,
          -- IsAlertEnabled KHÔNG ghi ở đây: chỉ bật/tắt ở trang Thông báo Zalo (toggleProductAlert)
          UpdatedBy = @UpdatedBy, UpdatedAt = GETDATE()
      WHERE Id = @Id;
      
      IF (ISNULL(@OldName, '') <> ISNULL(@Name, ''))
      BEGIN
          UPDATE InvoiceDetails SET ProductName = @Name WHERE ProductId = @Id;
          UPDATE Batches SET ProductName = @Name WHERE ProductName = @OldName;
          UPDATE StockOpeningAdj SET ProductName = @Name WHERE ProductName = @OldName;
          UPDATE RecipeIngredients SET ProductName = @Name WHERE ProductName = @OldName;
      END

      IF (ISNULL(@OldUnit, '') <> ISNULL(@Unit, ''))
      BEGIN
          UPDATE InvoiceDetails SET Unit = @Unit WHERE ProductId = @Id OR ProductName = @Name;
          UPDATE Batches SET Unit = @Unit WHERE ProductName = @Name;
          UPDATE BatchDeductions SET BatchUnit = @Unit WHERE BatchId IN (SELECT Id FROM Batches WHERE ProductName = @Name);
          UPDATE RecipeIngredients SET Unit = @Unit WHERE ProductName = @Name;
      END
    `;

    await executeNonQuery(updateSql, {
      Code: { type: sql.NVarChar(50), value: cleanCode },
      Name: { type: sql.NVarChar(255), value: cleanName },
      Category: { type: sql.NVarChar(100), value: p.Category || 'Khác' },
      Unit: { type: sql.NVarChar(50), value: p.Unit || 'kg' },
      CostPrice: { type: sql.Decimal(18, 2), value: p.CostPrice || 0 },
      SellPrice: { type: sql.Decimal(18, 2), value: p.SellPrice || 0 },
      MinStock: { type: sql.Decimal(18, 4), value: p.MinStock || 0 },
      Supplier: { type: sql.NVarChar(255), value: p.Supplier || '' },
      Barcode: { type: sql.NVarChar(100), value: p.Barcode || null },
      Description: { type: sql.NVarChar(sql.MAX), value: p.Description || '' },
      UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
      Id: { type: sql.Int, value: p.Id },
    });

    await logAudit(
      currentUser,
      currentUser,
      'UPDATE',
      'Product',
      String(p.Id),
      `Cập nhật sản phẩm: ${cleanCode || ''} - ${cleanName}${describeChanges(oldRows[0], {
        Code: cleanCode,
        Name: cleanName,
        Category: p.Category || 'Khác',
        Unit: p.Unit || 'kg',
        CostPrice: Number(p.CostPrice) || 0,
        SellPrice: Number(p.SellPrice) || 0,
        MinStock: Number(p.MinStock) || 0,
        Supplier: p.Supplier || '',
      })}`
    );

    return p.Id || 0;
  }
}

const CHANGE_LABELS: Record<string, string> = {
  Code: 'Mã',
  Name: 'Tên',
  Category: 'Danh mục',
  Unit: 'ĐVT',
  CostPrice: 'Giá vốn',
  SellPrice: 'Giá bán',
  MinStock: 'Tồn tối thiểu',
  Supplier: 'NCC',
};

// Chuỗi " | Giá vốn: 1800 → 90000; ĐVT: kg → cai" để nhật ký biết trường nào bị đổi
function describeChanges(oldRow: Record<string, any> | undefined, next: Record<string, any>): string {
  if (!oldRow) return '';
  const parts: string[] = [];
  for (const key of Object.keys(CHANGE_LABELS)) {
    const before = oldRow[key];
    const after = next[key];
    const numeric = typeof after === 'number';
    const same = numeric ? Number(before || 0) === Number(after || 0) : String(before ?? '').trim() === String(after ?? '').trim();
    if (!same) parts.push(`${CHANGE_LABELS[key]}: ${before ?? ''} → ${after ?? ''}`);
  }
  return parts.length ? ` | ${parts.join('; ')}` : '';
}

export async function toggleProductAlert(
  id: number,
  isAlertEnabled: boolean,
  currentUser: string = 'system'
): Promise<void> {
  const updateSql = `
    UPDATE Products
    SET IsAlertEnabled = @IsAlertEnabled,
        UpdatedBy = @UpdatedBy,
        UpdatedAt = GETDATE()
    WHERE Id = @Id
  `;
  await executeNonQuery(updateSql, {
    Id: { type: sql.Int, value: id },
    IsAlertEnabled: { type: sql.Bit, value: isAlertEnabled ? 1 : 0 },
    UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
  });

  await logAudit(
    currentUser,
    currentUser,
    'UPDATE_ALERT',
    'Product',
    String(id),
    `${isAlertEnabled ? 'Bật' : 'Tắt'} cảnh báo Zalo cho sản phẩm ID ${id}`
  );
}

export async function bulkUpdateProductAlerts(
  ids: number[],
  isAlertEnabled: boolean,
  currentUser: string = 'system'
): Promise<void> {
  if (!ids || ids.length === 0) return;
  const idList = ids.map(Number).filter((n) => !isNaN(n) && n > 0).join(',');
  if (!idList) return;

  const updateSql = `
    UPDATE Products
    SET IsAlertEnabled = @IsAlertEnabled,
        UpdatedBy = @UpdatedBy,
        UpdatedAt = GETDATE()
    WHERE Id IN (${idList})
  `;
  await executeNonQuery(updateSql, {
    IsAlertEnabled: { type: sql.Bit, value: isAlertEnabled ? 1 : 0 },
    UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
  });

  await logAudit(
    currentUser,
    currentUser,
    'BULK_UPDATE_ALERT',
    'Product',
    '',
    `${isAlertEnabled ? 'Bật' : 'Tắt'} cảnh báo Zalo cho ${ids.length} sản phẩm`
  );
}

export async function deleteProduct(id: number, currentUser: string = 'system'): Promise<void> {
  const sqlDelete = `UPDATE Products SET IsActive = 0, UpdatedBy = @UpdatedBy, UpdatedAt = GETDATE() WHERE Id = @Id`;
  await executeNonQuery(sqlDelete, {
    Id: { type: sql.Int, value: id },
    UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
  });

  await logAudit(currentUser, currentUser, 'DELETE', 'Product', String(id), `Xóa mềm sản phẩm ID: ${id}`);
}

// Trả về các dòng có tên KHÔNG khớp sản phẩm đang dùng (so tên đã trim, không phân biệt hoa thường;
// hoặc khớp theo ProductId nếu có). Dùng để chặn tạo tồn đầu kỳ / chứng từ cho hàng ngoài danh mục.
export async function findUnknownProducts(
  items: { ProductName?: string | null; ProductId?: number | null }[]
): Promise<string[]> {
  const rows = await executeQuery<{ Id: number; Name: string }>(
    'SELECT Id, Name FROM Products WHERE IsActive = 1'
  );
  const ids = new Set(rows.map((r) => Number(r.Id)));
  const names = new Set(rows.map((r) => (r.Name || '').toLowerCase().trim()));

  const unknown = new Set<string>();
  for (const it of items) {
    if (it.ProductId && ids.has(Number(it.ProductId))) continue;
    const name = (it.ProductName || '').trim();
    if (!names.has(name.toLowerCase())) unknown.add(name || '(trống)');
  }
  return Array.from(unknown);
}

export function unknownProductsError(unknown: string[]): Error {
  const list = unknown.slice(0, 5).map((n) => `'${n}'`).join(', ');
  const more = unknown.length > 5 ? ` và ${unknown.length - 5} mặt hàng khác` : '';
  return new Error(
    `Không có trong danh mục sản phẩm: ${list}${more}. Hãy chọn đúng hàng có sẵn hoặc thêm vào Danh mục SP/NVL trước.`
  );
}
