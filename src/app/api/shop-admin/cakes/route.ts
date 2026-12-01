import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import {
  deleteCakeCategory,
  deleteCakeDesign,
  getCakeDesign,
  listCakeCategories,
  listCakeDesigns,
  reorderCakeCategories,
  saveCakeCategory,
  saveCakeDesign,
  setCakeDesignActive,
} from '@/lib/shop/cakes';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_OnlineShop';

/** Danh mục + mẫu bánh đặt (Quản trị → Cửa hàng online → Bánh đặt theo mẫu). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const [categories, designs] = await Promise.all([listCakeCategories(), listCakeDesigns()]);
    return NextResponse.json({ categories, designs });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

const sizesText = (sizes: { label: string; price: number }[] | undefined) => (sizes || []).map((s) => `${s.label} ${s.price}`).join(', ');

/**
 * POST { action, ... } (quyền sửa):
 *  save_category {id?, name, description, imageUrl, isActive} · delete_category {id} · reorder_categories {ids}
 *  save_design {id?, ...CakeDesignInput} · toggle_design {id, active} · delete_design {id}
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    const id = Number(b?.id) > 0 ? Number(b.id) : null;
    switch (b?.action) {
      case 'save_category': {
        const cid = await saveCakeCategory(id, b, a.user);
        const name = String(b.name || '').trim();
        await logAudit(a.user, a.user, id ? 'UPDATE' : 'CREATE', 'ShopCakeCategories', String(cid), `Danh mục bánh đặt: ${name}${b.isActive === false ? ' (ẩn)' : ''}`);
        return NextResponse.json({ id: cid });
      }
      case 'delete_category': {
        if (!id) throw new Error('Thiếu danh mục');
        await deleteCakeCategory(id);
        await logAudit(a.user, a.user, 'DELETE', 'ShopCakeCategories', String(id), 'Xoá danh mục bánh đặt');
        return NextResponse.json({ ok: true });
      }
      case 'reorder_categories': {
        await reorderCakeCategories(Array.isArray(b.ids) ? b.ids : [], a.user);
        await logAudit(a.user, a.user, 'UPDATE', 'ShopCakeCategories', 'order', 'Sắp xếp danh mục bánh đặt');
        return NextResponse.json({ ok: true });
      }
      case 'save_design': {
        const before = id ? await getCakeDesign(id) : null;
        if (id && !before) throw new Error('Không tìm thấy mẫu bánh');
        const did = await saveCakeDesign(id, b, a.user);
        const after = await getCakeDesign(did);
        const now = sizesText(after?.Sizes);
        const old = before ? sizesText(before.Sizes) : '';
        const priceNote = !before ? ` | Giá: ${now}` : old !== now ? ` | Giá: ${old} → ${now}` : '';
        await logAudit(a.user, a.user, id ? 'UPDATE' : 'CREATE', 'ShopCakeDesigns', String(did), `Mẫu bánh đặt ${after?.Code ? after.Code + ' ' : ''}${after?.Name || ''}${priceNote}`);
        return NextResponse.json({ id: did });
      }
      case 'toggle_design': {
        if (!id) throw new Error('Thiếu mẫu bánh');
        await setCakeDesignActive(id, !!b.active, a.user);
        await logAudit(a.user, a.user, 'UPDATE', 'ShopCakeDesigns', String(id), b.active ? 'Hiện mẫu bánh trên web' : 'Ẩn mẫu bánh khỏi web');
        return NextResponse.json({ ok: true });
      }
      case 'delete_design': {
        if (!id) throw new Error('Thiếu mẫu bánh');
        const d = await getCakeDesign(id);
        await deleteCakeDesign(id);
        await logAudit(a.user, a.user, 'DELETE', 'ShopCakeDesigns', String(id), `Xoá mẫu bánh đặt ${d?.Code || ''} ${d?.Name || ''}`.trim());
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
