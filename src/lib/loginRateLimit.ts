/**
 * Chặn dò mật khẩu: sai quá 8 lần / 15 phút theo (IP + tên đăng nhập) hoặc 30 lần / 15 phút theo IP → khoá tạm.
 * Đếm trong bộ nhớ tiến trình (PM2 chạy 1 instance); khởi động lại server thì đếm lại từ đầu.
 */
import { NextRequest } from 'next/server';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_USER = 8;
const MAX_PER_IP = 30;

const g = globalThis as unknown as { __loginFails?: Map<string, { count: number; first: number }> };
const fails = (g.__loginFails ??= new Map());

export function clientIp(req: NextRequest) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
}

function hit(key: string) {
  const now = Date.now();
  const e = fails.get(key);
  if (!e || now - e.first > WINDOW_MS) fails.set(key, { count: 1, first: now });
  else e.count++;
  if (fails.size > 5000) {
    for (const [k, v] of fails) if (now - v.first > WINDOW_MS) fails.delete(k);
  }
}

function blocked(key: string, max: number) {
  const e = fails.get(key);
  return !!e && Date.now() - e.first <= WINDOW_MS && e.count >= max;
}

/** Trả thông báo lỗi nếu đang bị khoá tạm, ngược lại null. */
export function loginBlocked(req: NextRequest, username: string): string | null {
  const ip = clientIp(req);
  if (blocked(`u:${ip}:${username.toLowerCase()}`, MAX_PER_USER) || blocked(`ip:${ip}`, MAX_PER_IP)) {
    return 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.';
  }
  return null;
}

export function recordLoginFailure(req: NextRequest, username: string) {
  const ip = clientIp(req);
  hit(`u:${ip}:${username.toLowerCase()}`);
  hit(`ip:${ip}`);
}

export function clearLoginFailures(req: NextRequest, username: string) {
  fails.delete(`u:${clientIp(req)}:${username.toLowerCase()}`);
}
