/**
 * Băm mật khẩu PBKDF2-HMAC-SHA256. Định dạng lưu trong Users.PasswordHash:
 *   pbkdf2_sha256$<số vòng>$<salt base64>$<hash base64>
 * (Thư mục winforms/ có PasswordHasher.cs cùng định dạng, nhưng WinForms đã NGỪNG dùng từ 11/2026.)
 *
 * Chuyển đổi dần: mật khẩu cũ dạng thô vẫn đăng nhập được và tự chuyển sang băm ở lần đăng nhập đúng kế tiếp;
 * mật khẩu mới/đổi luôn lưu dạng băm. scripts/hash_existing_passwords.js băm nốt tài khoản chưa đăng nhập lại.
 */
import crypto from 'crypto';

const PREFIX = 'pbkdf2_sha256';
const ITERATIONS = 120_000;
const KEY_LEN = 32;

export const MIN_PASSWORD_LENGTH = 6;

export function isHashedPassword(stored: string | null | undefined) {
  return !!stored && stored.startsWith(PREFIX + '$');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const dk = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEY_LEN, 'sha256');
  return `${PREFIX}$${ITERATIONS}$${salt.toString('base64')}$${dk.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  if (!isHashedPassword(stored)) {
    // Mật khẩu cũ dạng thô — so sánh thời gian cố định
    const a = Buffer.from(password, 'utf8');
    const b = Buffer.from(stored, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const parts = stored.split('$');
  if (parts.length !== 4) return false;
  const iterations = parseInt(parts[1], 10);
  if (!iterations || iterations < 1000 || iterations > 10_000_000) return false;
  const salt = Buffer.from(parts[2], 'base64');
  const expected = Buffer.from(parts[3], 'base64');
  const dk = crypto.pbkdf2Sync(password, salt, iterations, expected.length, 'sha256');
  return dk.length === expected.length && crypto.timingSafeEqual(dk, expected);
}

export function validateNewPassword(password: string) {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw Object.assign(new Error(`Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự`), { status: 400 });
  }
}
