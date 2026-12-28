import { executeQuery, getDbPool, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { isDateLocked } from './periodLockService';
import { rebuildAllFifoBatches } from './fifoBatchService';

// Gán lại tên hàng "lạc" (không có trong danh mục) về một sản phẩm có sẵn:
// sửa StockOpeningAdj + InvoiceDetails rồi tạo lại lô FIFO. Chỉ đụng dòng chưa có ProductId.

export type RemapConflictMode = 'sum' | 'keep_target' | 'use_orphan';

export interface RemapConflict {
  Year: number;
  Month: number;
  OrphanQty: number;
  TargetQty: number;
}

export interface RemapResult {
  done: boolean;
  conflicts?: RemapConflict[];
  openingRows?: number;
  invoiceLines?: number;
}

const sameName = (col: string, param: string) => `LOWER(LTRIM(RTRIM(${col}))) = LOWER(LTRIM(RTRIM(@${param})))`;

export async function remapOrphanProduct(
  fromName: string,
  toProductId: number,
  conflictMode: RemapConflictMode | null,
  currentUser: string
): Promise<RemapResult> {
  const from = (fromName || '').trim();
  if (!from) throw new Error('Thiếu tên hàng cần gán lại');

  const [target] = await executeQuery<any>('SELECT Id, Name FROM Products WHERE Id = @Id AND IsActive = 1', {
    Id: { type: sql.Int, value: toProductId },
  });
  if (!target) throw new Error('Sản phẩm đích không tồn tại hoặc đã ngừng dùng');
  const targetName = (target.Name || '').trim();

  // Chỉ cho gán lại tên KHÔNG thuộc danh mục — tránh lỡ tay gộp 2 sản phẩm thật
  const [active] = await executeQuery<any>(`SELECT TOP 1 Id FROM Products WHERE IsActive = 1 AND ${sameName('Name', 'From')}`, {
    From: { type: sql.NVarChar(255), value: from },
  });
  if (active) throw new Error(`'${from}' đang là sản phẩm trong danh mục — không phải dòng lạc`);

  const nameParams = {
    From: { type: sql.NVarChar(255), value: from },
    TargetId: { type: sql.Int, value: target.Id },
    TargetName: { type: sql.NVarChar(255), value: targetName },
  };

  const orphanRows = await executeQuery<any>(
    `SELECT Id, Year, Month, AdjQty, CostPrice FROM StockOpeningAdj WHERE ProductId IS NULL AND ${sameName('ProductName', 'From')}`,
    nameParams
  );
  const targetRows = await executeQuery<any>(
    'SELECT Id, Year, Month, AdjQty, CostPrice FROM StockOpeningAdj WHERE ProductId = @TargetId',
    nameParams
  );
  const invoiceDates = await executeQuery<any>(
    `SELECT DISTINCT i.InvDate FROM InvoiceDetails d INNER JOIN Invoices i ON i.Id = d.InvoiceId
     WHERE d.ProductId IS NULL AND ${sameName('d.ProductName', 'From')}`,
    nameParams
  );

  const targetByPeriod = new Map<string, any>();
  for (const t of targetRows) targetByPeriod.set(`${t.Year}-${t.Month}`, t);

  const conflicts: RemapConflict[] = [];
  for (const o of orphanRows) {
    const t = targetByPeriod.get(`${o.Year}-${o.Month}`);
    if (t && Number(t.AdjQty) > 0) {
      conflicts.push({ Year: o.Year, Month: o.Month, OrphanQty: Number(o.AdjQty) || 0, TargetQty: Number(t.AdjQty) || 0 });
    }
  }
  if (conflicts.length && !conflictMode) return { done: false, conflicts };

  const periods = [
    ...orphanRows.map((o) => `${o.Year}-${String(o.Month).padStart(2, '0')}-01`),
    ...invoiceDates.map((r) => new Date(r.InvDate).toISOString().split('T')[0]),
  ];
  for (const p of Array.from(new Set(periods))) {
    if (await isDateLocked(p)) {
      const d = new Date(p);
      throw new Error(`Kỳ tháng ${d.getMonth() + 1}/${d.getFullYear()} đã khóa sổ — mở khóa trước khi gán lại`);
    }
  }

  const pool = await getDbPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let invoiceLines = 0;
  try {
    const req = () =>
      new sql.Request(tx)
        .input('TargetId', sql.Int, target.Id)
        .input('TargetName', sql.NVarChar(255), targetName)
        .input('From', sql.NVarChar(255), from)
        .input('User', sql.NVarChar(100), currentUser);

    for (const o of orphanRows) {
      const t = targetByPeriod.get(`${o.Year}-${o.Month}`);
      if (!t) {
        await req()
          .input('Id', sql.Int, o.Id)
          .query(`UPDATE StockOpeningAdj SET ProductId = @TargetId, ProductName = @TargetName,
                  UpdatedBy = @User, UpdatedAt = GETDATE() WHERE Id = @Id`);
        continue;
      }

      // Tháng đó sản phẩm đích đã có dòng tồn đầu kỳ → xử lý theo lựa chọn của người dùng
      const isConflict = Number(t.AdjQty) > 0;
      const mode: RemapConflictMode = isConflict ? conflictMode! : 'use_orphan';
      if (mode !== 'keep_target') {
        const qty = mode === 'sum' ? (Number(t.AdjQty) || 0) + (Number(o.AdjQty) || 0) : Number(o.AdjQty) || 0;
        const cost = mode === 'sum' ? t.CostPrice ?? o.CostPrice : o.CostPrice ?? t.CostPrice;
        await req()
          .input('Id', sql.Int, t.Id)
          .input('Qty', sql.Decimal(18, 4), qty)
          .input('Cost', sql.Decimal(18, 2), cost ?? null)
          .query(`UPDATE StockOpeningAdj SET AdjQty = @Qty, CostPrice = @Cost, ProductId = @TargetId,
                  UpdatedBy = @User, UpdatedAt = GETDATE() WHERE Id = @Id`);
      }
      await req().input('Id', sql.Int, o.Id).query('DELETE FROM StockOpeningAdj WHERE Id = @Id');
    }

    const upd = await req().query(
      `UPDATE InvoiceDetails SET ProductId = @TargetId, ProductName = @TargetName
       WHERE ProductId IS NULL AND ${sameName('ProductName', 'From')}`
    );
    invoiceLines = upd.rowsAffected[0] || 0;

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await logAudit(
    currentUser,
    currentUser,
    'REMAP_PRODUCT',
    'StockOpeningAdj',
    String(target.Id),
    `Gán lại '${from}' → '${targetName}': ${orphanRows.length} dòng tồn đầu kỳ, ${invoiceLines} dòng chứng từ` +
      (conflicts.length ? ` (trùng ${conflicts.length} kỳ, xử lý: ${conflictMode})` : '')
  );

  await rebuildAllFifoBatches();
  return { done: true, openingRows: orphanRows.length, invoiceLines };
}
