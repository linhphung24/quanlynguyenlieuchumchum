import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { AiError } from '@/lib/ai/client';
import { askData } from '@/lib/ai/dataAsk';
import { canAskData } from '@/lib/constants';

export const dynamic = 'force-dynamic';

/** POST {question, history?: [{role, content}]}: hỏi đáp số liệu (AI gọi hàm đọc báo cáo có sẵn). Quản lý / kế toán / admin. */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  if (!canAskData(a.role)) return NextResponse.json({ error: 'Chỉ quản lý / kế toán / admin được hỏi số liệu' }, { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    const r = await askData(String(body.question || ''), Array.isArray(body.history) ? body.history : [], a.user);
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e instanceof AiError ? e.status : 500 });
  }
}
