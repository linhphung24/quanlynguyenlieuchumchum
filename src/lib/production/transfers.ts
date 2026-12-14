/**
 * Chuyển hàng thành phẩm giữa các kho (loại việc 'transfer') — KHÔNG dùng phiếu giấy: mọi bước làm trên điện thoại,
 * lưu lịch sử (ảnh, người, giờ, số gửi / số nhận) trong việc; cần thì in "Biên bản giao nhận hàng nội bộ" từ lịch sử.
 *
 * Luồng (quy trình mặc định "Chuyển hàng"):
 *  1. Tạo việc: kho đi → kho đến + món + số lượng (ProductionTasks.FromStoreId / StoreId).
 *  2. Bước giảm kho "Soạn & xuất hàng" (tổ bán hàng kho đi): chụp ảnh → trừ kho đi (FgMovements 'transfer_out'),
 *     ghi lại các LÔ bị lấy (ngày làm) vào Items[i].lots, chuyển các chiếc bày từng chiếc (FgUnits) sang kho đến.
 *  3. Bước cuối "Cửa hàng nhận hàng" (tổ bán hàng kho đến): đếm số thực nhận từng món + chụp ảnh → cộng kho đến ĐÚNG số
 *     thực nhận ('transfer_in', 1 dòng / lô, giữ ngày làm gốc → hạn dùng không bị tính lại).
 *     Nhận khác số gửi → bắt buộc ghi lý do → việc bị đánh dấu "Báo cáo lệch" (ProductionTasks.Discrepancy) + báo quản lý.
 *  4. Quản lý xử lý lệch (resolveTransferDiscrepancy):
 *     - Thiếu (nhận < gửi): 'loss' hao hụt (ghi sổ hủy ở kho đi, không đổi tồn) | 'return' trả lại kho đi | 'found' cửa hàng đếm sót
 *     - Thừa (nhận > gửi):  'source' kho đi gửi thừa (trừ thêm kho đi) | 'dest' cửa hàng đếm nhầm (trừ lại kho đến)
 *     Dòng phát sinh RefType 'transfer_fix' / 'transfer_loss', StepKey 'resolve'.
 * Hoàn tác bước nhận khi lệch đã xử lý → bị chặn. Hoàn tác / huỷ sau khi xuất → hoàn kho đi + đưa chiếc bày về.
 */
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { resolveMenuItemIds, ensureFgSchema } from './finishedGoods';
import { computeLotQueues } from './fgExpiry';
import { moveUnitsBetweenStores, returnUnitsToStore } from './fgUnits';
import { getStore, storeSalesGroupId } from '@/lib/stores';
import type { WorkflowStep } from './workflows';

export interface TransferLot {
  /** Ngày làm (ISO) của lô gốc */
  at: string;
  qty: number;
}

export interface TransferItem {
  name: string;
  qty: number;
  unit?: string;
  menuItemId?: number | null;
  receivedQty?: number | null;
  lots?: TransferLot[];
  unitIds?: number[];
}

export interface DiscrepancyLine {
  name: string;
  unit?: string;
  menuItemId: number | null;
  sent: number;
  received: number;
}

export type ShortageMode = 'loss' | 'return' | 'found';
export type SurplusMode = 'source' | 'dest';

export interface TransferDiscrepancy {
  reportedBy: string;
  reportedAt: string;
  note: string;
  lines: DiscrepancyLine[];
  resolved?: {
    by: string;
    at: string;
    shortage?: ShortageMode;
    surplus?: SurplusMode;
    note: string;
  } | null;
}

export const SHORTAGE_LABELS: Record<ShortageMode, string> = {
  loss: 'Ghi hao hụt (mất / hỏng khi vận chuyển)',
  return: 'Trả lại kho đi (chưa gửi / để quên)',
  found: 'Cửa hàng đếm sót — nhận thêm vào kho đến',
};
export const SURPLUS_LABELS: Record<SurplusMode, string> = {
  source: 'Kho đi gửi thừa — trừ thêm kho đi',
  dest: 'Cửa hàng đếm nhầm — trừ lại kho đến',
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const isDup = (e: any) => {
  const n = e?.number ?? e?.originalError?.info?.number;
  return n === 2601 || n === 2627;
};
const fmtQ = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });

export function parseDiscrepancy(raw: unknown): TransferDiscrepancy | null {
  if (!raw) return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v && Array.isArray(v.lines) ? (v as TransferDiscrepancy) : null;
  } catch {
    return null;
  }
}

