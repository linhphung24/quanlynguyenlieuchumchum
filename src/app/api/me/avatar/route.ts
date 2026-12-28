import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { imageSize, MAX_FILE_BYTES, saveUpload } from '@/lib/chat/files';
import { setAvatar } from '@/lib/users/profileService';

export const dynamic = 'force-dynamic';

const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Đổi ảnh đại diện: multipart field `photo` (JPG/PNG/WebP ≤ 5 MB). Lưu như tệp chat (URL công khai `/api/chat/files/...`). */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    if (!(req.headers.get('content-type') || '').includes('multipart/form-data')) {
      return NextResponse.json({ error: 'Cần gửi ảnh dạng multipart/form-data' }, { status: 400 });
    }
    const fd = await req.formData();
    const f = fd.get('photo');
    if (!f || typeof f === 'string') return NextResponse.json({ error: 'Chưa chọn ảnh' }, { status: 400 });
    if (f.size > Math.min(AVATAR_MAX_BYTES, MAX_FILE_BYTES)) {
      return NextResponse.json({ error: 'Ảnh đại diện tối đa 5 MB' }, { status: 400 });
    }
    const data = Buffer.from(await f.arrayBuffer());
    if (!imageSize(data)) return NextResponse.json({ error: 'Tệp không phải ảnh JPG/PNG/GIF/WebP' }, { status: 400 });
    const stored = await saveUpload(data, f.name || 'avatar.jpg', f.type, { compress: { maxSide: 512 } });
    if (stored.kind !== 'image') return NextResponse.json({ error: 'Tệp không phải ảnh' }, { status: 400 });
    const profile = await setAvatar(a.userId, `/api/chat/files/${stored.id}`, a.user);
    return NextResponse.json({ profile });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi tải ảnh' }, { status: e?.status || 500 });
  }
}

/** Gỡ ảnh đại diện (tệp cũ vẫn nằm trên đĩa như tệp chat). */
export async function DELETE(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const profile = await setAvatar(a.userId, null, a.user);
    return NextResponse.json({ profile });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi gỡ ảnh' }, { status: e?.status || 500 });
  }
}
