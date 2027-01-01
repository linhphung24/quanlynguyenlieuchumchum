import { NextRequest, NextResponse } from 'next/server';
import { AI_LIKE } from '@/lib/searchText';
import { executeQuery, sql } from '@/lib/db';
import { accessSql, getChatAccess } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';

/** Danh sách hội thoại: ?channel=&accountId=&filter=unread|open|done|mine&search=&user= */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const access = accessSql(await getChatAccess(req), 't.AccountId');
    const where = ['t.LastMessageAt IS NOT NULL'];
    if (access) where.push(access);
    const params: Record<string, { type: any; value: any }> = {
      Limit: { type: sql.Int, value: Math.min(parseInt(sp.get('limit') || '200', 10) || 200, 500) },
    };
    const channel = sp.get('channel');
    if (channel && channel !== 'all') {
      where.push('t.Channel = @Ch');
      params.Ch = { type: sql.VarChar(20), value: channel };
    }
    const accountId = parseInt(sp.get('accountId') || '', 10);
    if (accountId) {
      where.push('t.AccountId = @Acc');
      params.Acc = { type: sql.Int, value: accountId };
    }
    const filter = sp.get('filter');
    if (filter === 'unread') where.push('t.UnreadCount > 0');
    if (filter === 'open') where.push("t.Status = 'open'");
    if (filter === 'done') where.push("t.Status = 'done'");
    if (filter === 'mine' && sp.get('user')) {
      where.push('t.AssignedTo = @Me');
      params.Me = { type: sql.NVarChar(100), value: sp.get('user') };
    }
    const search = (sp.get('search') || '').trim();
    if (search) {
      where.push(`(c.DisplayName ${AI_LIKE} @S OR c.Phone ${AI_LIKE} @S OR cu.Name ${AI_LIKE} @S OR cu.Phone ${AI_LIKE} @S OR t.LastMessage ${AI_LIKE} @S)`);
      params.S = { type: sql.NVarChar(120), value: `%${search}%` };
    }

    const threads = await executeQuery<any>(
      `SELECT TOP (@Limit) t.Id, t.AccountId, t.Channel, t.LastMessage, t.LastMessageAt, t.LastDirection, t.UnreadCount,
              t.Status, t.AssignedTo, t.ContactId, a.Name AS AccountName, a.AvatarUrl AS AccountAvatar, a.IsActive AS AccountActive,
              c.DisplayName, c.AvatarUrl, c.Phone AS ContactPhone, c.CustomerId,
              CAST(CASE WHEN t.PlatformThreadId LIKE 'g:%' THEN 1 ELSE 0 END AS BIT) AS IsGroup,
              cu.Name AS CustomerName, cu.[Rank] AS CustomerRank, cu.Points AS CustomerPoints
       FROM ChatThreads t
       JOIN ChatAccounts a ON a.Id = t.AccountId
       LEFT JOIN ChatContacts c ON c.Id = t.ContactId
       LEFT JOIN Customers cu ON cu.Id = c.CustomerId
       WHERE ${where.join(' AND ')}
       ORDER BY t.LastMessageAt DESC`,
      params
    );
    const unread = await executeQuery<any>(
      `SELECT t.Channel, t.AccountId, SUM(CASE WHEN t.UnreadCount > 0 THEN 1 ELSE 0 END) AS N
       FROM ChatThreads t JOIN ChatAccounts a ON a.Id = t.AccountId WHERE a.IsActive = 1${access ? ` AND ${access}` : ''} GROUP BY t.Channel, t.AccountId`
    );
    const unreadByChannel: Record<string, number> = {};
    const unreadByAccount: Record<string, number> = {};
    for (const r of unread) {
      unreadByChannel[r.Channel] = (unreadByChannel[r.Channel] || 0) + (Number(r.N) || 0);
      unreadByAccount[r.AccountId] = Number(r.N) || 0;
    }
    return NextResponse.json({ threads, unreadByChannel, unreadByAccount });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
