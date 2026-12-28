'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { CHANNEL_META, Channel, ORDER_STATUS_META, fmtDateTime, useChatApi, useChatStream, vnd } from './chatClient';
import ChatOrderModal from './ChatOrderModal';
import IssueEInvoiceModal from '@/components/einvoices/IssueEInvoiceModal';
import DateInput from '@/components/shared/DateInput';
import { btnDanger, btnPrimary, btnSecondary, Icon, inputCls, SearchInput, Spinner, theadCls, thCls } from '@/components/shared/ui';

const STATUS_FLOW = ['new', 'confirmed', 'making', 'delivering', 'done', 'cancelled'];

export default function ChatOrdersPage() {
  const { toast, hasPermission } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission('Menu_ChatOrders', 'edit');
  const canCreate = hasPermission('Menu_ChatOrders', 'create');
  const [orders, setOrders] = useState<any[]>([]);
  const [status, setStatus] = useState('active');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const canInvoice = hasPermission('Menu_EInvoices', 'view');
  const [invoiceFor, setInvoiceFor] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ status, search: search.trim() });
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const d = await api<{ orders: any[] }>(`/api/chat/orders?${qs}`);
      setOrders(d.orders);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, status, search, from, to, toast]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  useChatStream((ev) => {
    if (ev.type === 'order') load();
  });

  const changeStatus = async (o: any, next: string) => {
    if (next === o.Status) return;
    if (next === 'cancelled' && !confirm(`Huỷ đơn ${o.OrderCode}? Điểm khách đã dùng sẽ được hoàn lại.`)) return;
    setBusy(o.Id);
    try {
      await api(`/api/chat/orders/${o.Id}`, { method: 'PATCH', body: { status: next } });
      toast(`${o.OrderCode}: ${ORDER_STATUS_META[next].label}${next === 'done' && o.CustomerId ? ' — đã tích điểm cho khách' : ''}`, 'success');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const retryTrello = async (o: any) => {
    setBusy(o.Id);
    try {
      await api(`/api/chat/orders/${o.Id}`, { method: 'POST', body: { action: 'retry-trello' } });
      toast('Đã tạo thẻ Trello', 'success');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const showTrello = orders.some((o) => o.TrelloUrl || o.TrelloError);
  const cols = showTrello ? 6 : 5;

  const totals = orders.reduce(
    (acc, o) => {
      if (o.Status !== 'cancelled') {
        acc.count++;
        acc.total += Number(o.Total) || 0;
        acc.remain += Math.max(0, (Number(o.Total) || 0) - (Number(o.Deposit) || 0));
      }
      return acc;
    },
    { count: 0, total: 0, remain: 0 }
  );

  return (
    <div className="h-full flex flex-col bg-slate-50">
      <div className="px-3 md:px-4 py-3 bg-white border-b border-[#e6dccf] flex flex-wrap gap-2 items-center">
        {canCreate && (
          <button onClick={() => setCreating(true)} className={btnPrimary}>
            <Icon name="plus" /> Tạo đơn
          </button>
        )}
        <select aria-label="Trạng thái đơn" value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} font-semibold`}>
          <option value="active">Đơn đang xử lý</option>
          <option value="all">Mọi trạng thái</option>
          {STATUS_FLOW.map((k) => (
            <option key={k} value={k}>
              {ORDER_STATUS_META[k].label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1.5 text-[13px] text-[#5b4a3b]">
          Từ
          <DateInput className={`${inputCls} w-36`} value={from} onChange={(e) => setFrom(e.target.value)} />
          đến
          <DateInput className={`${inputCls} w-36`} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <SearchInput value={search} onChange={setSearch} placeholder="Mã đơn, tên, SĐT" className="w-52" />
      </div>

      <div className="flex-1 overflow-auto p-3 md:p-4">
        <div className="bg-white rounded-2xl overflow-x-auto">
          <table className="w-full min-w-[34rem] text-[13px] tabular-nums">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Mã đơn</th>
                <th className={`${thCls} text-left`}>Khách hàng</th>
                <th className={`${thCls} text-left hidden md:table-cell`}>Nhận bánh</th>
                <th className={`${thCls} text-right`}>Tổng / Còn thu</th>
                <th className={`${thCls} text-left`}>Trạng thái</th>
                {showTrello && <th className={`${thCls} text-left`}>Trello</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={cols} className="text-center py-8 text-slate-500">
                    <Spinner label="Đang tải đơn" />
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={cols} className="text-center py-8 text-slate-500">
                    {search || from || to || status !== 'active' ? 'Không có đơn khớp bộ lọc.' : 'Không còn đơn nào đang xử lý.'}
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const st = ORDER_STATUS_META[o.Status] || ORDER_STATUS_META.new;
                  const ch = o.Channel ? CHANNEL_META[o.Channel as Channel] : null;
                  return (
                    <React.Fragment key={o.Id}>
                      <tr className="border-t border-[#f1e9df] hover:bg-[#faf6f1] cursor-pointer" onClick={() => setExpanded(expanded === o.Id ? null : o.Id)}>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-[#1a0f07] whitespace-nowrap">{o.OrderCode}</div>
                          <div className="text-xs text-slate-500">{fmtDateTime(o.CreatedAt)}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-sm font-bold text-[#1a0f07]">{o.CustomerName}</div>
                          <div className="text-xs text-slate-500 flex gap-1 items-center">
                            {o.Phone}
                            {ch && <span className={`px-1 rounded border ${ch.chip}`}>{ch.short}</span>}
                            {o.Channel === 'web' && <span className="px-1 rounded border bg-orange-50 text-orange-700 border-orange-200">Web</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 hidden md:table-cell">
                          <div>{o.DeliveryAt ? fmtDateTime(o.DeliveryAt) : '—'}</div>
                          <div className="text-xs text-slate-500">{o.DeliveryMethod === 'delivery' ? 'Giao hàng' : 'Khách đến lấy'}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="font-semibold">{vnd(o.Total)}</div>
                          {Number(o.Deposit) > 0 && <div className="text-xs text-slate-500">còn {vnd(Math.max(0, o.Total - o.Deposit))}</div>}
                        </td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          {canEdit && o.Status !== 'cancelled' ? (
                            <select
                              disabled={busy === o.Id}
                              value={o.Status}
                              onChange={(e) => changeStatus(o, e.target.value)}
                              className={`h-9 text-[13px] font-semibold rounded-lg border px-2 ${st.cls}`}
                            >
                              {STATUS_FLOW.map((s) => (
                                <option key={s} value={s}>
                                  {ORDER_STATUS_META[s].label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className={`text-xs px-1.5 py-0.5 rounded border ${st.cls}`}>{st.label}</span>
                          )}
                        </td>
                        {showTrello && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          {o.TrelloUrl ? (
                            <a href={o.TrelloUrl} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">
                              Mở thẻ
                            </a>
                          ) : !o.TrelloError ? (
                            <span className="text-slate-500">—</span>
                          ) : (
                            <button
                              disabled={busy === o.Id}
                              onClick={() => retryTrello(o)}
                              title={o.TrelloError || ''}
                              className={btnDanger}
                            >
                              Tạo lại thẻ
                            </button>
                          )}
                        </td>
                        )}
                      </tr>
                      {expanded === o.Id && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={cols} className="px-4 py-3">
                            <div className="grid md:grid-cols-2 gap-4">
                              <div className="space-y-1">
                                {(o.Items || []).map((i: any, idx: number) => (
                                  <div key={idx} className="flex justify-between gap-3">
                                    <span>
                                      {i.qty} × {i.name}
                                      {i.note && <span className="text-slate-500"> — {i.note}</span>}
                                    </span>
                                    <span className="text-right shrink-0">
                                      {Number(i.discount) > 0 && (
                                        <span className="block text-xs text-rose-600">
                                          giảm {i.discountPercent ? `${i.discountPercent}%` : vnd(i.discount)} (gốc {vnd(i.qty * i.price)})
                                        </span>
                                      )}
                                      {vnd(i.qty * i.price - (Number(i.discount) || 0))}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              <div className="space-y-1 text-slate-600">
                                <div>Tạm tính: {vnd(o.Subtotal)}</div>
                                {Number(o.ShippingFee) > 0 && <div>Phí ship: {vnd(o.ShippingFee)}</div>}
                                {Number(o.Discount) > 0 && <div>Giảm giá: -{vnd(o.Discount)}</div>}
                                {o.PointsUsed > 0 && <div>Đổi {o.PointsUsed} điểm: -{vnd(o.PointsDiscount)}</div>}
                                {o.PointsEarned > 0 && <div className="text-emerald-700">Đã tích {o.PointsEarned} điểm</div>}
                                {o.GiftRecipient && (
                                  <div className="text-teal-800">
                                    Bánh tặng cho {o.GiftRecipient}
                                    {o.GiftPhone ? ` · ${o.GiftPhone}` : ''}
                                    {o.GiftNote ? ` — ${o.GiftNote}` : ''}
                                  </div>
                                )}
                                {o.Address && <div>Địa chỉ: {o.Address}</div>}
                                {o.Note && <div className="whitespace-pre-wrap">Ghi chú: {o.Note}</div>}
                                {o.CakeMessage && <div>Chữ trên bánh: <b className="text-[#1a0f07]">{o.CakeMessage}</b></div>}
                                {o.Accessories && <div className="whitespace-pre-line">Phụ kiện tặng kèm:{'\n'}{o.Accessories}</div>}
                                {o.TrelloError && !o.TrelloUrl && <div className="text-red-600">Lỗi Trello: {o.TrelloError}</div>}
                                <div className="text-xs text-slate-500">
                                  Tạo bởi {o.CreatedBy}
                                  {o.UpdatedBy ? ` · cập nhật bởi ${o.UpdatedBy}` : ''}
                                </div>
                                {canInvoice && o.Status !== 'cancelled' && (
                                  <button
                                    onClick={() => setInvoiceFor(o.Id)}
                                    className={`${btnSecondary} mt-2`}
                                  >
                                    Hóa đơn điện tử
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
            {orders.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-[#1a0f07] font-bold text-[#1a0f07]">
                  <td className="px-3 py-3" colSpan={2}>
                    {totals.count} đơn
                  </td>
                  <td className="hidden md:table-cell" />
                  <td className="px-3 py-3 text-right">
                    <div className="text-sm font-extrabold">{vnd(totals.total)}</div>
                    <div className="text-xs font-medium text-[#5b4a3b]">còn thu {vnd(totals.remain)}</div>
                  </td>
                  <td colSpan={cols - 4} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>


      {invoiceFor && <IssueEInvoiceModal sourceType="chat" sourceId={invoiceFor} onClose={() => setInvoiceFor(null)} />}

      {creating && (
        <ChatOrderModal
          prefill={{}}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            if (r.trelloError) toast(`Đã tạo đơn ${r.code} nhưng lỗi Trello: ${r.trelloError}`, 'error');
            else toast(`Đã tạo đơn ${r.code}`, 'success');
            load();
          }}
        />
      )}
    </div>
  );
}
