/**
 * Tem mã vạch dán bánh — dựng HTML (đơn vị mm) + in qua iframe ẩn, mỗi tem 1 trang.
 * Thay cho BarTender + sửa tay file data: in thẳng từ trình duyệt ra máy in tem (driver Windows).
 *
 * Khổ tem (@page size) = khổ tem trong mẫu. Driver máy in cũng phải đặt khổ giấy đúng bằng tem
 * (thường đã có sẵn do BarTender cài) — lệch thì dùng "Dịch ngang / dọc" trong mẫu để căn.
 * Mẫu lưu localStorage của từng máy (mỗi quầy 1 máy in, không cần lưu DB).
 */
import { code128Svg } from '@/lib/barcode128';
import { desktopInvoke, desktopPrintPages, isDesktopApp } from '@/lib/desktop';
import { ceilMoney } from '@/lib/utils';

export interface LabelTemplate {
  widthMm: number;
  heightMm: number;
  dpi: 203 | 300;
  paddingMm: number;
  offsetXMm: number;
  offsetYMm: number;
  showShop: boolean;
  shopName: string;
  showName: boolean;
  nameSizeMm: number;
  barcodeHeightMm: number;
  showCode: boolean;
  showPrice: boolean;
  priceSizeMm: number;
  showDates: boolean;
  dateSizeMm: number;
  fullYear: boolean;
  /** plus: HSD = NSX + số ngày hạn dùng (như tem đang in) · lastDay: HSD = ngày bán cuối (NSX + số ngày − 1) */
  hsdMode: 'plus' | 'lastDay';
  /** app = gửi app "ChumChum In Tem" trên máy này in thẳng (khuyên dùng) · browser = hộp thoại in của trình duyệt */
  printVia: 'app' | 'browser';
}

export const DEFAULT_LABEL_TEMPLATE: LabelTemplate = {
  widthMm: 37.5,
  heightMm: 30,
  dpi: 203,
  paddingMm: 1.2,
  offsetXMm: 0,
  offsetYMm: 0,
  showShop: false,
  shopName: 'Chum Chum Bakery',
  showName: true,
  nameSizeMm: 3,
  barcodeHeightMm: 8,
  showCode: true,
  showPrice: true,
  priceSizeMm: 3.4,
  showDates: true,
  dateSizeMm: 2.4,
  fullYear: false,
  hsdMode: 'plus',
  printVia: 'app',
};

const TPL_KEY = 'cc_label_template_v1';

export function loadLabelTemplate(): LabelTemplate {
  if (typeof window === 'undefined') return DEFAULT_LABEL_TEMPLATE;
  try {
    const v = JSON.parse(localStorage.getItem(TPL_KEY) || '{}');
    return { ...DEFAULT_LABEL_TEMPLATE, ...(v && typeof v === 'object' ? v : {}) };
  } catch {
    return DEFAULT_LABEL_TEMPLATE;
  }
}

export function saveLabelTemplate(t: LabelTemplate) {
  try {
    localStorage.setItem(TPL_KEY, JSON.stringify(t));
  } catch {
    /* bỏ qua */
  }
}

export interface LabelData {
  name: string;
  code: string; // giá trị mã vạch ('' = không in mã vạch)
  price: number;
  nsx: string; // yyyy-mm-dd
  hsd: string; // yyyy-mm-dd
}

/** Cộng ngày vào chuỗi yyyy-mm-dd */
export function addDaysYmd(ymd: string, n: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  return new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

export function hsdFor(nsx: string, shelfDays: number, mode: LabelTemplate['hsdMode']): string {
  const d = Math.max(1, Math.floor(shelfDays || 1));
  return addDaysYmd(nsx, mode === 'plus' ? d : d - 1);
}

function fmtDay(ymd: string, fullYear: boolean) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return '';
  return fullYear ? `${m[3]}/${m[2]}/${m[1]}` : `${m[3]}/${m[2]}`;
}

const esc = (s: string) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const LABEL_CSS = (t: LabelTemplate) => `
.cc-label { width:${t.widthMm}mm; height:${t.heightMm}mm; box-sizing:border-box; overflow:hidden;
  padding:${t.paddingMm}mm; position:relative; background:#fff; color:#000;
  font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif; display:flex; flex-direction:column;
  align-items:center; justify-content:space-between; text-align:center; line-height:1.1; }
.cc-label .shop { font-size:${Math.max(1.6, t.dateSizeMm - 0.2)}mm; letter-spacing:.02em; }
.cc-label .name { font-weight:700; font-size:${t.nameSizeMm}mm; max-height:${(t.nameSizeMm * 2.3).toFixed(2)}mm;
  overflow:hidden; word-break:break-word; }
.cc-label .bc { display:flex; flex-direction:column; align-items:center; }
.cc-label .code { font-size:${Math.max(1.8, t.dateSizeMm)}mm; letter-spacing:.08em; margin-top:.3mm; }
.cc-label .price { font-weight:700; font-size:${t.priceSizeMm}mm; }
.cc-label .dates { font-size:${t.dateSizeMm}mm; font-weight:700; white-space:nowrap; }
.cc-label .nobc { font-size:${t.dateSizeMm}mm; border:0.2mm dashed #000; padding:.5mm 1mm; }
`;

