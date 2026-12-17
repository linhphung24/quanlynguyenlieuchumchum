/**
 * Tem chờ in từ quy trình sản xuất: bước có `printLabels` (workflows.ts → isLabelStep) xong → 1 phiếu tem chờ in
 * (bảng LabelPrintJobs) ở cửa hàng nhận bánh. Quầy mở POS → In tem mã vạch → "Tem chờ in" → In → đánh dấu đã in.
 *
 * - Số tem = số bánh của việc (làm tròn), theo từng món Menu bán. Món ngoài Menu bán → không có mã vạch → bỏ qua (cảnh báo).
 * - Bước "chụp từng chiếc": các chiếc vừa tạo (FgUnits) có tem RIÊNG mã chiếc (U0000123) thay cho tem theo món.
 * - NSX = ngày xong bước (giờ VN). 1 phiếu / (việc, bước) — unique index → bấm lại không đẩy 2 lần.
 * - Hoàn tác bước / huỷ việc → xoá phiếu CHƯA in (đã in thì giữ lại để biết tem đã dán).
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';

export interface LabelJobItem {
  menuItemId: number;
  name: string;
  qty: number;
  /** Bước chụp từng chiếc: Id các chiếc FgUnits (mỗi chiếc 1 tem mã chiếc) */
  unitIds?: number[];
}

export interface LabelJob {
  Id: number;
  StoreId: number;
  TaskId: number;
  TaskCode: string;
  TaskTitle: string;
  StepKey: string;
  StepLabel: string;
  Items: LabelJobItem[];
  TotalLabels: number;
  ProducedDate: string;
  Status: 'pending' | 'printed' | 'dismissed';
  CreatedBy: string | null;
  CreatedAt: string | null;
  PrintedBy: string | null;
  PrintedAt: string | null;
}

