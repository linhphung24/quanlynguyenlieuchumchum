import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { AI_LIKE } from '@/lib/searchText';
import { normalizePhone } from './store';

/**
 * Phân loại khách hàng (tính động, không lưu DB):
 *  - vip      : hạng vip / diamond
 *  - loyal    : ≥ 3 đơn đã hoàn thành
 *  - at_risk  : đã từng mua nhưng > 60 ngày chưa quay lại
 *  - new      : 1 đơn, hoặc mới tạo trong 30 ngày
 *  - lead     : chưa có đơn nào (khách tiềm năng từ chat)
 */
export const SEGMENTS = {
  vip: 'VIP',
  loyal: 'Trung thành',
  new: 'Khách mới',
  at_risk: 'Sắp rời bỏ',
  lead: 'Tiềm năng',
} as const;
export type Segment = keyof typeof SEGMENTS;

const STATS_CTE = `
WITH ord AS (
  SELECT CustomerId, FinalAmount AS Amount, COALESCE(PaidAt, CreatedAt) AS At FROM PosOrders
   WHERE CustomerId IS NOT NULL AND PaymentStatus = 'paid'
  UNION ALL
  SELECT CustomerId, Total, COALESCE(UpdatedAt, CreatedAt) FROM ChatOrders
   WHERE CustomerId IS NOT NULL AND Status = 'done'
), st AS (
  SELECT CustomerId, COUNT(*) AS OrderCount, MAX(At) AS LastOrderAt FROM ord GROUP BY CustomerId
), seg AS (
  SELECT c.*, ISNULL(st.OrderCount, 0) AS OrderCount, st.LastOrderAt,
    CASE
      WHEN c.[Rank] IN ('vip', 'diamond') THEN 'vip'
      WHEN ISNULL(st.OrderCount, 0) = 0 THEN 'lead'
      WHEN st.LastOrderAt < DATEADD(DAY, -60, GETDATE()) THEN 'at_risk'
      WHEN st.OrderCount >= 3 THEN 'loyal'
      ELSE 'new'
    END AS Segment
  FROM Customers c LEFT JOIN st ON st.CustomerId = c.Id
)`;

export async function listCrmCustomers(f: { search?: string; segment?: string; rank?: string; tag?: string; channel?: string; limit?: number }) {
  const where: string[] = ['seg.IsActive = 1'];
  const params: Record<string, { type: any; value: any }> = {
    Limit: { type: sql.Int, value: Math.min(Math.max(f.limit || 200, 1), 1000) },
  };
  if (f.search) {
    where.push(`(seg.Name ${AI_LIKE} @S OR seg.Phone ${AI_LIKE} @S OR seg.CustomerCode ${AI_LIKE} @S)`);
    params.S = { type: sql.NVarChar(120), value: `%${f.search}%` };
  }
  if (f.segment && f.segment in SEGMENTS) {
    where.push('seg.Segment = @Seg');
    params.Seg = { type: sql.VarChar(20), value: f.segment };
  }
  if (f.rank) {
    where.push('seg.[Rank] = @Rank');
    params.Rank = { type: sql.NVarChar(20), value: f.rank };
  }
  if (f.tag) {
    where.push("(',' + ISNULL(seg.Tags, '') + ',') LIKE @Tag");
    params.Tag = { type: sql.NVarChar(120), value: `%,${f.tag},%` };
  }
  if (f.channel) {
    where.push('EXISTS (SELECT 1 FROM ChatContacts cc WHERE cc.CustomerId = seg.Id AND cc.Channel = @Ch)');
    params.Ch = { type: sql.VarChar(20), value: f.channel };
  }
  const items = await executeQuery<any>(
    `${STATS_CTE}
     SELECT TOP (@Limit) seg.* FROM seg WHERE ${where.join(' AND ')}
     ORDER BY CASE WHEN seg.LastOrderAt IS NULL THEN 1 ELSE 0 END, seg.LastOrderAt DESC, seg.Id DESC`,
    params
  );

  const counts = await executeQuery<any>(`${STATS_CTE} SELECT Segment, COUNT(*) AS N FROM seg WHERE seg.IsActive = 1 GROUP BY Segment`);
  const segmentCounts: Record<string, number> = {};
  for (const r of counts) segmentCounts[r.Segment] = Number(r.N);

  // Kênh chat đã liên kết của từng khách
  if (items.length) {
    const ids = items.map((i) => Number(i.Id)).filter(Boolean);
    const contacts = await executeQuery<any>(
      `SELECT CustomerId, Channel, DisplayName, AvatarUrl FROM ChatContacts WHERE CustomerId IN (${ids.join(',')})`
    );
    const byCust = new Map<number, any[]>();
    for (const c of contacts) {
      if (!byCust.has(c.CustomerId)) byCust.set(c.CustomerId, []);
      byCust.get(c.CustomerId)!.push(c);
    }
    for (const it of items) {
      const cs = byCust.get(it.Id) || [];
      it.Channels = Array.from(new Set(cs.map((c) => c.Channel)));
      it.AvatarUrl = cs.find((c) => c.AvatarUrl)?.AvatarUrl || null;
    }
  }
  return { items, segmentCounts };
}

