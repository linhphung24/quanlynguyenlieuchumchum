'use client';

import React, { useEffect, useRef, useState } from 'react';
import { btnSecondary } from '@/components/shared/ui';
import { CHANNEL_META, Channel, ORDER_STATUS_META, fmtDateTime, useChatApi, vnd } from './chatClient';

/** Đơn khách đã đặt có SĐT khớp hội thoại — hiện trong khung hồ sơ khách ở Hộp thư */
export interface PhoneOrder {
  Source: 'chat' | 'pos';
  Id: number;
  OrderCode: string;
  Channel: string | null;
  CustomerName: string | null;
  Phone: string | null;
  Address: string | null;
  DeliveryMethod: string | null;
  DeliveryAt: string | null;
  Items: { name: string; qty: number; price?: number; unit?: string; discount?: number }[];
  Total: number;
  Deposit: number;
  Paid: boolean;
  InvoiceSentAt: string | null;
  InvoiceSentBy: string | null;
  Status: string;
  CakeMessage: string | null;
  Note: string | null;
  At: string;
  MatchedBy: 'phone' | 'thread' | 'customer';
  Task?: { id: number; code: string; status: string; step: string | null; progress: string | null; finished: boolean } | null;
}

const MATCH_LABEL: Record<PhoneOrder['MatchedBy'], string> = {
  phone: 'Khớp SĐT',
  thread: 'Từ hội thoại',
  customer: 'Cùng khách',
};

export const isActiveOrder = (o: PhoneOrder) => o.Source === 'chat' && o.Status !== 'done' && o.Status !== 'cancelled';
/** Hóa đơn tại quầy đã in cho khách lúc bán nên chỉ gửi đơn đặt */
export const canSendInvoice = (o: PhoneOrder) => o.Source === 'chat' && o.Status !== 'cancelled';

type OrdersData = { phones: string[]; orders: PhoneOrder[] };

/** Đơn của khách trong 1 hội thoại. Không bao giờ trả đơn của hội thoại vừa mở trước đó. */
export function useThreadOrders(threadId: number, refreshKey?: number) {
  const api = useChatApi();
  const [state, setState] = useState<{ threadId: number; data: OrdersData | null; error: string }>({ threadId, data: null, error: '' });
  useEffect(() => {
    let alive = true;
    api<OrdersData>(`/api/chat/threads/${threadId}/orders`)
      .then((data) => alive && setState({ threadId, data, error: '' }))
      .catch((e) => alive && setState({ threadId, data: null, error: (e as Error).message }));
    return () => {
      alive = false;
    };
  }, [api, threadId, refreshKey]);
  return state.threadId === threadId ? state : { threadId, data: null, error: '' };
}

