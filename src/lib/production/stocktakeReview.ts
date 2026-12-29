/**
 * Quản lý xử lý kiểm kê lệch + tóm tắt kiểm kê cho báo cáo chốt ca. Quy tắc tính: stocktakeRules.ts.
 * Kho thành phẩm CHỈ đổi khi quản lý xác nhận; ghi phần chênh lệch (RefType 'stocktake', 1 dòng / món).
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureFgSchema } from './finishedGoods';
import { removeUnitsForWaste } from './fgUnits';
import { logTaskEvent, getTask, ensureTaskSchema } from './tasks';
import {
  STOCKTAKE_ACTION_LABELS,
  StocktakeReview,
  StocktakeState,
  movementOf,
  normalizeReviewLines,
  stocktakeDiffs,
  stocktakeState,
} from './stocktakeRules';

let ready: Promise<unknown> | null = null;
function ensureIndex() {
  if (!ready) {
    ready = ensureFgSchema()
      .then(() =>
        executeNonQuery(`IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_FgMovements_Stocktake')
          CREATE UNIQUE INDEX UX_FgMovements_Stocktake ON FgMovements (RefType, RefId, MenuItemId) WHERE RefType = 'stocktake'`)
      )
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

const fmtQ = (n: number) => Math.abs(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

export async function resolveStocktake(taskId: number, input: { lines?: unknown; note?: string }, user: string) {
  await Promise.all([ensureTaskSchema(), ensureIndex()]);
  const t = await getTask(taskId);
  if (!t || t.Kind !== 'stocktake') throw new Error('Không tìm thấy phiếu kiểm kê');
  if (t.StocktakeState === 'counting' || t.Status === 'cancelled') throw new Error('Phiếu chưa kiểm kê xong');
  if (t.StocktakeState === 'matched') throw new Error('Kiểm kê khớp hết, không có gì để xử lý');
  if (t.StocktakeState === 'resolved') throw new Error('Phiếu kiểm kê đã được xử lý');
  const lines = normalizeReviewLines(stocktakeDiffs(t.Items), input.lines);
  const note = String(input.note || '').trim().slice(0, 500);
  if (!note) throw new Error('Ghi ý kiến xử lý của quản lý');
  const prices = new Map(
    (await executeQuery<any>('SELECT Id, Price FROM PosMenuItems')).map((r) => [Number(r.Id), Number(r.Price) || 0])
  );
  const review: StocktakeReview = {
    by: user,
    at: new Date().toISOString(),
    note,
    lines: lines.map((l) => ({ ...l, price: (l.menuItemId && prices.get(l.menuItemId)) || 0 })),
  };

  const P: Record<string, { type: any; value: any }> = {
    Id: { type: sql.Int, value: taskId },
    Idx: { type: sql.Int, value: t.StepIndex },
    R: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(review) },
    U: { type: sql.NVarChar(100), value: user },
    St: { type: sql.Int, value: t.StoreId },
    C: { type: sql.NVarChar(50), value: t.Code },
  };
  const inserts: string[] = [];
  lines.forEach((l, i) => {
    const m = movementOf(l.delta, l.action);
    if (!m) return;
    if (!l.menuItemId) throw new Error(`"${l.name}" không còn trong Menu bán, chỉ chọn được "Đếm sai"`);
    P[`M${i}`] = { type: sql.Int, value: l.menuItemId };
    P[`N${i}`] = { type: sql.NVarChar(255), value: l.name.slice(0, 255) };
    P[`Q${i}`] = { type: sql.Decimal(18, 3), value: m.qty };
    P[`K${i}`] = { type: sql.VarChar(20), value: m.kind };
    P[`T${i}`] = { type: sql.NVarChar(500), value: `Kiểm kê ${t.Code}: ${STOCKTAKE_ACTION_LABELS[l.action]}. ${note}`.slice(0, 500) };
    inserts.push(`INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, RefId, RefCode, StepKey, Note, CreatedBy)
      VALUES (@St, @M${i}, @N${i}, @Q${i}, @K${i}, 'stocktake', @Id, @C, 'resolve', @T${i}, @U);`);
  });
  // Giành phiếu + ghi kho trong 1 giao dịch: bấm 2 lần / 2 máy cùng lúc chỉ 1 lần có hiệu lực
  const [ok] = await executeQuery<any>(
    `SET XACT_ABORT ON; SET NOCOUNT ON;
     BEGIN TRAN;
     UPDATE ProductionTasks SET StocktakeReview = @R, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     WHERE Id = @Id AND StocktakeReview IS NULL AND Status <> 'cancelled' AND StepIndex = @Idx;
     IF @@ROWCOUNT = 0 BEGIN ROLLBACK; SELECT 0 AS Ok; END
     ELSE BEGIN ${inserts.join('\n')} COMMIT; SELECT 1 AS Ok; END`,
    P
  );
  if (!ok?.Ok) throw new Error('Phiếu vừa được người khác xử lý, tải lại để xem');

  // Bánh hỏng / mất: gỡ các chiếc đang bày trên web (cũ nhất trước)
  const gone = lines.filter((l) => l.delta < 0 && l.action !== 'miscount').map((l) => ({ menuItemId: l.menuItemId, qty: -l.delta }));
  if (gone.length) {
    await removeUnitsForWaste(gone, `Kiểm kê ${t.Code}`, user, t.StoreId).catch((e) => console.error('[stocktake] gỡ chiếc bày lỗi', e));
  }
  const text = lines.map((l) => `${l.name} ${l.delta > 0 ? 'thừa' : 'thiếu'} ${fmtQ(l.delta)}: ${STOCKTAKE_ACTION_LABELS[l.action]}`).join('; ');
  await logTaskEvent(taskId, user, `đã xử lý kiểm kê lệch · ${text} · ${note}`);
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(taskId), `${t.Code}: xử lý kiểm kê lệch · ${text} · ${note}`.slice(0, 4000));

  // Xử lý xong mà tồn âm → báo để quản lý kiểm tra phiếu nhập
  const ids = lines.filter((l) => l.menuItemId).map((l) => Number(l.menuItemId));
  const negative = ids.length
    ? await executeQuery<any>(
        `SELECT m.Name, SUM(f.Qty) AS Qty FROM FgMovements f JOIN PosMenuItems m ON m.Id = f.MenuItemId
         WHERE f.StoreId = @St AND f.MenuItemId IN (${ids.join(',')}) GROUP BY m.Name HAVING SUM(f.Qty) < 0`,
        { St: { type: sql.Int, value: t.StoreId } }
      )
    : [];
  return { task: await getTask(taskId), warning: negative.length ? `Tồn đang âm: ${negative.map((r) => `${r.Name} ${Number(r.Qty)}`).join(', ')}` : null };
}

/** Phiếu kiểm kê của các ca (báo cáo chốt ca, lịch sử ca). */
export async function stocktakesByShift(shiftIds: number[]) {
  const ids = shiftIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const out = new Map<number, ShiftStocktake>();
  if (!ids.length) return out;
  await ensureTaskSchema();
  const rows = await executeQuery<any>(
    `SELECT Id, Code, ShiftId, Items, Steps, StepIndex, StepLog, StocktakeReview FROM ProductionTasks
     WHERE Kind = 'stocktake' AND Status <> 'cancelled' AND ShiftId IN (${ids.join(',')})`
  );
  const parse = (s: any, d: any) => {
    try {
      return s ? JSON.parse(s) : d;
    } catch {
      return d;
    }
  };
  for (const r of rows) {
    const items = parse(r.Items, []);
    const steps = parse(r.Steps, []);
    const log = parse(r.StepLog, []);
    const finished = r.StepIndex != null && Number(r.StepIndex) >= Math.max(steps.length, 1) - 1;
    const review = parse(r.StocktakeReview, null) as StocktakeReview | null;
    const diffs = finished ? stocktakeDiffs(items) : [];
    const last = finished ? log[log.length - 1] : null;
    out.set(Number(r.ShiftId), {
      taskId: Number(r.Id),
      code: r.Code,
      state: stocktakeState(items, finished, review),
      total: items.length,
      matched: finished ? items.length - diffs.length : 0,
      diffs,
      countedBy: last?.by || null,
      reason: last?.note || '',
      review,
    });
  }
  return out;
}

export interface ShiftStocktake {
  taskId: number;
  code: string;
  state: StocktakeState;
  total: number;
  matched: number;
  diffs: ReturnType<typeof stocktakeDiffs>;
  countedBy: string | null;
  reason: string;
  review: StocktakeReview | null;
}
