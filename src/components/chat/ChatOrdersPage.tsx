'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { CHANNEL_META, Channel, ORDER_STATUS_META, fmtDateTime, useChatApi, useChatStream, vnd } from './chatClient';
import ChatOrderModal from './ChatOrderModal';
import IssueEInvoiceModal from '@/components/einvoices/IssueEInvoiceModal';
import DateInput from '@/components/shared/DateInput';
import { SearchInput } from '@/components/shared/ui';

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
      <div className="p-3 md:p-4 bg-white border-b border-slate-200 flex flex-wrap gap-2 items-center">
        <div className="flex flex-wrap gap-1">
          {[{ k: 'active', label: 'Đang xử lý' }, { k: 'all', label: 'Tất cả' }, ...STATUS_FLOW.map((s) => ({ k: s, label: ORDER_STATUS_META[s].label }))].map((s) => (
            <button
              key={s.k}
              onClick={() => setStatus(s.k)}
              className={`px-2.5 py-1 rounded-full text-[11px] border ${status === s.k ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <SearchInput value={search} onChange={setSearch} placeholder="Mã đơn, tên, SĐT…" className="w-56" />
        <DateInput className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="text-xs text-slate-400">→</span>
        <DateInput className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
        {canCreate && (
          <button onClick={() => setCreating(true)} className="ml-auto px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold">
            + Tạo đơn
          </button>
        )}
      </div>

      <div className="flex-1 overflow-auto p-2 md:p-4">
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase">
              <tr>
                <th className="text-left px-3 py-2">Mã đơn</th>
                <th className="text-left px-3 py-2">Khách hàng</th>
                <th className="text-left px-3 py-2 hidden md:table-cell">Nhận bánh</th>
                <th className="text-right px-3 py-2">Tổng / Còn thu</th>
                <th className="text-left px-3 py-2">Trạng thái</th>
                <th className="text-left px-3 py-2">Trello</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-slate-400">
                    Đang tải…
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-slate-400">
                    Không có đơn nào.
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const st = ORDER_STATUS_META[o.Status] || ORDER_STATUS_META.new;
                  const ch = o.Channel ? CHANNEL_META[o.Channel as Channel] : null;
                  return (
                    <React.Fragment key={o.Id}>
                      <tr className="border-t border-slate-100 hover:bg-slate-50/60 cursor-pointer" onClick={() => setExpanded(expanded === o.Id ? null : o.Id)}>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-800">{o.OrderCode}</div>
                          <div className="text-[10px] text-slate-400">{fmtDateTime(o.CreatedAt)}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-700">{o.CustomerName}</div>
                          <div className="text-[10px] text-slate-500 flex gap-1 items-center">
                            {o.Phone}
                            {ch && <span className={`px-1 rounded border ${ch.chip}`}>{ch.short}</span>}
                            {o.Channel === 'web' && <span className="px-1 rounded border bg-orange-50 text-orange-700 border-orange-200">Web</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2 hidden md:table-cell">
                          <div>{o.DeliveryAt ? fmtDateTime(o.DeliveryAt) : '—'}</div>
                          <div className="text-[10px] text-slate-500">{o.DeliveryMethod === 'delivery' ? '🚚 Giao hàng' : '🏪 Đến lấy'}</div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="font-semibold">{vnd(o.Total)}</div>
                          {Number(o.Deposit) > 0 && <div className="text-[10px] text-slate-500">còn {vnd(Math.max(0, o.Total - o.Deposit))}</div>}
                        </td>
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          {canEdit && o.Status !== 'cancelled' ? (
                            <select
                              disabled={busy === o.Id}
                              value={o.Status}
                              onChange={(e) => changeStatus(o, e.target.value)}
                              className={`text-[11px] rounded border px-1.5 py-1 ${st.cls}`}
                            >
                              {STATUS_FLOW.map((s) => (
                                <option key={s} value={s}>
                                  {ORDER_STATUS_META[s].label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className={`text-[11px] px-1.5 py-0.5 rounded border ${st.cls}`}>{st.label}</span>
                          )}
                        </td>
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          {o.TrelloUrl ? (
                            <a href={o.TrelloUrl} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">
                              Mở thẻ ↗
                            </a>
                          ) : !o.TrelloError ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <button
                              disabled={busy === o.Id}
                              onClick={() => retryTrello(o)}
                              title={o.TrelloError || ''}
                              className="text-[11px] px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                            >
                              ⚠ Tạo lại thẻ
                            </button>
                          )}
                        </td>
                      </tr>
                      {expanded === o.Id && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={6} className="px-4 py-3">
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
                                        <span className="block text-[10px] text-rose-600">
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
                                    Bánh tặng → {o.GiftRecipient}
                                    {o.GiftPhone ? ` · ${o.GiftPhone}` : ''}
                                    {o.GiftNote ? ` — ${o.GiftNote}` : ''}
                                  </div>
                                )}
                                {o.Address && <div>📍 {o.Address}</div>}
                                {o.Note && <div>📝 {o.Note}</div>}
                                {o.CakeMessage && <div>Nội dung: {o.CakeMessage}</div>}
                                {o.Accessories && <div className="whitespace-pre-line">Phụ kiện tặng kèm:{'\n'}{o.Accessories}</div>}
                                {o.TrelloError && !o.TrelloUrl && <div className="text-red-600">Lỗi Trello: {o.TrelloError}</div>}
                                <div className="text-[10px] text-slate-400">
                                  Tạo bởi {o.CreatedBy}
                                  {o.UpdatedBy ? ` · cập nhật bởi ${o.UpdatedBy}` : ''}
                                </div>
                                {canInvoice && o.Status !== 'cancelled' && (
                                  <button
                                    onClick={() => setInvoiceFor(o.Id)}
                                    className="mt-1 text-[11px] px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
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
          </table>
        </div>
      </div>

      <div className="px-4 py-2 bg-white border-t border-slate-200 text-xs text-slate-600 flex flex-wrap gap-4">
        <span>
          Số đơn: <b>{totals.count}</b>
        </span>
        <span>
          Tổng tiền: <b>{vnd(totals.total)}</b>
        </span>
        <span>
          Còn phải thu: <b>{vnd(totals.remain)}</b>
        </span>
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