/** Tổ phụ trách từng bước: các bước trước bước cuối = tổ kho đi, bước cuối (nhận) = tổ kho đến. */
export async function transferStepGroups(steps: WorkflowStep[], fromStoreId: number, toStoreId: number, user: string): Promise<WorkflowStep[]> {
  const [fromG, toG] = await Promise.all([storeSalesGroupId(fromStoreId, user), storeSalesGroupId(toStoreId, user)]);
  return steps.map((s, i) => {
    const g = i === steps.length - 1 ? toG : fromG;
    const { groupId: _g, ...rest } = s;
    return g ? { ...rest, groupId: g } : rest;
  });
}

/** Kiểm tra + chuẩn hoá dòng hàng chuyển: chỉ món trong Menu bán, gộp dòng trùng, tên + ĐVT theo menu. */
export async function requireTransferItems(raw: { name: string; qty: number; menuItemId?: number | null }[]): Promise<TransferItem[]> {
  const cleaned = (raw || [])
    .map((i) => ({ name: String(i?.name || '').trim(), qty: round3(Number(i?.qty) || 0), menuItemId: i?.menuItemId ? Number(i.menuItemId) : null }))
    .filter((i) => i.name && i.qty > 0);
  if (!cleaned.length) throw new Error('Chọn ít nhất 1 món kèm số lượng cần chuyển');
  const resolved = await resolveMenuItemIds(cleaned);
  const outside = resolved.filter((i) => !i.menuItemId).map((i) => i.name);
  if (outside.length) throw new Error(`Chỉ chuyển được món trong Menu bán — không có: ${outside.join(', ')}`);
  const ids = Array.from(new Set(resolved.map((i) => i.menuItemId!)));
  const rows = await executeQuery<any>(`SELECT Id, Name, Unit FROM PosMenuItems WHERE Id IN (${ids.map(Number).join(',')})`);
  const menu = new Map(rows.map((r) => [Number(r.Id), { name: r.Name as string, unit: (r.Unit as string) || '' }]));
  const merged = new Map<number, TransferItem>();
  for (const i of resolved) {
    const m = menu.get(i.menuItemId!);
    if (!m) throw new Error(`Không tìm thấy món "${i.name}" trong Menu bán`);
    const cur = merged.get(i.menuItemId!);
    if (cur) cur.qty = round3(cur.qty + i.qty);
    else merged.set(i.menuItemId!, { name: m.name, unit: m.unit || undefined, qty: i.qty, menuItemId: i.menuItemId });
  }
  if (merged.size > 200) throw new Error('Tối đa 200 món / lần chuyển');
  return Array.from(merged.values());
}

async function saveItems(taskId: number, items: TransferItem[]) {
  await executeNonQuery('UPDATE ProductionTasks SET Items = @I WHERE Id = @Id', {
    Id: { type: sql.Int, value: taskId },
    I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(items) },
  });
}

interface TransferTaskLike {
  Id: number;
  Code: string;
  StoreId: number;
  FromStoreId: number | null;
  Items: TransferItem[];
}

