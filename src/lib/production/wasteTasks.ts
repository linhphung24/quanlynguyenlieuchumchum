/**
 * Hủy hàng bằng công việc (loại việc 'waste', quy trình "Hủy hàng").
 *
 * - Mỗi tối (mặc định 21:00 giờ VN, cấu hình ở Kho thành phẩm → Cài đặt hạn dùng: `wasteAutoEnabled` / `wasteAutoTime`)
 *   quét toàn bộ kho thành phẩm: lô đã hết hạn + lô có HÔM NAY là ngày cuối được bán (mai hết hạn) → tạo 1 việc Hủy hàng
 *   (WasteType 'expired') giao Tổ bán hàng. Món đã nằm trong việc hủy đang mở (chưa trừ kho) thì trừ ra → không tạo trùng.
 * - Hàng hỏng chưa tới hạn: nhân viên tạo việc Hủy hàng trên app (WasteType 'damaged', bắt buộc lý do).
 * - Kho chỉ bị trừ ở bước "giảm kho" của quy trình → ghi FgMovements Kind 'waste' (sổ hủy hàng), gỡ chiếc bày trên web.
 * - Lịch: bộ hẹn giờ trong server (zaloAlertScheduler, mỗi phút) + crontab dự phòng gọi `runScheduledWasteScan`.
 *   "Giành" mốc ngày bằng UPDATE có điều kiện (key 'fg_waste_auto_last') → 1 lần / ngày dù nhiều nguồn gọi.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { computeFgExpiry, getExpirySettings, type FgLot } from './fgExpiry';
import { ensureSettingsTable } from './board';
import { WorkflowStep, ensureWorkflowSchema } from './workflows';
import { vnNow } from '@/lib/services/zaloAlertService';

const LAST_KEY = 'fg_waste_auto_last';
const STATUS_KEY = 'fg_waste_auto_status';
const MIGR_KEY = 'migr_waste_group';
/** Trễ tối đa sau giờ quét vẫn chạy (server khởi động lại muộn) */
const GRACE_MINUTES = 120;
export const AUTO_WASTE_USER = 'Hệ thống (hết hạn)';

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const qtyStr = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/**
 * Bảo đảm có Tổ bán hàng + (1 lần) gắn các bước của quy trình Hủy hàng mặc định cho Tổ bán hàng.
 * Admin sửa lại tổ sau đó không bị ghi đè. Trả Id Tổ bán hàng (null nếu không tạo được).
 */