/** HTML 1 tem (div .cc-label). */
export function labelHtml(d: LabelData, t: LabelTemplate): string {
  const inner = t.widthMm - t.paddingMm * 2;
  const bc = d.code ? code128Svg(d.code, { maxWidthMm: inner, heightMm: t.barcodeHeightMm, dpi: t.dpi }) : null;
  const parts: string[] = [];
  if (t.showShop && t.shopName.trim()) parts.push(`<div class="shop">${esc(t.shopName.trim())}</div>`);
  if (t.showName) parts.push(`<div class="name">${esc(d.name)}</div>`);
  parts.push(
    bc
      ? `<div class="bc">${bc.svg}${t.showCode ? `<div class="code">${esc(d.code)}</div>` : ''}</div>`
      : `<div class="nobc">Chưa có mã vạch</div>`,
  );
  if (t.showPrice) parts.push(`<div class="price">Giá: ${ceilMoney(Number(d.price || 0)).toLocaleString('vi-VN')}đ</div>`);
  if (t.showDates && (d.nsx || d.hsd)) {
    const a = d.nsx ? `NSX ${fmtDay(d.nsx, t.fullYear)}` : '';
    const b = d.hsd ? `HSD ${fmtDay(d.hsd, t.fullYear)}` : '';
    parts.push(`<div class="dates">${[a, b].filter(Boolean).join('&#160;&#160;')}</div>`);
  }
  return `<div class="cc-label">${parts.join('')}</div>`;
}

/** CSS dùng cho xem trước trên trang (gắn 1 lần qua <style>). */
export function labelPreviewCss(t: LabelTemplate) {
  return LABEL_CSS(t);
}

/** In qua hộp thoại in của trình duyệt — mỗi tem 1 trang đúng khổ tem. */
export function printLabelsBrowser(labels: LabelData[], t: LabelTemplate) {
  if (!labels.length) return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }
  const pages = labels
    .map((l, i) => `<div class="page"${i === labels.length - 1 ? ' style="page-break-after:auto;break-after:auto"' : ''}>${labelHtml(l, t)}</div>`)
    .join('');
  doc.open();
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Tem mã vạch</title>
<style>
@page { size: ${t.widthMm}mm ${t.heightMm}mm; margin: 0; }
html, body { margin:0; padding:0; background:#fff; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width:${t.widthMm}mm; height:${t.heightMm}mm; overflow:hidden; page-break-after:always; break-after:page;
  position:relative; }
