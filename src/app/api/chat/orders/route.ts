import { NextRequest, NextResponse } from 'next/server';
import { AI_LIKE } from '@/lib/searchText';
import { executeQuery, sql } from '@/lib/db';
import { createChatOrder } from '@/lib/chat/orders';
import { requestUser } from '@/lib/chat/common';
import { denyThread } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** ?status=&search=&from=&to=&customerId=&threadId= */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const where = ['1=1'];
    const p: Record<string, { type: any; value: any }> = {
      L: { type: sql.Int, value: Math.min(parseInt(sp.get('limit') || '300', 10) || 300, 1000) },
    };
    const status = sp.get('status');
    if (status && status !== 'all') {
      if (status === 'active') where.push("o.Status NOT IN ('done', 'cancelled')");
      else {
        where.push('o.Status = @St');
        p.St = { type: sql.VarChar(20), value: status };
      }
    }
    const search = (sp.get('search') || '').trim();
    if (search) {
      where.push(`(o.OrderCode ${AI_LIKE} @S OR o.CustomerName ${AI_LIKE} @S OR o.Phone ${AI_LIKE} @S)`);
      p.S = { type: sql.NVarChar(120), value: `%${search}%` };
    }
    if (sp.get('from')) {
      where.push('o.CreatedAt >= @F');
      p.F = { type: sql.DateTime2, value: new Date(sp.get('from') + 'T00:00:00+07:00') };
    }
    if (sp.get('to')) {
      where.push('o.CreatedAt < DATEADD(DAY, 1, @To)');
      p.To = { type: sql.DateTime2, value: new Date(sp.get('to') + 'T00:00:00+07:00') };
    }
    const customerId = parseInt(sp.get('customerId') || '', 10);
    if (customerId) {
      where.push('o.CustomerId = @Cu');
      p.Cu = { type: sql.Int, value: customerId };
    }
    const threadId = parseInt(sp.get('threadId') || '', 10);
    if (threadId) {
      where.push('o.ThreadId = @Th');
      p.Th = { type: sql.Int, value: threadId };
    }
    const orders = await executeQuery<any>(
      `SELECT TOP (@L) o.*, cu.CustomerCode, cu.[Rank] AS CustomerRank
       FROM ChatOrders o LEFT JOIN Customers cu ON cu.Id = o.CustomerId
       WHERE ${where.join(' AND ')} ORDER BY o.Id DESC`,
      p
    );
    for (const o of orders) {
      try {
        o.Items = JSON.parse(o.Items || '[]');
      } catch {
        o.Items = [];
      }
    }
    return NextResponse.json({ orders });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = requestUser(req);
    const body = await req.json();
    // Đơn gắn hội thoại sẽ gửi tin xác nhận vào hội thoại đó → phải có quyền tài khoản chat
    if (body?.threadId) {
      const denied = await denyThread(req, Number(body.threadId));
      if (denied) return denied;
    }
    const r = await createChatOrder(body, user);
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
