'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { toLocalDateStr } from '@/lib/utils';
import { toVietnameseWords } from '@/lib/amountInWords';
import { companyHeaderHtml, escHtml, printA4, signHtml } from '@/lib/printA4';
import type { CompanyInfo } from '@/types';
import DateInput from '@/components/shared/DateInput';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fmtMoney,
  fmtQty,
  inputCls,
  selectedRowCls,
  tdCls,
  thCls,
  theadCls,
} from '@/components/shared/ui';

interface VoucherLine {
  menuItemId: number | null;
  code: string;
  name: string;
  unit: string;
  qty: number;
  price: number;
  amount: number;
  note?: string;
}
export interface FgVoucher {
  Id: number;
  Code: string;
  TaskId: number;
  TaskCode: string;
  TaskKind: string;
  WorkflowName: string | null;
  VoucherDate: string;
  Receiver: string;
  ReceiverAddress: string | null;
  Reason: string;
  OrderCode: string | null;
  Lines: VoucherLine[];
  TotalQty: number;
  TotalAmount: number;
  Status: 'active' | 'cancelled';
  CompletedBy: string | null;
  CreatedBy: string;
  CreatedAt: string;
  CancelledBy: string | null;
  CancelledAt: string | null;
}

const KIND_LABEL: Record<string, string> = {
  retail: 'Bánh lẻ',
  ready: 'Bánh bán sẵn',
  order: 'Bánh đặt',
  wholesale: 'Đơn sỉ',
};

/** DATETIME2 giờ VN lưu không múi giờ → driver trả như UTC: đọc phần ngày giờ theo UTC để không lệch 7 tiếng. */
function vnParts(v: string) {
  const d = new Date(v);
  return { d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear(), hh: d.getUTCHours(), mm: d.getUTCMinutes() };
}
const fmtVnDateTime = (v: string) => {
  const p = vnParts(v);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(p.d)}/${two(p.m)}/${p.y} ${two(p.hh)}:${two(p.mm)}`;
};

export function voucherA4Html(v: FgVoucher, company: CompanyInfo | null) {
  const p = vnParts(v.VoucherDate);
  const rows = v.Lines.map(
    (l, i) => `<tr><td class="c">${i + 1}</td><td>${escHtml(l.name)}${l.note ? `<br><i class="muted">${escHtml(l.note)}</i>` : ''}</td>
<td class="c">${escHtml(l.code)}</td><td class="c">${escHtml(l.unit)}</td><td class="r">${fmtQty(l.qty)}</td><td class="r">${fmtQty(l.qty)}</td>
<td class="r">${fmtMoney(l.price)}</td><td class="r">${fmtMoney(l.amount)}</td></tr>`
  ).join('');
  return `${companyHeaderHtml(company, 'Mẫu số 02 - VT', '(Ban hành theo Thông tư số 99/2025/TT-BTC ngày 28/11/2025 của Bộ Tài chính)')}
<h1>Phiếu xuất kho thành phẩm</h1>
<p class="sub">Ngày ${p.d} tháng ${p.m} năm ${p.y}</p>
<p class="no">Số: <b>${escHtml(v.Code)}</b>${v.Status === 'cancelled' ? ' — <b>ĐÃ HUỶ</b>' : ''}</p>
<div class="meta">
  <div><span>- Họ và tên người nhận hàng:</span><b>${escHtml(v.Receiver)}</b></div>
  ${v.ReceiverAddress ? `<div><span>- Địa chỉ (bộ phận):</span><span>${escHtml(v.ReceiverAddress)}</span></div>` : ''}
  <div><span>- Lý do xuất kho:</span><span>${escHtml(v.Reason)}</span></div>
  <div><span>- Xuất tại kho (ngăn lô):</span><span>Kho thành phẩm, địa điểm: Bếp Chum Chum</span></div>
  <div><span>- Theo chứng từ:</span><span>Công việc ${escHtml(v.TaskCode)}${v.OrderCode ? ` · Đơn ${escHtml(v.OrderCode)}` : ''}${
    v.WorkflowName ? ` · Quy trình “${escHtml(v.WorkflowName)}”` : ''
  }</span></div>