export async function getCrmCustomer(id: number) {
  const rows = await executeQuery<any>(`${STATS_CTE} SELECT * FROM seg WHERE Id = @Id`, { Id: { type: sql.Int, value: id } });
  const customer = rows[0];
  if (!customer) return null;
  const [contacts, posOrders, chatOrders, pointLogs] = await Promise.all([
    executeQuery<any>(
      `SELECT c.Id, c.Channel, c.DisplayName, c.AvatarUrl, c.PlatformUserId, a.Name AS AccountName,
              (SELECT TOP 1 t.Id FROM ChatThreads t WHERE t.ContactId = c.Id) AS ThreadId
       FROM ChatContacts c JOIN ChatAccounts a ON a.Id = c.AccountId WHERE c.CustomerId = @Id`,
      { Id: { type: sql.Int, value: id } }
    ),
    executeQuery<any>(
      `SELECT TOP 30 Id, OrderCode, FinalAmount AS Total, PaymentStatus AS Status, COALESCE(PaidAt, CreatedAt) AS At, PointsEarned, PointsUsed
       FROM PosOrders WHERE CustomerId = @Id ORDER BY Id DESC`,
      { Id: { type: sql.Int, value: id } }
    ),
    executeQuery<any>(
      `SELECT TOP 30 Id, OrderCode, Total, Status, CreatedAt AS At, PointsEarned, PointsUsed, Items, Channel, TrelloUrl, DeliveryAt
       FROM ChatOrders WHERE CustomerId = @Id ORDER BY Id DESC`,
      { Id: { type: sql.Int, value: id } }
    ),
    executeQuery<any>(
      `SELECT TOP 30 PointDelta, CurrentPoints, Reason, CreatedBy, CreatedAt FROM CustomerPointsLog WHERE CustomerId = @Id ORDER BY Id DESC`,
      { Id: { type: sql.Int, value: id } }
    ),
  ]);
  const orders = [
    ...posOrders.map((o) => ({ ...o, Source: 'pos' })),
    ...chatOrders.map((o) => ({ ...o, Source: 'chat' })),
  ].sort((a, b) => new Date(b.At).getTime() - new Date(a.At).getTime());
  return { customer, contacts, orders, pointLogs };
}