.page > .cc-label { position:relative; left:${t.offsetXMm}mm; top:${t.offsetYMm}mm; }
${LABEL_CSS(t)}
</style></head><body>${pages}</body></html>`);
  doc.close();

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    setTimeout(() => iframe.remove(), 1000);
  };
  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(cleanup, 60000);
    }
  }, 150);
}

// ───────────────────────── In qua app "ChumChum In Tem" (tools/in-tem-agent) ─────────────────────────

export const LABEL_AGENT_URL = 'http://127.0.0.1:8821';

export interface LabelAgentStatus {
  ok: boolean;
  printer?: string;
  mode?: string;
  version?: string;
  error?: string;
}

/** Kiểm tra app in tem trên máy này (không có app → ok:false). */
export async function pingLabelAgent(timeoutMs = 1500): Promise<LabelAgentStatus> {
  // App máy POS (desktop/pos) có sẵn phần in tem — không cần app "ChumChum In Tem" riêng
  if (isDesktopApp()) {
    try {
      const d = await desktopInvoke<{ ready: boolean; printer?: string; mode?: string; version?: string }>('label_status');
      if (!d.ready) return { ok: false, version: d.version, error: 'App máy POS chưa chọn máy in tem (Cài đặt máy POS)' };
      return { ok: true, printer: d.printer, mode: d.mode, version: `POS ${d.version || ''}`.trim() };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${LABEL_AGENT_URL}/api/ping`, { signal: ctrl.signal, cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: d.error || `HTTP ${res.status}` };
    if (!d.ready) return { ok: false, version: d.version, error: 'App in tem chưa chọn máy in' };
    return { ok: true, printer: d.printer, mode: d.mode, version: d.version };
  } catch {
    return { ok: false, error: 'Chưa mở app "ChumChum In Tem" trên máy này' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Vẽ 1 tem thành ảnh 1-bit đúng số chấm của đầu in (giống hệt khung xem trước, cùng HTML/CSS):
 * HTML → SVG foreignObject → canvas → ngưỡng đen/trắng. Bit 1 = chấm đen, MSB trước.
 */
async function rasterizeLabel(d: LabelData, t: LabelTemplate): Promise<{ w: number; h: number; data: string }> {
  const dpm = t.dpi / 25.4;
  const w = Math.round(t.widthMm * dpm);
  const h = Math.round(t.heightMm * dpm);
  const scale = t.dpi / 96; // 1mm CSS = 96/25.4 px
  const inner =
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${t.widthMm}mm;height:${t.heightMm}mm;background:#fff;` +
    `transform:scale(${scale});transform-origin:0 0;position:relative;overflow:hidden">` +
    `<style>${LABEL_CSS(t)}</style>` +
    `<div style="position:absolute;left:${t.offsetXMm}mm;top:${t.offsetYMm}mm">${labelHtml(d, t)}</div></div>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    `<foreignObject x="0" y="0" width="${w}" height="${h}">${inner}</foreignObject></svg>`;
  const img = new Image();
  img.decoding = 'sync';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Trình duyệt không vẽ được tem');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const rowBytes = Math.ceil(w / 8);
  const bits = new Uint8Array(rowBytes * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const lum = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      const a = px[i + 3] / 255;
      if (255 - (255 - lum) * a < 140) bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  let bin = '';
  for (let i = 0; i < bits.length; i += 0x8000) bin += String.fromCharCode(...bits.subarray(i, i + 0x8000));
  return { w, h, data: btoa(bin) };
}

/** Gửi danh sách tem cho app in tem. Tem giống hệt nhau đứng liền nhau gộp thành 1 ảnh × số bản. */
export async function printLabelsViaAgent(labels: LabelData[], t: LabelTemplate): Promise<number> {
  const groups: { d: LabelData; copies: number }[] = [];
  for (const l of labels) {
    const last = groups[groups.length - 1];
    if (last && JSON.stringify(last.d) === JSON.stringify(l)) last.copies++;
    else groups.push({ d: l, copies: 1 });
  }
  const cache = new Map<string, { w: number; h: number; data: string }>();
  const out = [];
  for (const g of groups) {
    const key = JSON.stringify(g.d);
    let r = cache.get(key);
    if (!r) {
      r = await rasterizeLabel(g.d, t);
      cache.set(key, r);
    }
    out.push({ ...r, copies: g.copies });
  }
  let res: Response;
  try {
    res = await fetch(`${LABEL_AGENT_URL}/api/print`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ widthMm: t.widthMm, heightMm: t.heightMm, dpi: t.dpi, labels: out }),
    });
  } catch {
    throw new Error(
      'Không kết nối được app "ChumChum In Tem" trên máy này — mở app (lối tắt trên màn hình), và nếu trình duyệt hỏi "truy cập thiết bị trên mạng cục bộ" thì bấm Cho phép',
    );
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || `App in tem báo lỗi HTTP ${res.status}`);
  return Number(d.printed) || labels.length;
}

/**
 * In tem theo cách đã chọn trong mẫu. Trả về thông báo kết quả; lỗi → ném Error (người gọi hiện toast).
 * Chế độ app: app không chạy → ném lỗi (KHÔNG tự chuyển sang hộp thoại in, vì chính hộp thoại đó gây lỗi lề / khổ giấy).
 */
export async function printLabels(labels: LabelData[], t: LabelTemplate): Promise<string> {
  if (!labels.length) return '';
  if (t.printVia === 'browser') {
    printLabelsBrowser(labels, t);
    return '';
  }
  if (isDesktopApp()) {
    const n = await printLabelsViaDesktop(labels, t);
    return `Đã gửi ${n} tem tới máy in`;
  }
  const n = await printLabelsViaAgent(labels, t);
  return `Đã gửi ${n} tem tới máy in`;
}

/**
 * App máy POS: TSPL → vẽ ảnh 1-bit như app In tem rồi app gửi lệnh RAW; driver → in các trang HTML khổ tem không hộp thoại.
 */
async function printLabelsViaDesktop(labels: LabelData[], t: LabelTemplate): Promise<number> {
  const st = await desktopInvoke<{ ready: boolean; mode?: string }>('label_status');
  if (!st.ready) throw new Error('App máy POS chưa chọn máy in tem — mở Cài đặt máy POS (Ctrl+Alt+S)');
  if (st.mode === 'driver') {
    const pages = labels
      .map((l) => `<div class="cc-page"><div class="cc-off">${labelHtml(l, t)}</div></div>`)
      .join('');
    const styles = `<style>
html, body { margin:0; padding:0; background:#fff; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cc-page { width:${t.widthMm}mm; height:${t.heightMm}mm; overflow:hidden; page-break-after:always; break-after:page; position:relative; }
.cc-page:last-child { page-break-after:auto; break-after:auto; }
.cc-off > .cc-label { position:relative; left:${t.offsetXMm}mm; top:${t.offsetYMm}mm; }
${LABEL_CSS(t)}
</style>`;
    await desktopPrintPages(styles, pages, t.widthMm, t.heightMm);
    return labels.length;
  }
  const groups: { d: LabelData; copies: number }[] = [];
  for (const l of labels) {
    const last = groups[groups.length - 1];
    if (last && JSON.stringify(last.d) === JSON.stringify(l)) last.copies++;
    else groups.push({ d: l, copies: 1 });
  }
  const out = [];
  for (const g of groups) out.push({ ...(await rasterizeLabel(g.d, t)), copies: g.copies });
  const d = await desktopInvoke<{ printed: number }>('label_print_raster', {
    job: { widthMm: t.widthMm, heightMm: t.heightMm, dpi: t.dpi, labels: out },
  });
  return Number(d?.printed) || labels.length;
}