/** Bước xuất hàng: trừ kho đi theo lô (cũ nhất trước) + chuyển chiếc bày sang kho đến. */
export async function applyTransferDispatch(t: TransferTaskLike, stepKey: string, user: string): Promise<{ applied: string[]; warnings: string[] }> {
  await ensureFgSchema();
  const from = Number(t.FromStoreId);
  const to = Number(t.StoreId);
  if (!from || from === to) throw new Error('Việc chuyển hàng thiếu kho đi');
  const items = await resolveMenuItemIds(t.Items.filter((i) => Number(i.qty) > 0));
  const queues = await computeLotQueues(from, items.map((i) => Number(i.menuItemId)).filter(Boolean));
  const applied: string[] = [];
  const warnings: string[] = [];
  const toName = (await getStore(to))?.Name || '';
  const next: TransferItem[] = [];
  for (const i of items) {
    if (!i.menuItemId) {
      warnings.push(i.name);
      next.push(i);
      continue;
    }
    const qty = round3(Number(i.qty));
    // Lô bị lấy: cũ nhất trước; thiếu lô (tồn kho đi chưa đủ) → phần thiếu coi như làm hôm nay
    const lots: TransferLot[] = [];
    let need = qty;
    for (const l of queues.get(i.menuItemId) || []) {
      if (need <= 1e-9) break;
      const take = Math.min(need, l.qty);
      if (take > 0) lots.push({ at: l.at.toISOString(), qty: round3(take) });
      need = round3(need - take);
    }
    if (need > 1e-9) lots.push({ at: new Date().toISOString(), qty: need });
    try {
      await executeNonQuery(
        `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, RefId, RefCode, StepKey, LotNo, Note, CreatedBy)
         VALUES (@St, @M, @N, @Q, 'transfer_out', 'task', @R, @C, @S, 0, @Note, @U)`,
        {
          St: { type: sql.Int, value: from },
          M: { type: sql.Int, value: i.menuItemId },
          N: { type: sql.NVarChar(255), value: i.name.slice(0, 255) },
          Q: { type: sql.Decimal(18, 3), value: -qty },
          R: { type: sql.Int, value: t.Id },
          C: { type: sql.NVarChar(50), value: t.Code },
          S: { type: sql.VarChar(40), value: stepKey },
          Note: { type: sql.NVarChar(500), value: `Chuyển sang ${toName}`.slice(0, 500) },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
    } catch (e) {
      if (!isDup(e)) throw e;
      next.push(i); // đã xuất rồi (bấm lại) → giữ nguyên lô đã ghi
      continue;
    }
    let unitIds: number[] = [];
    try {
      unitIds = await moveUnitsBetweenStores(i.menuItemId, qty, from, to, `Chuyển hàng ${t.Code} → ${toName}`, user);
    } catch (e) {
      console.error('[transfer] chuyển chiếc bày lỗi', e);
    }
    next.push({ ...i, lots, ...(unitIds.length ? { unitIds } : {}) });
    applied.push(`−${fmtQ(qty)} ${i.name}`);
  }
  await saveItems(t.Id, next);
  return { applied, warnings };
}

/**
 * Bước nhận hàng: cộng kho đến đúng số thực nhận (Items[i].receivedQty), chia theo các lô đã xuất (giữ ngày làm gốc).
 * Nhận khác số gửi → ghi báo cáo lệch. Trả danh sách dòng lệch (rỗng = khớp).
 */
export async function applyTransferReceive(
  t: TransferTaskLike,
  stepKey: string,
  user: string,
  note: string
): Promise<{ applied: string[]; warnings: string[]; discrepancy: DiscrepancyLine[] }> {
  await ensureFgSchema();
  const to = Number(t.StoreId);
  const items = await resolveMenuItemIds(t.Items.filter((i) => Number(i.qty) > 0));
  const applied: string[] = [];
  const warnings: string[] = [];
  const lines: DiscrepancyLine[] = [];
  const fromName = (await getStore(t.FromStoreId))?.Name || '';
  for (const i of items) {
    const sent = round3(Number(i.qty));
    const rec = i.receivedQty === null || i.receivedQty === undefined ? sent : round3(Number(i.receivedQty));
    if (rec !== sent) lines.push({ name: i.name, unit: i.unit, menuItemId: i.menuItemId ?? null, sent, received: rec });
    if (!i.menuItemId) {
      warnings.push(i.name);
      continue;
    }
    if (rec <= 0) continue;
    const lots = i.lots?.length ? i.lots : [{ at: new Date().toISOString(), qty: sent }];
    let left = rec;
    const parts: TransferLot[] = [];
    for (const l of lots) {
      if (left <= 1e-9) break;
      const take = Math.min(left, Number(l.qty) || 0);
      if (take > 0) parts.push({ at: l.at, qty: round3(take) });
      left = round3(left - take);
    }
    if (left > 1e-9) parts.push({ at: lots[lots.length - 1].at, qty: left }); // nhận thừa: tính như lô cuối
    for (let k = 0; k < parts.length; k++) {
      try {
        await executeNonQuery(
          `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, RefId, RefCode, StepKey, LotNo, ProducedAt, Note, CreatedBy)
           VALUES (@St, @M, @N, @Q, 'transfer_in', 'task', @R, @C, @S, @L, @P, @Note, @U)`,
          {
            St: { type: sql.Int, value: to },
            M: { type: sql.Int, value: i.menuItemId },
            N: { type: sql.NVarChar(255), value: i.name.slice(0, 255) },
            Q: { type: sql.Decimal(18, 3), value: parts[k].qty },
            R: { type: sql.Int, value: t.Id },
            C: { type: sql.NVarChar(50), value: t.Code },
            S: { type: sql.VarChar(40), value: stepKey },
            L: { type: sql.Int, value: k },
            P: { type: sql.DateTime2, value: new Date(parts[k].at) },
            Note: { type: sql.NVarChar(500), value: `Nhận từ ${fromName}`.slice(0, 500) },
            U: { type: sql.NVarChar(100), value: user },
          }
        );
      } catch (e) {
        if (!isDup(e)) throw e;
      }
    }
    applied.push(`+${fmtQ(rec)} ${i.name}`);
  }
  if (lines.length) {
    const d: TransferDiscrepancy = { reportedBy: user, reportedAt: new Date().toISOString(), note: note || '', lines, resolved: null };
    await executeNonQuery('UPDATE ProductionTasks SET Discrepancy = @D WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.Id },
      D: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(d) },
    });
  }
  return { applied, warnings, discrepancy: lines };
}

