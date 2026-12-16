import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { buildOfflineCache } from '@/lib/pos/offlineOrders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — dữ liệu app máy POS (desktop/pos) lưu sẵn để bán khi mất mạng: menu, tồn còn bán, mẫu bill,
 * ca đang mở, thu ngân. Theo cửa hàng đang chọn của máy (cookie cc_store). Quyền: xem Sơ đồ bàn POS.
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_POSTables', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const storeId = await resolveStoreId(req, { sales: true });
    return NextResponse.json(await buildOfflineCache(storeId, a.user));
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
