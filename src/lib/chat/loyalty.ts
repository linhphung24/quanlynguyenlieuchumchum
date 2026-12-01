import { executeQuery, executeNonQuery, sql } from '@/lib/db';

/**
 * Quy tắc tích điểm — GIỐNG POS (api/pos/orders/[id]/pay):
 *  - 10.000đ chi tiêu = 1 điểm
 *  - 1 điểm = 1.000đ khi đổi
 *  - Hạng theo tổng chi tiêu: ≥500k member, ≥2tr vip, ≥5tr diamond
 */
export const VND_PER_POINT_EARN = 10000;
export const VND_PER_POINT_REDEEM = 1000;

export function rankForSpent(totalSpent: number, currentRank: string) {
  if (totalSpent >= 5000000) return 'diamond';
  if (totalSpent >= 2000000) return currentRank === 'diamond' ? 'diamond' : 'vip';
  if (totalSpent >= 500000 && (currentRank || 'regular') === 'regular') return 'member';
  return currentRank || 'regular';
}

async function logPoints(customerId: number, delta: number, current: number, reason: string, user: string) {
  await executeNonQuery(
    `INSERT INTO CustomerPointsLog (CustomerId, OrderId, PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt)
     VALUES (@C, NULL, @D, @Cur, @R, @U, GETDATE())`,
    {
      C: { type: sql.Int, value: customerId },
      D: { type: sql.Int, value: delta },
      Cur: { type: sql.Int, value: current },
      R: { type: sql.NVarChar(255), value: reason.slice(0, 255) },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
}

/** Trừ điểm khi khách dùng điểm cho đơn. Trả về số điểm thực trừ. */
export async function redeemPoints(customerId: number, points: number, orderCode: string, user: string) {
  if (points <= 0) return 0;
  const rows = await executeQuery<any>(
    `UPDATE Customers SET Points = Points - @P, UpdatedBy = @U, UpdatedAt = GETDATE()
     OUTPUT INSERTED.Points WHERE Id = @C AND Points >= @P`,
    { C: { type: sql.Int, value: customerId }, P: { type: sql.Int, value: points }, U: { type: sql.NVarChar(100), value: user } }
  );
  if (!rows.length) throw new Error('Khách không đủ điểm để đổi');
  await logPoints(customerId, -points, Number(rows[0].Points), `Đổi điểm đơn chat ${orderCode}`, user);
  return points;
}

/** Hoàn điểm đã dùng khi huỷ đơn. */
export async function refundPoints(customerId: number, points: number, orderCode: string, user: string) {
  if (points <= 0) return;
  const rows = await executeQuery<any>(
    `UPDATE Customers SET Points = Points + @P, UpdatedBy = @U, UpdatedAt = GETDATE() OUTPUT INSERTED.Points WHERE Id = @C`,
    { C: { type: sql.Int, value: customerId }, P: { type: sql.Int, value: points }, U: { type: sql.NVarChar(100), value: user } }
  );
  if (rows.length) await logPoints(customerId, points, Number(rows[0].Points), `Hoàn điểm do huỷ đơn chat ${orderCode}`, user);
}

/** Cộng điểm + tổng chi tiêu + nâng hạng khi đơn hoàn thành. Trả về điểm được cộng. */
export async function earnForCompletedOrder(customerId: number, amount: number, orderCode: string, user: string) {
  const rows = await executeQuery<any>('SELECT Points, TotalSpent, [Rank] FROM Customers WHERE Id = @C', {
    C: { type: sql.Int, value: customerId },
  });
  if (!rows.length) return 0;
  const cust = rows[0];
  const earned = Math.max(0, Math.floor(amount / VND_PER_POINT_EARN));
  const newSpent = Number(cust.TotalSpent || 0) + amount;
  const newRank = rankForSpent(newSpent, cust.Rank);
  const upd = await executeQuery<any>(
    `UPDATE Customers SET Points = Points + @E, TotalSpent = TotalSpent + @A, [Rank] = @R, UpdatedBy = @U, UpdatedAt = GETDATE()
     OUTPUT INSERTED.Points WHERE Id = @C`,
    {
      C: { type: sql.Int, value: customerId },
      E: { type: sql.Int, value: earned },
      A: { type: sql.Decimal(18, 2), value: amount },
      R: { type: sql.NVarChar(20), value: newRank },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  if (earned > 0 && upd.length) {
    await logPoints(customerId, earned, Number(upd[0].Points), `Tích điểm đơn chat ${orderCode}`, user);
  }
  return earned;
}

/** Trừ lại điểm/chi tiêu nếu đơn đã hoàn thành bị chuyển sang huỷ. */
export async function reverseCompletedOrder(customerId: number, amount: number, earned: number, orderCode: string, user: string) {
  const upd = await executeQuery<any>(
    `UPDATE Customers SET Points = CASE WHEN Points >= @E THEN Points - @E ELSE 0 END,
       TotalSpent = CASE WHEN TotalSpent >= @A THEN TotalSpent - @A ELSE 0 END, UpdatedBy = @U, UpdatedAt = GETDATE()
     OUTPUT INSERTED.Points WHERE Id = @C`,
    {
      C: { type: sql.Int, value: customerId },
      E: { type: sql.Int, value: earned },
      A: { type: sql.Decimal(18, 2), value: amount },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  if (earned > 0 && upd.length) {
    await logPoints(customerId, -earned, Number(upd[0].Points), `Thu hồi điểm do huỷ đơn chat ${orderCode}`, user);
  }
}