export function discrepancyText(lines: DiscrepancyLine[]) {
  return lines.map((l) => `${l.name}: gửi ${fmtQ(l.sent)} → nhận ${fmtQ(l.received)}`).join('; ');
}

/** Tên quản lý để báo khi có lệch (admin + quản lý). */
export async function managerNames(): Promise<string[]> {
  const rows = await executeQuery<any>(
    `SELECT ISNULL(NULLIF(FullName, ''), Username) AS N FROM Users WHERE Role IN ('admin', 'manager')`
  ).catch(() => []);
  return rows.map((r) => String(r.N)).filter(Boolean);
}

/** Hoàn tác bước xuất / huỷ việc sau khi xuất: đưa chiếc bày về kho đi, bỏ thông tin lô. */
export async function undoTransferDispatch(t: TransferTaskLike, user: string): Promise<number> {
  const ids = t.Items.flatMap((i) => i.unitIds || []);
  const n = ids.length && t.FromStoreId ? await returnUnitsToStore(ids, Number(t.FromStoreId), user).catch(() => 0) : 0;
  await saveItems(
    t.Id,
    t.Items.map(({ lots: _l, unitIds: _u, receivedQty: _r, ...rest }) => rest)
  );
  return n;
}

/** Hoàn tác bước nhận: xoá báo cáo lệch (chưa xử lý) + số thực nhận. Lệch đã xử lý → chặn (gọi TRƯỚC khi lùi bước). */
export function assertCanUndoReceive(discrepancyRaw: unknown) {
  const d = parseDiscrepancy(discrepancyRaw);
  if (d?.resolved) throw new Error('Báo cáo lệch đã được quản lý xử lý — không hoàn tác bước nhận hàng được');
}

export async function clearReceive(t: TransferTaskLike) {
  await executeNonQuery('UPDATE ProductionTasks SET Discrepancy = NULL, Items = @I WHERE Id = @Id', {
    Id: { type: sql.Int, value: t.Id },
    I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(t.Items.map(({ receivedQty: _r, ...rest }) => rest)) },
  });
}

