/**
 * In chứng từ khổ A4 (máy in văn phòng) qua cửa sổ riêng — KHÔNG dùng window.print() cả trang, không phải phiếu K80.
 * Chạy phía client. Dùng cho: biên bản chốt ca, phiếu xuất kho thành phẩm...
 */
import type { CompanyInfo } from '@/types';

export const escHtml = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const A4_CSS = `
  @page { size: A4 portrait; margin: 14mm 14mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", Times, serif; font-size: 13px; line-height: 1.45; color: #000; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .head .co b { text-transform: uppercase; }
  .head .form { text-align: center; max-width: 250px; }
  .head .form i { font-size: 11px; }
  h1 { font-size: 20px; text-align: center; margin: 18px 0 2px; text-transform: uppercase; letter-spacing: .3px; }
  .sub { text-align: center; font-style: italic; margin: 0; }
  .no { text-align: center; margin: 2px 0 12px; }
  h3 { font-size: 13px; margin: 14px 0 4px; text-transform: uppercase; }
  .meta { margin: 6px 0 10px; } .meta div { display: flex; gap: 6px; margin: 2px 0; } .meta span:first-child { min-width: 190px; }
  table { width: 100%; border-collapse: collapse; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #000; padding: 4px 6px; vertical-align: top; }
  th { background: #f2f2f2; text-align: center; font-weight: bold; }
  .r { text-align: right; white-space: nowrap; } .c { text-align: center; } .b { font-weight: bold; }
  .kv td:first-child { width: 62%; }
  .muted { color: #444; }
  .words { margin: 8px 0; font-style: italic; }
  .date { text-align: right; font-style: italic; margin: 14px 0 4px; }
  .sign { display: grid; gap: 8px; text-align: center; margin-top: 6px; page-break-inside: avoid; }
  .sign div { min-height: 110px; } .sign b { display: block; text-transform: uppercase; } .sign i { font-size: 11px; }
  .sign .name { margin-top: 64px; font-weight: bold; }
`;

export function companyHeaderHtml(c: Partial<CompanyInfo> | null, formNo?: string, formNote?: string) {
  return `<div class="head">
  <div class="co"><b>${escHtml(c?.Name || 'CHUM CHUM BAKERY')}</b><br>${escHtml(c?.Address || '')}${
    c?.TaxCode ? `<br>MST: ${escHtml(c.TaxCode)}` : ''
  }${c?.Phone ? `<br>ĐT: ${escHtml(c.Phone)}` : ''}</div>
  ${formNo ? `<div class="form"><b>${escHtml(formNo)}</b>${formNote ? `<br><i>${escHtml(formNote)}</i>` : ''}</div>` : ''}
</div>`;
}

export function signHtml(roles: { title: string; name?: string }[]) {
  return `<div class="sign" style="grid-template-columns: repeat(${roles.length}, 1fr)">${roles
    .map((r) => `<div><b>${escHtml(r.title)}</b><i>(Ký, họ tên)</i><div class="name">${escHtml(r.name || '')}</div></div>`)
    .join('')}</div>`;
}

let companyCache: { at: number; info: CompanyInfo | null } | null = null;
async function loadCompany(): Promise<CompanyInfo | null> {
  if (companyCache && Date.now() - companyCache.at < 5 * 60_000) return companyCache.info;
  try {
    const r = await fetch('/api/company-info');
    const d = await r.json();
    companyCache = { at: Date.now(), info: d.info || null };
  } catch {
    companyCache = { at: Date.now(), info: null };
  }
  return companyCache.info;
}

/**
 * Mở cửa sổ in A4. Cửa sổ được mở NGAY trong sự kiện click (tránh bị chặn pop-up), nội dung ghi sau khi tải thông tin công ty.
 * Trả false nếu trình duyệt chặn pop-up.
 */
export function printA4(title: string, build: (company: CompanyInfo | null) => string): boolean {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title></head><body>Đang chuẩn bị bản in...</body></html>`);
  loadCompany().then((company) => {
    w.document.open();
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>${A4_CSS}</style></head><body>
${build(company)}
<script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`);
    w.document.close();
  });
  return true;
}
