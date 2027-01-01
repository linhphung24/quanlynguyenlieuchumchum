'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { canReviewSales } from '@/lib/constants';
import {
  Badge,
  BadgeTone,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnDanger,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  labelCls,
  pageCls,
  tableWrapCls,
  tdCls,
  tfootCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import EditPaidOrderModal from '@/components/pos/EditPaidOrderModal';
import { PeriodPicker, usePeriod } from '@/components/shared/period';

type ReviewState = 'awaiting' | 'awaiting_replace' | 'publishing' | 'published' | 'error' | 'skipped';
interface Row {
  Id: number;
  OrderCode: string;
  PaidAt: string;
  TableName: string | null;
  CustomerName: string | null;
  PaymentMethod: string;
  FinalAmount: number;
  ShiftCode: string | null;
  EditCount: number;
  LastEditedBy: string | null;
  ManualTransfer: boolean;
  MaxDiscountPercent: number;
  DiscountAmount: number;
  ItemCount: number;
  Items: string;
  Buyer: { legalName?: string; taxCode?: string; fullName?: string; email?: string };
  RequestedAt: string | null;
  RequestedBy: string | null;
  SkipReason: string | null;
  SkipBy: string | null;
  Draft: { file: string | null; at: string | null; to: string | null; error: string | null } | null;
  State: ReviewState;
  Invoice: { Id: number; Status: string; InvNo: string | null; InvSeries: string | null; Error: string | null; By: string | null; TaxCode: string | null } | null;
}
interface ApproveResult {
  orderId: number;
  code: string;
  ok: boolean;
  message: string;
}

const STATE: Record<ReviewState, { label: string; tone: BadgeTone }> = {
  awaiting: { label: 'Chờ duyệt', tone: 'amber' },
  awaiting_replace: { label: 'Chờ duyệt thay thế', tone: 'amber' },
  publishing: { label: 'Đang phát hành', tone: 'blue' },
  published: { label: 'Đã xuất', tone: 'green' },
  error: { label: 'Lỗi phát hành', tone: 'red' },
  skipped: { label: 'Không xuất', tone: 'neutral' },
};
const METHOD: Record<string, string> = { cash: 'Tiền mặt', qr_transfer: 'Chuyển khoản', card: 'Thẻ' };
const NEEDS_APPROVAL: ReviewState[] = ['awaiting', 'awaiting_replace', 'error'];
const HIGH_DISCOUNT = 30;

// Giờ đơn POS lưu bằng GETDATE() (giờ VN), driver trả như UTC → đọc theo UTC, không cộng thêm 7 tiếng
const two = (n: number) => String(n).padStart(2, '0');
const fmtTime = (v: string) => `${two(new Date(v).getUTCHours())}:${two(new Date(v).getUTCMinutes())}`;
const fmtDay = (v: string) => `${two(new Date(v).getUTCDate())}/${two(new Date(v).getUTCMonth() + 1)}`;

/**
 * Duyệt đơn bán tại quầy trước khi phát hành hóa đơn điện tử (Quản lý / Kế toán / Thủ kho).
 * Xem đơn → sửa nếu thu ngân bấm nhầm → Duyệt → phát hành MISA với dữ liệu đơn mới nhất.
 */
export default function SalesReviewPage() {
  const { user, toast } = useApp();
  const allowed = canReviewSales(user?.Role);
  const period = usePeriod('today');
  const { from, to } = period;
  const [rows, setRows] = useState<Row[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'need' | 'warn' | 'published' | 'skipped' | 'all'>('need');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editId, setEditId] = useState<number | null>(null);
  const [skipRow, setSkipRow] = useState<Row | null>(null);
  const [approving, setApproving] = useState(false);
  const [results, setResults] = useState<ApproveResult[] | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/einvoices/review?${new URLSearchParams({ from, to })}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Lỗi tải đơn');
      setRows(d.orders || []);
      setReady(!!d.einvoiceReady);
      setSelected((s) => new Set(Array.from(s).filter((id) => (d.orders || []).some((o: Row) => o.Id === id && NEEDS_APPROVAL.includes(o.State)))));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, toast]);

  useEffect(() => {
    if (allowed) load();
  }, [load, allowed]);

  const warnOf = (r: Row) => {
    const w: string[] = [];
    if (r.EditCount > 0) w.push(`Đã sửa ${r.EditCount} lần`);
    if (r.ManualTransfer) w.push('Chuyển khoản xác nhận tay');
    if (r.MaxDiscountPercent >= HIGH_DISCOUNT) w.push(`Chiết khấu ${r.MaxDiscountPercent}%`);
    if (r.DiscountAmount > 0) w.push(`Giảm đơn ${fmtMoney(r.DiscountAmount)}`);
    return w;
  };

  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return rows.filter((r) => {
      const okFilter =
        filter === 'all' ||
        (filter === 'need' && NEEDS_APPROVAL.includes(r.State)) ||
        (filter === 'warn' && NEEDS_APPROVAL.includes(r.State) && warnOf(r).length > 0) ||
        (filter === 'published' && (r.State === 'published' || r.State === 'publishing')) ||
        (filter === 'skipped' && r.State === 'skipped');
      return okFilter && (!q || foldText(`${r.OrderCode} ${r.TableName || ''} ${r.CustomerName || ''} ${r.Items} ${r.Buyer.taxCode || ''} ${r.Buyer.legalName || ''}`).includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, search]);

  const stats = useMemo(() => {
    const need = rows.filter((r) => NEEDS_APPROVAL.includes(r.State));
    return {
      need: need.length,
      needAmount: need.reduce((a, r) => a + r.FinalAmount, 0),
      warn: need.filter((r) => warnOf(r).length > 0).length,
      published: rows.filter((r) => r.State === 'published' || r.State === 'publishing').length,
      error: rows.filter((r) => r.State === 'error').length,
      skipped: rows.filter((r) => r.State === 'skipped').length,
      company: need.filter((r) => r.Buyer.taxCode).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const selectable = shown.filter((r) => NEEDS_APPROVAL.includes(r.State));
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.Id));
  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const approve = async (ids: number[]) => {
    if (!ids.length) return;
    if (!ready) return toast('Chưa bật hóa đơn điện tử. Vào trang Hóa đơn điện tử, bấm Cấu hình', 'error');
    if (ids.length > 1 && !confirm(`Duyệt và phát hành hóa đơn cho ${ids.length} đơn?`)) return;
    setApproving(true);
    try {
      const all: ApproveResult[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const res = await fetch('/api/einvoices/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'approve', orderIds: ids.slice(i, i + 100) }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Lỗi duyệt');
        all.push(...d.results);
      }
      setResults(all);
      setSelected(new Set());
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setApproving(false);
    }
  };

  const unskip = async (r: Row) => {
    try {
      const res = await fetch('/api/einvoices/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unskip', orderId: r.Id }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Lỗi');
      toast('Đơn đã quay lại chờ duyệt', 'success');
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const [draftBusy, setDraftBusy] = useState<number | null>(null);
  const sendDraft = async (r: Row) => {
    if (r.Draft?.at && !confirm(`Lập lại hóa đơn nháp đơn ${r.OrderCode} theo dữ liệu hiện tại và gửi lại Zalo cho khách?`)) return;
    setDraftBusy(r.Id);
    try {
      const res = await fetch('/api/einvoices/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_draft', orderId: r.Id }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Không gửi được hóa đơn nháp');
      toast(d.message || 'Đã gửi hóa đơn nháp', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setDraftBusy(null);
      await load();
    }
  };

  if (!allowed) {
    return (
      <div className={pageCls}>
        <p className="p-10 text-sm text-slate-500 text-center">Chỉ Quản lý, Kế toán hoặc Thủ kho được duyệt đơn bán và hóa đơn điện tử.</p>
      </div>
    );
  }

  const buyerCell = (r: Row) =>
    r.Buyer.taxCode ? (
      <>
        <span className="block font-semibold">{r.Buyer.legalName}</span>
        <span className="block text-xs text-slate-600">
          MST {r.Buyer.taxCode}
          {r.RequestedBy ? ` · ${r.RequestedBy}` : ''}
        </span>
        {r.Draft?.at && !r.Draft.error && (
          <span className="block text-xs text-emerald-700">
            Đã gửi nháp Zalo {fmtTime(r.Draft.at)} {fmtDay(r.Draft.at)}
            {r.Draft.file && (
              <a href={r.Draft.file} target="_blank" rel="noreferrer" className="ml-1.5 underline">
                Xem
              </a>
            )}
          </span>
        )}
        {r.Draft?.error && <span className="block text-xs text-rose-700">Chưa gửi được nháp: {r.Draft.error}</span>}
      </>
    ) : (
      <span className="text-slate-600">Khách lẻ{r.CustomerName ? `, ${r.CustomerName}` : ''}</span>
    );

  const stateCell = (r: Row) => (
    <>
      <Badge tone={STATE[r.State].tone}>{STATE[r.State].label}</Badge>
      {r.Invoice?.InvNo && (
        <span className="block text-xs text-slate-600 mt-0.5">
          Số {r.Invoice.InvNo}
          {r.Invoice.By ? ` · ${r.Invoice.By}` : ''}
        </span>
      )}
      {r.State === 'error' && r.Invoice?.Error && <span className="block text-xs text-rose-700 mt-0.5">{r.Invoice.Error}</span>}
      {r.State === 'skipped' && (
        <span className="block text-xs text-slate-600 mt-0.5">
          {r.SkipReason}
          {r.SkipBy ? ` · ${r.SkipBy}` : ''}
        </span>
      )}
    </>
  );

  const orderCell = (r: Row) => {
    const warns = warnOf(r);
    return (
      <>
        <button type="button" className="text-left w-full" onClick={() => setExpanded((v) => (v === r.Id ? null : r.Id))} title="Bấm để xem đủ món">
          <span className="font-semibold tabular-nums whitespace-nowrap">{r.OrderCode}</span>
          <span className="text-xs text-slate-600">
            {' '}
            · {r.TableName || 'Mang về'}
            {r.ShiftCode ? ` · ${r.ShiftCode}` : ''}
          </span>
          <span className={`block text-slate-600 ${expanded === r.Id ? '' : 'line-clamp-2'}`}>{r.Items || 'Không có món'}</span>
        </button>
        {warns.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {warns.map((w) => (
              <Badge key={w} tone="red">
                {w}
              </Badge>
            ))}
          </div>
        )}
      </>
    );
  };

  const rowActions = (r: Row) => (
    <>
      {NEEDS_APPROVAL.includes(r.State) && (
        <button className={`${btnPrimary} !h-8`} disabled={approving} onClick={() => approve([r.Id])}>
          Duyệt
        </button>
      )}
      {!r.Invoice && (
        <button className={`${btnSecondary} !h-8`} onClick={() => setEditId(r.Id)} title="Sửa món, số tiền, hình thức thanh toán">
          Sửa
        </button>
      )}
      {r.Buyer.taxCode && (r.State === 'awaiting' || r.State === 'awaiting_replace') && (
        <button className={`${btnSecondary} !h-8`} disabled={draftBusy === r.Id} onClick={() => sendDraft(r)} title="Gửi hóa đơn nháp qua Zalo cho khách xem trước">
          {draftBusy === r.Id ? 'Đang gửi...' : r.Draft?.at ? 'Gửi lại nháp' : 'Gửi nháp'}
        </button>
      )}
      {r.State === 'awaiting' && (
        <button className={`${btnDanger} !h-8`} onClick={() => setSkipRow(r)}>
          Không xuất
        </button>
      )}
      {r.State === 'skipped' && (
        <button className={`${btnSecondary} !h-8`} onClick={() => unskip(r)}>
          Đưa về chờ duyệt
        </button>
      )}
    </>
  );

  const pick = (r: Row) =>
    NEEDS_APPROVAL.includes(r.State) && (
      <input type="checkbox" className="w-4 h-4 accent-[#1a0f07]" checked={selected.has(r.Id)} onChange={() => toggle(r.Id)} aria-label={`Chọn đơn ${r.OrderCode}`} />
    );
  const shownTotal = shown.reduce((a, r) => a + r.FinalAmount, 0);
  const emptyText = filter === 'need' ? 'Không còn đơn chờ duyệt trong khoảng ngày này.' : 'Không có đơn nào khớp bộ lọc.';

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button className={btnPrimary} disabled={!selected.size || approving} onClick={() => approve(Array.from(selected))}>
            <Icon name="check" /> {approving ? 'Đang phát hành...' : selected.size ? `Duyệt ${selected.size} đơn đã chọn` : 'Duyệt đơn đã chọn'}
          </button>
          <button className={btnIcon} title="Nạp lại" aria-label="Nạp lại" onClick={load}>
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker period={period} options={['today', 'yesterday', 'last7', 'this_month', 'last_month', 'custom']} />
          <SearchInput value={search} onChange={setSearch} placeholder="Mã đơn, món, MST" className="w-52" />
        </div>
      </div>

      {!ready && (
        <div className="mx-4 md:mx-5 mb-3 px-4 py-2.5 rounded-xl bg-[#ffe7c7] text-[#6b3a10] text-[13px]">
          Hóa đơn điện tử chưa bật hoặc chưa cấu hình. Vẫn xem và sửa đơn được, chưa phát hành được hóa đơn.
        </div>
      )}

      <KpiGrid cols={5}>
        <Kpi
          label="Chờ duyệt"
          value={stats.need}
          hint={`${fmtMoney(stats.needAmount)} ₫${stats.company ? `, ${stats.company} hóa đơn công ty` : ''}`}
          variant={stats.need ? 'warn' : 'plain'}
          active={filter === 'need'}
          onClick={() => setFilter('need')}
        />
        <Kpi
          label="Cần xem kỹ"
          value={stats.warn}
          hint="Đơn đã sửa, chiết khấu cao"
          variant={stats.warn ? 'danger' : 'plain'}
          active={filter === 'warn'}
          onClick={() => setFilter('warn')}
        />
        <Kpi label="Đã xuất hóa đơn" value={stats.published} active={filter === 'published'} onClick={() => setFilter('published')} />
        <Kpi label="Không xuất" value={stats.skipped} active={filter === 'skipped'} onClick={() => setFilter('skipped')} />
        <Kpi label="Tất cả đơn" value={rows.length} hint={stats.error ? `${stats.error} đơn lỗi phát hành` : undefined} active={filter === 'all'} onClick={() => setFilter('all')} />
      </KpiGrid>

      <div className={tableWrapCls}>
        {loading && !rows.length ? (
          <div className="py-16 text-[13px]">
            <Spinner />
          </div>
        ) : !shown.length ? (
          <p className="py-12 px-4 text-center text-[13px] text-slate-600">{emptyText}</p>
        ) : (
          <>
            {/* Điện thoại: mỗi đơn 1 khối */}
            <ul className="md:hidden divide-y divide-slate-100 text-[13px]">
              {shown.map((r) => (
                <li key={r.Id} className={`px-4 py-3 space-y-2 ${selected.has(r.Id) ? 'bg-[#fdf1e4]' : ''}`}>
                  <div className="flex items-start gap-3">
                    <span className="pt-0.5">{pick(r)}</span>
                    <div className="flex-1 min-w-0">{orderCell(r)}</div>
                    <div className="text-right shrink-0">
                      <b className="tabular-nums">{fmtMoney(r.FinalAmount)} ₫</b>
                      <span className="block text-xs text-slate-600">
                        {fmtTime(r.PaidAt)} {fmtDay(r.PaidAt)}
                      </span>
                      <span className="block text-xs text-slate-600">{METHOD[r.PaymentMethod] || r.PaymentMethod}</span>
                    </div>
                  </div>
                  {r.Buyer.taxCode && <div>{buyerCell(r)}</div>}
                  <div>{stateCell(r)}</div>
                  <div className="flex flex-wrap gap-2">{rowActions(r)}</div>
                </li>
              ))}
            </ul>

            <table className="hidden md:table w-full text-[13px] text-left">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} w-10`}>
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-[#1a0f07]"
                      checked={allSelected}
                      disabled={!selectable.length}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.Id)))}
                      aria-label="Chọn tất cả đơn chờ duyệt đang hiện"
                    />
                  </th>
                  <th className={`${thCls} w-20`}>Giờ</th>
                  <th className={thCls}>Đơn và món</th>
                  <th className={`${thCls} w-32 text-right`}>Số tiền</th>
                  <th className={`${thCls} hidden xl:table-cell`}>Người mua</th>
                  <th className={`${thCls} w-36`}>Trạng thái</th>
                  <th className={`${thCls} w-44 xl:w-[17rem]`}>
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r) => (
                  <tr key={r.Id} className={`align-top ${selected.has(r.Id) ? 'bg-[#fdf1e4]' : 'hover:bg-slate-50'}`}>
                    <td className={tdCls}>{pick(r)}</td>
                    <td className={`${tdCls} tabular-nums`}>
                      {fmtTime(r.PaidAt)}
                      <span className="block text-xs text-slate-600">{fmtDay(r.PaidAt)}</span>
                    </td>
                    <td className={`${tdCls} max-w-[24rem]`}>
                      {orderCell(r)}
                      {(r.Buyer.taxCode || r.CustomerName) && <div className="xl:hidden mt-1">{buyerCell(r)}</div>}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      <span className="font-semibold tabular-nums">{fmtMoney(r.FinalAmount)}</span>
                      <span className="block text-xs text-slate-600">{METHOD[r.PaymentMethod] || r.PaymentMethod}</span>
                    </td>
                    <td className={`${tdCls} hidden xl:table-cell max-w-[16rem]`}>{buyerCell(r)}</td>
                    <td className={tdCls}>{stateCell(r)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1.5 justify-end">{rowActions(r)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className={tfootCls}>
                <tr className="font-semibold">
                  <td className={tdCls} colSpan={3}>
                    {shown.length} đơn
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(shownTotal)}</td>
                  <td className="hidden xl:table-cell" />
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </>
        )}
      </div>

      {editId && (
        <EditPaidOrderModal
          orderId={editId}
          onClose={() => setEditId(null)}
          onSaved={() => {
            setEditId(null);
            load();
          }}
        />
      )}

      {skipRow && (
        <SkipModal
          row={skipRow}
          onClose={() => setSkipRow(null)}
          onDone={() => {
            setSkipRow(null);
            load();
          }}
        />
      )}

      {results && (
        <Modal
          title="Kết quả duyệt hóa đơn"
          subtitle={`${results.filter((r) => r.ok).length}/${results.length} đơn thành công`}
          onClose={() => setResults(null)}
          footer={
            <button className={btnPrimary} onClick={() => setResults(null)}>
              Đóng
            </button>
          }
        >
          <div className="px-5 py-2 text-[13px] divide-y divide-slate-100">
            {results.map((r) => (
              <div key={r.orderId} className="py-2 flex justify-between gap-3">
                <span className="font-semibold tabular-nums">{r.code}</span>
                <span className={r.ok ? 'text-emerald-700' : 'text-rose-700'}>{r.message}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function SkipModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (reason.trim().length < 3) return toast('Nhập lý do không xuất hóa đơn', 'error');
    setSaving(true);
    try {
      const res = await fetch('/api/einvoices/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'skip', orderId: row.Id, reason }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Lỗi');
      toast(`Đơn ${row.OrderCode}: không xuất hóa đơn`, 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={`Không xuất hóa đơn đơn ${row.OrderCode}`}
      subtitle={`${fmtMoney(row.FinalAmount)} ₫ · ${row.Items}`}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={submit} disabled={saving}>
            Lưu
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3">
        <label className={labelCls}>Lý do *</label>
        <input className={fieldCls} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="VD: đơn thử máy, nhập trùng..." />
        <div className="flex flex-wrap gap-2">
          {['Đơn thử máy', 'Nhập trùng đơn', 'Đã xuất hóa đơn ở nơi khác'].map((s) => (
            <button key={s} type="button" onClick={() => setReason(s)} className={`${btnSecondary} !h-8`}>
              {s}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-600">Mỗi lần bán đều phải có hóa đơn. Chỉ đánh dấu khi đơn này không phải giao dịch bán thật.</p>
      </div>
    </Modal>
  );
}
