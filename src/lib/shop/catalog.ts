/**
 * Danh mục + tồn có thể bán online.
 *
 * Còn bán được = Tồn kho thành phẩm (SUM FgMovements) − Đang giữ cho việc chưa trừ kho.
 * "Đang giữ" = số lượng món của các việc bếp chưa huỷ mà bước "giảm kho" của quy trình CHƯA làm,
 * và hàng đã có trong kho (quy trình không có bước tăng kho, hoặc bước tăng kho đã làm).
 * → Đơn web đặt xong là giữ hàng ngay; tới bước giảm kho thì chuyển từ "giữ" sang trừ thật, tổng không đổi.
 * → Bánh đặt làm mới (tăng kho rồi mới giảm) chỉ giữ sau khi bếp làm xong, không chiếm hàng có sẵn trong tủ.
 * Hàng đã HẾT HẠN (lib/production/fgExpiry.ts) hoặc đang chờ hủy (việc Hủy hàng chưa trừ kho) bị trừ khỏi số bán được
 * (lấy số lớn hơn của 2 nguồn); chiếc bày đã hết hạn không hiện.
 * NHIỀU CỬA HÀNG: mọi số tính theo 1 kho (storeId). Web khách hiện dùng kho CỬA HÀNG CHÍNH; POS dùng kho cửa hàng của máy.
 * Việc "đang giữ" thuộc kho nơi hàng nằm: việc có bước tăng kho → kho nhận bánh của bếp (productionTargetStoreId),
 * việc chỉ giảm kho (đơn web lấy bánh có sẵn) → kho của việc.
 */
import { executeQuery, sql } from '@/lib/db';
import { ensureFgSchema, resolveMenuItemIds } from '@/lib/production/finishedGoods';
import { DEFAULT_STEPS, TaskKind, WorkflowStep, deriveStepIndex, isTaskKind } from '@/lib/production/workflows';
import { ensureShopSchema, getCategoryOrder } from './settings';
import { canPreorder } from './preorder';
import { availableUnitsByItem } from '@/lib/production/fgUnits';
import { getExpiredQtyByItem, getExpiredUnitIds } from '@/lib/production/fgExpiry';
import { getPendingWasteByItem } from '@/lib/production/wasteTasks';
import { MAIN_STORE_ID, productionTargetStoreId } from '@/lib/stores';

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/** Số lượng đang giữ theo món (MenuItemId) ở 1 kho. */
export async function getReservedByItem(storeId: number = MAIN_STORE_ID): Promise<Map<number, number>> {
  const reserved = new Map<number, number>();
  let rows: any[] = [];
  try {
    rows = await executeQuery<any>(
      // Việc Hủy hàng tính riêng (getPendingWasteByItem) — gộp chung với hàng hết hạn để không trừ 2 lần
      `SELECT Id, Kind, Items, Steps, StepIndex, Status, StoreId FROM ProductionTasks
       WHERE Status NOT IN ('cancelled', 'delivered') AND Kind NOT IN ('waste', 'stocktake', 'transfer', 'material')`
    );
  } catch (e: any) {
    if (/ProductionTasks|StepIndex|Steps/i.test(String(e?.message))) return reserved; // chưa có bảng / cột
    throw e;
  }
  const lines: { name: string; qty: number; menuItemId?: number | null }[] = [];
  const targetCache = new Map<number, number>();
  for (const r of rows) {
    const kind: TaskKind = isTaskKind(r.Kind) ? r.Kind : 'retail';
    const snapshot = parseJson<WorkflowStep[]>(r.Steps, []);
    const steps: WorkflowStep[] = snapshot.length ? snapshot : DEFAULT_STEPS[kind];
    const idx = r.StepIndex != null ? Number(r.StepIndex) : deriveStepIndex(steps, r.Status);
    // Việc cũ không có bản chụp bước mà đã qua bước có kho → engine bỏ tính kho cả việc (stepsToPersist)
    if (!snapshot.length && steps.slice(0, idx + 1).some((s) => s.stock !== 'none')) continue;
    const outIdx = steps.findIndex((s) => s.stock === 'out');
    if (outIdx < 0 || outIdx <= idx) continue;
    const inIdx = steps.findIndex((s) => s.stock === 'in');
    if (inIdx >= 0 && inIdx > idx) continue;
    // Hàng của việc nằm ở kho nào
    const taskStore = Number(r.StoreId) || MAIN_STORE_ID;
    let where = taskStore;
    if (inIdx >= 0) {
      if (!targetCache.has(taskStore)) targetCache.set(taskStore, await productionTargetStoreId(taskStore));
      where = targetCache.get(taskStore)!;
    }
    if (where !== storeId) continue;
    for (const i of parseJson<any[]>(r.Items, [])) {
      const qty = Number(i?.qty) || 0;
      if (qty > 0 && i?.name) lines.push({ name: String(i.name), qty, menuItemId: i.menuItemId ? Number(i.menuItemId) : null });
    }
  }
  for (const l of await resolveMenuItemIds(lines)) {
    if (l.menuItemId) reserved.set(l.menuItemId, (reserved.get(l.menuItemId) || 0) + l.qty);
  }
  return reserved;
}

