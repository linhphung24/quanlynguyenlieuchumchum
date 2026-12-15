'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { SERIF, SIcon, fmtVnDateTime, useShopBase, vnd } from './shopCommon';
import { AuthPanel, ShopAccountInfo, ShopTopBar, VerifyPhonePanel, shopInputCls, useShopAccount } from './shopAccount';
import LegalFooter from './LegalFooter';
import DateInput from '@/components/shared/DateInput';

/** Trang tài khoản khách (/tai-khoan): đăng nhập / đăng ký, lịch sử mua hàng, sửa thông tin, đổi mật khẩu. */

interface Order {
  code: string;
  status: string;
  statusText: string;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  deliveryMethod: string;
  deliveryAt: string | null;
  address: string;
  cakeMessage: string;
  phone: string;
  receiver: string;
  createdAt: string;
  pointsEarned: number;
  steps: { label: string; done: boolean }[];
}

interface StoreOrder {
  code: string;
  paidAt: string;
  total: number;
  pointsEarned: number;
  items: { name: string; qty: number; amount: number }[];
}

const STATUS_CLS: Record<string, string> = {
  done: 'bg-[#e8f1e4] text-[#3d6b2f]',
  cancelled: 'bg-[#f6e3df] text-[#9a3a2c]',
};

export default function AccountApp() {
  const { account, ready, setAccount, logout } = useShopAccount();
  const [shopName, setShopName] = useState('Chum Chum Bakery');
  const [tab, setTab] = useState<'orders' | 'profile'>('orders');
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [storeOrders, setStoreOrders] = useState<StoreOrder[]>([]);
  const base = useShopBase();

  useEffect(() => {
    fetch('/api/shop/cakes', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d?.shop?.name && setShopName(d.shop.name))
      .catch(() => {});
  }, []);

  const loadOrders = useCallback(async () => {
    try {
      const r = await fetch('/api/shop/account?orders=1', { cache: 'no-store' });
      const d = await r.json();
      if (!d.account) {
        setAccount(null);
        return;
      }
      setOrders(d.orders || []);
      setStoreOrders(d.storeOrders || []);
    } catch {
      setOrders([]);
    }
  }, [setAccount]);

  useEffect(() => {
    if (account) loadOrders();
    else setOrders(null);
  }, [account, loadOrders]);

  return (
    <div className="pb-16">
      <ShopTopBar shopName={shopName} account={account} active="account" />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12">
        {!ready ? (
          <p className="py-20 text-center text-sm text-[#8a7a6b]">Đang tải...</p>
        ) : !account ? (
          <div className="max-w-md mx-auto">
            <h1 className={`${SERIF} text-3xl sm:text-4xl font-semibold tracking-tight`}>Tài khoản</h1>
            <p className="mt-2 mb-6 text-sm text-[#5c4a3a]">Đăng nhập bằng số điện thoại để đặt bánh theo mẫu và xem lại các đơn đã mua.</p>
            <AuthPanel onDone={setAccount} />
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.25em] text-[#c8773a] font-semibold mb-2">Tài khoản của tôi</p>
                <h1 className={`${SERIF} text-3xl sm:text-4xl font-semibold tracking-tight truncate`}>{account.fullName}</h1>
                <p className="mt-1 text-sm text-[#5c4a3a] tabular-nums flex items-center gap-2">
                  {account.phone}
                  {account.verified ? (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#e8f1e4] text-[#3d6b2f]">Đã xác minh</span>
                  ) : (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f6ead9] text-[#8a5a1c]">Chưa xác minh</span>
                  )}
                </p>
              </div>
              <button onClick={logout} className="h-10 px-4 rounded-full border border-[#ece4d8] bg-white text-sm flex items-center gap-2 hover:border-[#c8a27c] shrink-0">
                <SIcon name="logout" size={16} /> <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>

            {!account.verified && (
              <div className="mt-6 p-5 rounded-2xl bg-white border border-[#ece4d8] max-w-md">
                <VerifyPhonePanel account={account} onDone={setAccount} />
              </div>
            )}

            <div className="mt-8 flex gap-6 border-b border-[#ece4d8] text-sm">
              {(['orders', 'profile'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`pb-3 -mb-px border-b-2 transition-colors ${tab === t ? 'border-[#1a0f07] font-semibold' : 'border-transparent text-[#8a7a6b] hover:text-[#1a0f07]'}`}
                >
                  {t === 'orders' ? `Lịch sử mua hàng${orders ? ` (${orders.length + storeOrders.length})` : ''}` : 'Thông tin cá nhân'}
                </button>
              ))}
            </div>

            {tab === 'orders' ? (
              <div className="py-6">
                {!orders ? (
                  <p className="py-12 text-center text-sm text-[#8a7a6b]">Đang tải đơn...</p>
                ) : orders.length === 0 && storeOrders.length === 0 ? (
                  <div className="py-16 text-center">
                    <SIcon name="receipt" size={36} className="mx-auto text-[#c8a27c]" />
                    <p className="mt-4 text-sm text-[#8a7a6b]">
                      {account.verified ? 'Bạn chưa có đơn nào.' : 'Chưa có đơn nào. Xác minh số điện thoại để xem cả các đơn đã mua trước đây.'}
                    </p>
                    <div className="mt-6 flex justify-center gap-2">
                      <a href={`${base}/dat-banh`} className="h-10 px-5 rounded-full bg-[#1a0f07] text-white text-sm font-medium flex items-center">
                        Đặt bánh theo mẫu
                      </a>
                      <a href={base || '/'} className="h-10 px-5 rounded-full border border-[#1a0f07] text-sm font-medium flex items-center">
                        Bánh có sẵn
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-8">
                    {orders.length > 0 && (
                      <section>
                        <h2 className="text-[11px] uppercase tracking-[0.2em] text-[#8a7a6b] font-semibold mb-3">Đơn đặt bánh</h2>
                        <ul className="space-y-4">
                          {orders.map((o) => (
                            <OrderCard key={o.code} o={o} base={base} />
                          ))}
                        </ul>
                      </section>
                    )}
                    {storeOrders.length > 0 && (
                      <section>
                        <h2 className="text-[11px] uppercase tracking-[0.2em] text-[#8a7a6b] font-semibold mb-3">Mua tại cửa hàng</h2>
                        <ul className="space-y-3">
                          {storeOrders.map((o) => (
                            <StoreOrderCard key={o.code} o={o} />
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <ProfileForm account={account} onSaved={setAccount} />
            )}
          </>
        )}
      </main>
      <LegalFooter />
    </div>
  );
}

function StoreOrderCard({ o }: { o: StoreOrder }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-2xl bg-white border border-[#ece4d8]">
      <button onClick={() => setOpen(!open)} className="w-full p-4 flex items-center justify-between gap-3 text-left">
        <div className="min-w-0">
          <div className="text-sm font-medium tabular-nums">{fmtVnDateTime(o.paidAt)}</div>
          <div className="text-xs text-[#8a7a6b] truncate">
            {o.items.map((i) => `${i.qty} ${i.name}`).join(', ') || o.code}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-sm font-semibold tabular-nums">{vnd(o.total)}</div>
          {o.pointsEarned > 0 && <div className="text-[11px] text-[#c8773a]">+{o.pointsEarned} điểm</div>}
        </div>
      </button>
      {open && (
        <div className="px-4 pb-4 border-t border-[#f3ebdf] pt-3 space-y-1 text-sm">
          {o.items.map((i, idx) => (
            <div key={idx} className="flex justify-between gap-3">
              <span>
                {i.qty} × {i.name}
              </span>
              <span className="tabular-nums text-[#5c4a3a]">{vnd(i.amount)}</span>
            </div>
          ))}
          <div className="pt-1 text-xs text-[#8a7a6b]">Hóa đơn {o.code}</div>
        </div>
      )}
    </li>
  );
}

function OrderCard({ o, base }: { o: Order; base: string }) {
  const [open, setOpen] = useState(false);
  const doneSteps = o.steps.filter((s) => s.done).length;
  return (
    <li className="rounded-2xl bg-white border border-[#ece4d8] p-4 sm:p-5">
      <button className="w-full text-left" onClick={() => setOpen(!open)}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold tracking-wide tabular-nums">{o.code}</p>
            <p className="text-xs text-[#8a7a6b] mt-0.5">Đặt {fmtVnDateTime(o.createdAt)}</p>
          </div>
          <span className={`text-xs px-2.5 py-1 rounded-full shrink-0 ${STATUS_CLS[o.status] || 'bg-[#f3ebdf] text-[#7a5230]'}`}>{o.statusText}</span>
        </div>
        <div className="mt-3 space-y-1 text-sm">
          {o.items.map((i, idx) => (
            <div key={idx} className="flex justify-between gap-3">
              <span className="text-[#5c4a3a]">
                {i.qty} × {i.name}
              </span>
              <span className="tabular-nums shrink-0">{vnd(i.qty * i.price)}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 pt-3 border-t border-[#ece4d8] flex justify-between items-center text-sm">
          <span className="text-xs text-[#8a7a6b] flex items-center gap-1.5">
            <SIcon name={o.deliveryMethod === 'delivery' ? 'truck' : 'store'} size={14} />
            {o.deliveryMethod === 'delivery' ? 'Giao' : 'Nhận'} {fmtVnDateTime(o.deliveryAt)}
          </span>
          <span className="font-semibold tabular-nums">{vnd(o.total)}</span>
        </div>
      </button>
      {open && (
        <div className="mt-4 space-y-3 text-sm">
          {o.cakeMessage && <p className="text-[#5c4a3a]">Chữ trên bánh: “{o.cakeMessage}”</p>}
          <p className="text-[#5c4a3a]">
            Người nhận: {o.receiver} · {o.phone}
            {o.deliveryMethod === 'delivery' && o.address ? ` · ${o.address}` : ''}
          </p>
          {o.shippingFee > 0 && <p className="text-[#5c4a3a]">Phí giao hàng: {vnd(o.shippingFee)}</p>}
          {o.discount > 0 && <p className="text-[#5c4a3a]">Giảm giá: {vnd(o.discount)}</p>}
          {o.pointsEarned > 0 && <p className="text-[#5c4a3a]">Điểm tích được: +{o.pointsEarned}</p>}
          {o.steps.length > 0 && (
            <ol className="space-y-1.5">
              {o.steps.map((s, i) => (
                <li key={i} className={`flex items-center gap-2 ${s.done ? '' : 'text-[#a8988a]'}`}>
                  <span className={`h-5 w-5 rounded-full flex items-center justify-center shrink-0 ${s.done ? 'bg-[#1a0f07] text-white' : 'border border-[#d9cdbd]'}`}>
                    {s.done && <SIcon name="check" size={12} />}
                  </span>
                  {s.label}
                </li>
              ))}
            </ol>
          )}
          {o.steps.length > 0 && doneSteps < o.steps.length && o.status !== 'cancelled' && (
            <a className="inline-flex text-xs underline underline-offset-4 text-[#8a7a6b] hover:text-[#c8773a]" href={`${base}/don-hang?code=${encodeURIComponent(o.code)}&phone=${encodeURIComponent(o.phone)}`}>
              Mở trang theo dõi đơn
            </a>
          )}
        </div>
      )}
    </li>
  );
}

function ProfileForm({ account, onSaved }: { account: ShopAccountInfo; onSaved: (a: ShopAccountInfo) => void }) {
  const [f, setF] = useState({ fullName: account.fullName, email: account.email, birthday: account.birthday, address: account.address });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setSaving(true);
    try {
      const r = await fetch('/api/shop/account', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Chưa lưu được');
      onSaved(d.account);
      setMsg({ ok: true, text: 'Đã lưu thông tin' });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (pw.next.length < 6) return setPwMsg({ ok: false, text: 'Mật khẩu mới cần ít nhất 6 ký tự' });
    if (pw.next !== pw.again) return setPwMsg({ ok: false, text: 'Mật khẩu nhập lại chưa khớp' });
    setSaving(true);
    try {
      const r = await fetch('/api/shop/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'password', currentPassword: pw.current, newPassword: pw.next }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Chưa đổi được mật khẩu');
      setPw({ current: '', next: '', again: '' });
      setPwMsg({ ok: true, text: 'Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.' });
    } catch (err) {
      setPwMsg({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const lbl = 'block text-xs text-[#8a7a6b] mb-1.5';
  return (
    <div className="py-6 space-y-10">
      <form onSubmit={save} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={lbl}>Họ và tên</label>
            <input className={shopInputCls} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} maxLength={100} />
          </div>
          <div>
            <label className={lbl}>Số điện thoại (không đổi được)</label>
            <input className={shopInputCls + ' bg-[#f3ebdf] text-[#8a7a6b]'} value={account.phone} disabled />
          </div>
          <div>
            <label className={lbl}>Email</label>
            <input className={shopInputCls} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} maxLength={100} />
          </div>
          <div>
            <label className={lbl}>Ngày sinh</label>
            <DateInput className={shopInputCls} value={f.birthday} onChange={(e) => setF({ ...f, birthday: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={lbl}>Địa chỉ nhận hàng</label>
            <input className={shopInputCls} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} />
          </div>
        </div>
        {msg && <p className={`text-sm ${msg.ok ? 'text-[#3d6b2f]' : 'text-[#b4483a]'}`}>{msg.text}</p>}
        <button type="submit" disabled={saving} className="h-12 px-6 rounded-full bg-[#1a0f07] text-white text-sm font-semibold hover:bg-[#3d2a1c] disabled:opacity-50">
          Lưu thông tin
        </button>
      </form>

      <form onSubmit={changePw} className="space-y-4 border-t border-[#ece4d8] pt-8">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <SIcon name="lock" size={16} /> Đổi mật khẩu
        </h2>
        <div className="grid sm:grid-cols-3 gap-4">
          <input className={shopInputCls} type="password" placeholder="Mật khẩu hiện tại" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <input className={shopInputCls} type="password" placeholder="Mật khẩu mới" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <input className={shopInputCls} type="password" placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} />
        </div>
        {pwMsg && <p className={`text-sm ${pwMsg.ok ? 'text-[#3d6b2f]' : 'text-[#b4483a]'}`}>{pwMsg.text}</p>}
        <button type="submit" disabled={saving || !pw.current || !pw.next} className="h-12 px-6 rounded-full border border-[#1a0f07] text-sm font-semibold hover:bg-white disabled:opacity-40">
          Đổi mật khẩu
        </button>
      </form>
    </div>
  );
}
