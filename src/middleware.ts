import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, verifyAccessToken } from '@/lib/authToken';
import { isUnassignedRole } from '@/lib/constants';

/**
 * Xác thực mọi request /api/*:
 * - App điện thoại: `Authorization: Bearer <token>`; bản web: cookie httpOnly `cc_session` (lib/webSession).
 * - Token hợp lệ → GHI ĐÈ x-user / x-user-role / x-user-id theo token, nên các route cũ đọc header
 *   (requestUser, getSafeHeaderUser/Role, getCurrentUser) dùng được ngay mà client không tự khai được.
 * - Không có / sai token → 401. App nhận code `token_invalid` thì tự đổi refresh token.
 * - Route công khai (webhook, OAuth callback, tệp chat, đăng nhập, cron) đi qua nhưng bị xoá header danh tính tự khai.
 */
const PUBLIC_EXACT = new Set([
  '/api/auth/login',
  // Đăng nhập nhanh bằng PIN trên máy đã ghi nhớ (token máy + PIN, khoá sau 5 lần sai)
  '/api/auth/pin',
  '/api/auth/token',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/chat/facebook/webhook',
  '/api/chat/zalo-oa/webhook',
  '/api/chat/facebook/oauth/callback',
  '/api/chat/zalo-oa/oauth/callback',
  '/api/pos/payments/webhook',
  // SMS biến động số dư chuyển tiếp từ iPhone (xác thực bằng khoá bí mật trong route)
  '/api/payments/bank-sms',
  // App Windows đồng bộ máy chấm công vân tay (xác thực bằng khoá máy x-device-key trong route)
  '/api/hr/device-sync',
  // App bị đánh thức ở nền gửi kết quả kiểm tra Wi-Fi lúc hết ca — xác thực bằng token ký trong thông báo ngầm
  '/api/hr/attendance/presence',
  '/api/alerts/zalo/webhook',
  // Bot Zalo nhận đơn từ (xác thực bằng khoá X-Bot-Api-Secret-Token trong route)
  '/api/hr/zalo-bot/webhook',
]);
// Tệp đính kèm chat phải công khai để Facebook / Zalo tải được (tên tệp ngẫu nhiên 128 bit)
// Cửa hàng online cho khách (/shop): xem món, đặt hàng, tra cứu đơn — không đăng nhập (giới hạn tần suất trong route)
// /api/hoa-don/: khách quét QR trên phiếu POS tự xuất hóa đơn công ty (link có chữ ký HMAC, hạn 3 giờ)
// /api/delivery/webhook/: Ahamove / Lalamove báo trạng thái chuyến ship (xác thực bằng khoá ?key= trong route)
// /api/pos-desktop/: tự cập nhật app máy POS (bộ cài đã ký; đăng bản mới cần khoá POS_RELEASE_KEY)
const PUBLIC_PREFIX = ['/api/chat/files/', '/api/shop/', '/api/hoa-don/', '/api/delivery/webhook/', '/api/pos-desktop/'];

// Tài khoản "Chưa phân quyền" chỉ gọi được: phiên đăng nhập, hồ sơ của mình, Dashboard app và Nhân sự
// (chấm công / đơn từ của chính mình — route quản lý Nhân sự tự kiểm tra quyền Menu_HR / Menu_Payroll).
const UNASSIGNED_PREFIX = ['/api/auth/', '/api/me/', '/api/hr/', '/api/mobile/dashboard'];

function isPublic(req: NextRequest) {
  const p = req.nextUrl.pathname.replace(/\/+$/, '');
  if (PUBLIC_EXACT.has(p) || PUBLIC_PREFIX.some((x) => p.startsWith(x))) return true;
  // Crontab trên VPS: chỉ gửi khi tới giờ đã cấu hình và chưa gửi mốc đó (chống trùng) → gọi tự do vô hại
  return p === '/api/alerts/zalo/send' && req.method === 'GET' && req.nextUrl.searchParams.get('cron') === '1';
}

function withoutIdentity(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete('x-user');
  headers.delete('x-user-role');
  headers.delete('x-user-id');
  return headers;
}

