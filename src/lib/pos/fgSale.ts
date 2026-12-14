/**
 * POS bán tại quầy → trừ kho THÀNH PHẨM (không đụng kho nguyên liệu).
 *
 * - Gọi sau khi đơn POS chuyển 'paid' (nút thanh toán + webhook QR). Lỗi ở đây KHÔNG làm hỏng thanh toán.
 * - 1 dòng FgMovements / (đơn, món): Kind 'pos_sale', RefType 'pos', RefId = PosOrders.Id, unique index → gọi lại không trừ 2 lần.
 * - Chỉ trừ món ĐANG THEO DÕI TỒN = món đã từng có phát sinh nhập dương (bếp nhập / kiểm kê). Đồ uống pha tại chỗ,
 *   món chưa bao giờ nhập kho thành phẩm → bỏ qua, không làm tồn âm vô nghĩa. Muốn bắt đầu theo dõi 1 món: kiểm kê món đó.
 * - Món có bánh bày TỪNG CHIẾC (FgUnits available) → chiếc đã QUÉT TEM ở quầy (ghi chú dòng "Tem U0000123") được đánh
 *   dấu 'sold' trước, số còn lại = các chiếc CŨ NHẤT. Hóa đơn / kho vẫn theo MÃ MÓN của dòng (tem chỉ chỉ ra chiếc nào).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { ensureFgSchema } from '@/lib/production/finishedGoods';
import { ensureUnitSchema } from '@/lib/production/fgUnits';
import { parseUnitBarcode, unitTagsIn } from '@/lib/production/unitCode';
import { ensurePosOrderSchema } from '@/lib/pos/orderSchema';

let ready: Promise<void> | null = null;
function ensurePosFgIndex(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await Promise.all([ensureFgSchema(), ensureUnitSchema(), ensurePosOrderSchema()]);
      await executeNonQuery(`
        IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'UX_FgMovements_Pos')
          CREATE UNIQUE INDEX UX_FgMovements_Pos ON FgMovements (RefId, MenuItemId) WHERE RefType = 'pos';`);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/** Xoá phát sinh kho thành phẩm của 1 đơn POS (sửa đơn đã thanh toán → làm lại). */
export async function reverseFgForPosOrder(orderId: number): Promise<number> {
  await ensurePosFgIndex();
  return executeNonQuery(`DELETE FROM FgMovements WHERE RefType = 'pos' AND RefId = @R`, { R: { type: sql.Int, value: orderId } });
}

