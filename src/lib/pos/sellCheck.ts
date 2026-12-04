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

export interface PosStock {
  onHand: number;
  reserved: number;
  available: number;
}

/** Tồn còn bán được của các món đang theo dõi tồn (key = PosMenuItems.Id). */
export async function getPosStock(): Promise<Record<number, PosStock>> {
  const [items, tracked] = await Promise.all([
    getShopItems(),
    executeQuery<{ MenuItemId: number }>('SELECT DISTINCT MenuItemId FROM FgMovements WHERE Qty > 0'),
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
export async function getOrderShortages(orderId: number, stock?: Record<number, PosStock>): Promise<Shortage[]> {
  const s = stock ?? (await getPosStock());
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

/** Kiểm tra trước khi thanh toán: có ca mở + đủ hàng. */
export async function checkPosOrderSellable(orderId: number) {
  const [shift, shortages] = await Promise.all([getOpenShift(), getOrderShortages(orderId)]);
  return {
    shiftOpen: !!shift,
    shiftCode: shift?.ShiftCode ?? null,
    shortages,
  };
}
