import { NextRequest, NextResponse } from 'next/server';
import { fetchTrelloBoards, getTrelloConfig } from '@/lib/chat/trello';
import { isManagerRole, requestUser } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';

/** POST { apiKey?, token? } — bỏ trống thì dùng giá trị đã lưu. */
export async function POST(req: NextRequest) {
  try {
    const { role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
    const body = await req.json().catch(() => ({}));
    const cfg = await getTrelloConfig();
    const apiKey = String(body.apiKey || '').trim() || cfg.apiKey;
    const token = String(body.token || '').trim() || cfg.token;
    if (!apiKey || !token) return NextResponse.json({ error: 'Nhập API key và token Trello' }, { status: 400 });
    const boards = await fetchTrelloBoards(apiKey, token);
    return NextResponse.json({ boards });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
