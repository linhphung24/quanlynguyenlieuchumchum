'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RecentOrder, SERIF, SIcon, TransferPanel, WebPayment, fmtVnDateTime, readRecentOrders, useShopBase, vnd } from './shopCommon';
import { ShopLogo } from './ShopLogo';
import LegalFooter from './LegalFooter';

interface TrackedOrder {
  code: string;
  status: string;
  statusText: string;
  customerName: string;
  deliveryMethod: 'pickup' | 'delivery';
  deliveryAt: string | null;
  address: string;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  createdAt: string;
  steps: { label: string; done: boolean }[];
  payment?: WebPayment | null;
}

/** Khách tra cứu đơn web bằng mã đơn + SĐT (/shop/don-hang?code=&phone=). */
export default function TrackOrder() {
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const base = useShopBase();

  const lookup = useCallback(async (c: string, p: string) => {
    if (!c.trim() || !p.trim()) {
      setError('Nhập mã đơn và số điện thoại đặt hàng');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/shop/orders/track?code=${encodeURIComponent(c.trim())}&phone=${encodeURIComponent(p.trim())}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Không tra cứu được đơn');
      setOrder(data.order);
      const url = new URL(window.location.href);
      url.searchParams.set('code', c.trim());
      url.searchParams.set('phone', p.trim());
      window.history.replaceState(null, '', url.toString());
    } catch (e) {
      setOrder(null);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = q.get('code') || '';
    const p = q.get('phone') || '';
    setCode(c);
    setPhone(p);
    setRecent(readRecentOrders());
    if (c && p) lookup(c, p);
  }, [lookup]);

  const cancelled = order?.status === 'cancelled';
  const done = order?.status === 'done';

  return (
    <div className="pb-16">
      <header className="sticky top-0 z-30 bg-[#fbf8f3]/85 backdrop-blur border-b border-[#ece4d8]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <a href={base || '/'} className="flex items-center gap-2 text-sm text-[#5c4a3a] hover:text-[#1a0f07]">
            <SIcon name="arrowLeft" size={18} /> Cửa hàng
          </a>
          <a href={base || '/'} aria-label="Chum Chum Bakery" className="block">
            <ShopLogo />
          </a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-10">
        <h1 className={`${SERIF} text-4xl sm:text-5xl font-semibold tracking-tight`}>Tra cứu đơn hàng</h1>

        <form
          className="mt-8 grid sm:grid-cols-[1fr_1fr_auto] gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            lookup(code, phone);
          }}
        >
          <input
            className="h-12 px-4 rounded-xl bg-white border border-[#ece4d8] text-[16px] sm:text-sm uppercase placeholder:normal-case placeholder-[#b5a79a] focus:outline-none focus:border-[#c8773a]"
            placeholder="Mã đơn, vd DHO-261126-001"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <input
            className="h-12 px-4 rounded-xl bg-white border border-[#ece4d8] text-[16px] sm:text-sm placeholder-[#b5a79a] focus:outline-none focus:border-[#c8773a]"
            placeholder="Số điện thoại đặt hàng"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <button type="submit" disabled={loading} className="h-12 px-6 rounded-full bg-[#1a0f07] text-white text-sm font-semibold hover:bg-[#3d2a1c] disabled:opacity-50">
            {loading ? 'Đang tìm...' : 'Tra cứu'}
          </button>
        </form>
        {error && <p className="mt-3 text-sm text-[#b4483a]">{error}</p>}

        {!order && recent.length > 0 && (
          <div className="mt-10">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#8a7a6b] mb-3">Đơn đã đặt trên máy này</p>
            <ul className="divide-y divide-[#ece4d8] rounded-2xl bg-white border border-[#ece4d8]">
              {recent.map((o) => (
                <li key={o.code}>
                  <button
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#fbf8f3]"
                    onClick={() => {
                      setCode(o.code);
                      setPhone(o.phone);
                      lookup(o.code, o.phone);
                    }}
                  >
                    <span>
                      <span className="block text-sm font-medium tabular-nums">{o.code}</span>
                      <span className="block text-xs text-[#8a7a6b]">{fmtVnDateTime(o.at)}</span>
                    </span>
                    <span className="text-sm tabular-nums">{vnd(o.total)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {order && (
          <section className="mt-10 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[#8a7a6b]">Đơn {order.code}</p>
                <p className={`${SERIF} mt-1 text-3xl font-semibold ${cancelled ? 'text-[#b4483a]' : ''}`}>{order.statusText}</p>
              </div>
              <button
                onClick={() => lookup(order.code, phone)}
                className="h-10 px-4 rounded-full border border-[#ece4d8] bg-white text-sm flex items-center gap-2 hover:border-[#c8a27c]"
              >
                <SIcon name="refresh" size={16} /> Cập nhật
              </button>
            </div>

            {order.payment?.method === 'transfer' && (
              <TransferPanel
                key={order.code}
                code={order.code}
                phone={phone}
                initial={order.payment}
                onChange={(p) => setOrder((o) => (o ? { ...o, payment: p } : o))}
              />
            )}

            {order.steps.length > 0 && (
              <ol className="rounded-2xl bg-white border border-[#ece4d8] p-5 space-y-0">
                <Step label="Tiệm đã nhận đơn" done last={false} />
                {order.steps.map((s, i) => (
                  <Step key={i} label={s.label} done={s.done || done} last={i === order.steps.length - 1} />
                ))}
              </ol>
            )}

            <div className="rounded-2xl bg-white border border-[#ece4d8] p-5 grid sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-[#8a7a6b]">{order.deliveryMethod === 'delivery' ? 'Giao lúc' : 'Đến lấy lúc'}</p>
                <p className="mt-1 font-medium">{order.deliveryAt ? fmtVnDateTime(order.deliveryAt) : 'Chưa hẹn'}</p>
              </div>
              <div>
                <p className="text-xs text-[#8a7a6b]">{order.deliveryMethod === 'delivery' ? 'Giao đến' : 'Hình thức'}</p>
                <p className="mt-1 font-medium">{order.deliveryMethod === 'delivery' ? order.address : 'Đến lấy tại tiệm'}</p>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-[#ece4d8] p-5 space-y-2 text-sm">
              {order.items.map((i, k) => (
                <div key={k} className="flex justify-between gap-3">
                  <span className="text-[#5c4a3a]">
                    {i.qty} × {i.name}
                  </span>
                  <span className="tabular-nums">{vnd(i.qty * i.price)}</span>
                </div>
              ))}
              {order.shippingFee > 0 && (
                <div className="flex justify-between gap-3 text-[#5c4a3a]">
                  <span>Phí giao hàng</span>
                  <span className="tabular-nums">{vnd(order.shippingFee)}</span>
                </div>
              )}
              {order.discount > 0 && (
                <div className="flex justify-between gap-3 text-[#5c4a3a]">
                  <span>Giảm giá</span>
                  <span className="tabular-nums">−{vnd(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 pt-2 border-t border-[#ece4d8] font-semibold">
                <span>Tổng cộng</span>
                <span className="tabular-nums">{vnd(order.total)}</span>
              </div>
              {order.payment && (
                <p className="text-xs text-[#8a7a6b]">
                  {order.payment.method === 'cod'
                    ? 'Thanh toán khi nhận hàng'
                    : order.payment.paid
                      ? `Đã chuyển khoản ${vnd(order.payment.paidAmount)}`
                      : 'Chuyển khoản QR — chưa nhận đủ tiền'}
                </p>
              )}
            </div>
            <p className="text-xs text-[#8a7a6b]">Đặt lúc {fmtVnDateTime(order.createdAt)}</p>
          </section>
        )}
      </main>
      <LegalFooter />
    </div>
  );
}

function Step({ label, done, last }: { label: string; done: boolean; last: boolean }) {
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span className={`h-6 w-6 rounded-full flex items-center justify-center ${done ? 'bg-[#1a0f07] text-white' : 'border-2 border-[#ece4d8] bg-white'}`}>
          {done && <SIcon name="check" size={14} />}
        </span>
        {!last && <span className={`w-px flex-1 min-h-[1.25rem] ${done ? 'bg-[#1a0f07]' : 'bg-[#ece4d8]'}`} />}
      </div>
      <p className={`pb-4 text-sm ${done ? 'font-medium' : 'text-[#a8988a]'}`}>{label}</p>
    </li>
  );
}
