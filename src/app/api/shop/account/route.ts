import { NextRequest, NextResponse } from 'next/server';
import { ShopError } from '@/lib/shop/orders';
import { shopRateOk } from '@/lib/shop/rateLimit';
import { recordConsent } from '@/lib/shop/consentLog';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';
import {
  clearSessionCookie,
  getShopCustomer,
  listAccountOrders,
  listAccountStoreOrders,
  loginAccount,
  resetPasswordWithOtp,
  verifyAccountPhone,
  publicAccount,
  registerAccount,
  setAccountPassword,
  setSessionCookie,
  updateProfile,
} from '@/lib/shop/customerAuth';
import { loginBlocked, recordLoginFailure, clearLoginFailures, clientIp } from '@/lib/loginRateLimit';
import { sendOtp } from '@/lib/shop/otp';
import { executeScalar, sql } from '@/lib/db';
import { normalizePhone } from '@/lib/shop/orders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noStore = { 'Cache-Control': 'no-store' };

function fail(e: unknown, fallback: string) {
  if (e instanceof ShopError) return NextResponse.json({ error: e.message }, { status: e.status, headers: noStore });
  console.error('[shop-account]', e);
  return NextResponse.json({ error: fallback }, { status: 500, headers: noStore });
}

/**
 * CÔNG KHAI (cookie phiên khách `cc_shop_session`).
 * GET → { account | null, orders? } (?orders=1 kèm lịch sử mua hàng)
 */
export async function GET(req: NextRequest) {
  try {
    const a = await getShopCustomer(req);
    if (!a) return NextResponse.json({ account: null }, { headers: noStore });
    const withOrders = req.nextUrl.searchParams.get('orders') === '1';
    if (!withOrders) return NextResponse.json({ account: publicAccount(a) }, { headers: noStore });
    const [orders, storeOrders] = await Promise.all([listAccountOrders(a), listAccountStoreOrders(a)]);
    return NextResponse.json({ account: publicAccount(a), orders, storeOrders }, { headers: noStore });
  } catch (e) {
    return fail(e, 'Không tải được tài khoản, vui lòng thử lại');
  }
}

