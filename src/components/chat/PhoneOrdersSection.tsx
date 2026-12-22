'use client';

import React, { useEffect, useState } from 'react';
import { CHANNEL_META, Channel, ORDER_STATUS_META, fmtDateTime, useChatApi, vnd } from './chatClient';

/** Đơn khách đã đặt có SĐT khớp hội thoại — hiện trong khung hồ sơ khách ở Hộp thư */
interface PhoneOrder {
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

export default function PhoneOrdersSection({ threadId, refreshKey }: { threadId: number; refreshKey?: number }) {
  const api = useChatApi();
  const [data, setData] = useState<{ phones: string[]; orders: PhoneOrder[] } | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setError('');
    api<{ phones: string[]; orders: PhoneOrder[] }>(`/api/chat/threads/${threadId}/orders`)
      .then((d) => {
        if (!alive) return;
        setData(d);
        // Mở sẵn đơn đang xử lý gần nhất
        const active = d.orders.find((o) => o.Source === 'chat' && o.Status !== 'done' && o.Status !== 'cancelled');
        setOpen(active ? 'chat' + active.Id : null);
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [api, threadId, refreshKey]);

  useEffect(() => setShowAll(false), [threadId]);

  if (error) return <div className="text-[11px] text-red-600">Không tải được đơn hàng: {error}</div>;
  if (!data) return <div className="text-[11px] text-slate-400">Đang tải đơn hàng…</div>;

  const active = data.orders.filter((o) => o.Source === 'chat' && o.Status !== 'done' && o.Status !== 'cancelled').length;
  const list = showAll ? data.orders : data.orders.slice(0, 8);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <div className="text-[11px] font-semibold text-slate-500">
          Đơn hàng của khách{active > 0 && <span className="ml-1 text-amber-700">· {active} đang xử lý</span>}
        </div>
        {data.phones.length > 0 && <div className="text-[10px] text-slate-400 truncate">SĐT: {Array.from(new Set(data.phones)).join(', ')}</div>}
      </div>
      {data.orders.length === 0 ? (
        <div className="text-[11px] text-slate-400">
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
              <div key={key} className={`border rounded-lg text-[11px] ${isOpen ? 'border-teal-300 bg-teal-50/40' : 'border-slate-100'}`}>
                <button type="button" onClick={() => setOpen(isOpen ? null : key)} className="w-full text-left px-2.5 py-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-700 truncate">
                      {o.OrderCode}
                      {ch && <span className="ml-1 font-normal text-slate-400">· {ch}</span>}
                    </span>
                    <span className="font-semibold shrink-0">{vnd(o.Total)}</span>
                  </div>
                  <div className="flex justify-between gap-2 mt-0.5 text-slate-500">
                    <span className="truncate">
                      {o.DeliveryAt ? `Nhận ${fmtDateTime(o.DeliveryAt)}` : fmtDateTime(o.At)}
                    </span>
                    <span className={`px-1 rounded border shrink-0 ${st?.cls || ''}`}>{st?.label || o.Status}</span>
                  </div>
                  {o.Task && !o.Task.finished && o.Status !== 'cancelled' && (
                    <div className="mt-0.5 text-amber-700 truncate">
                      Bếp: {o.Task.step ? `chờ "${o.Task.step}"` : 'đang xử lý'}
                      {o.Task.progress && ` · bước ${o.Task.progress}`}
                    </div>
                  )}
                </button>
                {isOpen && (
                  <div className="px-2.5 pb-2 pt-1 border-t border-slate-100 space-y-1 text-slate-600">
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
                          <span className="text-slate-400">Người nhận:</span> {o.CustomerName || '—'}
                          {o.Phone && ` · ${o.Phone}`}
                        </div>
                        <div>
                          <span className="text-slate-400">{o.DeliveryMethod === 'delivery' ? 'Giao tới:' : 'Hình thức:'}</span>{' '}
                          {o.DeliveryMethod === 'delivery' ? o.Address || '—' : 'Lấy tại cửa hàng'}
                        </div>
                        {o.CakeMessage && (
                          <div>
                            <span className="text-slate-400">Chữ trên bánh:</span> {o.CakeMessage}
                          </div>
                        )}
                        {o.Deposit > 0 && (
                          <div>
                            <span className="text-slate-400">Đã cọc:</span> {vnd(o.Deposit)} · <span className="text-slate-400">còn</span> {vnd(remain)}
                          </div>
                        )}
                        {o.Note && <div className="whitespace-pre-wrap text-slate-500">{o.Note}</div>}
                        {o.Task && (
                          <div className="text-slate-400">
                            Việc bếp {o.Task.code}
                            {o.Task.finished ? ' · đã xong quy trình' : ''}
                          </div>
                        )}
                      </>
                    )}
                    <div className="text-[10px] text-slate-400">
                      Đặt lúc {fmtDateTime(o.At)} · {MATCH_LABEL[o.MatchedBy]}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {data.orders.length > list.length && (
            <button type="button" onClick={() => setShowAll(true)} className="w-full text-[11px] text-teal-700 hover:underline py-1">
              Xem thêm {data.orders.length - list.length} đơn
            </button>
          )}
        </div>
      )}
    </div>
  );
}
