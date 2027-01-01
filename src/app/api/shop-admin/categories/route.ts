import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { executeNonQuery, sql } from '@/lib/db';
import { getCategoryOrder, getShopSettings, renameInList, saveCategoryOrder, saveShopSettings } from '@/lib/shop/settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_OnlineShop';

/** PUT { order: string[] } — thứ tự danh mục trên cửa hàng online. */
export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    if (!Array.isArray(body?.order)) return NextResponse.json({ error: 'Thiếu danh sách danh mục' }, { status: 400 });
    const order = await saveCategoryOrder(body.order, a.user);
    await logAudit(a.user, a.user, 'UPDATE', 'ShopSettings', 'categoryOrder', `Sắp xếp danh mục cửa hàng online: ${order.join(' › ')}`);
    return NextResponse.json({ order });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST { action: 'rename', from, to } — đổi tên danh mục cho mọi món (dùng chung Menu bán / POS). Trùng tên có sẵn = gộp. */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const from = String(body?.from || '').trim();
    const to = String(body?.to || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (body?.action !== 'rename' || !from || !to) return NextResponse.json({ error: 'Thiếu tên danh mục' }, { status: 400 });
    if (from === to) return NextResponse.json({ ok: true, updated: 0 });
    const updated = await executeNonQuery(
      `UPDATE PosMenuItems SET Category = @To, UpdatedBy = @U, UpdatedAt = GETDATE() WHERE Category = @From`,
      {
        From: { type: sql.NVarChar(100), value: from },
        To: { type: sql.NVarChar(100), value: to },
        U: { type: sql.NVarChar(100), value: a.user },
      }
    );
    const order = await getCategoryOrder();
    if (order.includes(from)) {
      await saveCategoryOrder(order.includes(to) ? order.filter((c) => c !== from) : order.map((c) => (c === from ? to : c)), a.user);
    }
    const { preorderCategories } = await getShopSettings();
    if (preorderCategories.includes(from)) await saveShopSettings({ preorderCategories: renameInList(preorderCategories, from, to) }, a.user);
    await logAudit(a.user, a.user, 'UPDATE', 'PosMenuItems', 'category', `Đổi tên danh mục "${from}" → "${to}"`);
    return NextResponse.json({ ok: true, updated });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
