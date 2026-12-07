/**
 * Tem mã vạch dán bánh — dựng HTML (đơn vị mm) + in qua iframe ẩn, mỗi tem 1 trang.
 * Thay cho BarTender + sửa tay file data: in thẳng từ trình duyệt ra máy in tem (driver Windows).
 *
 * Khổ tem (@page size) = khổ tem trong mẫu. Driver máy in cũng phải đặt khổ giấy đúng bằng tem
 * (thường đã có sẵn do BarTender cài) — lệch thì dùng "Dịch ngang / dọc" trong mẫu để căn.
 * Mẫu lưu localStorage của từng máy (mỗi quầy 1 máy in, không cần lưu DB).
 */
import { code128Svg } from '@/lib/barcode128';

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
  if (t.showPrice) parts.push(`<div class="price">Giá: ${Number(d.price || 0).toLocaleString('vi-VN')}đ</div>`);
  if (t.showDates && (d.nsx || d.hsd)) {
    const a = d.nsx ? `NSX ${fmtDay(d.nsx, t.fullYear)}` : '';
    const b = d.hsd ? `HSD ${fmtDay(d.hsd, t.fullYear)}` : '';
    parts.push(`<div class="dates">${[a, b].filter(Boolean).join('&nbsp;&nbsp;')}</div>`);
  }
  return `<div class="cc-label">${parts.join('')}</div>`;
}

/** CSS dùng cho xem trước trên trang (gắn 1 lần qua <style>). */
export function labelPreviewCss(t: LabelTemplate) {
  return LABEL_CSS(t);
}

/** In danh sách tem (đã nhân số lượng) — mỗi tem 1 trang đúng khổ tem. */
export function printLabels(labels: LabelData[], t: LabelTemplate) {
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
