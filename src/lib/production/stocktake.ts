/**
 * Kiểm kê thành phẩm cuối ca (loại việc 'stocktake').
 *
 * - Chốt ca POS xong → tự tạo 1 việc "Kiểm kê cuối ca <mã ca>" giao Tổ bán hàng (1 việc / ca, cột ProductionTasks.ShiftId).
 * - Dòng hàng = các món đang theo dõi tồn kho thành phẩm (đã từng nhập dương), còn bán hoặc tồn ≠ 0;
 *   `qty` = tồn theo dữ liệu LÚC CHỐT CA. Bước cuối của quy trình (countStock) là bảng kiểm kê: nhân viên tick "Khớp"
 *   hoặc nhập số thực tế → Hoàn thành. Lệch thì bắt buộc ghi lý do.
 * - Chỉ ghi nhận kết quả, KHÔNG tự điều chỉnh kho thành phẩm (điều chỉnh ở Kho thành phẩm → Kiểm kê).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { ensureSettingsTable } from './board';
import { WorkflowStep, ensureWorkflowSchema } from './workflows';

const MIGR_KEY = 'migr_stocktake_group';

/** Bảo đảm có Tổ bán hàng + (1 lần) gắn các bước quy trình Kiểm kê cho Tổ bán hàng. Trả Id tổ. */
export async function ensureStocktakeSetup(user = 'system'): Promise<number | null> {
  await Promise.all([ensureWorkflowSchema(), ensureSettingsTable()]);
  const { ensureSalesGroupId } = await import('@/lib/shop/settings');
  const groupId = await ensureSalesGroupId(user);
  if (!groupId) return null;
  const done = await executeQuery<any>(`SELECT 1 AS X FROM ProductionSettings WHERE [Key] = '${MIGR_KEY}'`);
  if (done.length) return groupId;
  const rows = await executeQuery<any>(`SELECT Id, Steps FROM ProductionWorkflows WHERE Kind = 'stocktake'`);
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

/** Danh sách món cần kiểm: đang theo dõi tồn (đã từng nhập dương) và (còn bán hoặc tồn ≠ 0). Tồn = theo dữ liệu hiện tại. */
export async function stocktakeLines(storeId: number) {
  const { getFgStock } = await import('./finishedGoods');
  const rows = await getFgStock({ storeId });
  return rows
    .filter((r) => r.InQty > 0 && (r.IsActive || Math.abs(r.Qty) > 1e-9))
    .map((r) => ({
      name: r.Name,
      qty: Math.round(r.Qty * 1000) / 1000,
      unit: r.Unit || undefined,
      menuItemId: r.MenuItemId,
      countedQty: null as number | null,
    }));
}

/**
 * Sau khi chốt ca: tạo việc kiểm kê (lỗi KHÔNG ném ra — chốt ca đã xong). Trả mã việc hoặc null (không có món / đã có / lỗi).
 */
export async function createStocktakeForClosedShift(shiftId: number, user: string): Promise<{ code: string | null; error: string | null }> {
  try {
    const { createStocktakeTask } = await import('./tasks');
    const t = await createStocktakeTask({ shiftId, note: '' }, user);
    return { code: t?.Code ?? null, error: null };
  } catch (e) {
    console.error('[stocktake] tạo việc kiểm kê cuối ca lỗi', e);
    return { code: null, error: (e as Error).message };
  }
}
