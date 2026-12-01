import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { getThreadContext } from '@/lib/chat/store';
import { emitChat } from '@/lib/chat/bus';
import { requestUser } from '@/lib/chat/common';
import { denyThread } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';

/** Tin nhắn của thread: ?before=<messageId>&limit=50 (mới nhất ở cuối) */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    const denied = await denyThread(req, id);
    if (denied) return denied;
    const thread = await getThreadContext(id);
    if (!thread) return NextResponse.json({ error: 'Không tìm thấy hội thoại' }, { status: 404 });
    const sp = req.nextUrl.searchParams;
    const limit = Math.min(parseInt(sp.get('limit') || '50', 10) || 50, 200);
    const before = parseInt(sp.get('before') || '', 10);
    const after = parseInt(sp.get('after') || '', 10);
    const p: Record<string, { type: any; value: any }> = {
      T: { type: sql.Int, value: id },
      L: { type: sql.Int, value: limit },
    };
    let cond = '';
    if (before) {
      cond = 'AND (m.SentAt < (SELECT SentAt FROM ChatMessages WHERE Id = @B) OR (m.SentAt = (SELECT SentAt FROM ChatMessages WHERE Id = @B) AND m.Id < @B))';
      p.B = { type: sql.BigInt, value: before };
    } else if (after) {
      cond = 'AND m.Id > @A';
      p.A = { type: sql.BigInt, value: after };
    }
    const rows = await executeQuery<any>(
      `SELECT TOP (@L) m.Id, m.Direction, m.MsgType, m.Content, m.Attachments, m.SenderName, m.SentBy, m.SentAt
       FROM ChatMessages m WHERE m.ThreadId = @T ${cond}
       ORDER BY m.SentAt DESC, m.Id DESC`,
      p
    );
    const messages = rows.reverse().map((m) => ({ ...m, Attachments: m.Attachments ? JSON.parse(m.Attachments) : [] }));

    let customer = null;
    if (thread.CustomerId) {
      const cs = await executeQuery<any>(
        'SELECT Id, CustomerCode, Name, Phone, Email, Address, Birthday, [Rank], Points, TotalSpent, Tags, Notes FROM Customers WHERE Id = @Id',
        { Id: { type: sql.Int, value: thread.CustomerId } }
      );
      customer = cs[0] || null;
    }
    return NextResponse.json({ thread, messages, customer, hasMore: rows.length === limit });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PATCH { read?: true, unread?: true (đánh dấu chưa đọc), status?: 'open'|'done', assignTo?: string|null } */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    const denied = await denyThread(req, id);
    if (denied) return denied;
    const body = await req.json();
    const { user } = requestUser(req);
    const sets: string[] = [];
    const p: Record<string, { type: any; value: any }> = { Id: { type: sql.Int, value: id } };
    if (body.read) sets.push('UnreadCount = 0');
    else if (body.unread) sets.push('UnreadCount = CASE WHEN UnreadCount > 0 THEN UnreadCount ELSE 1 END');
    if (body.status === 'open' || body.status === 'done') {
      sets.push('Status = @S');
      p.S = { type: sql.VarChar(20), value: body.status };
    }
    if (body.assignTo !== undefined) {
      sets.push('AssignedTo = @As');
      p.As = { type: sql.NVarChar(100), value: body.assignTo === 'me' ? user : body.assignTo || null };
    }
    if (!sets.length) return NextResponse.json({ success: true });
    await executeNonQuery(`UPDATE ChatThreads SET ${sets.join(', ')}, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, p);
    emitChat({ type: 'thread', threadId: id });
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