export interface ShopItem {
  id: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  imageUrl: string | null;
  description: string;
  hidden: boolean;
  isActive: boolean;
  onHand: number;
  reserved: number;
  available: number;
  /**
   * Bánh bán sẵn chụp TỪNG CHIẾC (FgUnits đang bày), tối đa = available, chiếc cũ nhất trước.
   * Món có chiếc → khách chọn đúng chiếc theo ảnh (không đặt theo số lượng).
   */
  units: { id: number; photoUrl: string }[];
  /**
   * Hiện trên web khách: đang bán, giá > 0, và (không ẩn HOẶC đang có chiếc bày chụp ảnh).
   * Chiếc bày chỉ sinh ra khi bếp chụp từng chiếc ở bước quy trình → coi như tiệm chủ động đưa lên web,
   * nên bánh gato (cả danh mục đang ẩn vì menu cũ không bán online) vẫn hiện khi có ảnh từng chiếc.
   */
  onWeb: boolean;
}

/** Toàn bộ món kèm tồn của 1 kho (mặc định cửa hàng chính = kho bán web). Khách chỉ thấy món đang bán + không ẩn (`publicCatalog`). */
export async function getShopItems(storeId: number = MAIN_STORE_ID): Promise<ShopItem[]> {
  await Promise.all([ensureShopSchema(), ensureFgSchema()]);
  const [rows, reserved, catOrder, unitMap, expiredQty, expiredUnits, pendingWaste] = await Promise.all([
    executeQuery<any>(`
      SELECT m.Id, m.Code, m.Name, m.Category, m.Unit, m.Price, m.ImageUrl, m.Description, m.ShopHidden, m.IsActive,
             ISNULL(s.Qty, 0) AS Qty
      FROM PosMenuItems m
      LEFT JOIN (SELECT MenuItemId, SUM(Qty) AS Qty FROM FgMovements WHERE StoreId = @St GROUP BY MenuItemId) s ON s.MenuItemId = m.Id
      ORDER BY m.Category, m.SortOrder, m.Name`, { St: { type: sql.Int, value: storeId } }),
    getReservedByItem(storeId),
    getCategoryOrder(),
    availableUnitsByItem(storeId),
    getExpiredQtyByItem(storeId),
    getExpiredUnitIds(storeId).then((ids) => new Set(ids)).catch(() => new Set<number>()),
    getPendingWasteByItem(storeId).catch(() => new Map<number, number>()),
  ]);
  // Danh mục theo thứ tự đã lưu (đồng bộ từ iPOS); danh mục chưa có trong danh sách xếp sau, theo ABC (thứ tự SQL)
  if (catOrder.length) {
    const rank = new Map(catOrder.map((c, i) => [c, i]));
    const rk = (c: string) => rank.get(c || 'Khác') ?? catOrder.length;
    rows.sort((a, b) => rk(a.Category) - rk(b.Category));
  }
  return rows.map((r) => {
    const onHand = Number(r.Qty) || 0;
    const res = reserved.get(Number(r.Id)) || 0;
    // Hàng chờ hủy (việc Hủy hàng chưa trừ kho) phần lớn chính là hàng hết hạn → lấy số lớn hơn, không cộng dồn
    const expired = Math.max(expiredQty.get(Number(r.Id)) || 0, pendingWaste.get(Number(r.Id)) || 0);
    const available = Math.max(0, Math.floor(onHand - expired - res));
    const allUnits = unitMap.get(Number(r.Id)) || [];
    const freshUnits = allUnits.filter((u) => !expiredUnits.has(u.id));
    // Việc Hủy hàng đang chờ sẽ gỡ các chiếc CŨ NHẤT → bỏ trước phần chưa nằm trong số chiếc đã hết hạn
    const skip = Math.max(0, Math.floor(pendingWaste.get(Number(r.Id)) || 0) - (allUnits.length - freshUnits.length));
    const units = freshUnits.slice(skip).slice(0, available);
    const price = Number(r.Price) || 0;
    return {
      id: Number(r.Id),
      code: r.Code || '',
      name: r.Name,
      category: r.Category || 'Khác',
      unit: r.Unit || '',
      price,
      imageUrl: r.ImageUrl || null,
      description: r.Description || '',
      hidden: !!r.ShopHidden,
      isActive: !!r.IsActive,
      onHand,
      reserved: res,
      // Bánh đếm theo cái: làm tròn xuống, không bán phần lẻ
      available,
      units,
      onWeb: !!r.IsActive && price > 0 && (!r.ShopHidden || units.length > 0),
    };
  });
}

export interface PublicItem {
  id: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  imageUrl: string | null;
  description: string;
  available: number;
  /** Có = bánh bán sẵn theo từng chiếc: khách bấm chọn ảnh chiếc muốn mua */
  units?: { id: number; photoUrl: string }[];
  /** Đang hết vẫn đặt trước được, nhận từ hôm sau */
  preorder?: boolean;
}

export async function publicCatalog(preorderCategories: string[] = []): Promise<PublicItem[]> {
  const items = await getShopItems();
  return items
    .filter((i) => i.onWeb)
    .map(({ id, code, name, category, unit, price, imageUrl, description, available, units }) => ({
      id,
      code,
      name,
      category,
      unit,
      price,
      imageUrl,
      description,
      available: units.length ? units.length : available,
      ...(units.length ? { units } : {}),
      ...(canPreorder({ category, unitCount: units.length }, preorderCategories, preorderCategories.length > 0) ? { preorder: true } : {}),
    }));
}
