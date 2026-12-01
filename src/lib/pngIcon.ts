/**
 * Vẽ biểu tượng app (khung chat kem trên nền cam) ra PNG, không cần file ảnh hay thư viện.
 * Không dùng next/og vì @vercel/og lỗi "Invalid URL" khi build trên Windows (Next 14.2).
 */
import zlib from 'zlib';

const ORANGE: [number, number, number] = [200, 119, 58]; // #c8773a
const CREAM: [number, number, number] = [253, 246, 236]; // #fdf6ec
const WHITE: [number, number, number] = [255, 255, 255];

export type IconVariant = 'any' | 'full' | 'badge';

function inRoundRect(x: number, y: number, x0: number, y0: number, x1: number, y1: number, r: number) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function inTriangle(px: number, py: number, a: number[], b: number[], c: number[]) {
  const s = (p: number[], q: number[]) => (px - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (py - q[1]);
  const d1 = s(a, b);
  const d2 = s(b, c);
  const d3 = s(c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

const DOTS = [0.38, 0.5, 0.62];
/** Màu tại toạ độ đơn vị (0..1) — null = trong suốt */
function sample(x: number, y: number, v: IconVariant): [number, number, number] | null {
  const bubble =
    inRoundRect(x, y, 0.22, 0.26, 0.78, 0.66, 0.12) || inTriangle(x, y, [0.32, 0.6], [0.29, 0.79], [0.47, 0.64]);
  const dot = DOTS.some((dx) => (x - dx) ** 2 + (y - 0.46) ** 2 <= 0.045 ** 2);
  if (v === 'badge') return bubble && !dot ? WHITE : null;
  if (bubble) return dot ? ORANGE : CREAM;
  // 'full': phủ kín (iOS / Android tự bo góc); 'any': ô vuông bo góc, góc trong suốt
  if (v === 'full' || inRoundRect(x, y, 0, 0, 1, 1, 0.22)) return ORANGE;
  return null;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const cache = new Map<string, Buffer>();

export function renderIconPng(size: number, variant: IconVariant): Buffer {
  const key = `${size}-${variant}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const SS = 4; // khử răng cưa: 4x4 mẫu / điểm ảnh
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    const row = py * (size * 4 + 1);
    raw[row] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, variant);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a++;
          }
        }
      }
      const o = row + 1 + px * 4;
      if (a) {
        raw[o] = Math.round(r / a);
        raw[o + 1] = Math.round(g / a);
        raw[o + 2] = Math.round(b / a);
      }
      raw[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  cache.set(key, png);
  return png;
}
