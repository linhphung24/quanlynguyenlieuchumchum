// Biên bản kiểm kê thành phẩm (việc 'stocktake') in A4. Chưa hoàn thành → in phiếu trống cột Thực tế để đếm trên giấy.
// Lệch: quản lý xử lý ở chi tiết việc (StocktakeReviewSection) → in kèm cách xử lý từng món.
import { companyHeaderHtml, escHtml, printA4, signHtml } from '@/lib/printA4';
import { STOCKTAKE_ACTION_LABELS } from '@/lib/production/stocktakeRules';
import type { Task } from './taskTypes';

const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDT = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())} ngày ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

export function printStocktake(t: Task): boolean {
  const done = t.IsFinished && t.Status !== 'cancelled';
  const last = done ? t.StepLog[t.StepLog.length - 1] : undefined;
  const rows = t.Items.map((i) => {
    const counted = done && i.countedQty != null ? Number(i.countedQty) : null;
    const diff = counted == null ? null : Math.round((counted - Number(i.qty)) * 1000) / 1000;
    return { i, counted, diff };
  });
  const diffs = rows.filter((r) => r.diff);
  return printA4(`Bien ban kiem ke ${t.Code}`, (c) => {
    const body = rows
      .map(
        (r, k) => `<tr>
  <td class="c">${k + 1}</td><td>${escHtml(r.i.name)}</td><td class="c">${escHtml(r.i.unit || '')}</td>
  <td class="r">${fmt(Number(r.i.qty))}</td>
  <td class="r">${r.counted == null ? '' : fmt(r.counted)}</td>
  <td class="r">${r.diff == null ? '' : r.diff > 0 ? '+' + fmt(r.diff) : r.diff < 0 ? fmt(r.diff) : ''}</td>
  <td class="c">${r.diff == null ? '' : r.diff === 0 ? 'Khớp' : r.diff > 0 ? 'Thừa' : 'Thiếu'}</td>
</tr>`
      )
      .join('');
    return `${companyHeaderHtml(c)}
<h1>Biên bản kiểm kê thành phẩm</h1>
<p class="no">Số: ${escHtml(t.Code)}</p>
<div class="meta">
  <div><span>Đợt kiểm kê:</span><b>${escHtml(t.Title)}</b></div>
  ${t.Detail ? `<div><span>Thông tin:</span><span>${escHtml(t.Detail.split('\n')[0])}</span></div>` : ''}
  <div><span>"Theo dữ liệu" là tồn kho lúc:</span><span>${escHtml(fmtDT(t.CreatedAt))}</span></div>
  <div><span>Thời điểm kiểm kê xong:</span><span>${done ? escHtml(fmtDT(last?.at)) : '................................'}</span></div>
  <div><span>Người kiểm kê:</span><span>${done ? escHtml(last?.by || '') : '................................'}</span></div>
</div>
<table>
  <thead><tr><th style="width:36px">STT</th><th>Tên hàng</th><th style="width:56px">ĐVT</th><th style="width:86px">Theo dữ liệu</th><th style="width:86px">Thực tế</th><th style="width:80px">Chênh lệch</th><th style="width:64px">Kết quả</th></tr></thead>
  <tbody>${body}</tbody>
</table>
${
  done
    ? `<p class="b" style="margin-top:8px">Tổng: ${rows.length} mặt hàng — ${rows.length - diffs.length} khớp, ${diffs.length} lệch.</p>
${last?.note ? `<p><b>Lý do / ghi chú:</b> ${escHtml(last.note)}</p>` : ''}`
    : '<p class="muted" style="margin-top:8px">Lý do lệch: ..............................................................................................................................</p>'
}
<h3>Ý kiến xử lý của quản lý</h3>
${
  t.StocktakeReview
    ? `<ul>${t.StocktakeReview.lines
        .map((l) => `<li>${escHtml(l.name)}: ${l.delta > 0 ? 'thừa' : 'thiếu'} ${fmt(Math.abs(l.delta))}, ${escHtml(STOCKTAKE_ACTION_LABELS[l.action])}</li>`)
        .join('')}</ul>
<p>${escHtml(t.StocktakeReview.note)} (${escHtml(t.StocktakeReview.by)}, ${escHtml(fmtDT(t.StocktakeReview.at))})</p>`
    : `<p>□ Giữ nguyên số liệu &nbsp;&nbsp; □ Điều chỉnh tồn kho theo số thực tế &nbsp;&nbsp; □ Khác: ..........................................</p>
<p class="muted"><i>Tồn kho trên phần mềm chỉ thay đổi khi quản lý xác nhận cách xử lý.</i></p>`
}
<p class="date">Ngày ...... tháng ...... năm ......</p>
${signHtml([{ title: 'Người kiểm kê', name: done ? last?.by : '' }, { title: 'Tổ trưởng bán hàng' }, { title: 'Quản lý' }])}`;
  });
}
