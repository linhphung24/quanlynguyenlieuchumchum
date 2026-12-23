/**
 * Lưu tệp đính kèm chat trên đĩa server.
 * Thư mục mặc định nằm NGOÀI thư mục ứng dụng (deploy xoá sạch thư mục app mỗi lần):
 *   env CHAT_UPLOAD_DIR, hoặc ../chumchum-uploads/chat tính từ thư mục chạy server.
 * Tệp được phục vụ công khai qua /api/chat/files/{id} (tên ngẫu nhiên khó đoán)
 * để Facebook/Zalo có thể tải về khi gửi bằng URL.
 */
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { compressImage, type CompressOptions } from '@/lib/imageCompress';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_SEND = 10;

const BLOCKED_EXT = new Set([
  'exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'ps1', 'sh', 'vbs', 'js', 'mjs', 'jar', 'php', 'html', 'htm', 'svg', 'xhtml', 'hta', 'dll',
]);

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', heic: 'image/heic',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac',
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', csv: 'text/csv', zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
};

export type FileKind = 'image' | 'video' | 'audio' | 'file';

export interface StoredFile {
  id: string;
  name: string;
  ext: string;
  mime: string;
  size: number;
  kind: FileKind;
  data: Buffer;
  width?: number;
  height?: number;
  /** URL tương đối để hiển thị trong app */
  path: string;
}

export function uploadDir() {
  return process.env.CHAT_UPLOAD_DIR || path.resolve(process.cwd(), '..', 'chumchum-uploads', 'chat');
}

export function extOf(name: string) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

export function mimeOfExt(ext: string) {
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function kindOf(mime: string, ext: string): FileKind {
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

/** Đọc kích thước ảnh PNG/JPEG/GIF/WEBP từ header (không cần thư viện). */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  try {
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') {
        const b = buf.readUInt32LE(21);
        return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
      }
    }
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) {
          i++;
          continue;
        }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        i += 2 + len;
      }
    }
  } catch {}
  return null;
}

function safeName(name: string) {
  const n = (name || 'tep').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(-120);
  return n || 'tep';
}

export interface SaveUploadOptions {
  /**
   * Nén ảnh JPG/PNG/WebP trước khi lưu (mặc định BẬT, cạnh dài 1920px, chất lượng 80).
   * false = lưu nguyên. Xem `lib/imageCompress.ts`.
   */
  compress?: boolean | CompressOptions;
}

/** Kiểm tra + lưu 1 tệp tải lên. Ném lỗi tiếng Việt nếu không hợp lệ. Ảnh được nén (xem SaveUploadOptions). */
export async function saveUpload(
  data: Buffer,
  originalName: string,
  mimeHint?: string,
  options: SaveUploadOptions = {}
): Promise<StoredFile> {
  let name = safeName(originalName);
  let ext = extOf(name);
  if (!ext && mimeHint) {
    ext = Object.keys(MIME_BY_EXT).find((k) => MIME_BY_EXT[k] === mimeHint) || '';
    if (ext) name = `${name}.${ext}`;
  }
  if (!ext) throw new Error(`Tệp "${name}" không có phần mở rộng`);
  if (BLOCKED_EXT.has(ext)) throw new Error(`Không cho phép gửi tệp .${ext}`);
  if (!data.length) throw new Error(`Tệp "${name}" rỗng`);
  if (data.length > MAX_FILE_BYTES) throw new Error(`Tệp "${name}" vượt quá 25 MB`);

  if (options.compress !== false && kindOf(mimeOfExt(ext), ext) === 'image') {
    const r = await compressImage(data, ext, typeof options.compress === 'object' ? options.compress : {});
    if (r.changed) {
      data = r.data;
      if (r.ext !== ext) {
        name = name.replace(/\.[a-z0-9]{1,8}$/i, '') + `.${r.ext}`;
        ext = r.ext;
      }
    }
  }

  const mime = mimeOfExt(ext);
  const kind = kindOf(mime, ext);
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(16).toString('hex')}.${ext}`;
  const dir = uploadDir();
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, id), data);
  const dim = kind === 'image' ? imageSize(data) : null;
  return {
    id,
    name,
    ext,
    mime,
    size: data.length,
    kind,
    data,
    width: dim?.width,
    height: dim?.height,
    path: `/api/chat/files/${id}?name=${encodeURIComponent(name)}`,
  };
}

const ID_RE = /^[a-z0-9]{4,12}-[a-f0-9]{32}\.[a-z0-9]{1,8}$/;

export async function readUpload(id: string): Promise<{ data: Buffer; mime: string; ext: string } | null> {
  if (!ID_RE.test(id)) return null;
  try {
    const data = await fs.readFile(path.join(uploadDir(), id));
    const ext = extOf(id);
    return { data, mime: mimeOfExt(ext), ext };
  } catch {
    return null;
  }
}

/** Bề rộng cho phép khi xin ảnh thu nhỏ (?w=) — danh sách cố định để không bị gọi tạo vô số bản. */
export const THUMB_WIDTHS = [480, 960, 1440];

const g = globalThis as unknown as { __ccThumbJobs?: Map<string, Promise<Buffer | null>> };

/**
 * Bản thu nhỏ của ảnh (cạnh dài ≤ w), tạo 1 lần rồi lưu ở thư mục cạnh thư mục tệp gốc (xoá đi tự tạo lại).
 * null = không thu nhỏ được / không cần (w lạ, không phải ảnh, thiếu sharp, ảnh đã nhỏ) → dùng tệp gốc.
 */
export async function readThumb(id: string, w: number): Promise<{ data: Buffer; mime: string } | null> {
  const ext = extOf(id);
  if (!ID_RE.test(id) || !THUMB_WIDTHS.includes(w) || !['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return null;
  const mime = mimeOfExt(ext);
  const dir = `${uploadDir()}-thumbs`;
  const file = path.join(dir, `${w}-${id}`);
  try {
    return { data: await fs.readFile(file), mime };
  } catch {}
  // Nhiều khách cùng mở lần đầu → chỉ tạo 1 lần
  const jobs = (g.__ccThumbJobs ||= new Map());
  let job = jobs.get(file);
  if (!job) {
    job = (async () => {
      const src = await readUpload(id);
      if (!src) return null;
      const r = await compressImage(src.data, ext, { maxSide: w, quality: 78, keepFormat: true });
      if (!r.changed) return null;
      try {
        await fs.mkdir(dir, { recursive: true });
        const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fs.writeFile(tmp, r.data);
        await fs.rename(tmp, file);
      } catch (e: any) {
        console.warn('[thumb] Không lưu được ảnh thu nhỏ:', e?.message || e);
      }
      return r.data;
    })().finally(() => jobs.delete(file));
    jobs.set(file, job);
  }
  const data = await job;
  return data ? { data, mime } : null;
}
