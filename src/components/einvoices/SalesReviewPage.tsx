'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { toLocalDateStr } from '@/lib/utils';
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
  btnIcon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  inputCls,
  labelCls,
  pageCls,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import EditPaidOrderModal from '@/components/pos/EditPaidOrderModal';
import DateInput from '@/components/shared/DateInput';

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

const fmtTime = (v: string) => new Date(v).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const fmtDay = (v: string) => new Date(v).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });

/**
 * Duyệt đơn bán tại quầy trước khi phát hành hóa đơn điện tử (Quản lý / Kế toán / Thủ kho).
 * Xem đơn → sửa nếu thu ngân bấm nhầm → Duyệt → phát hành MISA với dữ liệu đơn mới nhất.
 */
export default function SalesReviewPage() {
  const { user, toast } = useApp();
  const allowed = canReviewSales(user?.Role);
  const [from, setFrom] = useState(() => toLocalDateStr(new Date()));
  const [to, setTo] = useState(() => toLocalDateStr(new Date()));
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
    if (r.ManualTransfer) w.push('CK xác nhận tay');
    if (r.MaxDiscountPercent >= HIGH_DISCOUNT) w.push(`CK ${r.MaxDiscountPercent}%`);
    if (r.DiscountAmount > 0) w.push(`Giảm đơn ${fmtMoney(r.DiscountAmount)}`);
    return w;
  };

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const okFilter =
        filter === 'all' ||
        (filter === 'need' && NEEDS_APPROVAL.includes(r.State)) ||
        (filter === 'warn' && NEEDS_APPROVAL.includes(r.State) && warnOf(r).length > 0) ||
        (filter === 'published' && (r.State === 'published' || r.State === 'publishing')) ||
        (filter === 'skipped' && r.State === 'skipped');
      return okFilter && (!q || `${r.OrderCode} ${r.TableName || ''} ${r.CustomerName || ''} ${r.Items} ${r.Buyer.taxCode || ''} ${r.Buyer.legalName || ''}`.toLowerCase().includes(q));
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
    if (!ready) return toast('Chưa bật / chưa cấu hình hóa đơn điện tử — vào Hóa đơn điện tử → Cấu hình', 'error');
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
      toast('Đã bỏ đánh dấu — đơn quay lại chờ duyệt', 'success');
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

  const quick = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const s = toLocalDateStr(d);
    setFrom(s);
    setTo(days === 0 ? s : days === 1 ? s : toLocalDateStr(new Date()));
  };

  if (!allowed) {
    return (
      <div className={pageCls}>
        <p className="p-10 text-sm text-slate-500 text-center">Chỉ Quản lý, Kế toán hoặc Thủ kho được duyệt đơn bán và hóa đơn điện tử.</p>
      </div>
    );
  }

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button className={btnPrimary} disabled={!selected.size || approving} onClick={() => approve(Array.from(selected))}>
            <Icon name="check" /> {approving ? 'Đang phát hành...' : `Duyệt & phát hành (${selected.size})`}
          </button>
          <button className={btnSecondary} onClick={() => quick(0)}>
            Hôm nay
          </button>
          <button className={btnSecondary} onClick={() => quick(1)}>
            Hôm qua
          </button>
          <button className={btnSecondary} onClick={() => quick(6)}>
            7 ngày
          </button>
          <DateInput className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-[11px] text-slate-500">đến</span>
          <DateInput className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Mã đơn, món, MST..." />
          <button className={btnIcon} title="Tải lại" onClick={load}>
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      {!ready && (
        <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 flex gap-2">
          <Icon name="alert" />
          <span>Hóa đơn điện tử chưa bật hoặc chưa cấu hình (ký hiệu / tài khoản meInvoice) — xem đơn được nhưng chưa phát hành được.</span>
        </div>
      )}

      <KpiGrid cols={5}>
        <Kpi
          label="Chờ duyệt"
          value={stats.need}
          hint={`${fmtMoney(stats.needAmount)}đ${stats.company ? ` · ${stats.company} HĐ công ty` : ''}`}
          tone={stats.need ? 'text-[#a35f2c]' : 'text-slate-900'}
          active={filter === 'need'}
          onClick={() => setFilter('need')}
        />
        <Kpi
          label="Cần xem kỹ"
          value={stats.warn}
          hint="Đã sửa, CK xác nhận tay, chiết khấu cao"
          tone={stats.warn ? 'text-rose-700' : 'text-slate-900'}
          active={filter === 'warn'}
          onClick={() => setFilter('warn')}
        />
        <Kpi label="Đã xuất hóa đơn" value={stats.published} tone="text-emerald-700" active={filter === 'published'} onClick={() => setFilter('published')} />
        <Kpi label="Không xuất" value={stats.skipped} active={filter === 'skipped'} onClick={() => setFilter('skipped')} />
        <Kpi label="Tất cả đơn" value={rows.length} hint={stats.error ? `${stats.error} lỗi phát hành` : undefined} active={filter === 'all'} onClick={() => setFilter('all')} />
      </KpiGrid>

      <div className="flex-1 overflow-auto custom-scrollbar">
        {loading && !rows.length ? (
          <div className="py-16 text-xs">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} w-8`}>
                  <input
                    type="checkbox"
                    className="w-4 h-4"
                    checked={allSelected}
                    disabled={!selectable.length}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.Id)))}
                    title="Chọn tất cả đơn chờ duyệt đang hiện"
                  />
                </th>
                <th className={`${thCls} text-left`}>Thời gian</th>
                <th className={`${thCls} text-left`}>Đơn / món</th>
                <th className={`${thCls} text-left`}>Thanh toán</th>
                <th className={`${thCls} text-right`}>Số tiền</th>
                <th className={`${thCls} text-left`}>Người mua</th>
                <th className={`${thCls} text-left`}>Trạng thái</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody className="bg-white">
              {shown.map((r) => {
                const warns = warnOf(r);
                const need = NEEDS_APPROVAL.includes(r.State);
                return (
                  <React.Fragment key={r.Id}>
                    <tr className={`border-b border-slate-100 align-top ${selected.has(r.Id) ? 'bg-[#fdf6ec]' : 'hover:bg-slate-50'}`}>
                      <td className={tdCls}>
                        {need && <input type="checkbox" className="w-4 h-4" checked={selected.has(r.Id)} onChange={() => toggle(r.Id)} />}
                      </td>
                      <td className={`${tdCls} whitespace-nowrap text-slate-600`}>
                        {fmtTime(r.PaidAt)}
                        <span className="block text-[10px] text-slate-400">{fmtDay(r.PaidAt)}</span>
                      </td>
                      <td className={`${tdCls} max-w-[320px]`}>
                        <button type="button" className="text-left" onClick={() => setExpanded((v) => (v === r.Id ? null : r.Id))}>
                          <span className="font-mono text-slate-800">{r.OrderCode}</span>
                          <span className="text-slate-400">
                            {' '}
                            · {r.TableName || 'Mang về'}
                            {r.ShiftCode ? ` · ${r.ShiftCode}` : ''}
                          </span>
                          <span className={`block text-slate-600 ${expanded === r.Id ? '' : 'truncate'}`}>{r.Items || '—'}</span>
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
                      </td>
                      <td className={tdCls}>{METHOD[r.PaymentMethod] || r.PaymentMethod}</td>
                      <td className={`${tdCls} text-right font-mono font-semibold`}>{fmtMoney(r.FinalAmount)}</td>
                      <td className={`${tdCls} max-w-[200px]`}>
                        {r.Buyer.taxCode ? (
                          <>
                            <span className="block text-slate-800 truncate" title={r.Buyer.legalName}>
                              {r.Buyer.legalName}
                            </span>
                            <span className="block text-[10px] text-slate-500">
                              MST {r.Buyer.taxCode}
                              {r.RequestedBy ? ` · ${r.RequestedBy}` : ''}
                            </span>
                            {r.Draft?.at && !r.Draft.error && (
                              <span className="block text-[10px] text-emerald-700 mt-0.5">
                                Đã gửi nháp Zalo {fmtTime(r.Draft.at)} {fmtDay(r.Draft.at)}
                                {r.Draft.file && (
                                  <>
                                    {' · '}
                                    <a href={r.Draft.file} target="_blank" rel="noreferrer" className="underline">
                                      Xem
                                    </a>
                                  </>
                                )}
                              </span>
                            )}
                            {r.Draft?.error && (
                              <span className="block text-[10px] text-rose-700 mt-0.5" title={r.Draft.error}>
                                Chưa gửi được nháp: {r.Draft.error}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">Khách lẻ{r.CustomerName ? ` · ${r.CustomerName}` : ''}</span>
                        )}
                      </td>
                      <td className={tdCls}>
                        <Badge tone={STATE[r.State].tone}>{STATE[r.State].label}</Badge>
                        {r.Invoice?.InvNo && <span className="block text-[10px] text-slate-500 mt-0.5">Số {r.Invoice.InvNo}{r.Invoice.By ? ` · ${r.Invoice.By}` : ''}</span>}
                        {r.State === 'error' && r.Invoice?.Error && (
                          <span className="block text-[10px] text-rose-700 mt-0.5 max-w-[200px]">{r.Invoice.Error}</span>
                        )}
                        {r.State === 'skipped' && (
                          <span className="block text-[10px] text-slate-500 mt-0.5">
                            {r.SkipReason}
                            {r.SkipBy ? ` · ${r.SkipBy}` : ''}
                          </span>
                        )}
                      </td>
                      <td className={`${tdCls} whitespace-nowrap`}>
                        <div className="flex gap-1 justify-end">
                          {!r.Invoice && (
                            <button className={`${btnSecondary} !h-7`} onClick={() => setEditId(r.Id)} title="Xem / sửa đơn (nhầm món, nhầm tiền...)">
                              <Icon name="edit" /> Sửa
                            </button>
                          )}
                          {r.Buyer.taxCode && (r.State === 'awaiting' || r.State === 'awaiting_replace') && (
                            <button
                              className={`${btnSecondary} !h-7`}
                              disabled={draftBusy === r.Id}
                              onClick={() => sendDraft(r)}
                              title="Lập hóa đơn nháp theo dữ liệu đơn hiện tại và gửi Zalo cho khách"
                            >
                              {draftBusy === r.Id ? 'Đang gửi…' : r.Draft?.at ? 'Gửi lại nháp' : 'Gửi nháp'}
                            </button>
                          )}
                          {need && (
                            <button className={`${btnPrimary} !h-7`} disabled={approving} onClick={() => approve([r.Id])}>
                              Duyệt
                            </button>
                          )}
                          {r.State === 'awaiting' && (
                            <button className={`${btnSecondary} !h-7`} onClick={() => setSkipRow(r)} title="Không xuất hóa đơn cho đơn này">
                              Không xuất
                            </button>
                          )}
                          {r.State === 'skipped' && (
                            <button className={`${btnSecondary} !h-7`} onClick={() => unskip(r)}>
                              Bỏ đánh dấu
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    {filter === 'need' ? 'Không còn đơn chờ duyệt trong khoảng ngày này' : 'Không có đơn'}
                  </td>
                </tr>
              )}
            </tbody>
            {shown.length > 0 && (
              <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold">
                <tr>
                  <td className={tdCls} colSpan={4}>
                    Cộng {shown.length} đơn
                  </td>
                  <td className={`${tdCls} text-right font-mono`}>{fmtMoney(shown.reduce((a, r) => a + r.FinalAmount, 0))}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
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
          <div className="p-5 text-xs divide-y divide-slate-100">
            {results.map((r) => (
              <div key={r.orderId} className="py-1.5 flex justify-between gap-3">
                <span className="font-mono text-slate-800">{r.code}</span>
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
    if (reason.trim().length < 3) return toast('Ghi lý do', 'error');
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
      title={`Không xuất hóa đơn — ${row.OrderCode}`}
      subtitle={`${fmtMoney(row.FinalAmount)}đ · ${row.Items}`}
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
      <div className="p-5 space-y-2 text-xs">
        <label className={labelCls}>Lý do *</label>
        <input className={fieldCls} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="VD: đơn thử máy, nhập trùng..." />
        <div className="flex flex-wrap gap-1">
          {['Đơn thử máy / test', 'Nhập trùng đơn', 'Đã xuất hóa đơn ở nơi khác'].map((s) => (
            <button key={s} type="button" onClick={() => setReason(s)} className="px-2 py-0.5 rounded border border-slate-200 text-[10px] text-slate-600 hover:bg-slate-50">
              {s}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500">Hóa đơn máy tính tiền phải lập cho mỗi lần bán — chỉ đánh dấu khi đơn thực sự không phải giao dịch bán.</p>
      </div>
    </Modal>
  );
}
