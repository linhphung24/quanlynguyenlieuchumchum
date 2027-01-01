import { NextRequest, NextResponse } from 'next/server';
import { AI_LIKE } from '@/lib/searchText';
import { executeQuery, sql } from '@/lib/db';
import { accessSql, getChatAccess } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';

/** Danh bạ đã đồng bộ: ?search=&channel=&accountId=&limit= */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const where = ['a.IsActive = 1'];
    const access = accessSql(await getChatAccess(req), 'c.AccountId');
    if (access) where.push(access);
    const p: Record<string, { type: any; value: any }> = {
      L: { type: sql.Int, value: Math.min(parseInt(sp.get('limit') || '200', 10) || 200, 1000) },
    };
    const search = (sp.get('search') || '').trim();
    if (search) {
      where.push(`(c.DisplayName ${AI_LIKE} @S OR c.Phone ${AI_LIKE} @S OR cu.Name ${AI_LIKE} @S)`);
      p.S = { type: sql.NVarChar(120), value: `%${search}%` };
    }
    const channel = sp.get('channel');
    if (channel && channel !== 'all') {
      where.push('c.Channel = @Ch');
      p.Ch = { type: sql.VarChar(20), value: channel };
    }
    const accountId = parseInt(sp.get('accountId') || '', 10);
    if (accountId) {
      where.push('c.AccountId = @Acc');
      p.Acc = { type: sql.Int, value: accountId };
    }
    const contacts = await executeQuery<any>(
      `SELECT TOP (@L) c.Id, c.Channel, c.DisplayName, c.AvatarUrl, c.Phone, c.IsFriend, c.CustomerId,
              a.Name AS AccountName, cu.Name AS CustomerName, cu.[Rank] AS CustomerRank,
              (SELECT TOP 1 t.Id FROM ChatThreads t WHERE t.ContactId = c.Id) AS ThreadId
       FROM ChatContacts c
       JOIN ChatAccounts a ON a.Id = c.AccountId
       LEFT JOIN Customers cu ON cu.Id = c.CustomerId
       WHERE ${where.join(' AND ')}
       ORDER BY c.DisplayName`,
      p
    );
    return NextResponse.json({ contacts });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