export async function deductFgForPosOrder(
  orderId: number,
  user: string,
  opts: { skipUnits?: boolean } = {}
): Promise<{ deducted: string[]; skipped: string[] }> {
  const deducted: string[] = [];
  const skipped: string[] = [];
  try {
    await ensurePosFgIndex();
    const P = { OrderId: { type: sql.Int, value: orderId } };
    const [order] = await executeQuery<any>(`SELECT Id, OrderCode, PaymentStatus, StoreId FROM PosOrders WHERE Id = @OrderId`, P);
    if (!order || order.PaymentStatus !== 'paid') return { deducted, skipped };
    // Trừ kho của CỬA HÀNG bán (mỗi cửa hàng 1 kho thành phẩm riêng)
    const storeId = Number(order.StoreId) || 1;
    const SP = { ...P, St: { type: sql.Int, value: storeId } };

    // Gộp theo món; chỉ món có trong Menu bán + đang theo dõi tồn (đã từng nhập dương)
    const lines = await executeQuery<any>(
      `SELECT d.MenuItemId, m.Name, SUM(d.Quantity) AS Qty,
              CASE WHEN EXISTS (SELECT 1 FROM FgMovements f WHERE f.MenuItemId = d.MenuItemId AND f.Qty > 0 AND f.StoreId = @St) THEN 1 ELSE 0 END AS Tracked
       FROM PosOrderDetails d
       JOIN PosMenuItems m ON m.Id = d.MenuItemId
       WHERE d.OrderId = @OrderId AND ISNULL(d.Status, '') <> 'cancelled' AND d.Quantity > 0
       GROUP BY d.MenuItemId, m.Name`,
      SP
    );

    // Tem chiếc bánh đã quét (ghi chú dòng "Tem U0000123") theo món
    const tagsByItem = new Map<number, number[]>();
    const noteRows = await executeQuery<any>(
      `SELECT MenuItemId, Note FROM PosOrderDetails
       WHERE OrderId = @OrderId AND MenuItemId IS NOT NULL AND ISNULL(Status, '') <> 'cancelled' AND Note LIKE '%U[0-9]%'`,
      P
    );
    for (const r of noteRows) {
      const ids = unitTagsIn(r.Note).map((c) => parseUnitBarcode(c)).filter((x): x is number => !!x);
      if (!ids.length) continue;
      const k = Number(r.MenuItemId);
      tagsByItem.set(k, [...(tagsByItem.get(k) || []), ...ids]);
    }

    for (const l of lines) {
      const qty = Number(l.Qty) || 0;
      if (!qty) continue;
      if (!l.Tracked) {
        skipped.push(l.Name);
        continue;
      }
      try {
        await executeNonQuery(
          `INSERT INTO FgMovements (MenuItemId, ItemName, Qty, Kind, RefType, RefId, RefCode, Note, CreatedBy, StoreId)
           VALUES (@M, @N, @Q, 'pos_sale', 'pos', @R, @C, N'Bán tại quầy (POS)', @U, @St)`,
          {
            St: { type: sql.Int, value: storeId },
            M: { type: sql.Int, value: Number(l.MenuItemId) },
            N: { type: sql.NVarChar(255), value: String(l.Name).slice(0, 255) },
            Q: { type: sql.Decimal(18, 3), value: -qty },
            R: { type: sql.Int, value: orderId },
            C: { type: sql.NVarChar(50), value: order.OrderCode },
            U: { type: sql.NVarChar(100), value: user.slice(0, 100) },
          }
        );
      } catch (e: any) {
        const n = e?.number ?? e?.originalError?.info?.number;
        if (n === 2601 || n === 2627) continue; // đơn này đã trừ rồi
        throw e;
      }
      deducted.push(`${qty} ${l.Name}`);

      // Bánh bày từng chiếc: chiếc đã QUÉT TEM ở quầy → đã bán đúng chiếc đó; phần còn lại = chiếc cũ nhất
      let units = opts.skipUnits ? 0 : Math.floor(qty);
      const tagged = (tagsByItem.get(Number(l.MenuItemId)) || []).slice(0, units);
      if (tagged.length) {
        const tp: Record<string, any> = {
          M: { type: sql.Int, value: Number(l.MenuItemId) },
          St: { type: sql.Int, value: storeId },
          Note: { type: sql.NVarChar(300), value: `Bán tại quầy POS ${order.OrderCode} (quét tem)` },
          U: { type: sql.NVarChar(100), value: user.slice(0, 100) },
        };
        tagged.forEach((id, i) => (tp[`T${i}`] = { type: sql.Int, value: id }));
        const done = await executeQuery<any>(
          `UPDATE FgUnits SET Status = 'sold', Note = @Note, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
           OUTPUT INSERTED.Id
           WHERE MenuItemId = @M AND Status = 'available' AND StoreId = @St AND Id IN (${tagged.map((_, i) => `@T${i}`).join(',')})`,
          tp
        );
        units -= done.length;
      }
      if (units > 0) {
        await executeNonQuery(
          `WITH c AS (
             SELECT TOP (@N) * FROM FgUnits
             WHERE MenuItemId = @M AND Status = 'available' AND StoreId = @St
             ORDER BY CreatedAt, Id
           )
           UPDATE c SET Status = 'sold', Note = @Note, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()`,
          {
            N: { type: sql.Int, value: units },
            St: { type: sql.Int, value: storeId },
            M: { type: sql.Int, value: Number(l.MenuItemId) },
            Note: { type: sql.NVarChar(300), value: `Bán tại quầy POS ${order.OrderCode}` },
            U: { type: sql.NVarChar(100), value: user.slice(0, 100) },
          }
        );
      }
    }
  } catch (e) {
    console.error(`[pos-fg] trừ kho thành phẩm đơn POS #${orderId} lỗi`, e);
  }
  return { deducted, skipped };
}
