import { NextRequest, NextResponse } from 'next/server';
import { resolveStoreId } from '@/lib/stores';
import { executeQuery } from '@/lib/db';
import { computeFgExpiry } from '@/lib/production/fgExpiry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET — dữ liệu in tem mã vạch dán bánh (trang POS "In tem mã vạch"):
 * món Menu bán đang bán + mã vạch (Barcode, không có thì Code) + giá + số ngày hạn dùng (ShelfLifeDays
 * hoặc mặc định ở Kho thành phẩm) + số bánh bếp nhập kho thành phẩm HÔM NAY còn tồn (gợi ý số tem).
 * Chỉ đọc. Cần đăng nhập (middleware).
 */
export async function GET(req: NextRequest) {
  try {
    const [menu, fg] = await Promise.all([
      executeQuery<any>(
        `SELECT Id, Code, Barcode, Name, Category, Unit, Price
           FROM PosMenuItems WHERE IsActive = 1
          ORDER BY Category, SortOrder, Name`,
      ),
      resolveStoreId(req).then((s) => computeFgExpiry(s)),
    ]);
    const days = new Map<number, number>();
    const onHand = new Map<number, number>();
    for (const it of fg.items) {
      days.set(it.MenuItemId, it.EffectiveDays);
      onHand.set(it.MenuItemId, it.OnHand);
    }
    const todayQty = new Map<number, number>();
    for (const l of fg.lots) {
      if (l.ProducedDate === fg.today) todayQty.set(l.MenuItemId, (todayQty.get(l.MenuItemId) || 0) + l.Qty);
    }
    const items = menu.map((r) => {
      const id = Number(r.Id);
      return {
        Id: id,
        Code: (r.Code || '').trim(),
        Barcode: (r.Barcode || '').trim(),
        Name: r.Name || '',
        Category: r.Category || 'Khác',
        Unit: r.Unit || '',
        Price: Number(r.Price) || 0,
        ShelfDays: days.get(id) ?? fg.settings.defaultDays,
        OnHand: onHand.get(id) ?? 0,
        TodayQty: todayQty.get(id) ?? 0,
      };
    });
    return NextResponse.json({ items, today: fg.today, defaultDays: fg.settings.defaultDays });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