/** Quản lý xử lý báo cáo lệch. Ghi phát sinh kho theo cách chọn, "giành" bằng so khớp nội dung Discrepancy cũ. */
export async function resolveTransferDiscrepancy(
  taskId: number,
  input: { shortage?: string; surplus?: string; note?: string },
  user: string
): Promise<{ text: string }> {
  await ensureFgSchema();
  const rows = await executeQuery<any>(
    `SELECT Id, Code, Kind, Status, StoreId, FromStoreId, Items, Discrepancy FROM ProductionTasks WHERE Id = @Id`,
    { Id: { type: sql.Int, value: taskId } }
  );
  const t = rows[0];
  if (!t || t.Kind !== 'transfer') throw new Error('Không tìm thấy việc chuyển hàng');
  const d = parseDiscrepancy(t.Discrepancy);
  if (!d) throw new Error('Việc này không có báo cáo lệch');
  if (d.resolved) throw new Error('Báo cáo lệch đã được xử lý');
  const shortLines = d.lines.filter((l) => l.received < l.sent);
  const surLines = d.lines.filter((l) => l.received > l.sent);
  const shortage = (['loss', 'return', 'found'] as const).find((m) => m === input.shortage);
  const surplus = (['source', 'dest'] as const).find((m) => m === input.surplus);
  if (shortLines.length && !shortage) throw new Error('Chọn cách xử lý phần nhận THIẾU');
  if (surLines.length && !surplus) throw new Error('Chọn cách xử lý phần nhận THỪA');
  const note = String(input.note || '').trim().slice(0, 500);
  if (!note) throw new Error('Ghi ý kiến xử lý của quản lý');

  const resolved: TransferDiscrepancy = {
    ...d,
    resolved: { by: user, at: new Date().toISOString(), ...(shortLines.length ? { shortage } : {}), ...(surLines.length ? { surplus } : {}), note },
  };
  const claimed = await executeNonQuery('UPDATE ProductionTasks SET Discrepancy = @New WHERE Id = @Id AND Discrepancy = @Old', {
    Id: { type: sql.Int, value: taskId },
    Old: { type: sql.NVarChar(sql.MAX), value: String(t.Discrepancy) },
    New: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(resolved) },
  });
  if (!claimed) throw new Error('Báo cáo lệch vừa được người khác xử lý, tải lại để xem');

  const from = Number(t.FromStoreId);
  const to = Number(t.StoreId);
  const items: TransferItem[] = (() => {
    try {
      return JSON.parse(t.Items || '[]');
    } catch {
      return [];
    }
  })();
  const lotsOf = (menuItemId: number | null) => items.find((i) => Number(i.menuItemId) === Number(menuItemId))?.lots || [];
  // Lô của phần CHƯA nhận = lô cuối (phần nhận đã chia từ lô đầu)
  const tailLots = (menuItemId: number | null, qty: number): TransferLot[] => {
    const out: TransferLot[] = [];
    let left = qty;
    for (const l of [...lotsOf(menuItemId)].reverse()) {
      if (left <= 1e-9) break;
      const take = Math.min(left, Number(l.qty) || 0);
      if (take > 0) out.unshift({ at: l.at, qty: round3(take) });
      left = round3(left - take);
    }
    if (left > 1e-9) out.unshift({ at: new Date().toISOString(), qty: left });
    return out;
  };
  const [fromName, toName] = [(await getStore(from))?.Name || '', (await getStore(to))?.Name || ''];
  let lotNo = Number(await executeScalar<number>(`SELECT ISNULL(MAX(LotNo), -1) FROM FgMovements WHERE RefType IN ('transfer_fix','transfer_loss') AND RefId = @R`, {
    R: { type: sql.Int, value: taskId },
  })) + 1;
  const insert = async (store: number, l: DiscrepancyLine, qty: number, kind: string, refType: string, noteText: string, producedAt?: string) => {
    if (!l.menuItemId || !qty) return;
    await executeNonQuery(
      `INSERT INTO FgMovements (StoreId, MenuItemId, ItemName, Qty, Kind, RefType, RefId, RefCode, StepKey, LotNo, ProducedAt, Note, CreatedBy)
       VALUES (@St, @M, @N, @Q, @K, @RT, @R, @C, 'resolve', @L, @P, @Note, @U)`,
      {
        St: { type: sql.Int, value: store },
        M: { type: sql.Int, value: l.menuItemId },
        N: { type: sql.NVarChar(255), value: l.name.slice(0, 255) },
        Q: { type: sql.Decimal(18, 3), value: round3(qty) },
        K: { type: sql.VarChar(20), value: kind },
        RT: { type: sql.VarChar(20), value: refType },
        R: { type: sql.Int, value: taskId },
        C: { type: sql.NVarChar(50), value: t.Code },
        L: { type: sql.Int, value: lotNo++ },
        P: { type: sql.DateTime2, value: producedAt ? new Date(producedAt) : null },
        Note: { type: sql.NVarChar(500), value: noteText.slice(0, 500) },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
  };

  const done: string[] = [];
  for (const l of shortLines) {
    const diff = round3(l.sent - l.received);
    if (shortage === 'loss') {
      // Hàng đã rời kho đi, không vào kho đến → chỉ ghi sổ hủy (cặp +/− ở kho đi, không đổi tồn, không tính lô)
      await insert(from, l, diff, 'transfer_in', 'transfer_loss', `Hao hụt chuyển hàng ${t.Code} → ${toName}`);
      await insert(from, l, -diff, 'waste', 'transfer_loss', `Hao hụt khi chuyển hàng ${t.Code} → ${toName}: ${note}`);
      done.push(`hao hụt ${fmtQ(diff)} ${l.name}`);
    } else {
      const store = shortage === 'return' ? from : to;
      for (const lot of tailLots(l.menuItemId, diff)) {
        await insert(store, l, lot.qty, 'transfer_in', 'transfer_fix', `${shortage === 'return' ? 'Trả lại kho đi' : 'Nhận bổ sung (đếm sót)'} — ${t.Code}`, lot.at);
      }
      done.push(`${shortage === 'return' ? `trả ${fromName}` : `nhận thêm vào ${toName}`} ${fmtQ(diff)} ${l.name}`);
    }
  }
  for (const l of surLines) {
    const extra = round3(l.received - l.sent);
    if (surplus === 'source') {
      await insert(from, l, -extra, 'transfer_out', 'transfer_fix', `Gửi thừa trong chuyến ${t.Code} → ${toName}`);
      done.push(`trừ thêm ${fromName} ${fmtQ(extra)} ${l.name}`);
    } else {
      await insert(to, l, -extra, 'adjust', 'transfer_fix', `Đếm nhầm khi nhận ${t.Code} — trừ lại`);
      done.push(`trừ lại ${toName} ${fmtQ(extra)} ${l.name}`);
    }
  }
  const text = `xử lý báo cáo lệch: ${done.join('; ')} — ${note}`;
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(taskId), `${t.Code}: ${text}`);
  return { text };
}

