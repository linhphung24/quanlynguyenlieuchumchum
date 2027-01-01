import { executeQuery, executeNonQuery, executeScalar, sql } from '@/lib/db';
import { AI_LIKE } from '@/lib/searchText';
import { PosMenuItem, PosMenuItemRecipe } from '@/types';
import { logAudit } from '@/lib/audit';

export async function getAllMenuItems(
  search: string = '',
  category: string = '',
  onlyActive: boolean = false
): Promise<PosMenuItem[]> {
  let queryText = `
    SELECT m.*,
           (SELECT COUNT(*) FROM PosMenuItemRecipes r WHERE r.MenuItemId = m.Id) AS RecipeCount,
           ISNULL((
             SELECT SUM(r.Amount * ISNULL(p.CostPrice, r.CostPrice))
             FROM PosMenuItemRecipes r 
             LEFT JOIN Products p ON (r.ProductId = p.Id OR LOWER(LTRIM(RTRIM(r.ProductName))) = LOWER(LTRIM(RTRIM(p.Name))))
             WHERE r.MenuItemId = m.Id
           ), m.CostPrice) AS CalculatedCostPrice
    FROM PosMenuItems m
    WHERE 1=1
  `;

  const params: Record<string, { type?: any; value: any }> = {};

  if (onlyActive) {
    queryText += ` AND m.IsActive = 1`;
  }

  if (category && category !== 'Tất cả') {
    queryText += ` AND m.Category = @Category`;
    params.Category = { type: sql.NVarChar(100), value: category };
  }

  if (search.trim()) {
    queryText += ` AND (m.Name ${AI_LIKE} @Search OR m.Code ${AI_LIKE} @Search OR m.Barcode ${AI_LIKE} @Search)`;
    params.Search = { type: sql.NVarChar(255), value: `%${search.trim()}%` };
  }

  queryText += ` ORDER BY m.Category, m.SortOrder ASC, m.Name ASC`;

  const rows = await executeQuery<any>(queryText, params);

  return rows.map((r) => ({
    Id: Number(r.Id),
    Code: r.Code || '',
    Name: r.Name || '',
    Category: r.Category || 'Khác',
    Unit: r.Unit || 'cái',
    Price: Number(r.Price) || 0,
    CostPrice: Number(r.CalculatedCostPrice) > 0 ? Number(r.CalculatedCostPrice) : Number(r.CostPrice) || 0,
    ImageUrl: r.ImageUrl || null,
    Barcode: r.Barcode || '',
    Description: r.Description || '',
    RecipeId: r.RecipeId ? Number(r.RecipeId) : null,
    IsActive: Boolean(r.IsActive),
    SortOrder: Number(r.SortOrder) || 0,
    CreatedBy: r.CreatedBy || '',
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
    UpdatedBy: r.UpdatedBy || '',
    UpdatedAt: r.UpdatedAt ? new Date(r.UpdatedAt).toISOString() : undefined,
    RecipeCount: Number(r.RecipeCount) || 0,
  }));
}

export async function getMenuItemById(id: number): Promise<PosMenuItem | null> {
  const rows = await executeQuery<any>(
    `SELECT * FROM PosMenuItems WHERE Id = @Id`,
    { Id: { type: sql.Int, value: id } }
  );

  if (rows.length === 0) return null;
  const m = rows[0];

  // Fetch recipe ingredients
  const recipeRows = await executeQuery<any>(
    `SELECT r.*, 
            p.CostPrice AS MaterialCostPrice,
            p.StockQty AS MaterialStockQty,
            p.Unit AS MaterialUnit
     FROM PosMenuItemRecipes r
     LEFT JOIN Products p ON (r.ProductId = p.Id OR LOWER(LTRIM(RTRIM(r.ProductName))) = LOWER(LTRIM(RTRIM(p.Name))))
     WHERE r.MenuItemId = @MenuItemId
     ORDER BY r.Id ASC`,
    { MenuItemId: { type: sql.Int, value: id } }
  );

  const recipes: PosMenuItemRecipe[] = recipeRows.map((r) => ({
    Id: Number(r.Id),
    MenuItemId: Number(r.MenuItemId),
    ProductId: r.ProductId ? Number(r.ProductId) : null,
    ProductName: r.ProductName || '',
    Amount: Number(r.Amount) || 0,
    Unit: r.Unit || r.MaterialUnit || 'g',
    CostPrice: Number(r.MaterialCostPrice) > 0 ? Number(r.MaterialCostPrice) : Number(r.CostPrice) || 0,
    Note: r.Note || '',
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
  }));

  return {
    Id: Number(m.Id),
    Code: m.Code || '',
    Name: m.Name || '',
    Category: m.Category || 'Khác',
    Unit: m.Unit || 'cái',
    Price: Number(m.Price) || 0,
    CostPrice: Number(m.CostPrice) || 0,
    ImageUrl: m.ImageUrl || null,
    Barcode: m.Barcode || '',
    Description: m.Description || '',
    RecipeId: m.RecipeId ? Number(m.RecipeId) : null,
    IsActive: Boolean(m.IsActive),
    SortOrder: Number(m.SortOrder) || 0,
    CreatedBy: m.CreatedBy || '',
    CreatedAt: m.CreatedAt ? new Date(m.CreatedAt).toISOString() : undefined,
    UpdatedBy: m.UpdatedBy || '',
    UpdatedAt: m.UpdatedAt ? new Date(m.UpdatedAt).toISOString() : undefined,
    Recipes: recipes,
    RecipeCount: recipes.length,
  };
}

