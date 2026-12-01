import { NextRequest, NextResponse } from 'next/server';
import { updateChatOrderStatus, retryTrelloCard, OrderStatus } from '@/lib/chat/orders';
import { requestUser } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PATCH { status } */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user } = requestUser(req);
    const body = await req.json();
    const order = await updateChatOrderStatus(parseInt(params.id, 10), body.status as OrderStatus, user);
    return NextResponse.json({ success: true, order });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST { action: 'retry-trello' } */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action !== 'retry-trello') return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    const r = await retryTrelloCard(parseInt(params.id, 10));
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
