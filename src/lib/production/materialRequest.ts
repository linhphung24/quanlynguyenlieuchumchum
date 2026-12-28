/**
 * Báo gọi nguyên liệu (loại việc 'material'): bếp gọi NVL từ KHO NGUYÊN LIỆU.
 *
 *  1. Người gọi lên việc (chọn NVL trong danh mục Products + số lượng) → việc vào Công việc của Tổ kho, báo đẩy cho tổ kho.
 *  2. Kho soạn hàng → "Kho đã bàn giao" → báo cho người gọi.
 *  3. Người nhận chụp ảnh + xác nhận đúng số lượng (pop-up, sửa được số thực nhận) → HẾT quy trình.
 *  4. Hệ thống tự lập PHIẾU XUẤT KHO NVL (Invoices Type 'out', ApprovalStatus 'pending') → kế toán duyệt như luồng cũ.
 *     Tồn kho NVL / lô FIFO chỉ bị trừ khi phiếu được DUYỆT (giống mọi phiếu xuất khác).
 *
 * Phiếu lỗi (kỳ đã khoá sổ, NVL bị xoá khỏi danh mục...) → việc vẫn xong, lỗi lưu ở ProductionTasks.InvoiceError,
 * quản lý bấm "Lập lại phiếu xuất" (PATCH {action:'material_invoice'}).
 */
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { normalizeProductName } from '@/lib/productMatch';
import { ensureWorkflowSchema, type WorkflowStep } from './workflows';

export const WAREHOUSE_GROUP_NAME = 'Tổ kho';
const MIGR_KEY = 'migr_material_group';

const plain = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** Nhóm "Tổ kho" (nhóm có tên chứa "kho"; chưa có thì tạo). Thêm thủ kho vào nhóm ở Quản trị → App Bếp: tab & nhóm. */
export async function ensureWarehouseGroupId(user = 'system'): Promise<number | null> {
  try {
    const { listGroups, saveGroup } = await import('./groups');
    const found = (await listGroups()).find((g) => /(^|\s)kho(\s|$)/.test(plain(g.Name)));
    if (found) return found.Id;
    const created = await saveGroup(
      null,
      { name: WAREHOUSE_GROUP_NAME, description: 'Thủ kho nguyên liệu: nhận báo gọi nguyên liệu từ bếp, soạn và bàn giao' },
      user
    );
    return (created as { Id?: number } | null)?.Id ?? null;
  } catch (e) {
    console.error('[material] không tạo được Tổ kho', e);
    return null;
  }
}

/**
 * Chạy 1 lần: gắn Tổ kho cho các bước (trừ bước cuối — người gọi tự xác nhận) của quy trình Gọi nguyên liệu.
 * Admin sửa lại sau không bị ghi đè. Trả Id Tổ kho.
 */