export async function saveMenuItem(
  item: Partial<PosMenuItem>,
  recipes: PosMenuItemRecipe[] = [],
  currentUser: string = 'system'
): Promise<number> {
  let itemId = item.Id || 0;

  // Calculate estimated cost price from recipe ingredients if provided
  let calculatedCost = Number(item.CostPrice) || 0;
  if (recipes.length > 0) {
    let sumCost = 0;
    for (const r of recipes) {
      sumCost += (Number(r.Amount) || 0) * (Number(r.CostPrice) || 0);
    }
    if (sumCost > 0) {
      calculatedCost = Math.round(sumCost);
    }
  }

  if (itemId === 0) {
    // Generate code if empty
    let code = (item.Code || '').trim();
    if (!code) {
      const today = new Date();
      const seq = Math.floor(1000 + Math.random() * 9000);
      code = `MN-${seq}`;
    }

    const insertSql = `
      INSERT INTO PosMenuItems (
        Code, Name, Category, Unit, Price, CostPrice, ImageUrl, Barcode, Description, RecipeId,
        IsActive, SortOrder, CreatedBy, CreatedAt
      )
      OUTPUT INSERTED.Id
      VALUES (
        @Code, @Name, @Category, @Unit, @Price, @CostPrice, @ImageUrl, @Barcode, @Description, @RecipeId,
        @IsActive, @SortOrder, @CreatedBy, GETDATE()
      )
    `;

    itemId = (await executeScalar<number>(insertSql, {
      Code: { type: sql.NVarChar(50), value: code },
      Name: { type: sql.NVarChar(255), value: item.Name || '' },
      Category: { type: sql.NVarChar(100), value: item.Category || 'Bánh ngọt' },
      Unit: { type: sql.NVarChar(50), value: item.Unit || 'cái' },
      Price: { type: sql.Decimal(18, 2), value: Number(item.Price) || 0 },
      CostPrice: { type: sql.Decimal(18, 2), value: calculatedCost },
      ImageUrl: { type: sql.NVarChar(500), value: item.ImageUrl || null },
      Barcode: { type: sql.NVarChar(100), value: item.Barcode || null },
      Description: { type: sql.NVarChar(sql.MAX), value: item.Description || '' },
      RecipeId: { type: sql.Int, value: item.RecipeId || null },
      IsActive: { type: sql.Bit, value: item.IsActive !== false },
      SortOrder: { type: sql.Int, value: Number(item.SortOrder) || 0 },
      CreatedBy: { type: sql.NVarChar(100), value: currentUser },
    }))!;

    await logAudit(currentUser, currentUser, 'CREATE', 'PosMenuItem', String(itemId), `Thêm món menu: ${item.Name}`);
  } else {
    const updateSql = `
      UPDATE PosMenuItems
      SET Code = @Code,
          Name = @Name,
          Category = @Category,
          Unit = @Unit,
          Price = @Price,
          CostPrice = @CostPrice,
          ImageUrl = @ImageUrl,
          Barcode = @Barcode,
          Description = @Description,
          RecipeId = @RecipeId,
          IsActive = @IsActive,
          SortOrder = @SortOrder,
          UpdatedBy = @UpdatedBy,
          UpdatedAt = GETDATE()
      WHERE Id = @Id
    `;

    await executeNonQuery(updateSql, {
      Id: { type: sql.Int, value: itemId },
      Code: { type: sql.NVarChar(50), value: item.Code },
      Name: { type: sql.NVarChar(255), value: item.Name || '' },
      Category: { type: sql.NVarChar(100), value: item.Category || 'Bánh ngọt' },
      Unit: { type: sql.NVarChar(50), value: item.Unit || 'cái' },
      Price: { type: sql.Decimal(18, 2), value: Number(item.Price) || 0 },
      CostPrice: { type: sql.Decimal(18, 2), value: calculatedCost },
      ImageUrl: { type: sql.NVarChar(500), value: item.ImageUrl || null },
      Barcode: { type: sql.NVarChar(100), value: item.Barcode || null },
      Description: { type: sql.NVarChar(sql.MAX), value: item.Description || '' },
      RecipeId: { type: sql.Int, value: item.RecipeId || null },
      IsActive: { type: sql.Bit, value: item.IsActive !== false },
      SortOrder: { type: sql.Int, value: Number(item.SortOrder) || 0 },
      UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
    });

    await logAudit(currentUser, currentUser, 'UPDATE', 'PosMenuItem', String(itemId), `Cập nhật món menu: ${item.Name}`);
  }

  // Save recipe ingredients
  await executeNonQuery(`DELETE FROM PosMenuItemRecipes WHERE MenuItemId = @MenuItemId`, {
    MenuItemId: { type: sql.Int, value: itemId },
  });

  if (recipes && recipes.length > 0) {
    const insertRecipeSql = `
      INSERT INTO PosMenuItemRecipes (MenuItemId, ProductId, ProductName, Amount, Unit, CostPrice, Note, CreatedAt)
      VALUES (@MenuItemId, @ProductId, @ProductName, @Amount, @Unit, @CostPrice, @Note, GETDATE())
    `;

    for (const r of recipes) {
      if (!r.ProductName || Number(r.Amount) <= 0) continue;
      await executeNonQuery(insertRecipeSql, {
        MenuItemId: { type: sql.Int, value: itemId },
        ProductId: { type: sql.Int, value: r.ProductId || null },
        ProductName: { type: sql.NVarChar(255), value: r.ProductName.trim() },
        Amount: { type: sql.Decimal(18, 4), value: Number(r.Amount) || 0 },
        Unit: { type: sql.NVarChar(50), value: r.Unit || 'g' },
        CostPrice: { type: sql.Decimal(18, 2), value: Number(r.CostPrice) || 0 },
        Note: { type: sql.NVarChar(255), value: r.Note || '' },
      });
    }
  }

  return itemId;
}

