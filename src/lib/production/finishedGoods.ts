/**
 * Kho thành phẩm (bánh đã làm xong) — TÁCH HẲN kho nguyên liệu: không đụng Products / Invoices / Batches / NXT.
 * Mặt hàng = món trong Menu bán (PosMenuItems). Tồn = SUM(FgMovements.Qty) theo món (không có bảng tồn riêng
 * → không bao giờ lệch giữa tồn và sổ chi tiết).
 *
 * Nguồn phát sinh:
 *  - task      : bước quy trình có tính kho (stock in/out) — 1 dòng / (việc, bước, món), unique → không cộng 2 lần.
 *                Hoàn tác bước / huỷ việc → xoá dòng của bước đó.
 *  - pos_sale  : POS bán tại quầy (lib/pos/fgSale.ts) — 1 dòng / (đơn POS, món), chỉ món đang theo dõi tồn
 *  - opening   : khai báo tồn đầu để bắt đầu bán (nhập số đang có → ghi chênh lệch, giống kiểm kê) — tay hoặc Excel
 *  - adjust    : kiểm kê (nhập số đếm thực tế → ghi chênh lệch)
 *  - waste     : huỷ hàng hỏng / hết hạn (số âm) — ghi tay, nút "Huỷ hàng hết hạn", hoặc bước giảm kho của việc Hủy hàng
 *                (RefType 'task', Kind 'waste', Note = lý do)
 *  - transfer_out / transfer_in : chuyển hàng giữa các kho (việc loại 'transfer', lib/production/transfers.ts).
 *                Dòng nhận giữ ProducedAt = ngày làm của lô gốc (hạn dùng không bị tính lại từ ngày nhận), 1 dòng / lô (LotNo).
 * Món không có trong Menu bán → KHÔNG tính kho (ghi cảnh báo vào nhật ký việc), giống quy tắc "chặn hàng ngoài danh mục".
 *
 * NHIỀU CỬA HÀNG: mỗi dòng có StoreId (lib/stores.ts) — tồn = SUM(Qty) theo (StoreId, món). Mọi hàm đọc/ghi nhận `storeId`.
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { normalizeProductName } from '@/lib/productMatch';
import { ensureStoreColumns, storeName } from '@/lib/stores';

export const FG_KINDS = ['opening', 'task_in', 'task_out', 'pos_sale', 'adjust', 'waste', 'transfer_out', 'transfer_in'] as const;
export type FgKind = (typeof FG_KINDS)[number];
export const FG_KIND_LABELS: Record<FgKind, string> = {
  opening: 'Khai báo tồn đầu',
  task_in: 'Nhập từ bếp',
  task_out: 'Xuất giao khách',
  pos_sale: 'Bán tại quầy (POS)',
  adjust: 'Kiểm kê điều chỉnh',
  waste: 'Huỷ hàng',
  transfer_out: 'Chuyển đi',
  transfer_in: 'Nhận chuyển đến',
};

let schemaReady: Promise<void> | null = null;
export function ensureFgSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('FgMovements') IS NULL
      BEGIN
        CREATE TABLE FgMovements (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          MenuItemId INT NOT NULL,
          ItemName NVARCHAR(255) NOT NULL,
          Qty DECIMAL(18,3) NOT NULL,
          Kind VARCHAR(20) NOT NULL,
          RefType VARCHAR(20) NULL,
          RefId INT NULL,
          RefCode NVARCHAR(50) NULL,
          StepKey VARCHAR(40) NULL,
          Note NVARCHAR(500) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_FgMovements_CreatedAt DEFAULT SYSUTCDATETIME()
        );
        CREATE INDEX IX_FgMovements_Item ON FgMovements (MenuItemId, CreatedAt);
        CREATE UNIQUE INDEX UX_FgMovements_TaskStep ON FgMovements (RefType, RefId, StepKey, MenuItemId) WHERE RefType = 'task';
      END`)
      // Kho theo cửa hàng: cột StoreId + lô (ProducedAt, LotNo) — lib/stores.ts
      .then(() => ensureStoreColumns('FgMovements', 'FgMovementsIndex'))
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

interface MenuRow {
  Id: number;
  Name: string;
}

/** Tìm Id món trong Menu bán theo tên (bỏ dấu, không phân biệt hoa thường). Chỉ khớp chính xác, không đoán. */
export async function resolveMenuItemIds<T extends { name: string; menuItemId?: number | null }>(items: T[]): Promise<T[]> {
  if (!items.some((i) => !i.menuItemId)) return items;
  let menu: MenuRow[] = [];
  try {
    menu = await executeQuery<MenuRow>('SELECT Id, Name FROM PosMenuItems');
  } catch {
    return items;
  }
  const byName = new Map<string, number>();
  for (const m of menu) {
    const k = normalizeProductName(m.Name);
    if (k && !byName.has(k)) byName.set(k, Number(m.Id));
  }
  return items.map((i) => (i.menuItemId ? i : { ...i, menuItemId: byName.get(normalizeProductName(i.name)) ?? null }));
}

