// Biên bản giao nhận hàng nội bộ (việc 'transfer') in A4 từ LỊCH SỬ — không dùng phiếu giấy khi vận hành:
// mọi bước làm trên điện thoại, cần lưu hồ sơ / đối chiếu thì in từ đây. Có cả bảng kê nhiều phiếu theo kỳ.
import { companyHeaderHtml, escHtml, printA4, signHtml } from '@/lib/printA4';
import { SHORTAGE_LABELS, SURPLUS_LABELS, type Task, type TaskItem, type TransferDiscrepancy } from './taskTypes';

/** Dữ liệu 1 phiếu chuyển hàng (từ Task hoặc từ GET /api/production/transfers) */
export interface TransferPrintData {
  Code: string;
  Title: string;
  Status: string;
  FromStoreName: string;
  ToStoreName: string;
  Items: TaskItem[];
  CreatedBy: string;
  CreatedAt: string;
  DispatchedBy: string | null;
  DispatchedAt: string | null;
  ReceivedBy: string | null;
  ReceivedAt: string | null;
  Discrepancy: TransferDiscrepancy | null;
  Note?: string;
}

const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDT = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
const fmtD = (v: string | null | undefined) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

/** Phiếu chuyển hàng từ Task (khung chi tiết việc): lấy người / giờ xuất, nhận từ nhật ký bước. */
export function transferFromTask(t: Task): TransferPrintData {
  const outKey = t.Steps.find((s) => s.stock === 'out')?.key;
  const inKey = t.Steps.find((s) => s.stock === 'in')?.key ?? t.Steps[t.Steps.length - 1]?.key;
  const out = t.StepLog.find((e) => e.key === outKey);
  const inn = t.StepLog.find((e) => e.key === inKey);
  return {
    Code: t.Code,
    Title: t.Title,
    Status: t.Status,
    FromStoreName: t.FromStoreName || '',
    ToStoreName: t.StoreName || '',
    Items: t.Items,
    CreatedBy: t.CreatedBy,
    CreatedAt: t.CreatedAt,
    DispatchedBy: out?.by || null,
    DispatchedAt: out?.at || null,
    ReceivedBy: inn?.by || null,
    ReceivedAt: inn?.at || null,
    Discrepancy: t.Discrepancy || null,
    Note: [out?.note, inn?.note].filter(Boolean).join(' · '),
  };
}

function lotsText(i: TaskItem) {
  return (i.lots || []).map((l) => `${fmt(l.qty)} làm ${fmtD(l.at)}`).join(', ');
}

