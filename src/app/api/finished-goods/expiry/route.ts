import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';
import { computeFgExpiry, saveExpirySettings, setShelfLife, wasteExpired } from '@/lib/production/fgExpiry';
import { getFgAlertStatus, sendFgExpiryAlert } from '@/lib/production/fgExpiryAlert';
import { getWasteScanStatus, scanAndCreateWasteTask } from '@/lib/production/wasteTasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_FinishedGoods';

/** GET — cấu hình hạn dùng + hạn dùng theo món + các lô còn tồn (hết hạn / sắp hết hạn / còn hạn). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const [data, zaloStatus, wasteStatus] = await Promise.all([computeFgExpiry(await resolveStoreId(req)), getFgAlertStatus(), getWasteScanStatus().catch(() => null)]);
    return NextResponse.json({ ...data, zaloStatus, wasteStatus });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * PUT { defaultDays?, warnDays?, zaloEnabled?, zaloTime?, wasteAutoEnabled?, wasteAutoTime? } — cấu hình chung
 *     (+ thông báo Zalo mỗi sáng + tự tạo việc Hủy hàng buổi tối)
 * PUT { menuItemId, shelfLifeDays: number | null }     — hạn dùng riêng 1 món (null = theo mặc định)
 * PUT { category, shelfLifeDays: number | null }       — đặt cho cả nhóm
 */
export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    if (b.menuItemId || typeof b.category === 'string') {
      const n = await setShelfLife(
        b.menuItemId ? { menuItemId: Number(b.menuItemId) } : { category: b.category },
        b.shelfLifeDays ?? null,
        a.user
      );
      return NextResponse.json({ success: true, updated: n });
    }
    const settings = await saveExpirySettings(
      {
        defaultDays: b.defaultDays,
        warnDays: b.warnDays,
        zaloEnabled: b.zaloEnabled,
        zaloTime: b.zaloTime,
        wasteAutoEnabled: b.wasteAutoEnabled,
        wasteAutoTime: b.wasteAutoTime,
      },
      a.user
    );
    return NextResponse.json({ success: true, settings });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/**
 * POST { action: 'waste_expired', menuItemIds?: number[], note? } — huỷ hàng đã hết hạn (không gửi menuItemIds = tất cả)
 * POST { action: 'create_waste_task' } — quét ngay bánh tới hạn (hết hạn + hạn cuối hôm nay) → tạo việc Hủy hàng cho Tổ bán hàng
 * POST { action: 'send_zalo' } — gửi ngay tin Zalo báo hạn dùng (gửi cả khi không có gì cần báo, để thử kênh)
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    if (b.action === 'send_zalo') {
      const r = await sendFgExpiryAlert({ force: true, by: a.user });
      return r.success ? NextResponse.json(r) : NextResponse.json({ ...r, error: r.message }, { status: 400 });
    }
    if (b.action === 'create_waste_task') {
      const r = await scanAndCreateWasteTask(await resolveStoreId(req), a.user);
      return NextResponse.json({ success: true, ...r });
    }
    if (b.action !== 'waste_expired') return NextResponse.json({ error: 'Hành động không hợp lệ' }, { status: 400 });
    const ids = Array.isArray(b.menuItemIds) ? b.menuItemIds.map(Number).filter((n: number) => n > 0) : undefined;
    const r = await wasteExpired(await resolveStoreId(req), ids, a.user, b.note);
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