export interface TransferRow {
  Id: number;
  Code: string;
  Title: string;
  Status: string;
  FromStoreId: number | null;
  FromStoreName: string;
  ToStoreId: number;
  ToStoreName: string;
  Items: TransferItem[];
  CreatedBy: string;
  CreatedAt: string;
  DispatchedBy: string | null;
  DispatchedAt: string | null;
  ReceivedBy: string | null;
  ReceivedAt: string | null;
  Discrepancy: TransferDiscrepancy | null;
  PhotoCount: number;
}

/** Lịch sử chuyển hàng (kho đi HOẶC kho đến = storeId), theo ngày tạo giờ VN. */
export async function listTransfers(f: {
  storeId?: number | null;
  from?: string | null;
  to?: string | null;
  status?: 'open' | 'done' | 'discrepancy' | 'cancelled' | null;
}) {
  const where: string[] = [`t.Kind = 'transfer'`];
  const params: Record<string, { type: any; value: any }> = {};
  if (f.storeId) {
    where.push('(t.StoreId = @St OR t.FromStoreId = @St)');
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
  const rows = await executeQuery<any>(
    `SELECT TOP 500 t.Id, t.Code, t.Title, t.Status, t.StoreId, t.FromStoreId, t.Items, t.StepLog, t.Steps, t.StepIndex, t.Discrepancy,
            t.CreatedBy, t.CreatedAt, ts.Name AS ToName, fs.Name AS FromName
     FROM ProductionTasks t
     LEFT JOIN Stores ts ON ts.Id = t.StoreId
     LEFT JOIN Stores fs ON fs.Id = t.FromStoreId
     WHERE ${where.join(' AND ')}
     ORDER BY t.Id DESC`,
    params
  );
  const parse = <T>(s: string | null, fb: T): T => {
    try {
      return s ? (JSON.parse(s) as T) : fb;
    } catch {
      return fb;
    }
  };
  const list: TransferRow[] = rows.map((r) => {
    const steps = parse<WorkflowStep[]>(r.Steps, []);
    const log = parse<{ key: string; by: string; at: string; photos?: unknown[] }[]>(r.StepLog, []);
    const outKey = steps.find((s) => s.stock === 'out')?.key;
    const inKey = steps.find((s) => s.stock === 'in')?.key;
    const out = log.find((e) => e.key === outKey);
    const inn = log.find((e) => e.key === inKey);
    return {
      Id: Number(r.Id),
      Code: r.Code,
      Title: r.Title,
      Status: r.Status,
      FromStoreId: r.FromStoreId != null ? Number(r.FromStoreId) : null,
      FromStoreName: r.FromName || '',
      ToStoreId: Number(r.StoreId),
      ToStoreName: r.ToName || '',
      Items: parse<TransferItem[]>(r.Items, []),
      CreatedBy: r.CreatedBy,
      CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : '',
      DispatchedBy: out?.by || null,
      DispatchedAt: out?.at || null,
      ReceivedBy: inn?.by || null,
      ReceivedAt: inn?.at || null,
      Discrepancy: parseDiscrepancy(r.Discrepancy),
      PhotoCount: log.reduce((n, e) => n + (e.photos?.length || 0), 0),
    };
  });
  if (f.status === 'open') return list.filter((x) => x.Status !== 'cancelled' && !x.ReceivedAt);
  if (f.status === 'done') return list.filter((x) => !!x.ReceivedAt);
  if (f.status === 'discrepancy') return list.filter((x) => x.Discrepancy && !x.Discrepancy.resolved);
  if (f.status === 'cancelled') return list.filter((x) => x.Status === 'cancelled');
  return list;
}
