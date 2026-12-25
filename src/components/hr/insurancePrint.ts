import { escHtml, printA4 } from '@/lib/printA4';
import { buildReportSheet, fileName, sheetName, writeWorkbook } from '@/lib/excelReport';
import { FORM_LABELS, FormData, InsuranceForm, cellText, formColumns, formFields } from '@/lib/hr/insuranceForms';

export type FormDoc = InsuranceForm & { Data: FormData };
const my = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;
const signBlock = (left: string | null, right: string, note: string) => `<div class="sign" style="grid-template-columns:1fr 1fr;margin-top:14px">
  <div>${left ? `<b>${escHtml(left)}</b><i>(Ký, họ tên)</i>` : ''}</div>
  <div><i style="font-size:13px">Ngày ..... tháng ..... năm ........</i><b>${escHtml(right)}</b><i>${escHtml(note)}</i></div></div>`;
const NATION = '<div class="c"><b>CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b></div>';

/** In tờ khai khổ A4 (bảng nhiều cột in ngang). */
export function printForm(f: FormDoc): boolean {
  const meta = FORM_LABELS[f.FormType];
  const d = f.Data;
  const v = (k: string) => escHtml(d.fields[k] || '');
  const cols = formColumns(f.FormType);
  const table = (rows: FormData['rows'], start = 1) =>
    `<table style="font-size:${f.FormType === 'd02' ? 9 : 11}px"><thead>
      <tr><th>STT</th>${cols.map((c) => `<th>${escHtml(c.label)}</th>`).join('')}</tr>
      <tr><th>A</th>${cols.map((c) => `<th>${escHtml(c.no)}</th>`).join('')}</tr></thead>
     <tbody>${rows.map((r, i) => `<tr><td class="c">${start + i}</td>${cols.map((c) => `<td class="${c.num ? 'r' : ''}">${escHtml(cellText(c, r[c.key]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const fields = (skip: string[] = []) =>
    formFields(f.FormType)
      .filter((x) => !skip.includes(x.key))
      .map((x) => `<div style="margin:5px 0">${x.no ? `[${x.no}]. ` : ''}${escHtml(x.label)}: <b>${v(x.key) || '........................................'}</b></div>`)
      .join('');
  return printA4(`${meta.code} ${f.UserName || my(f.YearMonth)}`, () => {
    const form = `<div style="text-align:right"><b>Mẫu ${meta.code}</b></div>`;
    if (f.FormType === 'tk1' || f.FormType === 'tk3') {
      const worker = f.FormType === 'tk1';
      return `${form}${NATION}<h1>${worker ? 'Tờ khai tham gia, điều chỉnh thông tin BHXH, BHYT' : 'Tờ khai đơn vị tham gia, điều chỉnh thông tin BHXH, BHYT'}</h1>
        <div style="height:10px"></div>${fields()}
        ${worker ? '<div style="margin-top:10px">Tôi chịu trách nhiệm trước pháp luật về nội dung đã kê khai.</div>' : ''}
        ${signBlock(worker ? 'Xác nhận của đơn vị' : null, worker ? 'Người kê khai' : 'Thủ trưởng đơn vị', worker ? '(Ký, họ tên)' : '(Ký, họ tên, đóng dấu)')}`;
    }
    const landscape = '<style>@page { size: A4 landscape; margin: 8mm; } th, td { padding: 3px; }</style>';
    const head = `<div class="head"><div>Tên đơn vị: <b>${v('unitName')}</b><br>Mã đơn vị: <b>${v('unitCode')}</b>${v('phone') ? `<br>Điện thoại: ${v('phone')}` : ''}</div>${form}</div>`;
    if (f.FormType === 'd02') {
      const groups = ['Tăng', 'Giảm', 'Điều chỉnh'].map((k) => [k, d.rows.filter((r) => r.kind === k)] as const).filter(([, r]) => r.length);
      const rest = d.rows.filter((r) => !['Tăng', 'Giảm', 'Điều chỉnh'].includes(String(r.kind)));
      let n = 0;
      const sorted = [...groups.flatMap(([, r]) => r), ...rest];
      n = sorted.length;
      return `${landscape}${head}<h1 style="font-size:16px">Danh sách lao động tham gia BHXH, BHYT, BHTN, BHTNLĐ-BNN</h1>
        <p class="sub">Tháng ${my(f.YearMonth)}</p><div style="height:6px"></div>${table(sorted)}
        <div style="margin-top:6px">Tổng số: ${n} người${groups.map(([k, r]) => `, ${k.toLowerCase()} ${r.length}`).join('')}.</div>
        <div>Giấy tờ kèm theo: ${v('attachments') || '........................................'}</div>
        ${signBlock(null, 'Đơn vị', '(Ký, họ tên, đóng dấu)')}`;
    }
    return `${landscape}${head}<h1 style="font-size:16px">Danh sách đề nghị giải quyết hưởng chế độ ốm đau, thai sản, dưỡng sức phục hồi sức khoẻ</h1>
      <p class="sub">Đợt ${v('batch') || '...'} tháng ${my(f.YearMonth)}</p>
      <div>Số tài khoản, ngân hàng: ${v('bank')}</div><h3>Phần 1. Danh sách hưởng chế độ mới phát sinh</h3>${table(d.rows)}
      ${signBlock(null, 'Thủ trưởng đơn vị', '(Ký, họ tên, đóng dấu)')}`;
  });
}

export function exportForm(f: FormDoc) {
  const meta = FORM_LABELS[f.FormType];
  const cols = formColumns(f.FormType);
  const info = formFields(f.FormType).map((x) => `${x.label}: ${f.Data.fields[x.key] || ''}`);
  const ws = buildReportSheet({
    title: `${meta.code} - ${meta.name}, tháng ${my(f.YearMonth)}`,
    infoLines: info,
    columns: [{ header: 'STT', width: 5 }, ...cols.map((c) => ({ header: c.no ? `${c.label} (${c.no})` : c.label, width: c.w, format: c.num ? ('money' as const) : ('text' as const) }))],
    rows: f.Data.rows.map((r, i) => [i + 1, ...cols.map((c) => r[c.key] ?? '')]),
  });
  writeWorkbook([{ name: sheetName(meta.code), ws }], fileName(`${meta.code}_${f.YearMonth}.xlsx`));
}
