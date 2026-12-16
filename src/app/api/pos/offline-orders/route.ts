import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { canUseStore } from '@/lib/stores';
import { importOfflineOrders, OFFLINE_BATCH_MAX } from '@/lib/pos/offlineOrders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST {orders: OfflineOrderInput[]} — app máy POS có mạng lại gửi các đơn đã bán offline lên.
 * Chống trùng theo offlineId → gửi lại an toàn. Trả kết quả từng đơn: created | duplicate | error.
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_POSTables', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    const orders = Array.isArray(body?.orders) ? body.orders : [];
    if (!orders.length) return NextResponse.json({ results: [] });
    if (orders.length > OFFLINE_BATCH_MAX) {
      return NextResponse.json({ error: `Tối đa ${OFFLINE_BATCH_MAX} đơn mỗi lần gửi` }, { status: 400 });
    }
    const results = await importOfflineOrders(orders, { id: String(a.userId), name: a.user }, (st) => canUseStore(req, st));
    return NextResponse.json({ results });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
