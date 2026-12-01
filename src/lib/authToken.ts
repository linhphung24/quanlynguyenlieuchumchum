/**
 * Access token (JWT HS256) cho app điện thoại — dùng Web Crypto nên chạy được cả ở middleware (Edge) lẫn route Node.
 * Bí mật ký: env AUTH_JWT_SECRET (≥ 32 ký tự). Middleware không đọc được DB nên KHÔNG tự sinh vào DB như các secret khác.
 */

export interface AccessTokenPayload {
  /** Users.Id */
  sub: number;
  /** Tên hiển thị dùng làm x-user (FullName || Username — giống web, để so khớp AssignedTo / SentBy) */
  name: string;
  username: string;
  role: string;
  iat: number;
  exp: number;
}

export const ACCESS_TOKEN_TTL_SEC = 60 * 60; // 1 giờ (app điện thoại, gia hạn bằng refresh token)

/** Cookie phiên bản web (httpOnly). Trang web gọi /api/auth/session định kỳ để gia hạn + cập nhật quyền mới. */
export const SESSION_COOKIE = 'cc_session';
export const WEB_SESSION_TTL_SEC = 12 * 60 * 60;

function getSecret(): string {
  const s = process.env.AUTH_JWT_SECRET || '';
  if (s.length < 32) throw new Error('Chưa cấu hình AUTH_JWT_SECRET (≥ 32 ký tự) trên server');
  return s;
}

export function isAuthTokenConfigured() {
  return (process.env.AUTH_JWT_SECRET || '').length >= 32;
}

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const enc = new TextEncoder();

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(getSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signAccessToken(p: Omit<AccessTokenPayload, 'iat' | 'exp'>, ttlSec = ACCESS_TOKEN_TTL_SEC) {
  const now = Math.floor(Date.now() / 1000);
  const payload: AccessTokenPayload = { ...p, iat: now, exp: now + ttlSec };
  const head = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(`${head}.${body}`)));
  return { token: `${head}.${body}.${b64url(sig)}`, expiresAt: payload.exp };
}

/** Trả payload nếu chữ ký đúng và còn hạn; ngược lại null. */
export async function verifyAccessToken(token: string): Promise<AccessTokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    if (head.alg !== 'HS256') return null;
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(), b64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1]))) as AccessTokenPayload;
    if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch {
    return null;
  }
}
