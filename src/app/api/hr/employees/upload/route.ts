import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { saveUpload } from '@/lib/chat/files';

export const dynamic = 'force-dynamic';

const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_FILE = 20 * 1024 * 1024;

/**
 * Tải tệp cho hồ sơ nhân viên (ảnh đại diện, ảnh CCCD / hộ chiếu, tệp chứng chỉ).
 * Multipart `file` + `kind` = image | file. Cần quyền Sửa hoặc Thêm ở Nhân sự.
 * Lưu như tệp chat: URL `/api/chat/files/<id ngẫu nhiên 128 bit>` (không đoán được, nhưng ai có link đều mở được).
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  const r = await getRights(req, 'Menu_HR');
  if (!r.edit && !r.create) return NextResponse.json({ error: 'Không có quyền sửa hồ sơ nhân sự' }, { status: 403 });
  try {
    const fd = await req.formData();
    const f = fd.get('file');
    const kind = fd.get('kind') === 'file' ? 'file' : 'image';
    if (!f || typeof f === 'string') return NextResponse.json({ error: 'Chưa chọn tệp' }, { status: 400 });
    if (f.size > (kind === 'image' ? MAX_IMAGE : MAX_FILE)) {
      return NextResponse.json({ error: kind === 'image' ? 'Ảnh tối đa 5 MB' : 'Tệp tối đa 20 MB' }, { status: 400 });
    }
    const stored = await saveUpload(Buffer.from(await f.arrayBuffer()), f.name || 'tep', f.type);
    if (kind === 'image' && stored.kind !== 'image') return NextResponse.json({ error: 'Chỉ nhận ảnh JPG / PNG' }, { status: 400 });
    return NextResponse.json({ url: `/api/chat/files/${stored.id}`, name: stored.name, kind: stored.kind });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi tải tệp' }, { status: e?.status || 500 });
  }
}
