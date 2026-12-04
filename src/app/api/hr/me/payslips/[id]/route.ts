import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { respondPayslip } from '@/lib/hr/payroll';

export const dynamic = 'force-dynamic';

/** { action: 'confirm' | 'feedback', note } — nhân viên xác nhận / phản hồi phiếu lương của mình. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const body = await req.json();
    if (body?.action !== 'confirm' && body?.action !== 'feedback') return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    await respondPayslip(Number(params.id), a.userId, body.action, body.note, a.user);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hrError(e);
  }
}
