/**
 * Hạn dùng bánh thành phẩm + huỷ hàng hết hạn.
 *
 * - Hạn dùng (số ngày) đặt theo món: cột `PosMenuItems.ShelfLifeDays` (NULL = dùng mặc định chung).
 *   Mặc định chung + số ngày cảnh báo trước lưu ở `ProductionSettings` key 'fg_expiry'.
 * - Quy ước: hạn N ngày = bán được trong NGÀY LÀM + (N − 1) ngày sau. Ngày cuối = ngày làm + N − 1 (giờ VN);
 *   sang ngày kế tiếp là HẾT HẠN. Cảnh báo "sắp hết hạn" khi còn ≤ warnDays ngày (0 = hôm nay là ngày cuối).
 * - Không có bảng lô riêng: lô = mỗi dòng nhập dương của FgMovements (nhập từ bếp / kiểm kê thừa), ngày làm =
 *   CreatedAt. Mọi dòng âm (giao khách, bán quầy, huỷ, kiểm kê thiếu) trừ lô CŨ NHẤT trước (FIFO) → tồn còn lại
 *   luôn là bánh mới nhất, khớp cách bày bán thực tế (bán bánh cũ trước).
 * - Huỷ hàng hết hạn = ghi 1 dòng `waste` đúng bằng số đã hết hạn của món → FIFO trừ đúng các lô hết hạn.
 * - NHIỀU CỬA HÀNG: lô tính riêng từng kho (StoreId). Lô nhận chuyển đến mang ngày làm GỐC (FgMovements.ProducedAt),
 *   xếp vào hàng đợi theo ngày làm → bánh cũ vẫn được bán / hủy trước. Dòng RefType 'transfer_loss' (hao hụt khi chuyển,
 *   cặp +/− bằng nhau chỉ để ghi sổ hủy) không tính vào lô.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureSettingsTable } from '@/lib/production/board';
import { ensureFgSchema } from '@/lib/production/finishedGoods';
import { ensureUnitSchema } from '@/lib/production/fgUnits';

export interface ExpirySettings {
  defaultDays: number;
  warnDays: number;
  /** Gửi Zalo báo hạn dùng mỗi sáng (lib/production/fgExpiryAlert.ts) */
  zaloEnabled: boolean;
  /** Giờ gửi HH:mm giờ VN */
  zaloTime: string;
  /** Tự tạo việc Hủy hàng cho bánh tới hạn mỗi tối (lib/production/wasteTasks.ts) */
  wasteAutoEnabled: boolean;
  /** Giờ quét HH:mm giờ VN (mặc định 21:00) */
  wasteAutoTime: string;
}
export const DEFAULT_EXPIRY: ExpirySettings = {
  defaultDays: 3,
  warnDays: 1,
  zaloEnabled: true,
  zaloTime: '07:00',
  wasteAutoEnabled: true,
  wasteAutoTime: '21:00',
};
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_SHELF_DAYS = 365;

export type LotStatus = 'expired' | 'near' | 'ok';

export interface FgLot {
  MenuItemId: number;
  Name: string;
  Category: string;
  Unit: string;
  CostPrice: number;
  Qty: number;
  ProducedAt: string;
  ProducedDate: string; // YYYY-MM-DD giờ VN
  LastDay: string; // ngày cuối được bán
  DaysLeft: number; // < 0 = đã hết hạn
  Status: LotStatus;
  Source: string; // mã việc bếp / 'Kiểm kê'
}

export interface FgExpiryItem {
  MenuItemId: number;
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  CostPrice: number;
  IsActive: boolean;
  ShelfLifeDays: number | null; // riêng của món (null = theo mặc định)
  EffectiveDays: number;
  OnHand: number;
  ExpiredQty: number;
  NearQty: number;
  NextLastDay: string | null; // ngày cuối của lô cũ nhất còn hạn
}

