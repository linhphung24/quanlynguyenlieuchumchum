import { NextRequest } from 'next/server';
import { MAX_FILE_BYTES } from '@/lib/chat/files';
import { MAX_STEP_PHOTOS, PhotoUpload } from './tasks';

/** Đọc ảnh từ multipart (field `photos`) + các field chữ. Ném lỗi có thông điệp tiếng Việt. */
export async function readPhotoForm(req: NextRequest, required: boolean) {
  const isMultipart = (req.headers.get('content-type') || '').includes('multipart/form-data');
  if (!isMultipart) {
    if (required) throw new Error('Cần gửi ảnh dạng multipart/form-data');
    const body = await req.json().catch(() => ({}));
    return { photos: [] as PhotoUpload[], fields: body as Record<string, any> };
  }
  const fd = await req.formData();
  const photos: PhotoUpload[] = [];
  const fields: Record<string, any> = {};
  for (const [k, v] of Array.from(fd.entries())) {
    if (typeof v === 'string') {
      fields[k] = v;
      continue;
    }
    if (k !== 'photos') continue;
    if (v.size > MAX_FILE_BYTES) throw new Error(`Ảnh "${v.name}" vượt quá 25 MB`);
    photos.push({ data: Buffer.from(await v.arrayBuffer()), name: v.name || 'anh.jpg', mime: v.type });
  }
  if (photos.length > MAX_STEP_PHOTOS) throw new Error(`Tối đa ${MAX_STEP_PHOTOS} ảnh`);
  if (required && !photos.length) throw new Error('Chọn ít nhất 1 ảnh');
  return { photos, fields };
}
