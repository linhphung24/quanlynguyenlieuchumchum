import { NextRequest, NextResponse } from 'next/server';
import { authedUser, requirePermission } from '@/lib/serverAuth';
import {
  STORE_COOKIE,
  listStores,
  requestAllowedStores,
  requestedStoreId,
  saveStore,
  storeErrorResponse,
} from '@/lib/stores';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Cửa hàng / kho (nhiều địa điểm kinh doanh — lib/stores.ts).
 * GET           → cửa hàng tài khoản được dùng + cửa hàng đang chọn của máy này (cookie cc_store / header x-store-id)
 * GET ?manage=1 → mọi cửa hàng kể cả ngừng dùng (trang Quản trị → Cửa hàng & kho) — quyền xem Menu_Users
 */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    if (req.nextUrl.searchParams.get('manage') === '1') {
      const auth = await requirePermission(req, 'Menu_Users', 'view');
      if (auth instanceof NextResponse) return auth;
      return NextResponse.json({ stores: await listStores({ includeInactive: true }) });
    }
    const stores = await requestAllowedStores(req);
    const want = requestedStoreId(req);
    const current = stores.find((s) => s.Id === want) || stores.find((s) => s.Kind === 'store') || stores[0] || null;
    return NextResponse.json({ stores, storeId: current?.Id ?? null });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * POST { action: 'select', storeId } → ghi nhớ cửa hàng cho máy / trình duyệt này (cookie 1 năm). Mỗi máy POS 1 cửa hàng.
 * POST { action: 'save', store: { id?, code, name, kind, address, phone, atWorkshop, salesGroupId, sortOrder, isActive } }
 *      → thêm / sửa cửa hàng — quyền Sửa Menu_Users (thêm mới: quyền Thêm)
 */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'select') {
      const id = Number(body.storeId);
      const stores = await requestAllowedStores(req);
      const st = stores.find((s) => s.Id === id);
      if (!st) return NextResponse.json({ error: 'Tài khoản không được dùng cửa hàng này' }, { status: 403 });
      const res = NextResponse.json({ success: true, store: st });
      res.cookies.set(STORE_COOKIE, String(st.Id), {
        httpOnly: false,
        sameSite: 'lax',
        secure: req.nextUrl.protocol === 'https:',
        path: '/',
        maxAge: 365 * 24 * 3600,
      });
      return res;
    }
    if (body.action === 'save') {
      const s = body.store || {};
      const auth = await requirePermission(req, 'Menu_Users', s.id ? 'edit' : 'create');
      if (auth instanceof NextResponse) return auth;
      const store = await saveStore(
        {
          id: Number(s.id) || undefined,
          code: String(s.code || ''),
          name: String(s.name || ''),
          kind: s.kind,
          address: s.address,
          phone: s.phone,
          atWorkshop: !!s.atWorkshop,
          salesGroupId: s.salesGroupId ? Number(s.salesGroupId) : null,
          sortOrder: Number(s.sortOrder) || 0,
          isActive: s.isActive !== false,
        },
        auth.user
      );
      return NextResponse.json({ success: true, store });
    }
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