let schemaReady: Promise<void> | null = null;
export function ensureExpirySchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await Promise.all([ensureFgSchema(), ensureUnitSchema(), ensureSettingsTable()]);
      await executeNonQuery(`
        IF COL_LENGTH('PosMenuItems', 'ShelfLifeDays') IS NULL
          ALTER TABLE PosMenuItems ADD ShelfLifeDays INT NULL;`);
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const DAY = 86400000;

/** Ngày theo giờ VN (UTC+7) dạng YYYY-MM-DD. */
export function vnDate(d: Date | string): string {
  return new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);
}
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);

function clampDays(v: unknown, min: number, max: number, fallback: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export async function getExpirySettings(): Promise<ExpirySettings> {
  await ensureExpirySchema();
  const rows = await executeQuery<any>(`SELECT Value FROM ProductionSettings WHERE [Key] = 'fg_expiry'`);
  let v: any = {};
  try {
    v = rows[0]?.Value ? JSON.parse(rows[0].Value) : {};
  } catch {
    v = {};
  }
  return {
    defaultDays: clampDays(v.defaultDays, 1, MAX_SHELF_DAYS, DEFAULT_EXPIRY.defaultDays),
    warnDays: clampDays(v.warnDays, 0, 30, DEFAULT_EXPIRY.warnDays),
    zaloEnabled: typeof v.zaloEnabled === 'boolean' ? v.zaloEnabled : DEFAULT_EXPIRY.zaloEnabled,
    zaloTime: TIME_RE.test(v.zaloTime || '') ? v.zaloTime : DEFAULT_EXPIRY.zaloTime,
    wasteAutoEnabled: typeof v.wasteAutoEnabled === 'boolean' ? v.wasteAutoEnabled : DEFAULT_EXPIRY.wasteAutoEnabled,
    wasteAutoTime: TIME_RE.test(v.wasteAutoTime || '') ? v.wasteAutoTime : DEFAULT_EXPIRY.wasteAutoTime,
  };
}

export async function saveExpirySettings(input: Partial<ExpirySettings>, user: string): Promise<ExpirySettings> {
  const cur = await getExpirySettings();
  const next: ExpirySettings = {
    defaultDays: input.defaultDays === undefined ? cur.defaultDays : clampDays(input.defaultDays, 1, MAX_SHELF_DAYS, NaN),
    warnDays: input.warnDays === undefined ? cur.warnDays : clampDays(input.warnDays, 0, 30, NaN),
    zaloEnabled: input.zaloEnabled === undefined ? cur.zaloEnabled : !!input.zaloEnabled,
    zaloTime: input.zaloTime === undefined ? cur.zaloTime : String(input.zaloTime).trim(),
    wasteAutoEnabled: input.wasteAutoEnabled === undefined ? cur.wasteAutoEnabled : !!input.wasteAutoEnabled,
    wasteAutoTime: input.wasteAutoTime === undefined ? cur.wasteAutoTime : String(input.wasteAutoTime).trim(),
  };
  if (!TIME_RE.test(next.zaloTime)) throw new Error('Giờ gửi Zalo phải dạng HH:mm (vd 07:00)');
  if (!TIME_RE.test(next.wasteAutoTime)) throw new Error('Giờ tạo việc hủy hàng phải dạng HH:mm (vd 21:00)');
  if (!Number.isFinite(next.defaultDays)) throw new Error(`Hạn dùng mặc định phải từ 1 đến ${MAX_SHELF_DAYS} ngày`);
  if (!Number.isFinite(next.warnDays)) throw new Error('Số ngày cảnh báo trước phải từ 0 đến 30');
  await executeNonQuery(
    `MERGE ProductionSettings AS t USING (SELECT 'fg_expiry' AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('fg_expiry', @V, @U, SYSUTCDATETIME());`,
    { V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(next) }, U: { type: sql.NVarChar(100), value: user } }
  );
  if (JSON.stringify(next) !== JSON.stringify(cur)) {
    await logAudit(
      user,
      user,
      'UPDATE',
      'ProductionSettings',
      'fg_expiry',
      `Hạn dùng thành phẩm: mặc định ${cur.defaultDays} → ${next.defaultDays} ngày, cảnh báo trước ${cur.warnDays} → ${next.warnDays} ngày, Zalo mỗi sáng ${
        cur.zaloEnabled ? cur.zaloTime : 'tắt'
      } → ${next.zaloEnabled ? next.zaloTime : 'tắt'}, tự tạo việc hủy hàng ${cur.wasteAutoEnabled ? cur.wasteAutoTime : 'tắt'} → ${
        next.wasteAutoEnabled ? next.wasteAutoTime : 'tắt'
      }`
    );
  }
  return next;
}

