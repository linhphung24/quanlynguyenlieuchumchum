/**
 * Mã vạch Code 128 (tự viết, không dùng thư viện) — chạy cả client lẫn server.
 * - Chuỗi toàn số độ dài chẵn → bộ C (2 số / ký tự, vạch ngắn hơn); toàn số lẻ → C + đổi sang B cho số cuối
 * - Còn lại → bộ B (ASCII 32–126). Ký tự ngoài ASCII (chữ có dấu) không mã hoá được → `encodeCode128` trả null
 * Máy quét đọc ra đúng chuỗi gốc → khung bán hàng POS khớp theo Barcode rồi Code của món.
 */

// Độ rộng vạch / khoảng trắng (đơn vị module) của 107 ký hiệu, mỗi ký hiệu 11 module (Stop 13)
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const STOP = 106;

export const QUIET_MODULES = 10;

/** Chuỗi có mã hoá được bằng Code 128 B/C không (ASCII in được, 1–40 ký tự). */
export function isEncodable128(text: string): boolean {
  return !!text && text.length <= 40 && /^[\x20-\x7e]+$/.test(text);
}

/**
 * Trả danh sách độ rộng xen kẽ vạch / trắng (bắt đầu bằng vạch, chưa gồm vùng trắng 2 bên)
 * và tổng số module. null = không mã hoá được.
 */
export function encodeCode128(text: string): { widths: number[]; modules: number } | null {
  if (!isEncodable128(text)) return null;
  const values: number[] = [];
  if (/^\d+$/.test(text) && text.length >= 2) {
    values.push(START_C);
    const even = text.length - (text.length % 2);
    for (let i = 0; i < even; i += 2) values.push(Number(text.slice(i, i + 2)));
    if (even < text.length) {
      values.push(CODE_B);
      values.push(text.charCodeAt(even) - 32);
    }
  } else {
    values.push(START_B);
    for (const ch of text) values.push(ch.charCodeAt(0) - 32);
  }
  let sum = values[0];
  for (let i = 1; i < values.length; i++) sum += values[i] * i;
  values.push(sum % 103);
  values.push(STOP);

  const widths: number[] = [];
  let modules = 0;
  for (const v of values) {
    for (const c of PATTERNS[v]) {
      const w = Number(c);
      widths.push(w);
      modules += w;
    }
  }
  return { widths, modules };
}

/**
 * SVG mã vạch, kích thước theo mm. Độ rộng 1 module làm tròn theo số chấm của đầu in (dpi)
 * để vạch in ra đều nhau (máy in tem 203 dpi = 8 chấm/mm) → máy quét đọc chắc hơn.
 * Trả null nếu không mã hoá được.
 */
export function code128Svg(
  text: string,
  opts: { maxWidthMm: number; heightMm: number; dpi?: number },
): { svg: string; widthMm: number } | null {
  const enc = encodeCode128(text);
  if (!enc) return null;
  const dotsPerMm = (opts.dpi || 203) / 25.4;
  const total = enc.modules + QUIET_MODULES * 2;
  const dots = Math.max(1, Math.floor((opts.maxWidthMm * dotsPerMm) / total));
  const moduleMm = dots / dotsPerMm;
  const widthMm = total * moduleMm;
  let x = QUIET_MODULES;
  let rects = '';
  enc.widths.forEach((w, i) => {
    if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="1"/>`;
    x += w;
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 1" preserveAspectRatio="none" ` +
    `shape-rendering="crispEdges" style="display:block;width:${widthMm.toFixed(3)}mm;height:${opts.heightMm}mm">` +
    `<g fill="#000">${rects}</g></svg>`;
  return { svg, widthMm };
}