export async function deleteMenuItem(id: number, currentUser: string = 'system'): Promise<void> {
  const item = await getMenuItemById(id);
  const name = item?.Name || String(id);

  await executeNonQuery(`DELETE FROM PosMenuItemRecipes WHERE MenuItemId = @Id`, {
    Id: { type: sql.Int, value: id },
  });

  await executeNonQuery(`DELETE FROM PosMenuItems WHERE Id = @Id`, {
    Id: { type: sql.Int, value: id },
  });

  await logAudit(currentUser, currentUser, 'DELETE', 'PosMenuItem', String(id), `Xóa món menu: ${name}`);
}

export async function toggleMenuItemActive(id: number, isActive: boolean, currentUser: string = 'system'): Promise<void> {
  await executeNonQuery(
    `UPDATE PosMenuItems SET IsActive = @IsActive, UpdatedBy = @UpdatedBy, UpdatedAt = GETDATE() WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: id },
      IsActive: { type: sql.Bit, value: isActive },
      UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
    }
  );
}

export async function getMenuCategories(): Promise<string[]> {
  const rows = await executeQuery<{ Category: string }>(`
    SELECT DISTINCT Category 
    FROM PosMenuItems 
    WHERE Category IS NOT NULL AND Category <> ''
    ORDER BY Category ASC
  `);
  return rows.map((r) => r.Category);
}

export async function clearAllMenuItems(currentUser: string = 'system'): Promise<number> {
  const countRows = await executeQuery<{ count: number }>(`SELECT COUNT(*) as count FROM PosMenuItems`);
  const count = countRows[0]?.count || 0;

  await executeNonQuery(`DELETE FROM PosMenuItemRecipes`);
  await executeNonQuery(`DELETE FROM PosMenuItems`);

  await logAudit(currentUser, currentUser, 'DELETE', 'PosMenuItem', 'ALL', `Xóa toàn bộ ${count} món trong Menu bán hàng`);
  return count;
}

export async function importMenuItems(
  items: Array<Partial<PosMenuItem>>,
  overwrite: boolean = false,
  currentUser: string = 'system'
): Promise<{ inserted: number; updated: number; total: number; errors: string[] }> {
  let inserted = 0;
  let updated = 0;
  const errors: string[] = [];

  if (overwrite) {
    await clearAllMenuItems(currentUser);
  }

  // Fetch existing items to quickly check for updates/duplicates by code
  const existingRows = await executeQuery<{ Id: number; Code: string }>(`SELECT Id, Code FROM PosMenuItems`);
  const existingCodeMap = new Map<string, number>();
  for (const row of existingRows) {
    if (row.Code) {
      existingCodeMap.set(row.Code.toLowerCase().trim(), Number(row.Id));
    }
  }

  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    const name = (it.Name || '').trim();
    if (!name) {
      errors.push(`Dòng ${idx + 1}: Bỏ qua vì thiếu tên món.`);
      continue;
    }

    let code = (it.Code || '').trim();
    if (!code) {
      code = `MN-${1000 + idx + 1}`;
      let counter = 1;
      while (existingCodeMap.has(code.toLowerCase())) {
        code = `MN-${1000 + idx + 1}-${counter}`;
        counter++;
      }
    }

    const category = (it.Category || 'Khác').trim();
    const unit = (it.Unit || 'cái').trim();
    const price = Math.max(0, Number(it.Price) || 0);
    const costPrice = Math.max(0, Number(it.CostPrice) || 0);
    const barcode = (it.Barcode || '').trim();
    const description = (it.Description || '').trim();
    const isActive = it.IsActive !== undefined ? Boolean(it.IsActive) : true;
    const sortOrder = Number(it.SortOrder) || (idx + 1);

    const existingId = existingCodeMap.get(code.toLowerCase());

    try {
      if (existingId && !overwrite) {
        // Update existing item
        await executeNonQuery(
          `UPDATE PosMenuItems 
           SET Name = @Name,
               Category = @Category,
               Unit = @Unit,
               Price = @Price,
               CostPrice = @CostPrice,
               Barcode = @Barcode,
               Description = @Description,
               IsActive = @IsActive,
               SortOrder = @SortOrder,
               UpdatedBy = @UpdatedBy,
               UpdatedAt = GETDATE()
           WHERE Id = @Id`,
          {
            Id: { type: sql.Int, value: existingId },
            Name: { type: sql.NVarChar(255), value: name },
            Category: { type: sql.NVarChar(100), value: category },
            Unit: { type: sql.NVarChar(50), value: unit },
            Price: { type: sql.Decimal(18, 2), value: price },
            CostPrice: { type: sql.Decimal(18, 2), value: costPrice },
            Barcode: { type: sql.NVarChar(100), value: barcode || null },
            Description: { type: sql.NVarChar(sql.MAX), value: description || null },
            IsActive: { type: sql.Bit, value: isActive },
            SortOrder: { type: sql.Int, value: sortOrder },
            UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
          }
        );
        updated++;
      } else {
        // Insert new item
        const insertSql = `
          INSERT INTO PosMenuItems (
            Code, Name, Category, Unit, Price, CostPrice, Barcode, Description,
            IsActive, SortOrder, CreatedBy, CreatedAt
          )
          OUTPUT INSERTED.Id
          VALUES (
            @Code, @Name, @Category, @Unit, @Price, @CostPrice, @Barcode, @Description,
            @IsActive, @SortOrder, @CreatedBy, GETDATE()
          )
        `;
        const newId = await executeScalar<number>(insertSql, {
          Code: { type: sql.NVarChar(50), value: code },
          Name: { type: sql.NVarChar(255), value: name },
          Category: { type: sql.NVarChar(100), value: category },
          Unit: { type: sql.NVarChar(50), value: unit },
          Price: { type: sql.Decimal(18, 2), value: price },
          CostPrice: { type: sql.Decimal(18, 2), value: costPrice },
          Barcode: { type: sql.NVarChar(100), value: barcode || null },
          Description: { type: sql.NVarChar(sql.MAX), value: description || null },
          IsActive: { type: sql.Bit, value: isActive },
          SortOrder: { type: sql.Int, value: sortOrder },
          CreatedBy: { type: sql.NVarChar(100), value: currentUser },
        });

        if (newId) {
          existingCodeMap.set(code.toLowerCase(), newId);
        }
        inserted++;
      }
    } catch (err: any) {
      console.error(`Lỗi import món "${name}" (${code}):`, err);
      errors.push(`Món "${name}" (${code}): ${err.message}`);
    }
  }

  await logAudit(
    currentUser,
    currentUser,
    'IMPORT',
    'PosMenuItem',
    'BATCH',
    `Nhập menu bán hàng: thêm ${inserted} món mới, cập nhật ${updated} món. ${errors.length > 0 ? `Có ${errors.length} lỗi.` : ''}`
  );

  return {
    inserted,
    updated,
    total: items.length,
    errors,
  };
}