/** Đặt hạn dùng riêng cho 1 món, hoặc cả 1 nhóm (category). days = null → về mặc định. */
export async function setShelfLife(
  target: { menuItemId?: number; category?: string },
  days: number | null,
  user: string
): Promise<number> {
  await ensureExpirySchema();
  let value: number | null = null;
  if (days !== null && days !== undefined && String(days) !== '') {
    value = clampDays(days, 1, MAX_SHELF_DAYS, NaN);
    if (!Number.isFinite(value)) throw new Error(`Hạn dùng phải từ 1 đến ${MAX_SHELF_DAYS} ngày`);
  }
  let n = 0;
  if (target.menuItemId) {
    n = await executeNonQuery(`UPDATE PosMenuItems SET ShelfLifeDays = @D WHERE Id = @Id`, {
      D: { type: sql.Int, value },
      Id: { type: sql.Int, value: Number(target.menuItemId) },
    });
  } else if (target.category !== undefined) {
    n = await executeNonQuery(`UPDATE PosMenuItems SET ShelfLifeDays = @D WHERE ISNULL(Category, '') = @C`, {
      D: { type: sql.Int, value },
      C: { type: sql.NVarChar(255), value: String(target.category) },
    });
  } else {
    throw new Error('Thiếu món hoặc nhóm cần đặt hạn dùng');
  }
  await logAudit(
    user,
    user,
    'UPDATE',
    'PosMenuItems',
    target.menuItemId ? String(target.menuItemId) : `category:${target.category}`,
    `Hạn dùng ${target.menuItemId ? 'món #' + target.menuItemId : 'nhóm "' + target.category + '"'} → ${
      value === null ? 'theo mặc định' : value + ' ngày'
    } (${n} món)`
  );
  return n;
}

export type OpenLot = { qty: number; at: Date; source: string };

/**
 * Lô còn tồn của 1 kho theo món (cũ nhất trước). Dòng dương = 1 lô (ngày làm = ProducedAt ?? CreatedAt, xếp theo ngày làm);
 * dòng âm trừ lô CŨ NHẤT trước.
 */
export async function computeLotQueues(storeId: number, menuItemIds?: number[]): Promise<Map<number, OpenLot[]>> {
  await ensureExpirySchema();
  const only = menuItemIds?.length ? Array.from(new Set(menuItemIds.map(Number).filter((n) => n > 0))) : null;
  const moves = await executeQuery<any>(
    `SELECT Id, MenuItemId, Qty, Kind, RefCode, CreatedAt, ProducedAt FROM FgMovements
     WHERE StoreId = @St AND ISNULL(RefType, '') <> 'transfer_loss'
       ${only ? `AND MenuItemId IN (${only.join(',')})` : ''}
     ORDER BY CreatedAt, Id`,
    { St: { type: sql.Int, value: storeId } }
  );
  const queues = new Map<number, OpenLot[]>();
  for (const m of moves) {
    const id = Number(m.MenuItemId);
    const qty = Number(m.Qty) || 0;
    if (!queues.has(id)) queues.set(id, []);
    const q = queues.get(id)!;
    if (qty > 0) {
      const lot: OpenLot = {
        qty,
        at: new Date(m.ProducedAt || m.CreatedAt),
        source: m.RefCode || (m.Kind === 'adjust' ? 'Kiểm kê' : ''),
      };
      // Lô chuyển đến có thể cũ hơn lô đang có → chèn đúng chỗ theo ngày làm
      let k = q.length;
      while (k > 0 && q[k - 1].at.getTime() > lot.at.getTime()) k--;
      q.splice(k, 0, lot);
    } else if (qty < 0) {
      let need = -qty;
      while (need > 1e-9 && q.length) {
        const take = Math.min(need, q[0].qty);
        q[0].qty = round3(q[0].qty - take);
        need = round3(need - take);
        if (q[0].qty <= 1e-9) q.shift();
      }
      // Xuất nhiều hơn số đã nhập (tồn âm) → không còn lô; phần thiếu bỏ qua
    }
  }
  return queues;
}

