import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { checkOwnPassword, clearPayCookies, isPayUnlocked, payJson, payLockedResponse } from '@/lib/hr/payLock';

export const dynamic = 'force-dynamic';

/** Mở khoá phần lương trên web: { password } → mở 15 phút | { action: 'touch' } → gia hạn khi đang thao tác. */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const b = await req.json().catch(() => ({}));
    if (b?.action === 'touch') return isPayUnlocked(req) ? payJson(req, a.userId, { ok: true }) : payLockedResponse();
    const bad = await checkOwnPassword(req, a.userId, b?.password);
    return bad || payJson(req, a.userId, { ok: true });
  } catch (e) {
    return hrError(e);
  }
}

/** Khoá lại ngay. */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  clearPayCookies(res);
  return res;
}
