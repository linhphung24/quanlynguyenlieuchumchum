/**
 * Khoá phần lương trên web: phải nhập lại mật khẩu tài khoản, mở được 15 phút tính từ thao tác lương gần nhất.
 *  - `cc_pay`    : cookie httpOnly đã ký (người + hạn) — máy chủ kiểm tra cái này.
 *  - `cc_pay_on` : cookie trình duyệt đọc được, cùng thời hạn, chỉ để giao diện biết lúc nào hết hạn (không có giá trị bảo mật).
 * Chỉ gia hạn khi người dùng thao tác trên màn lương; các lượt gọi tự động (Tổng quan, danh sách nhân viên) chỉ xem trạng thái.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, sql } from '@/lib/db';
import { verifyPassword } from '@/lib/password';
import { clearLoginFailures, loginBlocked, recordLoginFailure } from '@/lib/loginRateLimit';
import { AuthedUser, PermAction, authedUser, requirePermission } from '@/lib/serverAuth';

export const PAY_COOKIE = 'cc_pay';
export const PAY_FLAG_COOKIE = 'cc_pay_on';
export const PAY_UNLOCK_SEC = 15 * 60;

function sign(body: string): string {
  const secret = process.env.AUTH_JWT_SECRET || '';
  if (secret.length < 32) throw new Error('Chưa cấu hình AUTH_JWT_SECRET trên server');
  const key = createHmac('sha256', secret).update('hr-pay-lock-v1').digest();
  return createHmac('sha256', key).update(body).digest('base64url');
}

export function makePayToken(userId: number, nowMs = Date.now()): string {
  const body = `${userId}.${Math.floor(nowMs / 1000) + PAY_UNLOCK_SEC}`;
  return `${body}.${sign(body)}`;
}

export function checkPayToken(token: string | undefined, userId: number, nowMs = Date.now()): boolean {
  const p = String(token || '').split('.');
  if (p.length !== 3 || !userId || Number(p[0]) !== userId) return false;
  if (!(Number(p[1]) > nowMs / 1000)) return false;
  const a = Buffer.from(p[2]);
  const b = Buffer.from(sign(`${p[0]}.${p[1]}`));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Phần lương đang mở khoá cho người gọi (không gia hạn). */
export function isPayUnlocked(req: NextRequest): boolean {
  return checkPayToken(req.cookies.get(PAY_COOKIE)?.value, authedUser(req).userId);
}

export function payLockedResponse() {
  return NextResponse.json({ error: 'Nhập mật khẩu để mở phần lương', code: 'pay_locked' }, { status: 403 });
}

export function setPayCookies(res: NextResponse, req: NextRequest, userId: number) {
  const secure = (req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')) === 'https';
  const base = { secure, sameSite: 'strict' as const, path: '/', maxAge: PAY_UNLOCK_SEC };
  res.cookies.set(PAY_COOKIE, makePayToken(userId), { ...base, httpOnly: true });
  res.cookies.set(PAY_FLAG_COOKIE, '1', { ...base, httpOnly: false });
}

export function clearPayCookies(res: NextResponse) {
  res.cookies.set(PAY_COOKIE, '', { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 0 });
  res.cookies.set(PAY_FLAG_COOKIE, '', { sameSite: 'strict', path: '/', maxAge: 0 });
}

/** Kiểm tra quyền + khoá lương. Trả NextResponse (401 / 403) khi không được phép. */
export async function requirePay(req: NextRequest, action: PermAction, featureKey = 'Menu_Payroll'): Promise<AuthedUser | NextResponse> {
  const a = await requirePermission(req, featureKey, action);
  if (a instanceof NextResponse) return a;
  return isPayUnlocked(req) ? a : payLockedResponse();
}

/** Trả JSON và gia hạn 15 phút (dùng ở API của màn lương). */
export function payJson(req: NextRequest, userId: number, data: unknown): NextResponse {
  const res = NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  setPayCookies(res, req, userId);
  return res;
}

/**
 * Nhập lại mật khẩu của chính mình. null = đúng. Sai tính vào bộ đếm chặn dò (khoá `me#<userId>`, chung với phiếu lương trên app).
 */
export async function checkOwnPassword(req: NextRequest, userId: number, password: unknown): Promise<NextResponse | null> {
  const key = `me#${userId}`;
  if (loginBlocked(req, key)) {
    return NextResponse.json({ error: 'Nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.' }, { status: 429 });
  }
  const rows = await executeQuery<{ PasswordHash: string }>('SELECT PasswordHash FROM Users WHERE Id = @Id', {
    Id: { type: sql.Int, value: userId },
  });
  if (!rows[0] || !verifyPassword(String(password ?? ''), rows[0].PasswordHash)) {
    recordLoginFailure(req, key);
    return NextResponse.json({ error: 'Mật khẩu không đúng', code: 'wrong_password' }, { status: 400 });
  }
  clearLoginFailures(req, key);
  return null;
}