/** Tính các lô còn tồn (FIFO) + tổng hợp hạn dùng theo món của 1 kho. */
export async function computeFgExpiry(storeId: number): Promise<{
  settings: ExpirySettings;
  today: string;
  items: FgExpiryItem[];
  lots: FgLot[];
}> {
  await ensureExpirySchema();
  const [settings, menu, queues] = await Promise.all([
    getExpirySettings(),
    executeQuery<any>(`SELECT Id, Code, Name, Category, Unit, CostPrice, IsActive, ShelfLifeDays FROM PosMenuItems`),
    computeLotQueues(storeId),
  ]);
  const today = vnDate(new Date());

  const items: FgExpiryItem[] = [];
  const lots: FgLot[] = [];
  for (const r of menu) {
    const id = Number(r.Id);
    const custom = r.ShelfLifeDays === null || r.ShelfLifeDays === undefined ? null : Number(r.ShelfLifeDays);
    const days = custom && custom > 0 ? custom : settings.defaultDays;
    const q = queues.get(id) || [];
    const item: FgExpiryItem = {
      MenuItemId: id,
      Code: r.Code || '',
      Name: r.Name,
      Category: r.Category || '',
      Unit: r.Unit || '',
      CostPrice: Number(r.CostPrice) || 0,
      IsActive: !!r.IsActive,
      ShelfLifeDays: custom,
      EffectiveDays: days,
      OnHand: 0,
      ExpiredQty: 0,
      NearQty: 0,
      NextLastDay: null,
    };
    for (const l of q) {
      if (l.qty <= 1e-9) continue;
      const produced = vnDate(l.at);
      const lastDay = addDays(produced, days - 1);
      const daysLeft = diffDays(lastDay, today);
      const status: LotStatus = daysLeft < 0 ? 'expired' : daysLeft <= settings.warnDays ? 'near' : 'ok';
      item.OnHand = round3(item.OnHand + l.qty);
      if (status === 'expired') item.ExpiredQty = round3(item.ExpiredQty + l.qty);
      else {
        if (status === 'near') item.NearQty = round3(item.NearQty + l.qty);
        if (!item.NextLastDay) item.NextLastDay = lastDay;
      }
      lots.push({
        MenuItemId: id,
        Name: item.Name,
        Category: item.Category,
        Unit: item.Unit,
        CostPrice: item.CostPrice,
        Qty: l.qty,
        ProducedAt: l.at.toISOString(),
        ProducedDate: produced,
        LastDay: lastDay,
        DaysLeft: daysLeft,
        Status: status,
        Source: l.source,
      });
    }
    items.push(item);
  }
  lots.sort((a, b) => a.DaysLeft - b.DaysLeft || a.Name.localeCompare(b.Name, 'vi'));
  return { settings, today, items, lots };
}

/** Số lượng đã hết hạn theo món (web shop trừ ra, không bán bánh hết hạn). */
export async function getExpiredQtyByItem(storeId: number): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  try {
    const { items } = await computeFgExpiry(storeId);
    for (const i of items) if (i.ExpiredQty > 0) m.set(i.MenuItemId, i.ExpiredQty);
  } catch (e) {
    console.error('[fg-expiry] tính hàng hết hạn lỗi', e);
  }
  return m;
}