export async function ensureMaterialSetup(user = 'system'): Promise<number | null> {
  await ensureWorkflowSchema();
  const groupId = await ensureWarehouseGroupId(user);
  if (!groupId) return null;
  const claimed = await executeQuery<any>(
    `INSERT INTO ProductionSettings ([Key], Value, UpdatedBy, UpdatedAt)
     OUTPUT INSERTED.[Key]
     SELECT '${MIGR_KEY}', '1', @U, SYSUTCDATETIME()
     WHERE NOT EXISTS (SELECT 1 FROM ProductionSettings WHERE [Key] = '${MIGR_KEY}')`,
    { U: { type: sql.NVarChar(100), value: user } }
  ).catch(() => []);
  if (!claimed.length) return groupId;
  const rows = await executeQuery<any>(`SELECT Id, Steps FROM ProductionWorkflows WHERE Kind = 'material'`);
  for (const r of rows) {
    let steps: WorkflowStep[] = [];
    try {
      steps = JSON.parse(r.Steps || '[]');
    } catch {
      continue;
    }
    if (!steps.length || steps.some((s) => s.groupId)) continue;
    const next = steps.map((s, i) => (i < steps.length - 1 ? { ...s, groupId } : s));
    await executeNonQuery(`UPDATE ProductionWorkflows SET Steps = @S, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
      Id: { type: sql.Int, value: r.Id },
      S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(next) },
      U: { type: sql.NVarChar(100), value: user },
    });
  }
  return groupId;
}

interface MaterialItemInput {
  name: string;
  qty: number;
  unit?: string;
  note?: string;
  productId?: number | null;
}

/**
 * Chỉ gọi được hàng thuộc danh mục NGUYÊN LIỆU / VẬT LIỆU của kho — không có thành phẩm (đồ uống, bánh...)
 * hay mục "Khác" (phí ship, thuế, đồ vệ sinh...). Hàng đặt sai danh mục: sửa Danh mục ở Kho hàng & Giá vốn.
 */
export const MATERIAL_CATEGORIES = ['Nguyên liệu', 'Vật liệu'];
const MATERIAL_CATS_NORM = new Set(MATERIAL_CATEGORIES.map((c) => normalizeProductName(c)));
export const isMaterialCategory = (category: string | null | undefined) => MATERIAL_CATS_NORM.has(normalizeProductName(category || ''));

/** NVL phải có trong danh mục Kho (Products đang dùng, danh mục Nguyên liệu / Vật liệu) — theo productId hoặc đúng tên (bỏ dấu). Tên + ĐVT lấy theo danh mục. */
export async function requireMaterialItems<T extends MaterialItemInput>(items: T[]): Promise<(T & { productId: number })[]> {
  if (!items.length) throw new Error('Chọn ít nhất 1 nguyên liệu kèm số lượng');
  const products = (
    await executeQuery<{ Id: number; Name: string; Unit: string; Category: string }>('SELECT Id, Name, Unit, Category FROM Products WHERE IsActive = 1')
  ).filter((p) => isMaterialCategory(p.Category));
  const byId = new Map(products.map((p) => [Number(p.Id), p]));
  const byName = new Map(products.map((p) => [normalizeProductName(p.Name), p]));
  const outside: string[] = [];
  const out = items.map((i) => {
    const p = (i.productId ? byId.get(Number(i.productId)) : undefined) || byName.get(normalizeProductName(i.name));
    if (!p) {
      outside.push(i.name);
      return null;
    }
    return { ...i, productId: Number(p.Id), name: p.Name, unit: p.Unit || i.unit || undefined };
  });
  if (outside.length) throw new Error(`Chỉ gọi được nguyên liệu / vật liệu trong danh mục kho — không có: ${outside.join(', ')}`);
  // Gộp dòng trùng nguyên liệu
  const merged = new Map<number, T & { productId: number }>();
  for (const x of out as (T & { productId: number })[]) {
    const cur = merged.get(x.productId);
    if (cur) cur.qty = Math.round((Number(cur.qty) + Number(x.qty)) * 10000) / 10000;
    else merged.set(x.productId, { ...x });
  }
  return Array.from(merged.values());
}

async function nextExportCode(): Promise<string> {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const prefix = `XK-${vn.toISOString().slice(2, 10).replace(/-/g, '')}-`;
  for (let i = 0; i < 10; i++) {
    const code = prefix + Math.floor(1000 + Math.random() * 9000);
    const n = await executeScalar<number>('SELECT COUNT(*) FROM Invoices WHERE Code = @C', { C: { type: sql.NVarChar(50), value: code } });
    if (!n) return code;
  }
  return prefix + String(Date.now()).slice(-6);
}

interface MaterialTaskInfo {
  Id: number;
  Code: string;
  Title: string;
  Detail: string;
  CreatedBy: string;
  Items: { name: string; qty: number; unit?: string; productId?: number | null; receivedQty?: number | null }[];
  Photos: { url: string }[];
  InvoiceId: number | null;
  StepLog: { key: string; by: string; photos?: { url: string }[] }[];
}

/**
 * Lập phiếu xuất kho NVL cho việc Gọi nguyên liệu đã xác nhận (idempotent: đã có phiếu → trả phiếu cũ).
 * Không ném lỗi — lỗi ghi vào InvoiceError và trả { error }.
 */
export async function createMaterialExportInvoice(
  task: MaterialTaskInfo,
  receiver: string
): Promise<{ id: number | null; code: string | null; error: string | null }> {
  const P = { Id: { type: sql.Int, value: task.Id } };
  try {
    const existing = await executeQuery<any>(
      `SELECT t.InvoiceId, t.InvoiceCode FROM ProductionTasks t JOIN Invoices i ON i.Id = t.InvoiceId WHERE t.Id = @Id`,
      P
    );
    if (existing[0]?.InvoiceId) return { id: Number(existing[0].InvoiceId), code: existing[0].InvoiceCode, error: null };

    const { saveInvoice } = await import('@/lib/services/invoiceService');
    const { getFifoPriceForProduct } = await import('@/lib/services/fifoBatchService');
    const lines = task.Items.map((i) => ({ ...i, qty: i.receivedQty != null ? Number(i.receivedQty) : Number(i.qty) })).filter((i) => i.qty > 0);
    if (!lines.length) throw new Error('Không có nguyên liệu nào thực nhận (số lượng = 0) — không lập phiếu');
    const prods = await executeQuery<{ Id: number; Name: string; Unit: string; CostPrice: number }>(
      'SELECT Id, Name, Unit, CostPrice FROM Products'
    );
    const byId = new Map(prods.map((p) => [Number(p.Id), p]));
    const details = [];
    for (const l of lines) {
      const p = l.productId ? byId.get(Number(l.productId)) : undefined;
      const name = p?.Name || l.name;
      let price = Number(p?.CostPrice) || 0;
      try {
        const fifo = await getFifoPriceForProduct(name, l.qty, price);
        if (fifo && Number(fifo.price) > 0) price = Number(fifo.price);
      } catch {}
      details.push({ ProductId: p ? Number(p.Id) : l.productId ?? null, ProductName: name, Unit: p?.Unit || l.unit || 'kg', Amount: l.qty, Price: price });
    }
    const code = await nextExportCode();
    const vnToday = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const lastPhotos = task.StepLog.length ? task.StepLog[task.StepLog.length - 1].photos || [] : [];
    const image = lastPhotos[0]?.url || task.Photos[0]?.url || '';
    const handedBy = [...task.StepLog].reverse().find((e) => e.key !== task.StepLog[task.StepLog.length - 1]?.key)?.by;
    const note = [
      `Xuất NVL theo phiếu báo gọi ${task.Code}`,
      `người gọi: ${task.CreatedBy}`,
      handedBy ? `kho bàn giao: ${handedBy}` : '',
      `người nhận xác nhận: ${receiver}`,
      task.Detail ? `ghi chú: ${task.Detail.split(/\r?\n/)[0]}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const r = await saveInvoice(
      {
        Type: 'out',
        InvDate: vnToday,
        Code: code,
        Partner: `Bếp — ${receiver}`,
        Note: note.slice(0, 1000),
        ImageUrl: image,
        ApprovalStatus: 'pending',
      },
      details,
      receiver,
      false
    );
    await executeNonQuery(`UPDATE ProductionTasks SET InvoiceId = @Inv, InvoiceCode = @Code, InvoiceError = NULL WHERE Id = @Id`, {
      ...P,
      Inv: { type: sql.Int, value: r.id },
      Code: { type: sql.NVarChar(50), value: code },
    });
    return { id: r.id, code, error: null };
  } catch (e) {
    const msg = (e as Error).message || 'Lỗi lập phiếu xuất kho';
    console.error(`[material] lập phiếu xuất kho cho việc #${task.Id} lỗi`, e);
    await executeNonQuery(`UPDATE ProductionTasks SET InvoiceError = @E WHERE Id = @Id`, {
      ...P,
      E: { type: sql.NVarChar(500), value: msg.slice(0, 500) },
    }).catch(() => {});
    return { id: null, code: null, error: msg };
  }
}

/**
 * Hoàn tác bước xác nhận: phiếu xuất chưa duyệt → xoá phiếu; đã duyệt → KHÔNG cho hoàn tác (kế toán phải bỏ duyệt trước).
 * Ném lỗi để chặn hoàn tác.
 */
export async function voidMaterialInvoiceForUndo(taskId: number, invoiceId: number | null, user: string): Promise<string | null> {
  if (!invoiceId) {
    await executeNonQuery('UPDATE ProductionTasks SET InvoiceError = NULL WHERE Id = @Id', { Id: { type: sql.Int, value: taskId } }).catch(() => {});
    return null;
  }
  const [inv] = await executeQuery<any>(`SELECT Id, Code, ISNULL(ApprovalStatus, 'approved') AS St FROM Invoices WHERE Id = @Id`, {
    Id: { type: sql.Int, value: invoiceId },
  });
  if (inv && inv.St === 'approved') {
    throw new Error(`Phiếu xuất ${inv.Code} đã được kế toán duyệt — cần bỏ duyệt phiếu ở Chứng từ kho trước khi hoàn tác`);
  }
  if (inv) {
    const { deleteInvoice } = await import('@/lib/services/invoiceService');
    await deleteInvoice(Number(inv.Id), user);
  }
  await executeNonQuery('UPDATE ProductionTasks SET InvoiceId = NULL, InvoiceCode = NULL, InvoiceError = NULL WHERE Id = @Id', {
    Id: { type: sql.Int, value: taskId },
  });
  if (inv) await logAudit(user, user, 'DELETE', 'Invoice', String(inv.Id), `Xoá phiếu xuất ${inv.Code} do hoàn tác xác nhận nhận nguyên liệu`);
  return inv?.Code ?? null;
}

/** Danh mục NVL để chọn khi gọi (tồn hiện tại theo NXT — getAllProducts). */
export async function listMaterials(search = '') {
  const { getAllProducts } = await import('@/lib/services/productService');
  const rows = await getAllProducts(search);
  return rows
    .filter((p: any) => p.IsActive !== false && p.IsActive !== 0 && isMaterialCategory(p.Category))
    .map((p: any) => ({
      Id: Number(p.Id),
      Code: p.Code || '',
      Name: p.Name,
      Category: p.Category || '',
      Unit: p.Unit || '',
      StockQty: Number(p.StockQty) || 0,
    }));
}