// ───────────── Cửa hàng online trên tên miền riêng (vd shop.chumchumbakery.com) ─────────────
// Cùng 1 app Next: host "shop.*" (hoặc đúng SHOP_HOST) chỉ phục vụ trang khách + API công khai của shop,
// mọi trang / API nội bộ trả 404. Trên tên miền chính, /shop chuyển sang SHOP_HOST (chỉ bản production).
const SHOP_HOST = (process.env.SHOP_HOST || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
// Đường dẫn đẹp trên tên miền shop → trang thật trong app
const SHOP_PAGES: Record<string, string> = { '/': '/shop', '/don-hang': '/shop/don-hang', '/dat-banh': '/shop/dat-banh', '/tai-khoan': '/shop/tai-khoan' };
const SHOP_ALLOWED_PREFIX = ['/api/shop/', '/api/chat/files/', '/pwa-icon/'];

function requestHost(req: NextRequest) {
  return (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}

function isShopHost(host: string) {
  return !!host && (host === SHOP_HOST || host.startsWith('shop.'));
}

function publicOrigin(req: NextRequest, host: string) {
  const proto = (req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '') || 'https').split(',')[0].trim();
  return `${proto}://${host}`;
}

function shopHostResponse(req: NextRequest, host: string): NextResponse {
  const path = req.nextUrl.pathname.replace(/\/+$/, '') || '/';
  const policyPath = path === '/chinh-sach' || path.startsWith('/chinh-sach/') ? `/shop${path}` : null;
  if (SHOP_PAGES[path] || policyPath) {
    const url = req.nextUrl.clone();
    url.pathname = SHOP_PAGES[path] || (policyPath as string);
    return NextResponse.rewrite(url, { request: { headers: withoutIdentity(req) } });
  }
  // Link cũ dạng /shop/... → bỏ tiền tố cho gọn
  if (path === '/shop' || path.startsWith('/shop/')) {
    return NextResponse.redirect(`${publicOrigin(req, host)}${path.slice(5) || '/'}${req.nextUrl.search}`, 308);
  }
  if (SHOP_ALLOWED_PREFIX.some((x) => path.startsWith(x)) || path === '/robots.txt') {
    return NextResponse.next({ request: { headers: withoutIdentity(req) } });
  }
  return new NextResponse('Not found', { status: 404 });
}

// ───────────── Trang giới thiệu công ty trên tên miền gốc (chumchumbakery.com) ─────────────
// "/" → /gioi-thieu; www.* → chuyển về tên miền gốc; link đặt bánh → tên miền shop; mọi trang / API nội bộ trả 404.
const SITE_HOST = (process.env.SITE_HOST || 'chumchumbakery.com').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const SITE_ALLOWED_EXACT = new Set(['/chinh-sach-bao-mat', '/robots.txt']);
const SITE_ALLOWED_PREFIX = ['/api/chat/files/', '/pwa-icon/'];

function siteHostResponse(req: NextRequest, host: string): NextResponse {
  if (host === `www.${SITE_HOST}`) {
    return NextResponse.redirect(`https://${SITE_HOST}${req.nextUrl.pathname}${req.nextUrl.search}`, 301);
  }
  const path = req.nextUrl.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') {
    const url = req.nextUrl.clone();
    url.pathname = '/gioi-thieu';
    return NextResponse.rewrite(url, { request: { headers: withoutIdentity(req) } });
  }
  if (path === '/gioi-thieu') return NextResponse.redirect(`${publicOrigin(req, host)}/`, 308);
  // Link quen tay /shop, /dat-banh... trên tên miền gốc → tên miền shop
  const shopPath =
    path === '/shop' || path.startsWith('/shop/')
      ? path.slice(5) || '/'
      : SHOP_PAGES[path] || path === '/chinh-sach' || path.startsWith('/chinh-sach/')
        ? path
        : null;
  if (shopPath !== null && SHOP_HOST) return NextResponse.redirect(`https://${SHOP_HOST}${shopPath}${req.nextUrl.search}`, 308);
  if (SITE_ALLOWED_EXACT.has(path) || SITE_ALLOWED_PREFIX.some((x) => path.startsWith(x))) {
    return NextResponse.next({ request: { headers: withoutIdentity(req) } });
  }
  return new NextResponse('Not found', { status: 404 });
}

export async function middleware(req: NextRequest) {
  const host = requestHost(req);
  if (isShopHost(host)) return shopHostResponse(req, host);
  if (SITE_HOST && (host === SITE_HOST || host === `www.${SITE_HOST}`)) return siteHostResponse(req, host);

  const path = req.nextUrl.pathname;
  if (!path.startsWith('/api/')) {
    // Tên miền chính: /shop → tên miền shop (dev giữ nguyên để thử trên localhost)
    if (SHOP_HOST && process.env.NODE_ENV === 'production' && (path === '/shop' || path.startsWith('/shop/'))) {
      return NextResponse.redirect(`https://${SHOP_HOST}${path.slice(5) || '/'}${req.nextUrl.search}`, 308);
    }
    return NextResponse.next();
  }

  if (isPublic(req)) return NextResponse.next({ request: { headers: withoutIdentity(req) } });

  const auth = req.headers.get('authorization') || '';
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : req.cookies.get(SESSION_COOKIE)?.value || '';
  if (!token) {
    return NextResponse.json({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn', code: 'unauthenticated' }, { status: 401 });
  }

  let payload = null;
  try {
    payload = await verifyAccessToken(token);
  } catch {
    payload = null;
  }
  if (!payload) {
    return NextResponse.json({ error: 'Phiên đăng nhập hết hạn, vui lòng đăng nhập lại', code: 'token_invalid' }, { status: 401 });
  }
  if (isUnassignedRole(payload.role) && !UNASSIGNED_PREFIX.some((x) => path.startsWith(x))) {
    return NextResponse.json({ error: 'Tài khoản chưa được phân quyền. Liên hệ quản lý để được cấp quyền.', code: 'role_unassigned' }, { status: 403 });
  }
  const headers = withoutIdentity(req);
  headers.set('x-user', encodeURIComponent(payload.name));
  headers.set('x-user-role', encodeURIComponent(payload.role));
  headers.set('x-user-id', String(payload.sub));
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Mọi request trừ tệp tĩnh build (cần cho định tuyến theo tên miền shop)
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