</div>
<table>
  <thead>
    <tr><th rowspan="2" style="width:36px">STT</th><th rowspan="2">Tên, nhãn hiệu, quy cách, phẩm chất sản phẩm, hàng hoá</th><th rowspan="2" style="width:70px">Mã số</th>
      <th rowspan="2" style="width:50px">ĐVT</th><th colspan="2">Số lượng</th><th rowspan="2" style="width:80px">Đơn giá</th><th rowspan="2" style="width:95px">Thành tiền</th></tr>
    <tr><th style="width:60px">Yêu cầu</th><th style="width:60px">Thực xuất</th></tr>
    <tr><th>A</th><th>B</th><th>C</th><th>D</th><th>1</th><th>2</th><th>3</th><th>4</th></tr>
  </thead>
  <tbody>${rows}
    <tr class="b"><td></td><td class="c">Cộng</td><td class="c">x</td><td class="c">x</td><td class="r">${fmtQty(v.TotalQty)}</td><td class="r">${fmtQty(
      v.TotalQty
    )}</td><td class="c">x</td><td class="r">${fmtMoney(v.TotalAmount)}</td></tr>
  </tbody>
</table>
<p class="words">- Tổng số tiền (viết bằng chữ): <b>${escHtml(v.TotalAmount ? toVietnameseWords(v.TotalAmount) : 'Không đồng')}</b></p>
<p class="muted" style="font-size:11px">Đơn giá theo giá vốn thành phẩm khai báo ở Menu bán.</p>
<p class="date">Ngày ${p.d} tháng ${p.m} năm ${p.y}</p>
${signHtml([
  { title: 'Người lập phiếu', name: v.CreatedBy },
  { title: 'Người nhận hàng', name: v.Receiver === 'Quầy bán hàng' ? '' : v.Receiver.split(' - ')[0] },
  { title: 'Thủ kho', name: v.CompletedBy || '' },
  { title: 'Kế toán trưởng' },
  { title: 'Giám đốc' },
])}`;
}

function listA4Html(list: FgVoucher[], from: string, to: string, company: CompanyInfo | null) {
  const f = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  const active = list.filter((v) => v.Status === 'active');
  const rows = active
    .flatMap((v) =>
      v.Lines.map(
        (l, i) => `<tr>${
          i === 0
            ? `<td rowspan="${v.Lines.length}">${escHtml(fmtVnDateTime(v.VoucherDate))}</td><td rowspan="${v.Lines.length}">${escHtml(
                v.Code
              )}<br><i class="muted">${escHtml(v.TaskCode)}</i></td><td rowspan="${v.Lines.length}">${escHtml(v.Receiver)}</td>`
            : ''
        }<td>${escHtml(l.name)}</td><td class="c">${escHtml(l.unit)}</td><td class="r">${fmtQty(l.qty)}</td><td class="r">${fmtMoney(l.amount)}</td></tr>`
      )
    )
    .join('');
  const tq = active.reduce((s, v) => s + v.TotalQty, 0);
  const ta = active.reduce((s, v) => s + v.TotalAmount, 0);
  return `${companyHeaderHtml(company)}
