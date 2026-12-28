import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { clearLoginFailures, loginBlocked, recordLoginFailure } from '@/lib/loginRateLimit';
import { changeOwnPassword } from '@/lib/users/profileService';
import { revokeOtherRefreshTokens } from '@/lib/mobile/mobileAuthService';
import { revokeQuickLogins } from '@/lib/users/quickLoginService';

export const dynamic = 'force-dynamic';

/**
 * Tự đổi mật khẩu: `{ currentPassword, newPassword, refreshToken? }`.
 * Sai mật khẩu hiện tại tính chung bộ đếm chặn dò mật khẩu với đăng nhập.
 * Đổi xong → thu hồi mọi phiên app khác (giữ phiên gửi kèm `refreshToken`). Phiên web (cookie 12 giờ) hết hạn tự nhiên.
 */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const key = `me#${a.userId}`;
  const blocked = loginBlocked(req, key);
  if (blocked) return NextResponse.json({ error: 'Nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.' }, { status: 429 });
  try {
    const b = await req.json().catch(() => ({}));
    await changeOwnPassword(a.userId, String(b.currentPassword ?? ''), String(b.newPassword ?? ''), a.user);
    clearLoginFailures(req, key);
    await revokeOtherRefreshTokens(a.userId, typeof b.refreshToken === 'string' ? b.refreshToken : null);
    await revokeQuickLogins(a.userId).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    if (e?.code === 'wrong_password') recordLoginFailure(req, key);
    return NextResponse.json({ error: e?.message || 'Lỗi đổi mật khẩu' }, { status: e?.status || 500 });
  }
}
