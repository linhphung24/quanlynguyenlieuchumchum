/**
 * Điều kiện bán hàng tại quầy (POS):
 *  1. Phải có CA ĐANG MỞ mới được thanh toán.
 *  2. Món ĐANG THEO DÕI TỒN kho thành phẩm (đã từng nhập dương) chỉ bán tối đa số "còn bán được" —
 *     dùng CHUNG số với cửa hàng online: tồn − hết hạn − đang giữ cho đơn web / đơn đặt (lib/shop/catalog.ts).
 *     Món chưa từng nhập kho (đồ uống pha tại chỗ...) bán tự do, giống điều kiện trừ kho ở lib/pos/fgSale.ts.
 */
import { executeQuery, sql } from '@/lib/db';
import { getShopItems } from '@/lib/shop/catalog';
import { getOpenShift } from '@/lib/pos/shifts';
import { getUnitsInfo } from '@/lib/production/fgUnits';
import { parseUnitBarcode, unitTagsIn } from '@/lib/production/unitCode';

export interface PosStock {
  onHand: number;
  reserved: number;
  available: number;
}

/** Tồn còn bán được của các món đang theo dõi tồn (key = PosMenuItems.Id). */
export async function getPosStock(storeId: number): Promise<Record<number, PosStock>> {
  const [items, tracked] = await Promise.all([
    getShopItems(storeId),
    // Món đang theo dõi tồn TẠI CỬA HÀNG NÀY (đã từng nhập / nhận chuyển đến). Chưa từng có hàng ở đây → bán tự do
    executeQuery<{ MenuItemId: number }>('SELECT DISTINCT MenuItemId FROM FgMovements WHERE Qty > 0 AND StoreId = @St', {
      St: { type: sql.Int, value: storeId },
    }),
  ]);
  const ids = new Set(tracked.map((r) => Number(r.MenuItemId)));
  const stock: Record<number, PosStock> = {};
  for (const i of items) {
    if (!ids.has(i.id)) continue;
    stock[i.id] = { onHand: i.onHand, reserved: i.reserved, available: Math.max(0, i.available) };
  }
  return stock;
}

export interface Shortage {
  menuItemId: number;
  name: string;
  qty: number;
  available: number;
}

/** Món trong đơn vượt số còn bán được (đơn chưa thanh toán → chưa bị trừ trong "còn bán được"). */
/** Cửa hàng của đơn POS (đơn cũ / chưa gắn = cửa hàng chính). */
export async function orderStoreId(orderId: number): Promise<number> {
  const rows = await executeQuery<any>('SELECT StoreId FROM PosOrders WHERE Id = @Id', { Id: { type: sql.Int, value: orderId } }).catch(() => []);
  return Number(rows[0]?.StoreId) || 1;
}

export async function getOrderShortages(orderId: number, stock?: Record<number, PosStock>): Promise<Shortage[]> {
  const s = stock ?? (await getPosStock(await orderStoreId(orderId)));
  const lines = await executeQuery<any>(
    `SELECT d.MenuItemId, MAX(d.ProductName) AS Name, SUM(d.Quantity) AS Qty
     FROM PosOrderDetails d
     WHERE d.OrderId = @OrderId AND d.MenuItemId IS NOT NULL
       AND ISNULL(d.Status, '') <> 'cancelled' AND d.Quantity > 0
     GROUP BY d.MenuItemId`,
    { OrderId: { type: sql.Int, value: orderId } }
  );
  const out: Shortage[] = [];
  for (const l of lines) {
    const st = s[Number(l.MenuItemId)];
    const qty = Number(l.Qty) || 0;
    if (st && qty > st.available) {
      out.push({ menuItemId: Number(l.MenuItemId), name: String(l.Name || ''), qty, available: st.available });
    }
  }
  return out;
}

export function shortageMessage(sh: Shortage[]): string {
  return (
    'Không đủ hàng trong kho thành phẩm: ' +
    sh.map((x) => `${x.name} (đặt ${x.qty}, còn ${x.available})`).join('; ')
  );
}

export interface UnitConflict {
  code: string;
  itemName: string;
  status: string;
  orderCode: string | null;
  customerName: string | null;
}

/**
 * Tem chiếc bánh đã quét vào đơn POS (ghi trong ghi chú dòng "Tem U0000123") mà KHÔNG còn bày bán:
 * đã có khách đặt trên web (reserved) / đã bán / đã gỡ → không cho thanh toán.
 */
export async function getOrderUnitConflicts(orderId: number): Promise<UnitConflict[]> {
  const rows = await executeQuery<{ Note: string | null }>(
    `SELECT Note FROM PosOrderDetails WHERE OrderId = @OrderId AND ISNULL(Status, '') <> 'cancelled' AND Note LIKE '%U[0-9]%'`,
    { OrderId: { type: sql.Int, value: orderId } }
  );
  const ids = rows.flatMap((r) => unitTagsIn(r.Note)).map((c) => parseUnitBarcode(c)!).filter(Boolean);
  if (!ids.length) return [];
  const [units, storeId] = await Promise.all([getUnitsInfo(ids), orderStoreId(orderId)]);
  return units
    // Chiếc bánh đang nằm ở cửa hàng khác (chưa chuyển đến) cũng không bán được ở đây
    .filter((u) => u.status !== 'available' || (u.storeId && u.storeId !== storeId))
    .map((u) => (u.status === 'available' ? { ...u, status: 'other_store' } : u))
    .map((u) => ({ code: u.code, itemName: u.itemName, status: u.status, orderCode: u.orderCode, customerName: u.customerName }));
}

export function unitConflictMessage(c: UnitConflict[]): string {
  return c
    .map((x) =>
      x.status === 'reserved'
        ? `Bánh ${x.itemName} (tem ${x.code}) đã được khách đặt trên web — đơn ${x.orderCode || '?'}${x.customerName ? ` (${x.customerName})` : ''}. Muốn bán phải huỷ đơn web trước`
        : x.status === 'other_store'
        ? `Bánh ${x.itemName} (tem ${x.code}) đang ở cửa hàng khác — chưa chuyển đến cửa hàng này`
        : `Bánh ${x.itemName} (tem ${x.code}) ${x.status === 'sold' ? 'đã bán' : 'đã gỡ khỏi quầy'}`
    )
    .join('; ');
}

/** Kiểm tra trước khi thanh toán: có ca mở + đủ hàng + tem chiếc bánh còn bày bán. */
export async function checkPosOrderSellable(orderId: number) {
  const storeId = await orderStoreId(orderId);
  const [shift, shortages, unitConflicts] = await Promise.all([
    getOpenShift(storeId),
    getOrderShortages(orderId),
    getOrderUnitConflicts(orderId),
  ]);
  return {
    shiftOpen: !!shift,
    shiftCode: shift?.ShiftCode ?? null,
    shortages,
    unitConflicts,
  };
}
