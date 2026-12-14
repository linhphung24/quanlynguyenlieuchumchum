'use strict';
/**
 * Ảnh tem 1-bit (bit 1 = chấm đen, MSB trước, mỗi dòng ceil(w/8) byte) → lệnh TSPL hoặc file BMP.
 * Ảnh do trang web vẽ sẵn (đúng mẫu tem đang xem trước) nên app không cần font / thư viện vẽ.
 */

/** Kiểm tra 1 tem web gửi lên: {w, h, data: base64 ảnh 1-bit, copies}. */
function validateLabel(l) {
  const w = Number(l.w);
  const h = Number(l.h);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 || w > 2400 || h > 4800) throw new Error('Kích thước ảnh tem không hợp lệ');
  const data = Buffer.from(String(l.data || ''), 'base64');
  const rowBytes = Math.ceil(w / 8);
  if (data.length !== rowBytes * h) throw new Error('Dữ liệu ảnh tem không khớp kích thước');
  const copies = Math.max(1, Math.min(500, Math.floor(Number(l.copies) || 1)));
  return { w, h, rowBytes, data, copies };
}

const n2 = (v) => Number(v).toFixed(2).replace(/\.?0+$/, '');

/**
 * TSPL (Xprinter / iPOS / TSC / Gprinter... đa số máy in tem giá rẻ). Mỗi tem: CLS → BITMAP → PRINT 1,n.
 * BITMAP của TSPL: bit 0 = in chấm đen → mặc định đảo bit (cfg.invert = true đảo lại nếu tem bị âm bản).
 */
function buildTspl(labels, job, cfg) {
  const parts = [];
  const head = [
    `SIZE ${n2(job.widthMm)} mm,${n2(job.heightMm)} mm`,
    cfg.gapMm > 0 ? `GAP ${n2(cfg.gapMm)} mm,0 mm` : 'GAP 0,0',
    `DIRECTION ${cfg.direction ? 1 : 0},0`,
    `REFERENCE ${Math.max(0, Math.round(cfg.refX || 0))},${Math.max(0, Math.round(cfg.refY || 0))}`,
    `OFFSET 0 mm`,
    `SET TEAR ON`,
    `DENSITY ${Math.max(0, Math.min(15, Math.round(cfg.density ?? 8)))}`,
    `SPEED ${Math.max(1, Math.min(6, Math.round(cfg.speed ?? 4)))}`,
    'CODEPAGE 1252',
    '',
  ].join('\r\n');
  parts.push(Buffer.from(head, 'ascii'));
  for (const l of labels) {
    const bmp = Buffer.alloc(l.data.length);
    const flip = !cfg.invert; // TSPL: 0 = đen → đảo bit 1=đen của ảnh
    for (let i = 0; i < l.data.length; i++) bmp[i] = flip ? ~l.data[i] & 0xff : l.data[i];
    // Bit thừa cuối dòng (w không chia hết 8) phải là "trắng"
    const pad = l.rowBytes * 8 - l.w;
    if (pad > 0) {
      const mask = (1 << pad) - 1;
      for (let y = 0; y < l.h; y++) {
        const i = y * l.rowBytes + l.rowBytes - 1;
        bmp[i] = flip ? bmp[i] | mask : bmp[i] & ~mask & 0xff;
      }
    }
    parts.push(Buffer.from(`CLS\r\nBITMAP 0,0,${l.rowBytes},${l.h},0,`, 'ascii'));
    parts.push(bmp);
    parts.push(Buffer.from(`\r\nPRINT 1,${l.copies}\r\n`, 'ascii'));
  }
  return Buffer.concat(parts);
}

/** BMP 1-bit (bảng màu 0 = trắng, 1 = đen) cho chế độ in qua driver; ghi dpi vào header. */
function buildBmp(l, dpi) {
  const stride = Math.ceil(l.rowBytes / 4) * 4;
  const pixelBytes = stride * l.h;
  const offset = 14 + 40 + 8;
  const buf = Buffer.alloc(offset + pixelBytes);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(offset, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(l.w, 18);
  buf.writeInt32LE(l.h, 22); // dương = dòng dưới cùng trước
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(1, 28);
  buf.writeUInt32LE(0, 30);
  buf.writeUInt32LE(pixelBytes, 34);
  const ppm = Math.round((dpi || 203) / 0.0254);
  buf.writeInt32LE(ppm, 38);
  buf.writeInt32LE(ppm, 42);
  buf.writeUInt32LE(2, 46);
  buf.writeUInt32LE(2, 50);
  // bảng màu BGRA: 0 = trắng, 1 = đen
  buf.writeUInt32LE(0x00ffffff, 54);
  buf.writeUInt32LE(0x00000000, 58);
  for (let y = 0; y < l.h; y++) {
    l.data.copy(buf, offset + (l.h - 1 - y) * stride, y * l.rowBytes, (y + 1) * l.rowBytes);
  }
  return buf;
}

/**
 * Tem thử căn chỉnh (app tự vẽ, không cần web): khung viền sát mép, chữ thập giữa tem, thước mm ở mép trên/trái,
 * dải vạch dọc kiểm tra độ nét. In ra thấy khung bị mất cạnh nào = lệch về phía đó.
 */
function testLabel(widthMm, heightMm, dpi) {
  const dpm = (dpi || 203) / 25.4;
  const w = Math.round(widthMm * dpm);
  const h = Math.round(heightMm * dpm);
  const rowBytes = Math.ceil(w / 8);
  const data = Buffer.alloc(rowBytes * h);
  const set = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    data[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
  };
  const rect = (x0, y0, x1, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y);
  };
  const t = Math.max(2, Math.round(dpm * 0.4)); // viền 0,4 mm
  rect(0, 0, w, t);
  rect(0, h - t, w, h);
  rect(0, 0, t, h);
  rect(w - t, 0, w, h);
  // chữ thập giữa
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  const arm = Math.round(dpm * 4);
  rect(cx - arm, cy - 1, cx + arm, cy + 1);
  rect(cx - 1, cy - arm, cx + 1, cy + arm);
  // thước: vạch mỗi 1 mm (dài hơn mỗi 5 mm) ở mép trên và mép trái
  for (let mm = 1; mm < widthMm; mm++) {
    const x = Math.round(mm * dpm);
    rect(x, t, x + 1, t + Math.round(dpm * (mm % 5 === 0 ? 2.5 : 1.2)));
  }
  for (let mm = 1; mm < heightMm; mm++) {
    const y = Math.round(mm * dpm);
    rect(t, y, t + Math.round(dpm * (mm % 5 === 0 ? 2.5 : 1.2)), y + 1);
  }
  // dải vạch 1 chấm / 2 chấm ở 1/3 dưới
  const y0 = Math.round(h * 0.68);
  const y1 = Math.round(h * 0.82);
  const x0 = Math.round(w * 0.2);
  const x1 = Math.round(w * 0.8);
  for (let x = x0; x < x1; x++) {
    const band = x < (x0 + x1) / 2 ? 2 : 4;
    if (x % band < band / 2) rect(x, y0, x + 1, y1);
  }
  return { w, h, rowBytes, data, copies: 1 };
}

module.exports = { validateLabel, buildTspl, buildBmp, testLabel };