/** Biên bản giao nhận 1 phiếu. Trả false khi trình duyệt chặn cửa sổ in. */
export function printTransfer(t: TransferPrintData): boolean {
  const received = !!t.ReceivedAt;
  return printA4(`Bien ban giao nhan ${t.Code}`, (c) => {
    const rows = t.Items.map((i, k) => {
      const rec = i.receivedQty != null ? Number(i.receivedQty) : null;
      const diff = rec == null ? null : Math.round((rec - Number(i.qty)) * 1000) / 1000;
      return `<tr>
  <td class="c">${k + 1}</td><td>${escHtml(i.name)}${i.lots?.length ? `<div class="muted" style="font-size:10px">Lô: ${escHtml(lotsText(i))}</div>` : ''}</td>
  <td class="c">${escHtml(i.unit || '')}</td>
  <td class="r">${fmt(Number(i.qty))}</td>
  <td class="r">${rec == null ? '' : fmt(rec)}</td>
  <td class="r">${diff == null || diff === 0 ? '' : diff > 0 ? '+' + fmt(diff) : fmt(diff)}</td>
</tr>`;
    }).join('');
    const d = t.Discrepancy;
    return `${companyHeaderHtml(c)}
<h1>Biên bản giao nhận hàng nội bộ</h1>
<p class="no">Số: ${escHtml(t.Code)}</p>
<div class="meta">
  <div><span>Kho xuất:</span><b>${escHtml(t.FromStoreName)}</b></div>
  <div><span>Kho nhận:</span><b>${escHtml(t.ToStoreName)}</b></div>
  <div><span>Người lập phiếu:</span><span>${escHtml(t.CreatedBy)} — ${escHtml(fmtDT(t.CreatedAt))}</span></div>
  <div><span>Xuất hàng:</span><span>${t.DispatchedAt ? `${escHtml(t.DispatchedBy || '')} — ${escHtml(fmtDT(t.DispatchedAt))}` : 'chưa xuất'}</span></div>
  <div><span>Nhận hàng:</span><span>${received ? `${escHtml(t.ReceivedBy || '')} — ${escHtml(fmtDT(t.ReceivedAt))}` : 'chưa nhận'}</span></div>
  <div><span>Phương tiện:</span><span>Xe nội bộ</span></div>
</div>
<table>
  <thead><tr><th style="width:36px">STT</th><th>Tên hàng</th><th style="width:56px">ĐVT</th><th style="width:80px">SL xuất</th><th style="width:80px">SL nhận</th><th style="width:72px">Chênh lệch</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
${t.Note ? `<p style="margin-top:8px"><b>Ghi chú:</b> ${escHtml(t.Note)}</p>` : ''}
${
  d
    ? `<h3>Báo cáo lệch</h3>
<p>${escHtml(d.reportedBy)} báo lúc ${escHtml(fmtDT(d.reportedAt))}${d.note ? ` — ${escHtml(d.note)}` : ''}</p>
${
  d.resolved
    ? `<p><b>Quản lý xử lý:</b> ${escHtml(d.resolved.by)} — ${escHtml(fmtDT(d.resolved.at))}<br/>
${d.resolved.shortage ? `Thiếu: ${escHtml(SHORTAGE_LABELS[d.resolved.shortage] || d.resolved.shortage)}<br/>` : ''}
${d.resolved.surplus ? `Thừa: ${escHtml(SURPLUS_LABELS[d.resolved.surplus] || d.resolved.surplus)}<br/>` : ''}
${escHtml(d.resolved.note)}</p>`
    : '<p class="muted">Chưa xử lý.</p>'
}`
    : ''
}
<p class="muted"><i>Biên bản in từ lịch sử thao tác trên ứng dụng (ảnh xuất / nhận hàng lưu trong công việc ${escHtml(t.Code)}).</i></p>
<p class="date">Ngày ...... tháng ...... năm ......</p>
${signHtml([
  { title: 'Người xuất hàng', name: t.DispatchedBy || '' },
  { title: 'Người nhận hàng', name: t.ReceivedBy || '' },
  { title: 'Quản lý' },
])}`;
  });
}

/** Bảng kê chuyển hàng theo kỳ (nhiều phiếu). */
export function printTransferList(list: TransferPrintData[], period: string, storeLabel: string): boolean {
  return printA4(`Bang ke chuyen hang ${period}`, (c) => {
    let k = 0;
    const rows = list
      .flatMap((t) =>
        t.Items.map((i, j) => {
          k++;
          const rec = i.receivedQty != null ? Number(i.receivedQty) : null;
          const diff = rec == null ? null : Math.round((rec - Number(i.qty)) * 1000) / 1000;
          return `<tr>
  <td class="c">${k}</td>
  <td>${j === 0 ? `${escHtml(t.Code)}<div class="muted" style="font-size:10px">${escHtml(fmtDT(t.DispatchedAt || t.CreatedAt))}</div>` : ''}</td>
  <td>${j === 0 ? `${escHtml(t.FromStoreName)} → ${escHtml(t.ToStoreName)}` : ''}</td>
  <td>${escHtml(i.name)}</td><td class="c">${escHtml(i.unit || '')}</td>
  <td class="r">${fmt(Number(i.qty))}</td><td class="r">${rec == null ? '' : fmt(rec)}</td>
  <td class="r">${diff == null || diff === 0 ? '' : diff > 0 ? '+' + fmt(diff) : fmt(diff)}</td>
</tr>`;
        })
      )
      .join('');
    return `${companyHeaderHtml(c)}
<h1>Bảng kê chuyển hàng nội bộ</h1>
<p class="no">Kỳ: ${escHtml(period)}${storeLabel ? ` · ${escHtml(storeLabel)}` : ''}</p>
<table>
  <thead><tr><th style="width:32px">STT</th><th style="width:110px">Phiếu</th><th>Từ → Đến</th><th>Tên hàng</th><th style="width:48px">ĐVT</th><th style="width:64px">Xuất</th><th style="width:64px">Nhận</th><th style="width:64px">Lệch</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
<p class="b" style="margin-top:8px">Tổng: ${list.length} phiếu chuyển hàng.</p>
<p class="date">Ngày ...... tháng ...... năm ......</p>
${signHtml([{ title: 'Người lập' }, { title: 'Quản lý' }])}`;
  });
}