/** Id các chiếc bánh đang bày (FgUnits available) đã quá hạn dùng của món. */
export async function getExpiredUnitIds(storeId: number, menuItemIds?: number[]): Promise<number[]> {
  await ensureExpirySchema();
  const settings = await getExpirySettings();
  const rows = await executeQuery<any>(
    `SELECT u.Id, u.MenuItemId, u.CreatedAt, m.ShelfLifeDays
     FROM FgUnits u LEFT JOIN PosMenuItems m ON m.Id = u.MenuItemId
     WHERE u.Status = 'available' AND u.StoreId = @St`,
    { St: { type: sql.Int, value: storeId } }
  );
  const today = vnDate(new Date());
  const only = menuItemIds?.length ? new Set(menuItemIds) : null;
  return rows
    .filter((r) => !only || only.has(Number(r.MenuItemId)))
    .filter((r) => {
      const days = Number(r.ShelfLifeDays) > 0 ? Number(r.ShelfLifeDays) : settings.defaultDays;
      return diffDays(addDays(vnDate(r.CreatedAt), days - 1), today) < 0;
    })
    .map((r) => Number(r.Id));
}

// Chạy tuần tự trong process → bấm "Huỷ hàng hết hạn" 2 lần không ghi huỷ 2 lần
let wasteLock: Promise<unknown> = Promise.resolve();

/**
 * Huỷ toàn bộ hàng đã hết hạn (của các món chỉ định, hoặc tất cả). Ghi 1 dòng `waste` / món, gỡ các chiếc đang bày
 * đã hết hạn khỏi web. Trả danh sách đã huỷ.
 */
export function wasteExpired(storeId: number, menuItemIds: number[] | undefined, user: string, note?: string) {
  const run = wasteLock.then(async () => {
    const { items } = await computeFgExpiry(storeId);
    const only = menuItemIds?.length ? new Set(menuItemIds.map(Number)) : null;
    const targets = items.filter((i) => i.ExpiredQty > 0 && (!only || only.has(i.MenuItemId)));
    const reason = (String(note || '').trim() || 'Hết hạn sử dụng').slice(0, 450);
    const done: { MenuItemId: number; Name: string; Qty: number; Value: number }[] = [];
    for (const i of targets) {
      await executeNonQuery(
        `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, Note, CreatedBy)
         VALUES (@St, @M, @N, @Q, 'waste', 'expired', @Note, @U)`,
        {
          St: { type: sql.Int, value: storeId },
          M: { type: sql.Int, value: i.MenuItemId },
          N: { type: sql.NVarChar(255), value: i.Name.slice(0, 255) },
          Q: { type: sql.Decimal(18, 3), value: -i.ExpiredQty },
          Note: { type: sql.NVarChar(500), value: `${reason} (quá ${i.EffectiveDays} ngày)` },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
      done.push({ MenuItemId: i.MenuItemId, Name: i.Name, Qty: i.ExpiredQty, Value: i.ExpiredQty * i.CostPrice });
    }

    const unitIds = await getExpiredUnitIds(storeId, targets.length ? targets.map((t) => t.MenuItemId) : menuItemIds);
    let unitsRemoved = 0;
    if (unitIds.length) {
      unitsRemoved = await executeNonQuery(
        `UPDATE FgUnits SET Status = 'removed', Note = N'Hết hạn sử dụng', UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
         WHERE Status = 'available' AND Id IN (${unitIds.map((id) => Number(id)).join(',')})`,
        { U: { type: sql.NVarChar(100), value: user } }
      );
    }

    if (done.length || unitsRemoved) {
      await logAudit(
        user,
        user,
        'UPDATE',
        'FgMovements',
        'waste_expired',
        `Huỷ hàng hết hạn: ${done.map((d) => `${d.Qty} ${d.Name}`).join(', ') || '—'}${
          unitsRemoved ? ` · gỡ ${unitsRemoved} chiếc khỏi web` : ''
        }`
      );
    }
    return { wasted: done, unitsRemoved };
  });
  wasteLock = run.catch(() => undefined);
  return run;
}
