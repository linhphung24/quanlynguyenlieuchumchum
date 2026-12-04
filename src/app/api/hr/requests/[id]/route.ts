import { NextRequest, NextResponse } from 'next/server';
import { actorOf, hrError } from '@/lib/hr/apiUtil';
import { decideRequest } from '@/lib/hr/requests';

export const dynamic = 'force-dynamic';

/** { action: 'approve' | 'reject' | 'cancel', note? } — quyền kiểm tra trong decideRequest (người gửi / quản lý / trưởng tổ). */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const actor = actorOf(req);
  if (!actor.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const body = await req.json();
    const action = body?.action;
    if (!['approve', 'reject', 'cancel'].includes(action)) return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    return NextResponse.json({ request: await decideRequest(Number(params.id), action, actor, body?.note) });
  } catch (e) {
    return hrError(e);
  }
}
