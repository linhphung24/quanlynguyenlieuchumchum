import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { executeQuery, sql } from '@/lib/db';
import { verifyPassword } from '@/lib/password';
import { clearLoginFailures, loginBlocked, recordLoginFailure } from '@/lib/loginRateLimit';
import { hrError } from '@/lib/hr/apiUtil';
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
  const key = `me#${a.userId}`;
  if (loginBlocked(req, key)) {
    return NextResponse.json({ error: 'Nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.' }, { status: 429 });
  }
  try {
    const b = await req.json().catch(() => ({}));
    const rows = await executeQuery<{ PasswordHash: string }>('SELECT PasswordHash FROM Users WHERE Id = @Id', {
      Id: { type: sql.Int, value: a.userId },
    });
    if (!rows[0] || !verifyPassword(String(b?.password ?? ''), rows[0].PasswordHash)) {
      recordLoginFailure(req, key);
      return NextResponse.json({ error: 'Mật khẩu không đúng', code: 'wrong_password' }, { status: 400 });
    }
    clearLoginFailures(req, key);
    return NextResponse.json({ payslips: await myPayslips(a.userId) });
  } catch (e) {
    return hrError(e);
  }
}