let schemaReady: Promise<void> | null = null;
export function ensureLabelJobSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('LabelPrintJobs') IS NULL
      BEGIN
        CREATE TABLE LabelPrintJobs (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          StoreId INT NOT NULL CONSTRAINT DF_LabelPrintJobs_Store DEFAULT 1,
          TaskId INT NOT NULL,
          TaskCode NVARCHAR(50) NULL,
          TaskTitle NVARCHAR(255) NULL,
          StepKey VARCHAR(40) NOT NULL,
          StepLabel NVARCHAR(60) NULL,
          Items NVARCHAR(MAX) NOT NULL,
          TotalLabels INT NOT NULL,
          ProducedDate DATE NOT NULL,
          Status VARCHAR(12) NOT NULL CONSTRAINT DF_LabelPrintJobs_Status DEFAULT 'pending',
          CreatedBy NVARCHAR(100) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_LabelPrintJobs_CreatedAt DEFAULT SYSUTCDATETIME(),
          PrintedBy NVARCHAR(100) NULL,
          PrintedAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_LabelPrintJobs_TaskStep ON LabelPrintJobs (TaskId, StepKey);
        CREATE INDEX IX_LabelPrintJobs_Store ON LabelPrintJobs (StoreId, Status, CreatedAt);
      END`)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

const parseItems = (s: unknown): LabelJobItem[] => {
  try {
    const v = typeof s === 'string' ? JSON.parse(s) : s;
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const iso = (v: any) => (v ? new Date(v).toISOString() : null);
const ymd = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : '');

function mapJob(r: any): LabelJob {
  return {
    Id: Number(r.Id),
    StoreId: Number(r.StoreId) || 1,
    TaskId: Number(r.TaskId),
    TaskCode: r.TaskCode || '',
    TaskTitle: r.TaskTitle || '',
    StepKey: r.StepKey,
    StepLabel: r.StepLabel || '',
    Items: parseItems(r.Items),
    TotalLabels: Number(r.TotalLabels) || 0,
    ProducedDate: ymd(r.ProducedDate),
    Status: r.Status,
    CreatedBy: r.CreatedBy || null,
    CreatedAt: iso(r.CreatedAt),
    PrintedBy: r.PrintedBy || null,
    PrintedAt: iso(r.PrintedAt),
  };
}

/**
 * Tạo phiếu tem chờ in cho (việc, bước). Trả số tem + cảnh báo (món ngoài Menu bán); null = không có tem nào / đã có phiếu.
 * Không ném lỗi.
 */
export async function createLabelJob(
  task: { Id: number; Code: string; Title: string; Items: { name: string; qty: number; menuItemId?: number | null }[] },
  step: { key: string; label: string },
  storeId: number,
  user: string,
  units: { id: number; menuItemId: number }[] = []
): Promise<{ total: number; skipped: string[] } | null> {
  try {
    await ensureLabelJobSchema();
    const skipped: string[] = [];
    const byItem = new Map<number, LabelJobItem>();
    for (const i of task.Items) {
      const qty = Math.round(Number(i.qty) || 0);
      if (qty <= 0) continue;
      if (!i.menuItemId) {
        skipped.push(i.name);
        continue;
      }
      const id = Number(i.menuItemId);
      const cur = byItem.get(id);
      if (cur) cur.qty += qty;
      else byItem.set(id, { menuItemId: id, name: i.name, qty });
    }
    for (const u of units) {
      const it = byItem.get(u.menuItemId);
      if (!it) continue;
      it.unitIds = [...(it.unitIds || []), u.id];
    }
    const items = Array.from(byItem.values());
    const total = items.reduce((s, i) => s + i.qty, 0);
    if (!total) return skipped.length ? { total: 0, skipped } : null;
    const r = await executeQuery<{ Id: number }>(
      `INSERT INTO LabelPrintJobs (StoreId, TaskId, TaskCode, TaskTitle, StepKey, StepLabel, Items, TotalLabels, ProducedDate, CreatedBy)
       OUTPUT INSERTED.Id
       SELECT @St, @T, @C, @Ti, @K, @L, @I, @N, CAST(DATEADD(HOUR, 7, SYSUTCDATETIME()) AS DATE), @U
       WHERE NOT EXISTS (SELECT 1 FROM LabelPrintJobs WHERE TaskId = @T AND StepKey = @K)`,
      {
        St: { type: sql.Int, value: storeId || 1 },
        T: { type: sql.Int, value: task.Id },
        C: { type: sql.NVarChar(50), value: task.Code },
        Ti: { type: sql.NVarChar(255), value: (task.Title || '').slice(0, 255) },
        K: { type: sql.VarChar(40), value: step.key },
        L: { type: sql.NVarChar(60), value: (step.label || '').slice(0, 60) },
        I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(items) },
        N: { type: sql.Int, value: total },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
    return r.length ? { total, skipped } : null;
  } catch (e) {
    console.error('[label-jobs] tạo phiếu tem lỗi', e);
    return null;
  }
}

/** Hoàn tác bước / huỷ việc: xoá phiếu tem CHƯA in (stepKeys bỏ trống = mọi bước). Trả số phiếu đã xoá. */
export async function removePendingLabelJobs(taskId: number, stepKeys?: string[]): Promise<number> {
  try {
    await ensureLabelJobSchema();
    if (stepKeys && !stepKeys.length) return 0;
    const params: Record<string, { type: any; value: any }> = { T: { type: sql.Int, value: taskId } };
    const keys = (stepKeys || []).map((k, i) => {
      params[`K${i}`] = { type: sql.VarChar(40), value: k };
      return `@K${i}`;
    });
    const r = await executeQuery<any>(
      `DELETE FROM LabelPrintJobs OUTPUT DELETED.Id
       WHERE TaskId = @T AND Status <> 'printed' ${keys.length ? `AND StepKey IN (${keys.join(',')})` : ''}`,
      params
    );
    return r.length;
  } catch (e) {
    console.error('[label-jobs] xoá phiếu tem lỗi', e);
    return 0;
  }
}

/** Danh sách phiếu tem của cửa hàng. status 'pending' (mặc định) | 'done' (đã in / bỏ qua trong `days` ngày) */
export async function listLabelJobs(storeId: number, status: 'pending' | 'done' = 'pending', days = 3): Promise<LabelJob[]> {
  await ensureLabelJobSchema();
  const rows = await executeQuery<any>(
    status === 'pending'
      ? `SELECT TOP 200 * FROM LabelPrintJobs WHERE StoreId = @St AND Status = 'pending' ORDER BY CreatedAt`
      : `SELECT TOP 200 * FROM LabelPrintJobs WHERE StoreId = @St AND Status <> 'pending'
           AND ISNULL(PrintedAt, CreatedAt) >= DATEADD(DAY, -@D, SYSUTCDATETIME()) ORDER BY ISNULL(PrintedAt, CreatedAt) DESC`,
    { St: { type: sql.Int, value: storeId || 1 }, D: { type: sql.Int, value: Math.min(90, Math.max(1, days)) } }
  );
  return rows.map(mapJob);
}

export async function countPendingLabelJobs(storeId: number): Promise<{ jobs: number; labels: number }> {
  await ensureLabelJobSchema();
  const r = await executeQuery<any>(
    `SELECT COUNT(*) AS N, ISNULL(SUM(TotalLabels), 0) AS L FROM LabelPrintJobs WHERE StoreId = @St AND Status = 'pending'`,
    { St: { type: sql.Int, value: storeId || 1 } }
  );
  return { jobs: Number(r[0]?.N) || 0, labels: Number(r[0]?.L) || 0 };
}

/** Đánh dấu đã in / bỏ qua / mở lại. Chỉ phiếu của cửa hàng đang chọn. Trả số phiếu đã đổi. */
export async function setLabelJobsStatus(
  ids: number[],
  status: 'printed' | 'dismissed' | 'pending',
  storeId: number,
  user: string
): Promise<number> {
  await ensureLabelJobSchema();
  const clean = Array.from(new Set(ids.map(Number).filter((x) => x > 0))).slice(0, 200);
  if (!clean.length) return 0;
  const params: Record<string, { type: any; value: any }> = {
    S: { type: sql.VarChar(12), value: status },
    St: { type: sql.Int, value: storeId || 1 },
    U: { type: sql.NVarChar(100), value: user },
  };
  const ph = clean.map((id, i) => {
    params[`I${i}`] = { type: sql.Int, value: id };
    return `@I${i}`;
  });
  const r = await executeQuery<any>(
    `UPDATE LabelPrintJobs SET Status = @S,
       PrintedBy = CASE WHEN @S = 'pending' THEN NULL ELSE @U END,
       PrintedAt = CASE WHEN @S = 'pending' THEN NULL ELSE SYSUTCDATETIME() END
     OUTPUT INSERTED.Id
     WHERE Id IN (${ph.join(',')}) AND StoreId = @St AND Status <> @S`,
    params
  );
  return r.length;
}
