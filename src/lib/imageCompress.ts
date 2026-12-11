/**
 * Nén ảnh tải lên trước khi lưu đĩa (giảm dung lượng ổ VPS).
 *
 * Dùng thư viện `sharp`, nạp lúc chạy và KHÔNG bắt buộc:
 *   - Bản build làm trên Windows → sharp trong gói standalone là bản win32, không chạy trên Linux.
 *     VPS cài sharp bản Linux riêng ở /opt/chumchum-tools (deploy_vps.sh / deploy_test_vps.sh tự cài).
 *   - Không nạp được sharp → trả ảnh gốc, server vẫn chạy bình thường (chỉ không nén).
 *
 * Quy tắc: xoay theo EXIF rồi bỏ metadata (kể cả toạ độ GPS), thu nhỏ để cạnh dài ≤ maxSide,
 * JPEG/WebP chất lượng ~80. PNG có nền trong suốt giữ PNG; PNG không trong suốt → JPEG.
 * GIF / HEIC / BMP / ảnh động giữ nguyên. Kết quả không nhỏ hơn bản gốc → giữ bản gốc.
 */
// require THẬT của Node (webpack không phân tích / không gói) — Next thay __non_webpack_require__ bằng require
declare const __non_webpack_require__: NodeRequire | undefined;
// eslint-disable-next-line no-eval
const nodeRequire: NodeRequire = typeof __non_webpack_require__ === 'function' ? __non_webpack_require__ : eval('require');

export interface CompressOptions {
  /** Cạnh dài tối đa (px). Mặc định 1920 */
  maxSide?: number;
  /** Chất lượng JPEG/WebP 1–100. Mặc định 80 */
  quality?: number;
}

export interface CompressResult {
  data: Buffer;
  /** Phần mở rộng sau khi nén (có thể đổi png → jpg) */
  ext: string;
  changed: boolean;
}

export const DEFAULT_MAX_SIDE = 1920;
export const DEFAULT_QUALITY = 80;
/** Ảnh nhỏ hơn mức này và không vượt maxSide thì giữ nguyên (nén lại chỉ làm giảm chất lượng) */
const SKIP_BELOW_BYTES = 300 * 1024;

const COMPRESSIBLE = new Set(['jpg', 'jpeg', 'png', 'webp']);

type SharpFn = ((input: Buffer, opts?: any) => any) & { cache?: (v: boolean) => void };

const g = globalThis as unknown as { __ccSharp?: Promise<SharpFn | null> };

function sharpCandidates(): string[] {
  const list: string[] = [];
  if (process.env.SHARP_PATH) list.push(process.env.SHARP_PATH);
  if (process.platform === 'linux') list.push('/opt/chumchum-tools/node_modules/sharp');
  list.push('sharp');
  return list;
}

/** Nạp sharp 1 lần / process. null = không dùng được (log 1 lần). */
export function loadSharp(): Promise<SharpFn | null> {
  if (!g.__ccSharp) {
    g.__ccSharp = (async () => {
      // 'sharp' tìm từ thư mục chạy server (node_modules của app);
      // đường dẫn tuyệt đối dùng cho bản cài riêng ở /opt
      const errors: string[] = [];
      for (const id of sharpCandidates()) {
        try {
          const mod = nodeRequire(nodeRequire.resolve(id, { paths: [process.cwd()] }));
          const fn: SharpFn = mod?.default || mod;
          if (typeof fn === 'function') {
            fn.cache?.(false); // không giữ cache ảnh trong RAM
            return fn;
          }
        } catch (e: any) {
          errors.push(`${id}: ${String(e?.message || e).split('\n')[0]}`);
        }
      }
      console.warn('[image-compress] Không nạp được sharp — ảnh tải lên sẽ lưu nguyên.', errors.join(' | '));
      return null;
    })();
  }
  return g.__ccSharp;
}

/**
 * Nén 1 ảnh. Không bao giờ ném lỗi: lỗi / không hỗ trợ → trả bản gốc (changed=false).
 * keepFormat = true: giữ đúng định dạng gốc (dùng cho script nén lại ảnh cũ — tên tệp đã nằm trong CSDL).
 */
export async function compressImage(
  data: Buffer,
  ext: string,
  opts: CompressOptions & { keepFormat?: boolean } = {}
): Promise<CompressResult> {
  const original: CompressResult = { data, ext, changed: false };
  const e = ext.toLowerCase();
  if (!COMPRESSIBLE.has(e)) return original;
  const sharp = await loadSharp();
  if (!sharp) return original;

  const maxSide = Math.max(200, Math.round(opts.maxSide || DEFAULT_MAX_SIDE));
  const quality = Math.min(95, Math.max(40, Math.round(opts.quality || DEFAULT_QUALITY)));

  try {
    const meta = await sharp(data, { failOn: 'none' }).metadata();
    if (!meta.width || !meta.height) return original;
    if ((meta.pages || 1) > 1) return original; // ảnh động
    const longSide = Math.max(meta.width, meta.height);
    const needResize = longSide > maxSide;
    if (!needResize && data.length < SKIP_BELOW_BYTES) return original;

    let outExt = e === 'jpeg' ? 'jpg' : e;
    if (e === 'png' && !meta.hasAlpha && !opts.keepFormat) outExt = 'jpg';
    if (opts.keepFormat) outExt = e;

    let img = sharp(data, { failOn: 'none' }).rotate();
    if (needResize) img = img.resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
    if (outExt === 'jpg' || outExt === 'jpeg') {
      if (meta.hasAlpha) img = img.flatten({ background: '#ffffff' });
      img = img.jpeg({ quality, mozjpeg: true });
    } else if (outExt === 'webp') {
      img = img.webp({ quality });
    } else {
      img = img.png({ compressionLevel: 9, effort: 7 });
    }
    const out: Buffer = await img.toBuffer();
    // Không nhỏ hơn rõ rệt → giữ bản gốc (trừ khi bắt buộc thu nhỏ kích thước)
    if (out.length >= data.length || (!needResize && out.length > data.length * 0.9)) return original;
    return { data: out, ext: outExt, changed: true };
  } catch (err: any) {
    console.warn('[image-compress] Lỗi nén ảnh, lưu bản gốc:', err?.message || err);
    return original;
  }
}
