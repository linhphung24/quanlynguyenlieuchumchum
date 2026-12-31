'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Field, RecentOrder, SIcon, TITLE, TransferPanel, WebPayment, btnDark, btnLine, fmtVnDateTime, readRecentOrders, shopInputCls, vnd } from './shopCommon';
import ShopHeader from './ShopHeader';
import { ContactLink } from './ContactPages';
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
      <ShopHeader active="track" />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-10">
        <h1 className={`${TITLE} text-[40px] sm:text-5xl`}>Tra cứu đơn hàng</h1>

        <form
          className="mt-6 grid items-end sm:grid-cols-[1fr_1fr_auto] gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            lookup(code, phone);
          }}
        >
          <Field label="Mã đơn" htmlFor="tr-code">
          <input
            id="tr-code"
            className={`${shopInputCls} uppercase placeholder:normal-case`}
            placeholder="Vd DHO-261126-001"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          </Field>
          <Field label="Số điện thoại đặt hàng" htmlFor="tr-phone">
          <input
            id="tr-phone"
            className={shopInputCls}
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          </Field>
          <button type="submit" disabled={loading} className={btnDark}>
            {loading ? 'Đang tìm...' : 'Tra cứu'}
          </button>
        </form>
        {error && <p className="mt-3 text-sm text-shop-err font-semibold">{error}</p>}

        {!order && recent.length > 0 && (
          <div className="mt-10">
            <p className="text-sm font-semibold text-shop-choc mb-3">Đơn đã đặt trên máy này</p>
            <ul className="divide-y divide-shop-line rounded-md bg-white border border-shop-line">
              {recent.map((o) => (
                <li key={o.code}>
                  <button
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white"
                    onClick={() => {
                      setCode(o.code);
                      setPhone(o.phone);
                      lookup(o.code, o.phone);
                    }}
                  >
                    <span>
                      <span className="block text-sm font-medium tabular-nums">{o.code}</span>
                      <span className="block text-sm text-shop-mut">{fmtVnDateTime(o.at)}</span>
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
                <p className="text-sm text-shop-mut">Đơn {order.code}</p>
                <p className={`${TITLE} mt-1 text-4xl ${cancelled ? 'text-shop-err font-semibold' : ''}`}>{order.statusText}</p>
              </div>
              <button
                onClick={() => lookup(order.code, phone)}
                className={btnLine}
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
              <ol className="rounded-md bg-white border border-shop-line p-5 space-y-0">
                <Step label="Tiệm đã nhận đơn" done last={false} />
                {order.steps.map((s, i) => (
                  <Step key={i} label={s.label} done={s.done || done} last={i === order.steps.length - 1} />
                ))}
              </ol>
            )}

            <div className="rounded-md bg-white border border-shop-line p-5 grid sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-sm text-shop-mut">{order.deliveryMethod === 'delivery' ? 'Giao lúc' : 'Đến lấy lúc'}</p>
                <p className="mt-1 font-medium">{order.deliveryAt ? fmtVnDateTime(order.deliveryAt) : 'Chưa hẹn'}</p>
              </div>
              <div>
                <p className="text-sm text-shop-mut">{order.deliveryMethod === 'delivery' ? 'Giao đến' : 'Hình thức'}</p>
                <p className="mt-1 font-medium">{order.deliveryMethod === 'delivery' ? order.address : 'Đến lấy tại tiệm'}</p>
              </div>
            </div>

            <div className="rounded-md bg-white border border-shop-line p-5 space-y-2 text-sm">
              {order.items.map((i, k) => (
                <div key={k} className="flex justify-between gap-3">
                  <span className="text-shop-mut">
                    {i.qty} × {i.name}
                  </span>
                  <span className="tabular-nums">{vnd(i.qty * i.price)}</span>
                </div>
              ))}
              {order.shippingFee > 0 && (
                <div className="flex justify-between gap-3 text-shop-mut">
                  <span>Phí giao hàng</span>
                  <span className="tabular-nums">{vnd(order.shippingFee)}</span>
                </div>
              )}
              {order.discount > 0 && (
                <div className="flex justify-between gap-3 text-shop-mut">
                  <span>Giảm giá</span>
                  <span className="tabular-nums">−{vnd(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 pt-2 border-t border-shop-line font-semibold">
                <span>Tổng cộng</span>
                <span className="tabular-nums">{vnd(order.total)}</span>
              </div>
              {order.payment && (
                <p className="text-sm text-shop-mut">
                  {order.payment.method === 'cod'
                    ? 'Thanh toán khi nhận hàng'
                    : order.payment.paid
                      ? `Đã chuyển khoản ${vnd(order.payment.paidAmount)}`
                      : 'Chuyển khoản QR, chưa nhận đủ tiền'}
                </p>
              )}
            </div>
            <p className="text-shop-mut">
              Đặt lúc {fmtVnDateTime(order.createdAt)}. Cần đổi đơn? <ContactLink topic="snack">Nhắn page của tiệm</ContactLink>
            </p>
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
        <span className={`h-6 w-6 rounded-full flex items-center justify-center ${done ? 'bg-shop-choc text-white' : 'border-2 border-shop-line bg-white'}`}>
          {done && <SIcon name="check" size={14} />}
        </span>
        {!last && <span className={`w-px flex-1 min-h-[1.25rem] ${done ? 'bg-shop-choc' : 'bg-[#ece4d8]'}`} />}
      </div>
      <p className={`pb-4 text-sm ${done ? 'font-medium' : 'text-shop-mut'}`}>{label}</p>
    </li>
  );
}