<h1>Bảng kê xuất kho thành phẩm</h1>
<p class="sub">Từ ngày ${f(from)} đến ngày ${f(to)}</p>
<p class="no">${active.length} phiếu</p>
<table><thead><tr><th>Ngày</th><th>Số phiếu</th><th>Người nhận</th><th>Tên hàng</th><th>ĐVT</th><th>Số lượng</th><th>Thành tiền (giá vốn)</th></tr></thead>
<tbody>${rows}<tr class="b"><td colspan="5" class="c">Cộng</td><td class="r">${fmtQty(tq)}</td><td class="r">${fmtMoney(ta)}</td></tr></tbody></table>
<p class="date">Ngày ..... tháng ..... năm ........</p>
${signHtml([{ title: 'Người lập biểu' }, { title: 'Thủ kho' }, { title: 'Kế toán trưởng' }])}`;
}

/**
 * Lịch sử nhập hàng bán = phiếu xuất kho thành phẩm tự sinh khi công việc bếp hoàn thành quy trình.
 * Dùng ở tab Kho thành phẩm và trang POS "Lịch sử nhập hàng bán".
 */
export default function FgVouchersView() {
  const { toast } = useApp();
  const api = useChatApi();
  const [from, setFrom] = useState(() => {
    const d = new Date();
    return toLocalDateStr(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [to, setTo] = useState(() => toLocalDateStr(new Date()));
  const [kind, setKind] = useState('');
  const [showCancelled, setShowCancelled] = useState(false);
  const [search, setSearch] = useState('');
  const [list, setList] = useState<FgVoucher[]>([]);
  const [canBackfill, setCanBackfill] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<FgVoucher | null>(null);
  const [backfilling, setBackfilling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ from, to });
      if (kind) qs.set('kind', kind);
      const d = await api<{ vouchers: FgVoucher[]; canBackfill: boolean }>(`/api/finished-goods/vouchers?${qs}`);
      setList(d.vouchers);
      setCanBackfill(d.canBackfill);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, toast, from, to, kind]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return list.filter(
      (v) =>
        (showCancelled || v.Status === 'active') &&
        (!q || foldText(`${v.Code} ${v.TaskCode} ${v.OrderCode || ''} ${v.Receiver} ${v.Lines.map((l) => l.name).join(' ')}`).includes(q))
    );
  }, [list, search, showCancelled]);

  const stats = useMemo(() => {
    const a = list.filter((v) => v.Status === 'active');
    const toStore = a.filter((v) => v.TaskKind === 'retail' || v.TaskKind === 'ready');
    return {
      count: a.length,
      storeQty: toStore.reduce((s, v) => s + v.TotalQty, 0),
      customerCount: a.length - toStore.length,
      amount: a.reduce((s, v) => s + v.TotalAmount, 0),
      cancelled: list.length - a.length,
    };
  }, [list]);

  const print = (v: FgVoucher) => {
    if (!printA4(`Phieu xuat ${v.Code}`, (c) => voucherA4Html(v, c))) toast('Trình duyệt chặn cửa sổ in, hãy cho phép pop-up', 'error');
  };
  const printList = () => {
    if (!printA4('Bang ke xuat kho thanh pham', (c) => listA4Html(shown, from, to, c)))
      toast('Trình duyệt chặn cửa sổ in, hãy cho phép pop-up', 'error');
  };
  const backfill = async () => {
    if (!window.confirm(`Lập phiếu cho các công việc đã hoàn thành từ ${from} đến ${to} mà chưa có phiếu?`)) return;
    setBackfilling(true);
    try {
      const r = await api<{ created: number }>('/api/finished-goods/vouchers', { method: 'POST', body: { action: 'backfill', from, to } });
      toast(r.created ? `Đã lập bổ sung ${r.created} phiếu` : 'Không có việc nào thiếu phiếu', 'success');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBackfilling(false);
    }
  };

  return (
    <>
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-500">Từ</span>
        <DateInput className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="text-xs text-slate-500">đến</span>
        <DateInput className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Mọi loại việc</option>
          {Object.entries(KIND_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <SearchInput value={search} onChange={setSearch} placeholder="Số phiếu, mã việc, tên bánh..." />
        <label className="text-xs text-slate-600 flex items-center gap-1">
          <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Hiện phiếu đã huỷ
        </label>
        <div className="ml-auto flex items-center gap-2">
          {canBackfill && (
            <button className={btnSecondary} disabled={backfilling} onClick={backfill} title="Việc hoàn thành trước khi có tính năng phiếu tự động">
              <Icon name="plus" /> {backfilling ? 'Đang lập...' : 'Lập phiếu còn thiếu'}
            </button>
          )}
          <button className={btnPrimary} disabled={!shown.length} onClick={printList}>
            <Icon name="print" /> In bảng kê
          </button>
          <button className={btnIcon} title="Tải lại" onClick={load}>
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      <KpiGrid cols={4}>
        <Kpi label="Phiếu xuất trong kỳ" value={stats.count} hint={stats.cancelled ? `${stats.cancelled} phiếu đã huỷ` : undefined} />
        <Kpi label="Nhập hàng bán lên quầy" value={`${fmtQty(stats.storeQty)} cái`} hint="Bánh lẻ / bánh bán sẵn" />
        <Kpi label="Giao khách (đặt / sỉ)" value={`${stats.customerCount} phiếu`} />
        <Kpi label="Giá trị (giá vốn)" value={`${fmtMoney(stats.amount)}đ`} />
      </KpiGrid>

      <div className="flex-1 overflow-auto">
        {loading ? (
          <div className="py-16">
            <Spinner />
          </div>
        ) : (
          <table className="w-full min-w-[60rem] text-[13px]">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Ngày</th>
                <th className={`${thCls} text-left`}>Số phiếu</th>
                <th className={`${thCls} text-left`}>Loại / việc</th>
                <th className={`${thCls} text-left`}>Người nhận</th>
                <th className={`${thCls} text-left`}>Hàng</th>
                <th className={`${thCls} text-right`}>SL</th>
                <th className={`${thCls} text-right`}>Giá trị</th>
                <th className={`${thCls} text-left`}>Hoàn thành bởi</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {shown.map((v) => (
                <tr
                  key={v.Id}
                  className={`cursor-pointer hover:bg-slate-50 ${selected?.Id === v.Id ? selectedRowCls : ''} ${v.Status === 'cancelled' ? 'opacity-50' : ''}`}
                  onClick={() => setSelected(v)}
                >
                  <td className={`${tdCls} whitespace-nowrap`}>{fmtVnDateTime(v.VoucherDate)}</td>
                  <td className={`${tdCls} tabular-nums`}>
                    {v.Code}
                    {v.Status === 'cancelled' && (
                      <span className="ml-1">
                        <Badge tone="red">Đã huỷ</Badge>
                      </span>
                    )}
                  </td>
                  <td className={tdCls}>
                    {KIND_LABEL[v.TaskKind] || v.TaskKind}
                    <span className="block text-xs text-slate-500 tabular-nums">
                      {v.TaskCode}
                      {v.OrderCode ? ` · ${v.OrderCode}` : ''}
                    </span>
                  </td>
                  <td className={tdCls}>{v.Receiver}</td>
                  <td className={`${tdCls} max-w-xs`}>
                    <span className="line-clamp-2">{v.Lines.map((l) => `${l.name} × ${fmtQty(l.qty)}`).join(', ')}</span>
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtQty(v.TotalQty)}</td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(v.TotalAmount)}</td>
                  <td className={tdCls}>{v.CompletedBy || v.CreatedBy}</td>
                  <td className={`${tdCls} text-right`}>
                    <button
                      className={btnIcon}
                      title="In phiếu (A4)"
                      onClick={(e) => {
                        e.stopPropagation();
                        print(v);
                      }}
                    >
                      <Icon name="print" />
                    </button>
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500">
                    Chưa có phiếu nào trong kỳ. Phiếu tự lập khi công việc bếp hoàn thành bước cuối của quy trình.
                  </td>
                </tr>
              )}
            </tbody>
            {shown.length > 0 && (
              <tfoot className="bg-slate-50 font-semibold border-t border-slate-200">
                <tr>
                  <td className={tdCls} colSpan={5}>
                    Cộng {shown.filter((v) => v.Status === 'active').length} phiếu
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>
                    {fmtQty(shown.filter((v) => v.Status === 'active').reduce((s, v) => s + v.TotalQty, 0))}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>
                    {fmtMoney(shown.filter((v) => v.Status === 'active').reduce((s, v) => s + v.TotalAmount, 0))}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>

      {selected && (
        <Modal
          title={`Phiếu xuất kho thành phẩm ${selected.Code}`}
          subtitle={`${fmtVnDateTime(selected.VoucherDate)} · ${KIND_LABEL[selected.TaskKind] || selected.TaskKind} · ${selected.TaskCode}`}
          width="max-w-2xl"
          onClose={() => setSelected(null)}
          footer={
            <>
              <button className={btnSecondary} onClick={() => setSelected(null)}>
                Đóng
              </button>
              <button className={btnPrimary} onClick={() => print(selected)}>
                <Icon name="print" /> In phiếu (A4)
              </button>
            </>
          }
        >
          <div className="p-5 space-y-3 text-sm">
            {selected.Status === 'cancelled' && (
              <div className="px-3 py-2 rounded bg-rose-50 text-rose-700 text-xs">
                Phiếu đã huỷ (hoàn tác bước cuối) bởi {selected.CancelledBy} lúc {selected.CancelledAt ? fmtVnDateTime(selected.CancelledAt) : ''}.
              </div>
            )}
            <div className="grid grid-cols-[150px_1fr] gap-y-1 text-xs">
              <span className="text-slate-500">Người nhận</span>
              <span className="font-medium">{selected.Receiver}</span>
              {selected.ReceiverAddress && (
                <>
                  <span className="text-slate-500">Địa chỉ</span>
                  <span>{selected.ReceiverAddress}</span>
                </>
              )}
              <span className="text-slate-500">Lý do xuất</span>
              <span>{selected.Reason}</span>
              <span className="text-slate-500">Quy trình</span>
              <span>{selected.WorkflowName || '—'}</span>
              <span className="text-slate-500">Hoàn thành bởi</span>
              <span>{selected.CompletedBy || selected.CreatedBy}</span>
            </div>
            <table className="w-full text-[13px] border border-slate-200">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className={`${thCls} text-left`}>Tên hàng</th>
                  <th className={`${thCls} text-left`}>ĐVT</th>
                  <th className={`${thCls} text-right`}>SL</th>
                  <th className={`${thCls} text-right`}>Đơn giá</th>
                  <th className={`${thCls} text-right`}>Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selected.Lines.map((l, i) => (
                  <tr key={i}>
                    <td className={tdCls}>
                      {l.name}
                      {!l.menuItemId && <span className="block text-xs text-amber-700">Không có trong Menu bán</span>}
                    </td>
                    <td className={tdCls}>{l.unit}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{fmtQty(l.qty)}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(l.price)}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-semibold">
                <tr>
                  <td className={tdCls} colSpan={2}>
                    Cộng
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtQty(selected.TotalQty)}</td>
                  <td />
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(selected.TotalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Modal>
      )}
    </>
  );
}