/** Dòng đầu của đoạn văn (lý do hủy). */
export const firstLine = (s: string) => s.trim().split(/\r?\n/)[0];

export interface StockLine {
  name: string;
  qty: number;
  menuItemId?: number | null;
}

/**
 * Ghi kho thành phẩm cho 1 bước của việc. Trả danh sách cảnh báo (món ngoài menu) để ghi nhật ký.
 * Gọi lại cho cùng (việc, bước) không cộng thêm (unique index).
 */
export async function applyTaskStock(
  task: { Id: number; Code: string; Items: StockLine[]; Kind?: string; Title?: string; Detail?: string; WasteType?: string | null },
  stepKey: string,
  direction: 'in' | 'out',
  user: string,
  storeId: number
): Promise<{ applied: string[]; warnings: string[] }> {
  await ensureFgSchema();
  const items = await resolveMenuItemIds(task.Items.filter((i) => Number(i.qty) > 0));
  const applied: string[] = [];
  const warnings: string[] = [];
  for (const i of items) {
    if (!i.menuItemId) {
      warnings.push(i.name);
      continue;
    }
    const qty = Math.abs(Number(i.qty)) * (direction === 'in' ? 1 : -1);
    // Việc Hủy hàng: bước giảm kho = huỷ hàng (vào sổ huỷ), không phải "xuất giao khách"
    const isWaste = task.Kind === 'waste' && direction === 'out';
    const kind: FgKind = isWaste ? 'waste' : direction === 'in' ? 'task_in' : 'task_out';
    const note = isWaste
      ? `${task.WasteType === 'expired' ? 'Hết hạn sử dụng' : 'Hàng hỏng'}${task.Detail ? ' — ' + firstLine(task.Detail) : ''}`.slice(0, 500)
      : null;
    try {
      await executeNonQuery(
        `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, RefId, RefCode, StepKey, Note, CreatedBy)
         VALUES (@St, @M, @N, @Q, @K, 'task', @R, @C, @S, @Note, @U)`,
        {
          St: { type: sql.Int, value: storeId },
          M: { type: sql.Int, value: i.menuItemId },
          N: { type: sql.NVarChar(255), value: i.name.slice(0, 255) },
          Q: { type: sql.Decimal(18, 3), value: qty },
          K: { type: sql.VarChar(20), value: kind },
          Note: { type: sql.NVarChar(500), value: note },
          R: { type: sql.Int, value: task.Id },
          C: { type: sql.NVarChar(50), value: task.Code },
          S: { type: sql.VarChar(40), value: stepKey },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
      applied.push(`${direction === 'in' ? '+' : '−'}${Math.abs(qty)} ${i.name}`);
    } catch (e: any) {
      const n = e?.number ?? e?.originalError?.info?.number;
      if (n !== 2601 && n !== 2627) throw e; // đã ghi rồi (bấm lại) → bỏ qua
    }
  }
  return { applied, warnings };
}

/** Xoá phát sinh kho của 1 bước (hoàn tác) hoặc mọi bước (huỷ việc). Trả số dòng đã xoá. */
export async function reverseTaskStock(taskId: number, stepKey?: string): Promise<number> {
  await ensureFgSchema();
  const r = await executeQuery<any>(
    `DELETE FROM FgMovements OUTPUT DELETED.Id WHERE RefType = 'task' AND RefId = @R ${stepKey ? 'AND StepKey = @S' : ''}`,
    {
      R: { type: sql.Int, value: taskId },
      ...(stepKey ? { S: { type: sql.VarChar(40), value: stepKey } } : {}),
    }
  );
  return r.length;
}

export async function getFgStock(f: { storeId: number; search?: string; category?: string; onlyInStock?: boolean }) {
  await ensureFgSchema();
  const rows = await executeQuery<any>(`
    SELECT m.Id, m.Code, m.Name, m.Category, m.Unit, m.Price, m.CostPrice, m.ImageUrl, m.IsActive,
           ISNULL(s.Qty, 0) AS Qty, ISNULL(s.InQty, 0) AS InQty, ISNULL(s.OutQty, 0) AS OutQty, s.LastAt
    FROM PosMenuItems m
    LEFT JOIN (
      SELECT MenuItemId, SUM(Qty) AS Qty,
             SUM(CASE WHEN Qty > 0 THEN Qty ELSE 0 END) AS InQty,
             SUM(CASE WHEN Qty < 0 THEN -Qty ELSE 0 END) AS OutQty,
             MAX(CreatedAt) AS LastAt
      FROM FgMovements WHERE StoreId = @St GROUP BY MenuItemId
    ) s ON s.MenuItemId = m.Id
    WHERE m.IsActive = 1 OR s.MenuItemId IS NOT NULL
    ORDER BY m.Category, m.SortOrder, m.Name`, { St: { type: sql.Int, value: f.storeId } });
  const q = normalizeProductName(f.search || '');
  return rows
    .map((r) => ({
      MenuItemId: Number(r.Id),
      Code: r.Code || '',
      Name: r.Name,
      Category: r.Category || '',
      Unit: r.Unit || '',
      Price: Number(r.Price) || 0,
      CostPrice: Number(r.CostPrice) || 0,
      ImageUrl: r.ImageUrl || null,
      IsActive: !!r.IsActive,
      Qty: Number(r.Qty) || 0,
      InQty: Number(r.InQty) || 0,
      OutQty: Number(r.OutQty) || 0,
      LastAt: r.LastAt || null,
    }))
    .filter((r) => (!f.category || r.Category === f.category) && (!f.onlyInStock || r.Qty !== 0))
    .filter((r) => !q || normalizeProductName(`${r.Code} ${r.Name}`).includes(q));
}

export async function listFgMovements(f: { storeId: number; menuItemId?: number; from?: string; to?: string; limit?: number; kind?: FgKind }) {
  await ensureFgSchema();
  const where: string[] = ['f.StoreId = @St'];
  const params: Record<string, { type: any; value: any }> = { St: { type: sql.Int, value: f.storeId } };
  if (f.menuItemId) {
    where.push('f.MenuItemId = @M');
    params.M = { type: sql.Int, value: f.menuItemId };
  }
  if (f.kind && (FG_KINDS as readonly string[]).includes(f.kind)) {
    where.push('f.Kind = @Kind');
    params.Kind = { type: sql.VarChar(20), value: f.kind };
  }
  const day = 'CAST(DATEADD(HOUR, 7, f.CreatedAt) AS DATE)';
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) {
    where.push(`${day} >= @From`);
    params.From = { type: sql.Date, value: f.from };
  }
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) {
    where.push(`${day} <= @To`);
    params.To = { type: sql.Date, value: f.to };
  }
  const limit = Math.min(Math.max(Number(f.limit) || 300, 1), 1000);
  const rows = await executeQuery<any>(
    `SELECT TOP ${limit} f.*, m.Name AS MenuName, m.Unit
     FROM FgMovements f LEFT JOIN PosMenuItems m ON m.Id = f.MenuItemId
     WHERE ${where.join(' AND ')}
     ORDER BY f.CreatedAt DESC, f.Id DESC`,
    params
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    MenuItemId: Number(r.MenuItemId),
    Name: r.MenuName || r.ItemName,
    Unit: r.Unit || '',
    Qty: Number(r.Qty) || 0,
    Kind: r.Kind as FgKind,
    RefType: r.RefType || null,
    RefId: r.RefId != null ? Number(r.RefId) : null,
    RefCode: r.RefCode || null,
    StepKey: r.StepKey || null,
    Note: r.Note || '',
    CreatedBy: r.CreatedBy,
    CreatedAt: r.CreatedAt,
  }));
}