export async function createCustomerFromChat(
  data: { name: string; phone: string; email?: string; address?: string; birthday?: string | null; tags?: string; notes?: string; source?: string },
  user: string
) {
  const name = (data.name || '').trim();
  const phone = normalizePhone(data.phone);
  if (!name) throw new Error('Vui lòng nhập tên khách hàng');
  if (!phone) throw new Error('Vui lòng nhập số điện thoại hợp lệ');
  const existing = await executeScalar<number>('SELECT TOP 1 Id FROM Customers WHERE Phone = @P', {
    P: { type: sql.NVarChar(20), value: phone },
  });
  if (existing) return { id: existing, existed: true };

  const maxId = await executeScalar<number>('SELECT ISNULL(MAX(Id), 0) FROM Customers');
  let code = `KH${String((maxId || 0) + 1).padStart(4, '0')}`;
  for (let i = 0; i < 3; i++) {
    try {
      const id = await executeScalar<number>(
        `INSERT INTO Customers (CustomerCode, Name, Phone, Email, Address, Birthday, [Rank], Points, TotalSpent, Notes, Tags, Source, IsActive, CreatedBy, CreatedAt)
         OUTPUT INSERTED.Id
         VALUES (@Code, @N, @P, @E, @A, @B, 'regular', 0, 0, @No, @T, @Src, 1, @U, GETDATE())`,
        {
          Code: { type: sql.NVarChar(50), value: code },
          N: { type: sql.NVarChar(100), value: name.slice(0, 100) },
          P: { type: sql.NVarChar(20), value: phone },
          E: { type: sql.NVarChar(100), value: data.email || null },
          A: { type: sql.NVarChar(255), value: data.address || null },
          B: { type: sql.Date, value: data.birthday ? new Date(data.birthday) : null },
          No: { type: sql.NVarChar(sql.MAX), value: data.notes || null },
          T: { type: sql.NVarChar(500), value: cleanTags(data.tags) },
          Src: { type: sql.NVarChar(30), value: data.source || 'chat' },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
      return { id: id as number, existed: false };
    } catch (e: any) {
      const n = e?.number ?? e?.originalError?.info?.number;
      if (n !== 2601 && n !== 2627) throw e;
      code = `KH${Date.now().toString().slice(-6)}`;
    }
  }
  throw new Error('Không tạo được mã khách hàng');
}

export function cleanTags(tags?: string | string[] | null): string | null {
  const arr = (Array.isArray(tags) ? tags : String(tags || '').split(','))
    .map((t) => t.trim())
    .filter(Boolean);
  return arr.length ? Array.from(new Set(arr)).join(',').slice(0, 500) : null;
}

export async function updateCrmCustomer(
  id: number,
  d: { name?: string; phone?: string; email?: string; address?: string; birthday?: string | null; tags?: string | string[]; notes?: string; rank?: string },
  user: string
) {
  const phone = d.phone !== undefined ? normalizePhone(d.phone) : undefined;
  if (d.phone !== undefined && !phone) throw new Error('Số điện thoại không hợp lệ');
  if (phone) {
    const dup = await executeScalar<number>('SELECT TOP 1 Id FROM Customers WHERE Phone = @P AND Id <> @Id', {
      P: { type: sql.NVarChar(20), value: phone },
      Id: { type: sql.Int, value: id },
    });
    if (dup) throw new Error('Số điện thoại đã thuộc khách hàng khác');
  }
  const sets: string[] = [];
  const params: Record<string, { type: any; value: any }> = { Id: { type: sql.Int, value: id }, U: { type: sql.NVarChar(100), value: user } };
  const add = (col: string, key: string, type: any, value: any) => {
    sets.push(`${col} = @${key}`);
    params[key] = { type, value };
  };
  if (d.name !== undefined) add('Name', 'N', sql.NVarChar(100), d.name.trim().slice(0, 100));
  if (phone) add('Phone', 'P', sql.NVarChar(20), phone);
  if (d.email !== undefined) add('Email', 'E', sql.NVarChar(100), d.email || null);
  if (d.address !== undefined) add('Address', 'A', sql.NVarChar(255), d.address || null);
  if (d.birthday !== undefined) add('Birthday', 'B', sql.Date, d.birthday ? new Date(d.birthday) : null);
  if (d.notes !== undefined) add('Notes', 'No', sql.NVarChar(sql.MAX), d.notes || null);
  if (d.tags !== undefined) add('Tags', 'T', sql.NVarChar(500), cleanTags(d.tags));
  if (d.rank !== undefined && ['regular', 'member', 'vip', 'diamond'].includes(d.rank)) add('[Rank]', 'R', sql.NVarChar(20), d.rank);
  if (!sets.length) return;
  await executeNonQuery(`UPDATE Customers SET ${sets.join(', ')}, UpdatedBy = @U, UpdatedAt = GETDATE() WHERE Id = @Id`, params);
}

export async function listAllTags(): Promise<string[]> {
  const rows = await executeQuery<{ Tags: string }>("SELECT Tags FROM Customers WHERE Tags IS NOT NULL AND Tags <> ''");
  const set = new Set<string>();
  for (const r of rows) r.Tags.split(',').forEach((t) => t.trim() && set.add(t.trim()));
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
}