/**
 * POST { action, ... }
 *  - send_otp { purpose: 'register'|'reset'|'verify', phone } → gửi mã 6 số qua Zalo (verify: SĐT lấy từ phiên)
 *  - register { phone, fullName, password, otp } · reset { phone, otp, newPassword } · verify { otp }
 *  - login { phone, password } · logout · password { currentPassword, newPassword }
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
  try {
    switch (body.action) {
      case 'send_otp': {
        const purpose = body.purpose;
        if (!['register', 'reset', 'verify'].includes(purpose)) return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
        if (body.website) return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
        if (!shopRateOk(req, 'otp', 10, 60 * 60_000)) {
          return NextResponse.json({ error: 'Yêu cầu mã quá nhiều lần, vui lòng thử lại sau' }, { status: 429 });
        }
        let phone = normalizePhone(body.phone);
        if (purpose === 'verify') {
          const a = await getShopCustomer(req);
          if (!a) return NextResponse.json({ error: 'Vui lòng đăng nhập lại' }, { status: 401 });
          if (a.PhoneVerifiedAt) return NextResponse.json({ error: 'Số điện thoại đã được xác minh' }, { status: 400 });
          phone = a.Phone;
        }
        if (!phone) return NextResponse.json({ error: 'Số điện thoại không hợp lệ' }, { status: 400 });
        if (purpose !== 'verify') {
          // Kiểm tra trước để không gửi mã vô ích
          const { ensureAccountSchema } = await import('@/lib/shop/customerAuth');
          await ensureAccountSchema();
          const exists = await executeScalar<number>('SELECT TOP 1 Id FROM ShopAccounts WHERE Phone = @P', { P: { type: sql.NVarChar(20), value: phone } });
          if (purpose === 'register' && exists) {
            return NextResponse.json({ error: 'Số điện thoại này đã có tài khoản — vui lòng đăng nhập' }, { status: 409, headers: noStore });
          }
          if (purpose === 'reset' && !exists) {
            return NextResponse.json({ error: 'Số điện thoại này chưa có tài khoản — vui lòng tạo tài khoản' }, { status: 404, headers: noStore });
          }
        }
        const r = await sendOtp(phone, purpose, clientIp(req));
        return NextResponse.json({ ok: true, resendIn: r.resendIn }, { headers: noStore });
      }
      case 'reset': {
        const key = `shop-reset#${String(body.phone || '').replace(/\D/g, '')}`;
        const blocked = loginBlocked(req, key);
        if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });
        try {
          const a = await resetPasswordWithOtp(body.phone, body.otp, body.newPassword);
          clearLoginFailures(req, key);
          clearLoginFailures(req, `shop#${a.Phone.replace(/\D/g, '')}`);
          return setSessionCookie(NextResponse.json({ account: publicAccount(a) }, { headers: noStore }), req, a);
        } catch (e) {
          if (e instanceof ShopError && e.status === 400) recordLoginFailure(req, key);
          throw e;
        }
      }
      case 'verify': {
        const a = await getShopCustomer(req);
        if (!a) return NextResponse.json({ error: 'Vui lòng đăng nhập lại' }, { status: 401 });
        const next = await verifyAccountPhone(a, body.otp);
        return NextResponse.json({ account: publicAccount(next) }, { headers: noStore });
      }
      case 'register': {
        if (body.website) return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
        if (body.agree !== true) return NextResponse.json({ error: CONSENT_REQUIRED }, { status: 400 });
        if (!shopRateOk(req, 'register', 5, 60 * 60_000)) {
          return NextResponse.json({ error: 'Đăng ký quá nhiều lần, vui lòng thử lại sau' }, { status: 429 });
        }
        const a = await registerAccount(body);
        await recordConsent('account', 'ShopAccounts', a.Id, a.Phone);
        return setSessionCookie(NextResponse.json({ account: publicAccount(a) }, { headers: noStore }), req, a);
      }
      case 'login': {
        const key = `shop#${String(body.phone || '').replace(/\D/g, '')}`;
        const blocked = loginBlocked(req, key);
        if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });
        try {
          const a = await loginAccount(body.phone, body.password);
          clearLoginFailures(req, key);
          return setSessionCookie(NextResponse.json({ account: publicAccount(a) }, { headers: noStore }), req, a);
        } catch (e) {
          if (e instanceof ShopError && e.status === 401) recordLoginFailure(req, key);
          throw e;
        }
      }
      case 'logout':
        return clearSessionCookie(NextResponse.json({ ok: true }, { headers: noStore }), req);
      case 'password': {
        const a = await getShopCustomer(req);
        if (!a) return NextResponse.json({ error: 'Vui lòng đăng nhập lại' }, { status: 401 });
        const key = `shop-pw#${a.Id}`;
        const blocked = loginBlocked(req, key);
        if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });
        try {
          const next = await setAccountPassword(a.Id, body.newPassword, body.currentPassword ?? '');
          clearLoginFailures(req, key);
          // Phiên mới cho máy này (các máy khác bị đăng xuất)
          return setSessionCookie(NextResponse.json({ ok: true }, { headers: noStore }), req, next);
        } catch (e) {
          if (e instanceof ShopError && e.status === 401) recordLoginFailure(req, key);
          throw e;
        }
      }
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return fail(e, 'Có lỗi xảy ra, vui lòng thử lại');
  }
}

/** PUT { fullName, email, birthday, address } — khách sửa thông tin (SĐT không đổi được). */
export async function PUT(req: NextRequest) {
  try {
    const a = await getShopCustomer(req);
    if (!a) return NextResponse.json({ error: 'Vui lòng đăng nhập lại' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const next = await updateProfile(a, body || {});
    return NextResponse.json({ account: publicAccount(next) }, { headers: noStore });
  } catch (e) {
    return fail(e, 'Chưa lưu được thông tin, vui lòng thử lại');
  }
}