export default function PhoneOrdersSection({
  threadId,
  refreshKey,
  hideTitle,
  onSendInvoice,
}: {
  threadId: number;
  refreshKey?: number;
  /** Hộp thoại đã có tiêu đề riêng */
  hideTitle?: boolean;
  onSendInvoice?: (orderId: number) => void;
}) {
  const { data, error } = useThreadOrders(threadId, refreshKey);
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Mở sẵn đơn đang xử lý gần nhất khi vào hội thoại (tải lại thì giữ đơn đang mở)
  const opened = useRef(0);
  useEffect(() => {
    if (!data || opened.current === threadId) return;
    opened.current = threadId;
    const active = data.orders.find(isActiveOrder);
    setOpen(active ? 'chat' + active.Id : null);
    setShowAll(false);
  }, [data, threadId]);

  if (error) return <div className="text-xs text-red-600">Không tải được đơn hàng: {error}</div>;
  if (!data) return <div className="text-xs text-slate-500">Đang tải đơn hàng…</div>;

  const active = data.orders.filter(isActiveOrder).length;
  const list = showAll ? data.orders : data.orders.slice(0, 8);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        {hideTitle ? (
          <div className="text-[13px] text-[#5b4a3b]">{active > 0 ? `${active} đơn đang xử lý` : `${data.orders.length} đơn`}</div>
        ) : (
          <div className="text-sm font-extrabold text-[#1a0f07]">
            Đơn hàng của khách{active > 0 && <span className="ml-1 text-amber-700">· {active} đang xử lý</span>}
          </div>
        )}
        {data.phones.length > 0 && <div className="text-xs text-slate-500 truncate">SĐT: {Array.from(new Set(data.phones)).join(', ')}</div>}
      </div>
      {data.orders.length === 0 ? (
        <div className="text-xs text-slate-500">
          {data.phones.length ? 'Chưa có đơn nào đặt bằng SĐT này.' : 'Liên hệ chưa có SĐT — thêm SĐT vào hồ sơ khách để tìm đơn đã đặt.'}
        </div>
      ) : (
        <div className="space-y-1.5">
          {list.map((o) => {
            const key = o.Source + o.Id;
            const isOpen = open === key;
            const st =
              o.Source === 'chat'
                ? ORDER_STATUS_META[o.Status]
                : { label: o.Status === 'paid' ? 'Đã thanh toán' : o.Status, cls: 'bg-slate-50 text-slate-600 border-slate-200' };
            const ch = o.Source === 'pos' ? 'Tại quầy' : CHANNEL_META[o.Channel as Channel]?.short || (o.Channel === 'web' ? 'Web' : o.Channel || '');
            const remain = Math.max(0, o.Total - o.Deposit);
            return (
              <div key={key} className={`border rounded-xl text-[13px] ${isOpen ? 'border-[#c8773a]' : 'border-[#e6dccf]'}`}>
                <button type="button" onClick={() => setOpen(isOpen ? null : key)} className="w-full text-left px-3 py-2.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-700 truncate">
                      {o.OrderCode}
                      {ch && <span className="ml-1 font-normal text-slate-500">· {ch}</span>}
                    </span>
                    <span className="font-semibold shrink-0">{vnd(o.Total)}</span>
                  </div>
                  <div className="flex justify-between gap-2 mt-0.5 text-slate-500">
                    <span className="truncate">
                      {o.DeliveryAt ? `Nhận ${fmtDateTime(o.DeliveryAt)}` : fmtDateTime(o.At)}
                    </span>
                    <span className={`px-1 rounded border shrink-0 ${st?.cls || ''}`}>{st?.label || o.Status}</span>
                  </div>
                  {isActiveOrder(o) && o.Total > 0 && (
                    <div className={`mt-0.5 truncate ${o.Paid ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {o.Paid ? 'Đã thanh toán' : o.Deposit > 0 ? `Đã trả ${vnd(o.Deposit)}, còn ${vnd(remain)}` : 'Chưa thanh toán'}
                    </div>
                  )}
                  {o.Task && !o.Task.finished && o.Status !== 'cancelled' && (
                    <div className="mt-0.5 text-amber-700 truncate">
                      Bếp: {o.Task.step ? `chờ "${o.Task.step}"` : 'đang xử lý'}
                      {o.Task.progress && ` · bước ${o.Task.progress}`}
                    </div>
                  )}
                </button>
                {isOpen && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-100 space-y-1 text-slate-600">
                    {o.Items.length > 0 && (
                      <div className="space-y-0.5">
                        {o.Items.map((it, i) => (
                          <div key={i} className="flex justify-between gap-2">
                            <span className="truncate">
                              {it.qty} {it.unit || ''} × {it.name}
                            </span>
                            {it.price != null && <span className="shrink-0">{vnd(it.qty * it.price - (Number(it.discount) || 0))}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                    {o.Source === 'chat' && (
                      <>
                        <div>
                          <span className="text-slate-500">Người nhận:</span> {o.CustomerName || '—'}
                          {o.Phone && ` · ${o.Phone}`}
                        </div>
                        <div>
                          <span className="text-slate-500">{o.DeliveryMethod === 'delivery' ? 'Giao tới:' : 'Hình thức:'}</span>{' '}
                          {o.DeliveryMethod === 'delivery' ? o.Address || '—' : 'Lấy tại cửa hàng'}
                        </div>
                        {o.CakeMessage && (
                          <div>
                            <span className="text-slate-500">Chữ trên bánh:</span> {o.CakeMessage}
                          </div>
                        )}
                        {o.Deposit > 0 && (
                          <div>
                            <span className="text-slate-500">Đã cọc:</span> {vnd(o.Deposit)} · <span className="text-slate-500">còn</span> {vnd(remain)}
                          </div>
                        )}
                        {o.Note && <div className="whitespace-pre-wrap text-slate-500">{o.Note}</div>}
                        {o.Task && (
                          <div className="text-slate-500">
                            Việc bếp {o.Task.code}
                            {o.Task.finished ? ' · đã xong quy trình' : ''}
                          </div>
                        )}
                      </>
                    )}
                    <div className="text-xs text-slate-500">
                      Đặt lúc {fmtDateTime(o.At)} · {MATCH_LABEL[o.MatchedBy]}
                    </div>
                    {onSendInvoice && canSendInvoice(o) && (
                      <div className="pt-1.5">
                        <button type="button" onClick={() => onSendInvoice(o.Id)} className={`${btnSecondary} w-full`}>
                          {o.InvoiceSentAt ? 'Gửi lại hóa đơn' : 'Gửi hóa đơn cho khách'}
                        </button>
                        {o.InvoiceSentAt && (
                          <div className="mt-1 text-xs text-slate-500">
                            Đã gửi {fmtDateTime(o.InvoiceSentAt)}
                            {o.InvoiceSentBy ? ` · ${o.InvoiceSentBy}` : ''}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {data.orders.length > list.length && (
            <button type="button" onClick={() => setShowAll(true)} className="w-full text-xs text-teal-700 hover:underline py-1">
              Xem thêm {data.orders.length - list.length} đơn
            </button>
          )}
        </div>
      )}
    </div>
  );
}
