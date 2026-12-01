// Dựng sheet Excel dạng báo cáo (tiêu đề, dòng thông tin, nhóm cột, dòng cộng)
// bằng thư viện `xlsx` bản community: có gộp ô, độ rộng cột, định dạng số — KHÔNG có in đậm / màu.
import * as XLSX from 'xlsx';

export type ColFormat = 'text' | 'qty' | 'money' | 'date';

export interface ReportColumn {
  header: string;
  width?: number;
  format?: ColFormat;
}

export interface ReportGroup {
  label: string;
  span: number;
}

export type CellValue = string | number | null | undefined;

export interface ReportSheetOptions {
  title: string;
  infoLines?: string[];
  columns: ReportColumn[];
  /** Hàng nhóm cột phía trên tiêu đề cột. Nhóm span=1 được gộp dọc với tiêu đề cột. */
  groups?: ReportGroup[];
  rows: CellValue[][];
  totalRow?: CellValue[];
  footerLines?: string[];
}

const round = (n: number, d: number) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

function setCell(ws: XLSX.WorkSheet, r: number, c: number, v: CellValue, format?: ColFormat) {
  if (v === null || v === undefined || v === '') return;
  const ref = XLSX.utils.encode_cell({ r, c });
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (format === 'money') {
      ws[ref] = { t: 'n', v: round(v, 0), z: '#,##0' };
    } else if (format === 'qty') {
      const q = round(v, 4);
      ws[ref] = { t: 'n', v: q, z: Number.isInteger(q) ? '#,##0' : '#,##0.####' };
    } else {
      ws[ref] = { t: 'n', v };
    }
    return;
  }
  ws[ref] = { t: 's', v: String(v) };
}

export function buildReportSheet(opts: ReportSheetOptions): XLSX.WorkSheet {
  const { title, infoLines = [], columns, groups, rows, totalRow, footerLines = [] } = opts;
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const lastCol = columns.length - 1;
  let r = 0;

  const fullRow = (text: string) => {
    setCell(ws, r, 0, text);
    if (lastCol > 0) merges.push({ s: { r, c: 0 }, e: { r, c: lastCol } });
    r++;
  };

  fullRow(title);
  for (const line of infoLines) fullRow(line);
  r++; // dòng trống

  if (groups && groups.length) {
    let c = 0;
    for (const g of groups) {
      setCell(ws, r, c, g.label);
      if (g.span > 1) {
        merges.push({ s: { r, c }, e: { r, c: c + g.span - 1 } });
        columns.slice(c, c + g.span).forEach((col, i) => setCell(ws, r + 1, c + i, col.header));
      } else {
        merges.push({ s: { r, c }, e: { r: r + 1, c } });
      }
      c += g.span;
    }
    r += 2;
  } else {
    columns.forEach((col, c) => setCell(ws, r, c, col.header));
    r++;
  }

  for (const row of rows) {
    row.forEach((v, c) => setCell(ws, r, c, v, columns[c]?.format));
    r++;
  }

  if (totalRow) {
    totalRow.forEach((v, c) => setCell(ws, r, c, v, columns[c]?.format));
    r++;
  }

  if (footerLines.length) {
    r++;
    for (const line of footerLines) fullRow(line);
  }

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r - 1, 0), c: Math.max(lastCol, 0) } });
  ws['!merges'] = merges;
  ws['!cols'] = columns.map((c) => ({ wch: c.width ?? 12 }));
  return ws;
}

/** Tên sheet Excel: tối đa 31 ký tự, không chứa : \ / ? * [ ] */
export const sheetName = (s: string) => s.replace(/[:\\/?*[\]]/g, '-').slice(0, 31);

/** Tên tệp an toàn (giữ tiếng Việt, bỏ ký tự cấm trên Windows) */
export const fileName = (s: string) => s.replace(/[<>:"/\\|?*]+/g, '-').replace(/\s+/g, '_');

/** Dòng tên + địa chỉ công ty cho đầu báo cáo (lỗi thì bỏ qua) */
export async function fetchCompanyLines(): Promise<string[]> {
  try {
    const res = await fetch('/api/company-info');
    if (!res.ok) return [];
    const d = await res.json();
    const info = d.info;
    if (!info) return [];
    return [info.Name, info.Address ? `Địa chỉ: ${info.Address}` : ''].filter(Boolean);
  } catch {
    return [];
  }
}

export function writeWorkbook(sheets: { name: string; ws: XLSX.WorkSheet }[], file: string) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, s.ws, sheetName(s.name));
  XLSX.writeFile(wb, fileName(file));
}
