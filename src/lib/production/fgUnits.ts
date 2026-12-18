/**
 * Bánh bán sẵn theo TỪNG CHIẾC (gato bày tủ): bước quy trình "chụp từng chiếc" (WorkflowStep.photoPerUnit) bắt buộc
 * số ảnh = số bánh, mỗi ảnh thành 1 dòng FgUnits. Web khách (/shop) hiện từng chiếc kèm ảnh để khách chọn đúng chiếc.
 *
 * Trạng thái: available (đang bày, khách chọn được) → reserved (khách web đã đặt, gắn ChatOrderId)
 *             → sold (đơn hoàn thành / bán tại quầy) | removed (gỡ: hỏng, hoàn tác bước, huỷ việc).
 * Số chiếc hiện trên web KHÔNG vượt "còn bán được" của món (tồn kho thành phẩm − đang giữ) → bán ở quầy mà chưa gỡ
 * chiếc nào thì kiểm kê / huỷ hàng vẫn làm web bớt đi (chiếc cũ nhất hiện trước).
 * NHIỀU CỬA HÀNG: chiếc nằm ở kho nào = cột StoreId. Chuyển hàng (lib/production/transfers.ts) chuyển các chiếc cũ nhất
 * sang kho đến lúc xuất đi; POS chỉ bán chiếc của cửa hàng mình.
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { resolveMenuItemIds } from './finishedGoods';
import { ensureStoreColumns } from '@/lib/stores';
import { unitBarcode } from './unitCode';

export const UNIT_STATUSES = ['available', 'reserved', 'sold', 'removed'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

let ready: Promise<void> | null = null;
export function ensureUnitSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('FgUnits') IS NULL
      BEGIN
        CREATE TABLE FgUnits (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          MenuItemId INT NOT NULL,
          ItemName NVARCHAR(255) NOT NULL,
          TaskId INT NULL,
          TaskCode NVARCHAR(50) NULL,
          StepKey VARCHAR(40) NULL,
          PhotoId NVARCHAR(100) NULL,
          PhotoUrl NVARCHAR(500) NOT NULL,
          Status VARCHAR(20) NOT NULL CONSTRAINT DF_FgUnits_Status DEFAULT 'available',
          ChatOrderId INT NULL,
          Note NVARCHAR(300) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_FgUnits_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
        CREATE INDEX IX_FgUnits_Item ON FgUnits (MenuItemId, Status, CreatedAt);
        CREATE INDEX IX_FgUnits_Order ON FgUnits (ChatOrderId) WHERE ChatOrderId IS NOT NULL;
      END`)
      .then(() => ensureStoreColumns('FgUnits'))
      .then(() =>
        executeNonQuery(
          `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_FgUnits_Task' AND object_id = OBJECT_ID('FgUnits'))
             CREATE INDEX IX_FgUnits_Task ON FgUnits (TaskId) WHERE TaskId IS NOT NULL`
        )
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

export interface UnitRow {
  Id: number;
  StoreId: number;
  MenuItemId: number;
  ItemName: string;
  TaskId: number | null;
  TaskCode: string | null;
  PhotoUrl: string;
  Status: UnitStatus;
  ChatOrderId: number | null;
  OrderCode?: string | null;
  CreatedBy: string;
  CreatedAt: Date;
  UpdatedBy: string | null;
  UpdatedAt: Date | null;
}

const mapUnit = (r: any): UnitRow => ({
  Id: Number(r.Id),
  StoreId: Number(r.StoreId) || 1,
  MenuItemId: Number(r.MenuItemId),
  ItemName: r.ItemName,
  TaskId: r.TaskId != null ? Number(r.TaskId) : null,
  TaskCode: r.TaskCode || null,
  PhotoUrl: r.PhotoUrl,
  Status: r.Status,
  ChatOrderId: r.ChatOrderId != null ? Number(r.ChatOrderId) : null,
  OrderCode: r.OrderCode || null,
  CreatedBy: r.CreatedBy,
  CreatedAt: r.CreatedAt,
  UpdatedBy: r.UpdatedBy || null,
  UpdatedAt: r.UpdatedAt || null,
});

/** Tổng số bánh (làm tròn) của việc — = số ảnh phải chụp ở bước "chụp từng chiếc". */
export function unitCount(items: { qty: number }[]) {
  return items.reduce((s, i) => s + Math.max(0, Math.round(Number(i.qty) || 0)), 0);
}

