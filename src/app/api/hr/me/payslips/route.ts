import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { checkOwnPassword } from '@/lib/hr/payLock';
import { myPayslips } from '@/lib/hr/payroll';

export const dynamic = 'force-dynamic';

/**
 * Phiếu lương đã công bố của tôi (24 tháng gần nhất) — "bảo mật 2 lớp": phải nhập lại mật khẩu đăng nhập.
 * GET chỉ trả số phiếu chưa xác nhận (không có số tiền); POST `{ password }` trả danh sách đầy đủ.
 * Sai mật khẩu tính chung bộ đếm chặn dò mật khẩu (khoá `me#<userId>`).
 */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  return NextResponse.json({ error: 'Nhập mật khẩu để xem phiếu lương', code: 'password_required' }, { status: 403 });
}

export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const b = await req.json().catch(() => ({}));
    const bad = await checkOwnPassword(req, a.userId, b?.password);
    if (bad) return bad;
    return NextResponse.json({ payslips: await myPayslips(a.userId) });
  } catch (e) {
    return hrError(e);
  }
}
