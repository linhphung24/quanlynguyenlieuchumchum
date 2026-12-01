import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { MAX_FILE_BYTES, saveUpload } from '@/lib/chat/files';
import { ensureShopSchema } from '@/lib/shop/settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_OnlineShop';

async function menuName(id: number): Promise<string | null> {
  const r = await executeQuery<{ Name: string }>('SELECT Name FROM PosMenuItems WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return r[0]?.Name ?? null;
}

/**
 * PATCH { menuItemId, hidden?, description?, category?, removeImage? } — ẩn/hiện món trên web, mô tả, danh mục, gỡ ảnh.
 * Giá bán, tên sửa ở Menu bán (POS) — cửa hàng online dùng chung (danh mục cũng dùng chung).
 */
export async function PATCH(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    await ensureShopSchema();
    const body = await req.json();
    const id = Number(body?.menuItemId);
    const name = id > 0 ? await menuName(id) : null;
    if (!name) return NextResponse.json({ error: 'Không tìm thấy món' }, { status: 404 });
    const sets: string[] = [];
    const params: Record<string, { type: any; value: any }> = { Id: { type: sql.Int, value: id }, U: { type: sql.NVarChar(100), value: a.user } };
    const detail: string[] = [];
    if (typeof body.hidden === 'boolean') {
      sets.push('ShopHidden = @H');
      params.H = { type: sql.Bit, value: body.hidden ? 1 : 0 };
      detail.push(body.hidden ? 'ẩn khỏi web' : 'hiện trên web');
    }
    if (typeof body.description === 'string') {
      sets.push('Description = @D');
      params.D = { type: sql.NVarChar(sql.MAX), value: body.description.trim().slice(0, 1000) || null };
      detail.push('sửa mô tả');
    }
    if (typeof body.category === 'string' && body.category.trim()) {
      const cat = body.category.replace(/\s+/g, ' ').trim().slice(0, 100);
      sets.push('Category = @Cat');
      params.Cat = { type: sql.NVarChar(100), value: cat };
      detail.push(`danh mục → ${cat}`);
    }
    if (body.removeImage) {
      sets.push('ImageUrl = NULL');
      detail.push('gỡ ảnh');
    }
    if (!sets.length) return NextResponse.json({ error: 'Không có thay đổi' }, { status: 400 });
    await executeNonQuery(`UPDATE PosMenuItems SET ${sets.join(', ')}, UpdatedBy = @U, UpdatedAt = GETDATE() WHERE Id = @Id`, params);
    await logAudit(a.user, a.user, 'UPDATE', 'PosMenuItems', String(id), `Cửa hàng online — ${name}: ${detail.join(', ')}`);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST multipart { menuItemId, photo } — tải ảnh sản phẩm (dùng chung cho Menu bán). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const fd = await req.formData();
    const id = Number(fd.get('menuItemId'));
    const file = fd.get('photo');
    const name = id > 0 ? await menuName(id) : null;
    if (!name) return NextResponse.json({ error: 'Không tìm thấy món' }, { status: 404 });
    if (!file || typeof file === 'string') return NextResponse.json({ error: 'Chọn ảnh' }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Ảnh vượt quá 25 MB' }, { status: 400 });
    const stored = await saveUpload(Buffer.from(await file.arrayBuffer()), file.name || 'anh.jpg', file.type);
    if (stored.kind !== 'image' || !['jpg', 'jpeg', 'png', 'webp'].includes(stored.ext)) {
      return NextResponse.json({ error: 'Chỉ nhận ảnh JPG, PNG hoặc WEBP' }, { status: 400 });
    }
    // Tệp lưu ở thư mục tải lên của chat, phục vụ công khai qua /api/chat/files/<id> (tên ngẫu nhiên 128 bit)
    if (stored.path.length > 500) return NextResponse.json({ error: 'Tên ảnh quá dài, đổi tên ngắn hơn' }, { status: 400 });
    await executeNonQuery('UPDATE PosMenuItems SET ImageUrl = @Url, UpdatedBy = @U, UpdatedAt = GETDATE() WHERE Id = @Id', {
      Id: { type: sql.Int, value: id },
      Url: { type: sql.NVarChar(500), value: stored.path },
      U: { type: sql.NVarChar(100), value: a.user },
    });
    await logAudit(a.user, a.user, 'UPDATE', 'PosMenuItems', String(id), `Cửa hàng online — ${name}: đổi ảnh`);
    return NextResponse.json({ imageUrl: stored.path });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