export async function ensureWasteSetup(user = 'system'): Promise<number | null> {
  await Promise.all([ensureWorkflowSchema(), ensureSettingsTable()]);
  const { ensureSalesGroupId } = await import('@/lib/shop/settings');
  const groupId = await ensureSalesGroupId(user);
  if (!groupId) return null;
  const done = await executeQuery<any>(`SELECT 1 AS X FROM ProductionSettings WHERE [Key] = '${MIGR_KEY}'`);
  if (done.length) return groupId;
  const rows = await executeQuery<any>(`SELECT Id, Steps FROM ProductionWorkflows WHERE Kind = 'waste'`);
  for (const r of rows) {
    let steps: WorkflowStep[] = [];
    try {
      steps = JSON.parse(r.Steps || '[]');
    } catch {
      continue;
    }
    if (!steps.length || steps.some((s) => s.groupId)) continue;
    await executeNonQuery(`UPDATE ProductionWorkflows SET Steps = @S, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
      Id: { type: sql.Int, value: r.Id },
      S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(steps.map((s) => ({ ...s, groupId }))) },
      U: { type: sql.NVarChar(100), value: user },
    });
  }
  await executeNonQuery(
    `IF NOT EXISTS (SELECT 1 FROM ProductionSettings WHERE [Key] = '${MIGR_KEY}')
       INSERT INTO ProductionSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('${MIGR_KEY}', '1', @U, SYSUTCDATETIME())`,
    { U: { type: sql.NVarChar(100), value: user } }
  );
  return groupId;
}

/**
 * Số lượng theo món đang nằm trong việc Hủy hàng CHƯA trừ kho (chưa huỷ việc, chưa có dòng sổ hủy của việc).
 * Dùng để: không tạo trùng việc hủy; web shop không bán hàng đang chờ hủy.
 */
export async function getPendingWasteByItem(storeId: number): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  let rows: any[] = [];
  try {
    rows = await executeQuery<any>(
      `SELECT t.Items FROM ProductionTasks t
       WHERE t.Kind = 'waste' AND t.Status <> 'cancelled' AND t.StoreId = @St
         AND NOT EXISTS (SELECT 1 FROM FgMovements f WHERE f.RefType = 'task' AND f.RefId = t.Id AND f.Kind = 'waste')`,
      { St: { type: sql.Int, value: storeId } }
    );
  } catch (e: any) {
    if (/ProductionTasks|FgMovements/i.test(String(e?.message))) return m; // chưa có bảng
    throw e;
  }
  for (const r of rows) {
    let items: any[] = [];
    try {
      items = JSON.parse(r.Items || '[]');
    } catch {
      items = [];
    }
    for (const i of items) {
      const id = Number(i?.menuItemId);
      const qty = Number(i?.qty) || 0;
      if (id > 0 && qty > 0) m.set(id, round3((m.get(id) || 0) + qty));
    }
  }
  return m;
}

export interface WasteScanResult {
  task: { Id: number; Code: string; Title: string } | null;
  items: { name: string; qty: number; unit: string }[];
  message: string;
}

/**
 * Quét bánh tới hạn (đã hết hạn + hôm nay là ngày cuối) → tạo 1 việc Hủy hàng cho phần chưa có việc hủy.
 * Không có gì cần hủy → không tạo việc.
 */
export async function scanAndCreateWasteTask(storeId: number, user = AUTO_WASTE_USER): Promise<WasteScanResult> {
  const [{ lots, today }, pending] = await Promise.all([computeFgExpiry(storeId), getPendingWasteByItem(storeId)]);
  const due = lots.filter((l) => l.DaysLeft <= 0 && l.Qty > 0);
  const byItem = new Map<number, { name: string; unit: string; qty: number; lots: FgLot[] }>();
  for (const l of due) {
    const g = byItem.get(l.MenuItemId) || { name: l.Name, unit: l.Unit, qty: 0, lots: [] };
    g.qty = round3(g.qty + l.Qty);
    g.lots.push(l);
    byItem.set(l.MenuItemId, g);
  }
  const items: { name: string; qty: number; unit?: string; menuItemId: number }[] = [];
  const lines: string[] = [];
  for (const [menuItemId, g] of Array.from(byItem.entries())) {
    const qty = round3(g.qty - (pending.get(menuItemId) || 0));
    if (qty <= 0) continue;
    items.push({ name: g.name, qty, unit: g.unit || undefined, menuItemId });
    const lotText = g.lots
      .map((l) => `làm ${ddmm(l.ProducedDate)}, ${l.DaysLeft < 0 ? `hết hạn từ ${ddmm(addDay(l.LastDay))}` : `hạn cuối hôm nay ${ddmm(l.LastDay)}`}`)
      .join('; ');
    lines.push(`• ${g.name}: ${qtyStr(qty)}${g.unit ? ' ' + g.unit : ''} (${lotText})`);
  }
  if (!items.length) {
    return { task: null, items: [], message: due.length ? 'Hàng tới hạn đã có việc hủy đang mở' : 'Không có bánh tới hạn cần hủy' };
  }
  items.sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const { createWasteTask } = await import('./tasks');
  const dueAt = new Date(Date.now() + 60 * 60000);
  const task = await createWasteTask(
    {
      kind: 'waste',
      storeId,
      wasteType: 'expired',
      title: `Hủy hàng hết hạn ${ddmm(today)} · ${items.length} món`,
      detail: `Hết hạn sử dụng — hệ thống tự quét tối ${ddmm(today)}\n${lines.join('\n')}`,
      items,
      dueAt: dueAt.toISOString(),
      priority: 2,
    },
    user
  );
  return {
    task: task ? { Id: task.Id, Code: task.Code, Title: task.Title } : null,
    items: items.map((i) => ({ name: i.name, qty: i.qty, unit: i.unit || '' })),
    message: `Đã tạo việc ${task?.Code}: ${items.length} món cần hủy`,
  };
}

/** Quét mọi kho đang dùng (cửa hàng + xưởng): mỗi kho có hàng tới hạn → 1 việc Hủy hàng giao tổ bán hàng của kho đó. */
export async function scanAllStores(user = AUTO_WASTE_USER): Promise<{ message: string; codes: string[]; results: (WasteScanResult & { storeName: string })[] }> {
  const { listStores } = await import('@/lib/stores');
  const stores = await listStores();
  const results: (WasteScanResult & { storeName: string })[] = [];
  const errors: string[] = [];
  for (const st of stores) {
    try {
      results.push({ ...(await scanAndCreateWasteTask(st.Id, user)), storeName: st.Name });
    } catch (e) {
      errors.push(`${st.Name}: ${(e as Error).message}`);
    }
  }
  const created = results.filter((r) => r.task);
  const multi = stores.length > 1;
  const message = [
    created.length
      ? created.map((r) => (multi ? `${r.storeName}: ${r.message}` : r.message)).join(' · ')
      : results[0]?.message || 'Không có bánh tới hạn cần hủy',
    ...errors,
  ].join(' · ');
  if (errors.length && !created.length) throw new Error(errors.join(' · '));
  return { message, codes: created.map((r) => r.task!.Code), results };
}

function addDay(ymd: string) {
  return new Date(Date.parse(ymd + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
}

async function saveStatus(v: { at: string; ok: boolean; message: string; taskCode?: string | null }) {
  await executeNonQuery(
    `MERGE ProductionSettings AS t USING (SELECT '${STATUS_KEY}' AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedBy = 'system', UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('${STATUS_KEY}', @V, 'system', SYSUTCDATETIME());`,
    { V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(v) } }
  ).catch(() => {});
}

export async function getWasteScanStatus(): Promise<{ at: string; ok: boolean; message: string; taskCode?: string | null } | null> {
  await ensureSettingsTable();
  const rows = await executeQuery<any>(`SELECT Value FROM ProductionSettings WHERE [Key] = '${STATUS_KEY}'`);
  try {
    return rows[0]?.Value ? JSON.parse(rows[0].Value) : null;
  } catch {
    return null;
  }
}

/** Gọi mỗi phút (scheduler) / crontab: tới giờ quét thì tạo việc hủy hàng, 1 lần / ngày. */
export async function runScheduledWasteScan(source = 'scheduler'): Promise<{ skipped: boolean; message: string }> {
  const settings = await getExpirySettings();
  if (!settings.wasteAutoEnabled) return { skipped: true, message: 'Tự tạo việc hủy hàng đang tắt' };
  const now = vnNow();
  const nowMin = Number(now.hh) * 60 + Number(now.mm);
  const at = Number(settings.wasteAutoTime.slice(0, 2)) * 60 + Number(settings.wasteAutoTime.slice(3, 5));
  if (nowMin < at || nowMin - at > GRACE_MINUTES) return { skipped: true, message: 'Chưa tới giờ quét hàng hủy' };

  const day = `${now.y}-${now.m}-${now.d}`;
  await ensureSettingsTable();
  await executeNonQuery(
    `IF NOT EXISTS (SELECT 1 FROM ProductionSettings WHERE [Key] = '${LAST_KEY}')
       INSERT INTO ProductionSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('${LAST_KEY}', '', 'system', SYSUTCDATETIME());`
  );
  const claimed = await executeNonQuery(
    `UPDATE ProductionSettings SET Value = @D, UpdatedBy = @Src, UpdatedAt = SYSUTCDATETIME()
     WHERE [Key] = '${LAST_KEY}' AND (Value IS NULL OR Value < @D)`,
    { D: { type: sql.NVarChar(sql.MAX), value: day }, Src: { type: sql.NVarChar(100), value: source } }
  );
  if (!claimed) return { skipped: true, message: 'Hôm nay đã quét hàng hủy' };

  try {
    const r = await scanAllStores();
    await saveStatus({ at: new Date().toISOString(), ok: true, message: r.message, taskCode: r.codes.join(', ') || null });
    return { skipped: false, message: r.message };
  } catch (e) {
    const message = (e as Error).message || 'Lỗi tạo việc hủy hàng';
    await saveStatus({ at: new Date().toISOString(), ok: false, message });
    throw e;
  }
}

export interface WasteTaskRow {
  Id: number;
  Code: string;
  Title: string;
  Detail: string;
  WasteType: 'expired' | 'damaged' | null;
  Status: string;
  Items: { name: string; qty: number; unit?: string; menuItemId?: number | null }[];
  Photos: { id: string; url: string; name: string }[];
  CreatedBy: string;
  CreatedAt: string;
  /** Đã trừ kho (ghi sổ hủy) — null = còn chờ hủy */
  DisposedBy: string | null;
  DisposedAt: string | null;
  DisposedQty: number;
  AssignedGroupName: string | null;
}

/** Lịch sử việc Hủy hàng theo ngày tạo (giờ VN), kèm ảnh các bước + người / lúc trừ kho. */
export async function listWasteTasks(f: { storeId?: number | null; from?: string | null; to?: string | null; status?: 'pending' | 'done' | 'cancelled' | null }) {
  const where: string[] = [`t.Kind = 'waste'`];
  const params: Record<string, { type: any; value: any }> = {};
  if (f.storeId) {
    where.push('t.StoreId = @St');
    params.St = { type: sql.Int, value: f.storeId };
  }
  const day = 'CAST(DATEADD(HOUR, 7, t.CreatedAt) AS DATE)';
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) {
    where.push(`${day} >= @From`);
    params.From = { type: sql.Date, value: f.from };
  }
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) {
    where.push(`${day} <= @To`);
    params.To = { type: sql.Date, value: f.to };
  }
  let rows: any[] = [];
  try {
    rows = await executeQuery<any>(
      `SELECT TOP 500 t.Id, t.Code, t.Title, t.Detail, t.WasteType, t.Status, t.Items, t.StepLog, t.CreatedBy, t.CreatedAt,
              g.Name AS GroupName, w.DisposedBy, w.DisposedAt, ISNULL(w.Qty, 0) AS DisposedQty
       FROM ProductionTasks t
       LEFT JOIN ProductionGroups g ON g.Id = t.AssignedGroupId
       OUTER APPLY (
         SELECT MAX(f.CreatedBy) AS DisposedBy, MAX(f.CreatedAt) AS DisposedAt, -SUM(f.Qty) AS Qty
         FROM FgMovements f WHERE f.RefType = 'task' AND f.RefId = t.Id AND f.Kind = 'waste'
         HAVING COUNT(*) > 0
       ) w
       WHERE ${where.join(' AND ')}
       ORDER BY t.Id DESC`,
      params
    );
  } catch (e: any) {
    if (/WasteType|ProductionGroups|FgMovements/i.test(String(e?.message))) return [];
    throw e;
  }
  const parse = <T>(s: string | null, fb: T): T => {
    try {
      return s ? (JSON.parse(s) as T) : fb;
    } catch {
      return fb;
    }
  };
  const list: WasteTaskRow[] = rows.map((r) => ({
    Id: Number(r.Id),
    Code: r.Code,
    Title: r.Title,
    Detail: r.Detail || '',
    WasteType: r.WasteType || null,
    Status: r.Status,
    Items: parse(r.Items, []),
    Photos: parse<{ photos?: { id: string; url: string; name: string }[] }[]>(r.StepLog, []).flatMap((e) => e.photos || []),
    CreatedBy: r.CreatedBy,
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : '',
    DisposedBy: r.DisposedBy || null,
    DisposedAt: r.DisposedAt ? new Date(r.DisposedAt).toISOString() : null,
    DisposedQty: Number(r.DisposedQty) || 0,
    AssignedGroupName: r.GroupName || null,
  }));
  if (f.status === 'pending') return list.filter((x) => x.Status !== 'cancelled' && !x.DisposedAt);
  if (f.status === 'done') return list.filter((x) => !!x.DisposedAt);
  if (f.status === 'cancelled') return list.filter((x) => x.Status === 'cancelled');
  return list;
}
