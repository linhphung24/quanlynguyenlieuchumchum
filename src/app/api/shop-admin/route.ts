import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { getShopItems } from '@/lib/shop/catalog';
import { ensureWebWorkflowId, getCategoryOrder, getShopSettings, saveShopSettings } from '@/lib/shop/settings';
import { listWorkflows } from '@/lib/production/workflows';
import { listGroups } from '@/lib/production/groups';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_OnlineShop';

/** Cấu hình cửa hàng online + món (tồn kho thành phẩm, đang giữ, còn bán được) + quy trình chọn được. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    let settings = await getShopSettings();
    if (!settings.workflowId) {
      await ensureWebWorkflowId(settings, a.user);
      settings = await getShopSettings();
    }
    const [items, workflows, categoryOrder, groups] = await Promise.all([
      getShopItems(),
      listWorkflows({ kind: 'order', activeOnly: true }),
      getCategoryOrder(),
      listGroups().catch(() => []),
    ]);
    const shopHost = (process.env.SHOP_HOST || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    return NextResponse.json({
      settings,
      // Tên miền riêng của shop (env SHOP_HOST); không cấu hình → client dùng <tên miền hiện tại>/shop
      shopUrl: shopHost ? `https://${shopHost}` : null,
      items,
      categoryOrder,
      groups: groups.map((g) => ({ Id: g.Id, Name: g.Name })),
      workflows: workflows.map((w) => ({
        Id: w.Id,
        Name: w.Name,
        Steps: w.Steps.map((s) => ({ label: s.label, stock: s.stock })),
      })),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** Lưu cấu hình (quyền sửa). */
export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const before = await getShopSettings();
    const settings = await saveShopSettings(body || {}, a.user);
    const changed = (Object.keys(settings) as (keyof typeof settings)[])
      .filter((k) => String(before[k]) !== String(settings[k]))
      .map((k) => `${k}: ${before[k]} → ${settings[k]}`);
    await logAudit(a.user, a.user, 'UPDATE', 'ShopSettings', 'shop', `Cấu hình cửa hàng online${changed.length ? ' | ' + changed.join('; ') : ''}`);
    return NextResponse.json({ settings });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
