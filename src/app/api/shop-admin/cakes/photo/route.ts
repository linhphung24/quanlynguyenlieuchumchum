import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { MAX_FILE_BYTES, extOf, saveUpload } from '@/lib/chat/files';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const IMG = ['jpg', 'jpeg', 'png', 'webp'];

/** POST multipart { photo } — tải ảnh mẫu bánh / ảnh danh mục, trả { url } (ghi vào mẫu khi bấm Lưu). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_OnlineShop', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const fd = await req.formData();
    const file = fd.get('photo');
    if (!file || typeof file === 'string') return NextResponse.json({ error: 'Chọn ảnh' }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Ảnh vượt quá 25 MB' }, { status: 400 });
    const ext = extOf(file.name || '');
    if (ext && !IMG.includes(ext)) return NextResponse.json({ error: 'Chỉ nhận ảnh JPG, PNG hoặc WEBP' }, { status: 400 });
    const stored = await saveUpload(Buffer.from(await file.arrayBuffer()), file.name || 'anh.jpg', file.type);
    if (stored.kind !== 'image' || !IMG.includes(stored.ext)) return NextResponse.json({ error: 'Chỉ nhận ảnh JPG, PNG hoặc WEBP' }, { status: 400 });
    return NextResponse.json({ url: stored.path });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