/**
 * Điều chỉnh tay. mode 'count' = kiểm kê: nhập số đếm thực tế, ghi chênh lệch; 'waste' = huỷ hàng (số dương = số huỷ).
 */
export async function adjustFgStock(
  input: { menuItemId: number; mode: 'count' | 'waste'; qty: number; note?: string },
  user: string,
  storeId: number
) {
  await ensureFgSchema();
  const menuItemId = Number(input.menuItemId);
  const rows = await executeQuery<any>(
    `SELECT m.Name, ISNULL((SELECT SUM(Qty) FROM FgMovements WHERE MenuItemId = m.Id AND StoreId = @St), 0) AS Qty FROM PosMenuItems m WHERE m.Id = @M`,
    { M: { type: sql.Int, value: menuItemId }, St: { type: sql.Int, value: storeId } }
  );
  const m = rows[0];
  if (!m) throw new Error('Không tìm thấy món trong Menu bán');
  const qty = Number(input.qty);
  if (!Number.isFinite(qty) || qty < 0) throw new Error('Số lượng không hợp lệ');
  const current = Number(m.Qty) || 0;
  let delta: number;
  let kind: FgKind;
  if (input.mode === 'waste') {
    if (!qty) throw new Error('Nhập số lượng huỷ');
    delta = -qty;
    kind = 'waste';
  } else {
    delta = Math.round((qty - current) * 1000) / 1000;
    kind = 'adjust';
    if (!delta) return { delta: 0, qty: current };
  }
  const note = String(input.note || '').trim().slice(0, 500);
  if (kind === 'waste' && !note) throw new Error('Ghi lý do huỷ hàng');
  await executeNonQuery(
    `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, Note, CreatedBy) VALUES (@St, @M, @N, @Q, @K, @Note, @U)`,
    {
      St: { type: sql.Int, value: storeId },
      M: { type: sql.Int, value: menuItemId },
      N: { type: sql.NVarChar(255), value: m.Name },
      Q: { type: sql.Decimal(18, 3), value: delta },
      K: { type: sql.VarChar(20), value: kind },
      Note: { type: sql.NVarChar(500), value: note || null },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  await logAudit(
    user,
    user,
    'UPDATE',
    'FgMovements',
    String(menuItemId),
    `[${await storeName(storeId)}] ` +
    (kind === 'waste' ? `Huỷ ${qty} ${m.Name}: ${note}` : `Kiểm kê ${m.Name}: ${current} → ${qty}${note ? ' (' + note + ')' : ''}`)
  );
  return { delta, qty: current + delta };
}

export interface OpeningLine {
  menuItemId: number;
  /** Số lượng ĐANG CÓ thực tế (không phải số cộng thêm) */
  qty: number;
}

/**
 * Khai báo tồn đầu kho thành phẩm (bắt đầu bán hàng theo tồn): mỗi món đặt tồn = số khai báo,
 * ghi 1 dòng Kind 'opening' = chênh lệch so với tồn hiện tại (khai lại nhiều lần vẫn đúng, không cộng dồn).
 * Món khai 0 mà chưa từng có phát sinh → bỏ qua. Món có dòng dương đầu tiên → bắt đầu "theo dõi tồn" (POS + web bán theo số này).
 */
export async function saveOpeningStock(lines: OpeningLine[], note: string, user: string, storeId: number) {
  await ensureFgSchema();
  const clean = new Map<number, number>();
  for (const l of lines || []) {
    const id = Number(l.menuItemId);
    const qty = Number(l.qty);
    if (!id) continue;
    if (!Number.isFinite(qty) || qty < 0) throw new Error('Số lượng tồn không hợp lệ (phải ≥ 0)');
    clean.set(id, Math.round(qty * 1000) / 1000);
  }
  if (!clean.size) throw new Error('Chưa có món nào để khai báo');
  if (clean.size > 2000) throw new Error('Tối đa 2000 món / lần');

  const ids = Array.from(clean.keys());
  // DB chạy mức tương thích cũ (không có STRING_SPLIT) → đọc cả menu (vài trăm món) rồi lọc
  const rows = await executeQuery<any>(
    `SELECT m.Id, m.Name, ISNULL(s.Qty, 0) AS Qty
     FROM PosMenuItems m
     LEFT JOIN (SELECT MenuItemId, SUM(Qty) AS Qty FROM FgMovements WHERE StoreId = @St GROUP BY MenuItemId) s ON s.MenuItemId = m.Id`,
    { St: { type: sql.Int, value: storeId } }
  );
  const byId = new Map(rows.map((r) => [Number(r.Id), r]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new Error(`Không tìm thấy ${missing.length} món trong Menu bán (Id ${missing.slice(0, 5).join(', ')})`);

  const noteText = (String(note || '').trim() || 'Khai báo tồn đầu kho thành phẩm').slice(0, 500);
  const changes: string[] = [];
  let changed = 0;
  for (const [id, qty] of Array.from(clean.entries())) {
    const r = byId.get(id)!;
    const current = Number(r.Qty) || 0;
    const delta = Math.round((qty - current) * 1000) / 1000;
    if (!delta) continue;
    await executeNonQuery(
      `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, Note, CreatedBy)
       VALUES (@St, @M, @N, @Q, 'opening', 'opening', @Note, @U)`,
      {
        St: { type: sql.Int, value: storeId },
        M: { type: sql.Int, value: id },
        N: { type: sql.NVarChar(255), value: String(r.Name).slice(0, 255) },
        Q: { type: sql.Decimal(18, 3), value: delta },
        Note: { type: sql.NVarChar(500), value: noteText },
        U: { type: sql.NVarChar(100), value: user.slice(0, 100) },
      }
    );
    changed++;
    if (changes.length < 30) changes.push(`${r.Name}: ${current} → ${qty}`);
  }
  if (changed) {
    await logAudit(
      user,
      user,
      'UPDATE',
      'FgMovements',
      'opening',
      `[${await storeName(storeId)}] Khai báo tồn đầu kho thành phẩm ${changed} món: ${changes.join('; ')}${changed > changes.length ? '…' : ''}`
    );
  }
  return { changed, unchanged: clean.size - changed };
}