/**
 * Tạo 1 chiếc / ảnh. Ảnh gán cho món theo thứ tự dòng hàng (dòng 1 qty 2 → ảnh 1, 2; dòng 2 → ảnh 3...).
 * Món ngoài Menu bán → bỏ qua (không bán online được). Trả các chiếc đã tạo (Id + món) — dùng để đẩy tem in từng chiếc.
 */
export async function createUnitsForStep(
  task: { Id: number; Code: string; Items: { name: string; qty: number; menuItemId?: number | null }[] },
  stepKey: string,
  photos: { id: string; url: string }[],
  user: string,
  storeId: number
): Promise<{ id: number; menuItemId: number }[]> {
  await ensureUnitSchema();
  const items = await resolveMenuItemIds(task.Items.filter((i) => Number(i.qty) > 0));
  const slots: { menuItemId: number | null | undefined; name: string }[] = [];
  for (const i of items) for (let k = 0; k < Math.round(Number(i.qty)); k++) slots.push({ menuItemId: i.menuItemId, name: i.name });
  const created: { id: number; menuItemId: number }[] = [];
  for (let p = 0; p < photos.length && p < slots.length; p++) {
    const s = slots[p];
    if (!s.menuItemId) continue;
    const r = await executeQuery<{ Id: number }>(
      `INSERT INTO FgUnits (StoreId, MenuItemId, ItemName, TaskId, TaskCode, StepKey, PhotoId, PhotoUrl, CreatedBy)
       OUTPUT INSERTED.Id
       VALUES (@St, @M, @N, @T, @C, @S, @PI, @PU, @U)`,
      {
        St: { type: sql.Int, value: storeId },
        M: { type: sql.Int, value: s.menuItemId },
        N: { type: sql.NVarChar(255), value: s.name.slice(0, 255) },
        T: { type: sql.Int, value: task.Id },
        C: { type: sql.NVarChar(50), value: task.Code },
        S: { type: sql.VarChar(40), value: stepKey },
        PI: { type: sql.NVarChar(100), value: photos[p].id },
        PU: { type: sql.NVarChar(500), value: photos[p].url },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
    if (r[0]) created.push({ id: Number(r[0].Id), menuItemId: Number(s.menuItemId) });
  }
  return created;
}

/** Hoàn tác bước / huỷ việc: gỡ các chiếc CHƯA có khách đặt của việc (stepKey bỏ trống = mọi bước). */
export async function removeUnitsOfTask(taskId: number, user: string, stepKey?: string): Promise<number> {
  await ensureUnitSchema();
  const r = await executeQuery<any>(
    `UPDATE FgUnits SET Status = 'removed', UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.Id
     WHERE TaskId = @T AND Status = 'available' ${stepKey ? 'AND StepKey = @S' : ''}`,
    {
      T: { type: sql.Int, value: taskId },
      U: { type: sql.NVarChar(100), value: user },
      ...(stepKey ? { S: { type: sql.VarChar(40), value: stepKey } } : {}),
    }
  );
  return r.length;
}

/**
 * Việc Hủy hàng xong bước giảm kho: gỡ khỏi web đúng số chiếc đang bày (CHƯA có khách đặt) của từng món, chiếc CŨ NHẤT trước.
 * Trả số chiếc đã gỡ.
 */
export async function removeUnitsForWaste(
  items: { menuItemId?: number | null; qty: number }[],
  note: string,
  user: string,
  storeId: number
): Promise<number> {
  await ensureUnitSchema();
  let n = 0;
  for (const i of items) {
    const qty = Math.floor(Number(i.qty) || 0);
    if (!i.menuItemId || qty <= 0) continue;
    const r = await executeQuery<any>(
      `WITH c AS (
         SELECT TOP (@N) * FROM FgUnits WHERE MenuItemId = @M AND StoreId = @St AND Status = 'available' ORDER BY CreatedAt, Id
       )
       UPDATE c SET Status = 'removed', Note = @Note, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       OUTPUT INSERTED.Id`,
      {
        St: { type: sql.Int, value: storeId },
        N: { type: sql.Int, value: qty },
        M: { type: sql.Int, value: i.menuItemId },
        Note: { type: sql.NVarChar(300), value: note.slice(0, 300) },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
    n += r.length;
  }
  return n;
}

/** Các chiếc đang bày của 1 kho theo món (cũ nhất trước). */
export async function availableUnitsByItem(storeId: number): Promise<Map<number, { id: number; photoUrl: string }[]>> {
  const m = new Map<number, { id: number; photoUrl: string }[]>();
  try {
    await ensureUnitSchema();
    const rows = await executeQuery<any>(
      `SELECT Id, MenuItemId, PhotoUrl FROM FgUnits WHERE Status = 'available' AND StoreId = @St ORDER BY CreatedAt, Id`,
      { St: { type: sql.Int, value: storeId } }
    );
    for (const r of rows) {
      const k = Number(r.MenuItemId);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push({ id: Number(r.Id), photoUrl: r.PhotoUrl });
    }
  } catch (e) {
    console.error('[fg-units] đọc danh sách chiếc lỗi', e);
  }
  return m;
}

/** Giữ các chiếc cho đơn web. Gọi TRONG khoá đặt hàng; chiếc vừa bị giữ / gỡ → ném lỗi. */
export async function reserveUnits(unitIds: number[], orderId: number, user: string) {
  if (!unitIds.length) return;
  await ensureUnitSchema();
  const params: Record<string, any> = { O: { type: sql.Int, value: orderId }, U: { type: sql.NVarChar(100), value: user } };
  unitIds.forEach((id, i) => (params[`I${i}`] = { type: sql.Int, value: id }));
  const r = await executeQuery<any>(
    `UPDATE FgUnits SET Status = 'reserved', ChatOrderId = @O, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.Id
     WHERE Status = 'available' AND Id IN (${unitIds.map((_, i) => `@I${i}`).join(',')})`,
    params
  );
  if (r.length !== unitIds.length) throw new Error('Có chiếc bánh vừa được người khác đặt');
}

/** Đơn bị huỷ → chiếc quay lại bày bán; đơn hoàn thành → đã bán. */
export async function settleUnitsForOrder(orderId: number, outcome: 'release' | 'sold', user: string) {
  await ensureUnitSchema();
  await executeNonQuery(
    outcome === 'release'
      ? `UPDATE FgUnits SET Status = 'available', ChatOrderId = NULL, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
         WHERE ChatOrderId = @O AND Status = 'reserved'`
      : `UPDATE FgUnits SET Status = 'sold', UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
         WHERE ChatOrderId = @O AND Status = 'reserved'`,
    { O: { type: sql.Int, value: orderId }, U: { type: sql.NVarChar(100), value: user } }
  );
}

export async function getUnits(ids: number[]): Promise<UnitRow[]> {
  if (!ids.length) return [];
  await ensureUnitSchema();
  const params: Record<string, any> = {};
  ids.forEach((id, i) => (params[`I${i}`] = { type: sql.Int, value: id }));
  const rows = await executeQuery<any>(`SELECT * FROM FgUnits WHERE Id IN (${ids.map((_, i) => `@I${i}`).join(',')})`, params);
  return rows.map(mapUnit);
}

/** Chiếc bánh của 1 việc (kèm mã tem) — màn "ảnh bánh + mã tem" cho tổ hoàn thiện dán tem đúng chiếc. */
export interface TaskUnit {
  id: number;
  code: string;
  photoUrl: string;
  itemName: string;
  status: UnitStatus;
  stepKey: string | null;
  orderCode: string | null;
  createdAt: Date;
}

export async function listTaskUnits(taskId: number): Promise<TaskUnit[]> {
  await ensureUnitSchema();
  const rows = await executeQuery<any>(
    `SELECT u.Id, u.PhotoUrl, u.ItemName, u.Status, u.StepKey, u.CreatedAt, o.OrderCode
     FROM FgUnits u LEFT JOIN ChatOrders o ON o.Id = u.ChatOrderId
     WHERE u.TaskId = @T ORDER BY u.Id`,
    { T: { type: sql.Int, value: taskId } }
  );
  return rows.map((r) => ({
    id: Number(r.Id),
    code: unitBarcode(Number(r.Id)),
    photoUrl: r.PhotoUrl,
    itemName: r.ItemName,
    status: r.Status,
    stepKey: r.StepKey || null,
    orderCode: r.OrderCode || null,
    createdAt: r.CreatedAt,
  }));
}

/** Quản trị: danh sách chiếc (mặc định đang bày + đang giữ). */
export async function listUnits(f: { status?: 'open' | UnitStatus; menuItemId?: number; storeId?: number } = {}): Promise<UnitRow[]> {
  await ensureUnitSchema();
  const where: string[] = [];
  const params: Record<string, any> = {};
  if (f.storeId) {
    where.push('u.StoreId = @St');
    params.St = { type: sql.Int, value: f.storeId };
  }
  if (!f.status || f.status === 'open') where.push(`u.Status IN ('available','reserved')`);
  else {
    where.push('u.Status = @S');
    params.S = { type: sql.VarChar(20), value: f.status };
  }
  if (f.menuItemId) {
    where.push('u.MenuItemId = @M');
    params.M = { type: sql.Int, value: f.menuItemId };
  }
  const rows = await executeQuery<any>(
    `SELECT TOP 500 u.*, o.OrderCode FROM FgUnits u LEFT JOIN ChatOrders o ON o.Id = u.ChatOrderId
     WHERE ${where.join(' AND ')} ORDER BY u.CreatedAt DESC, u.Id DESC`,
    params
  );
  return rows.map(mapUnit);
}

/**
 * Quản trị gỡ 1 chiếc đang bày: 'sold' = đã bán tại quầy (trừ 1 kho thành phẩm), 'removed' = gỡ khỏi web
 * (hỏng / chụp nhầm — không đụng kho; muốn trừ kho thì Huỷ hàng ở Kho thành phẩm).
 */
export async function closeUnit(id: number, outcome: 'sold' | 'removed', user: string, note?: string) {
  await ensureUnitSchema();
  const r = await executeQuery<any>(
    `UPDATE FgUnits SET Status = @St, Note = @N, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.MenuItemId, INSERTED.ItemName, INSERTED.StoreId
     WHERE Id = @Id AND Status = 'available'`,
    {
      Id: { type: sql.Int, value: id },
      St: { type: sql.VarChar(20), value: outcome },
      N: { type: sql.NVarChar(300), value: String(note || '').slice(0, 300) || null },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  const u = r[0];
  if (!u) throw new Error('Chiếc bánh không còn ở trạng thái đang bày (đã có khách đặt hoặc đã gỡ)');
  if (outcome === 'sold') {
    await executeNonQuery(
      `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, RefId, Note, CreatedBy)
       VALUES (@St, @M, @N, -1, 'adjust', 'unit', @R, @Note, @U)`,
      {
        St: { type: sql.Int, value: Number(u.StoreId) || 1 },
        M: { type: sql.Int, value: Number(u.MenuItemId) },
        N: { type: sql.NVarChar(255), value: u.ItemName },
        R: { type: sql.Int, value: id },
        Note: { type: sql.NVarChar(500), value: 'Bán tại quầy (chiếc #' + id + ')' },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
  }
  await logAudit(
    user,
    user,
    'UPDATE',
    'FgUnits',
    String(id),
    `${outcome === 'sold' ? 'Bán tại quầy' : 'Gỡ khỏi web'} chiếc #${id} ${u.ItemName}`
  );
}

export interface PosUnitInfo {
  id: number;
  storeId: number;
  code: string;
  menuItemId: number;
  itemName: string;
  status: UnitStatus;
  photoUrl: string;
  createdAt: Date;
  orderId: number | null;
  orderCode: string | null;
  orderStatus: string | null;
  customerName: string | null;
  deliveryAt: Date | null;
}

/** Quét tem chiếc bánh ở POS: trạng thái chiếc + đơn web đang giữ (nếu có). */
export async function getUnitsInfo(ids: number[]): Promise<PosUnitInfo[]> {
  const clean = Array.from(new Set(ids.filter((x) => Number.isInteger(x) && x > 0))).slice(0, 200);
  if (!clean.length) return [];
  await ensureUnitSchema();
  const params: Record<string, any> = {};
  clean.forEach((id, i) => (params[`I${i}`] = { type: sql.Int, value: id }));
  const rows = await executeQuery<any>(
    `SELECT u.Id, u.StoreId, u.MenuItemId, u.ItemName, u.Status, u.PhotoUrl, u.CreatedAt, u.ChatOrderId,
            o.OrderCode, o.Status AS OrderStatus, o.CustomerName, o.DeliveryAt
     FROM FgUnits u LEFT JOIN ChatOrders o ON o.Id = u.ChatOrderId
     WHERE u.Id IN (${clean.map((_, i) => `@I${i}`).join(',')})`,
    params
  );
  const { unitBarcode } = await import('./unitCode');
  return rows.map((r) => ({
    id: Number(r.Id),
    storeId: Number(r.StoreId) || 1,
    code: unitBarcode(Number(r.Id)),
    menuItemId: Number(r.MenuItemId),
    itemName: r.ItemName,
    status: r.Status,
    photoUrl: r.PhotoUrl,
    createdAt: r.CreatedAt,
    orderId: r.ChatOrderId != null ? Number(r.ChatOrderId) : null,
    orderCode: r.OrderCode || null,
    orderStatus: r.OrderStatus || null,
    customerName: r.CustomerName || null,
    deliveryAt: r.DeliveryAt || null,
  }));
}

/**
 * Chuyển hàng: các chiếc đang bày (CHƯA có khách đặt) của món ở kho đi → kho đến, chiếc CŨ NHẤT trước, tối đa `qty` chiếc.
 * Trả Id các chiếc đã chuyển (lưu vào việc chuyển hàng để hoàn tác).
 */
export async function moveUnitsBetweenStores(
  menuItemId: number,
  qty: number,
  fromStoreId: number,
  toStoreId: number,
  note: string,
  user: string
): Promise<number[]> {
  const n = Math.floor(Number(qty) || 0);
  if (!menuItemId || n <= 0 || fromStoreId === toStoreId) return [];
  await ensureUnitSchema();
  const r = await executeQuery<any>(
    `WITH c AS (
       SELECT TOP (@N) * FROM FgUnits WHERE MenuItemId = @M AND StoreId = @From AND Status = 'available' ORDER BY CreatedAt, Id
     )
     UPDATE c SET StoreId = @To, Note = @Note, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.Id`,
    {
      N: { type: sql.Int, value: n },
      M: { type: sql.Int, value: menuItemId },
      From: { type: sql.Int, value: fromStoreId },
      To: { type: sql.Int, value: toStoreId },
      Note: { type: sql.NVarChar(300), value: note.slice(0, 300) },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  return r.map((x) => Number(x.Id));
}

/** Hoàn tác chuyển hàng: đưa các chiếc (còn đang bày) về lại kho đi. */
export async function returnUnitsToStore(unitIds: number[], storeId: number, user: string): Promise<number> {
  const ids = unitIds.map(Number).filter((x) => Number.isInteger(x) && x > 0);
  if (!ids.length) return 0;
  await ensureUnitSchema();
  return executeNonQuery(
    `UPDATE FgUnits SET StoreId = @St, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     WHERE Status = 'available' AND Id IN (${ids.join(',')})`,
    { St: { type: sql.Int, value: storeId }, U: { type: sql.NVarChar(100), value: user } }
  );
}
