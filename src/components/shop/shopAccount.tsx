'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { SIcon, TITLE, btnDark, btnLine, shopInputCls, useShopBase } from './shopCommon';
import ConsentBox from './ConsentBox';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';

/** Tài khoản khách cửa hàng online (cookie httpOnly do server đặt) — dùng chung cho /dat-banh, /tai-khoan, header. */

export interface ShopAccountInfo {
  id: number;
  phone: string;
  fullName: string;
  email: string;
  birthday: string;
  address: string;
  /** SĐT đã xác minh bằng mã OTP gửi qua Zalo */
  verified: boolean;
  createdAt: string;
}

export function useShopAccount() {
  const [account, setAccount] = useState<ShopAccountInfo | null>(null);
  const [ready, setReady] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/shop/account', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      setAccount(d.account || null);
    } catch {
      setAccount(null);
    } finally {
      setReady(true);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const logout = useCallback(async () => {
    await fetch('/api/shop/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'logout' }) }).catch(() => {});
    setAccount(null);
  }, []);
  return { account, ready, setAccount, refresh, logout };
}

async function postAccount(body: Record<string, unknown>) {
  const r = await fetch('/api/shop/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data: d as any };
}

/** Ô nhập mã OTP + nút "Gửi mã qua Zalo" (đếm ngược gửi lại). `getPhone` trả SĐT đã kiểm tra hoặc null (đã tự báo lỗi). */
export function OtpField({
  purpose,
  getPhone,
  value,
  onChange,
  onError,
  website,
}: {
  purpose: 'register' | 'reset' | 'verify';
  getPhone: () => string | null;
  value: string;
  onChange: (v: string) => void;
  onError: (msg: string) => void;
  website?: string;
}) {
  const [wait, setWait] = useState(0);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState('');

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    onError('');
    const phone = getPhone();
    if (phone === null) return;
    setSending(true);
    try {
      const { ok, data } = await postAccount({ action: 'send_otp', purpose, phone, website });
      if (!ok) {
        const m = /chờ (\d+) giây/.exec(data.error || '');
        if (m) setWait(Number(m[1]));
        throw new Error(data.error || 'Chưa gửi được mã, vui lòng thử lại');
      }
      setWait(Number(data.resendIn) || 60);
      setSentTo(phone || 'số của bạn');
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <input
          className={shopInputCls + ' tracking-[0.3em] tabular-nums'}
          placeholder="Mã xác minh"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
        <button
          type="button"
          onClick={send}
          disabled={sending || wait > 0}
          className={`${btnLine} shrink-0 !px-4 !text-sm`}
        >
          {sending ? 'Đang gửi...' : wait > 0 ? `Gửi lại (${wait}s)` : sentTo ? 'Gửi lại mã' : 'Gửi mã qua Zalo'}
        </button>
      </div>
      <p className="text-sm text-shop-mut leading-relaxed">
        {sentTo
          ? `Đã gửi mã 6 số qua Zalo tới ${sentTo} (tin nhắn từ Chum Chum Bakery, có thể nằm trong mục "Tin nhắn từ người lạ"). Mã có hiệu lực 5 phút.`
          : 'Mã 6 số được gửi qua Zalo của số điện thoại này để xác minh đúng là số của bạn.'}
      </p>
    </div>
  );
}

const phoneOk = (raw: string) => {
  const p = raw.replace(/[\s.-]/g, '');
  return /^(\+?84|0)\d{9}$/.test(p) ? p : null;
};

/** Tài khoản chưa xác minh SĐT (tạo trước khi có OTP) → xác minh bằng mã Zalo. */
export function VerifyPhonePanel({ account, onDone, intro }: { account: ShopAccountInfo; onDone: (a: ShopAccountInfo) => void; intro?: string }) {
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (otp.length !== 6) return setError('Nhập mã 6 số đã gửi qua Zalo');
    setSending(true);
    try {
      const { ok, data } = await postAccount({ action: 'verify', otp });
      if (!ok || !data.account) throw new Error(data.error || 'Chưa xác minh được, vui lòng thử lại');
      onDone(data.account);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 shrink-0 rounded-full bg-shop-tag flex items-center justify-center text-shop-choc">
          <SIcon name="lock" size={18} />
        </span>
        <p className="text-sm text-shop-mut leading-relaxed">
          {intro || 'Xác minh số điện thoại để đặt bánh và xem đầy đủ lịch sử mua hàng.'} Mã sẽ gửi qua Zalo tới{' '}
          <b className="text-shop-choc">{account.phone}</b>.
        </p>
      </div>
      <OtpField purpose="verify" getPhone={() => account.phone} value={otp} onChange={setOtp} onError={setError} />
      {error && <p className="text-sm text-shop-err font-semibold">{error}</p>}
      <button type="submit" disabled={sending} className={`${btnDark} w-full`}>
        {sending ? 'Đang xác minh...' : 'Xác minh'}
      </button>
    </form>
  );
}

type AuthMode = 'login' | 'register' | 'reset';

/**
 * Đăng nhập / đăng ký (xác minh SĐT bằng mã Zalo) / quên mật khẩu. Server đặt cookie phiên → gọi onDone với tài khoản.
 * Đăng nhập bằng tài khoản chưa xác minh → hiện bước xác minh trước khi onDone.
 */
export function AuthPanel({ onDone, intro, initialMode = 'login' }: { onDone: (a: ShopAccountInfo) => void; intro?: string; initialMode?: 'login' | 'register' }) {
  const base = useShopBase();
  const [agree, setAgree] = useState(false);
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [otp, setOtp] = useState('');
  const [hp, setHp] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [unverified, setUnverified] = useState<ShopAccountInfo | null>(null);

  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem('cc_shop_customer') || '{}');
      if (v.phone) setPhone(v.phone);
      if (v.name) setFullName(v.name);
    } catch {}
  }, []);

  const switchMode = (m: AuthMode) => {
    setMode(m);
    setError('');
    setOtp('');
    setPassword('');
    setPassword2('');
  };

  /** SĐT hợp lệ cho bước gửi mã (đăng ký: kiểm tra luôn họ tên) */
  const phoneForOtp = () => {
    const p = phoneOk(phone);
    if (!p) {
      setError('Số điện thoại chưa đúng');
      return null;
    }
    if (mode === 'register' && fullName.trim().length < 2) {
      setError('Vui lòng nhập họ tên');
      return null;
    }
    return p;
  };

  const finish = (a: ShopAccountInfo) => {
    try {
      const old = JSON.parse(localStorage.getItem('cc_shop_customer') || '{}');
      localStorage.setItem('cc_shop_customer', JSON.stringify({ ...old, name: a.fullName, phone: a.phone }));
    } catch {}
    if (!a.verified) setUnverified(a);
    else onDone(a);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const p = phoneOk(phone);
    if (!p) return setError('Số điện thoại chưa đúng');
    if (mode === 'register' && fullName.trim().length < 2) return setError('Vui lòng nhập họ tên');
    if (mode !== 'login') {
      if (otp.length !== 6) return setError('Bấm "Gửi mã qua Zalo" rồi nhập mã 6 số');
      if (password.length < 6) return setError('Mật khẩu cần ít nhất 6 ký tự');
      if (password !== password2) return setError('Mật khẩu nhập lại chưa khớp');
      if (mode === 'register' && !agree) return setError(CONSENT_REQUIRED);
    } else if (!password) return setError('Nhập mật khẩu');
    setSending(true);
    try {
      const body =
        mode === 'reset' ? { action: 'reset', phone: p, otp, newPassword: password } : { action: mode, phone: p, password, fullName, otp, website: hp, agree };
      const { ok, status, data } = await postAccount(body);
      if (!ok || !data.account) {
        if (status === 409 && mode === 'register') switchMode('login');
        throw new Error(data.error || 'Có lỗi xảy ra, vui lòng thử lại');
      }
      finish(data.account);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (unverified) return <VerifyPhonePanel account={unverified} onDone={onDone} intro="Tài khoản của bạn chưa xác minh số điện thoại." />;

  const pwInput = (value: string, set: (v: string) => void, placeholder: string, auto: string, toggle: boolean) => (
    <div className="relative">
      <input
        className={shopInputCls + (toggle ? ' pr-16' : '')}
        placeholder={placeholder}
        type={showPw ? 'text' : 'password'}
        autoComplete={auto}
        value={value}
        onChange={(e) => set(e.target.value)}
        maxLength={100}
      />
      {toggle && (
        <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-1 top-1/2 h-11 px-3 -translate-y-1/2 text-sm font-semibold text-shop-mut hover:text-shop-choc">
          {showPw ? 'Ẩn' : 'Hiện'}
        </button>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      {mode === 'reset' ? (
        <div className="flex items-center justify-between">
          <h3 className={`${TITLE} text-2xl`}>Đặt lại mật khẩu</h3>
          <button type="button" onClick={() => switchMode('login')} className="text-sm text-shop-mut hover:text-shop-choc">
            Quay lại đăng nhập
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 p-1 rounded-md bg-shop-tag text-sm">
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              className={`h-11 rounded-md transition-colors ${mode === m ? 'bg-shop-choc font-semibold text-white' : 'text-shop-mut'}`}
            >
              {m === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
            </button>
          ))}
        </div>
      )}
      {intro && mode !== 'reset' && <p className="text-sm text-shop-mut leading-relaxed">{intro}</p>}
      {mode === 'reset' && <p className="text-sm text-shop-mut leading-relaxed">Nhận mã qua Zalo của số điện thoại đã đăng ký rồi đặt mật khẩu mới.</p>}
      {mode === 'register' && (
        <input className={shopInputCls} placeholder="Họ và tên" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={100} />
      )}
      <input
        className={shopInputCls}
        placeholder={mode === 'login' ? 'Số điện thoại' : 'Số điện thoại (có dùng Zalo)'}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        maxLength={15}
      />
      {mode === 'login' && pwInput(password, setPassword, 'Mật khẩu', 'current-password', true)}
      {mode !== 'login' && (
        <>
          <OtpField purpose={mode} getPhone={phoneForOtp} value={otp} onChange={setOtp} onError={setError} website={hp} />
          {pwInput(password, setPassword, mode === 'reset' ? 'Mật khẩu mới (ít nhất 6 ký tự)' : 'Mật khẩu (ít nhất 6 ký tự)', 'new-password', true)}
          {pwInput(password2, setPassword2, 'Nhập lại mật khẩu', 'new-password', false)}
        </>
      )}
      <input className="hidden" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} name="website" aria-hidden />
      {mode === 'register' && <ConsentBox kind="account" base={base} checked={agree} onChange={setAgree} />}
      {error && <p className="text-sm text-shop-err font-semibold">{error}</p>}
      <button type="submit" disabled={sending} className={`${btnDark} w-full`}>
        {sending ? 'Đang xử lý...' : mode === 'login' ? 'Đăng nhập' : mode === 'register' ? 'Tạo tài khoản' : 'Đặt mật khẩu mới'}
      </button>
      {mode === 'login' ? (
        <p className="text-sm text-shop-mut">
          <button type="button" onClick={() => switchMode('reset')} className="underline underline-offset-2 hover:text-shop-choc">
            Quên mật khẩu?
          </button>{' '}
          Đặt lại bằng mã gửi qua Zalo.
        </p>
      ) : mode === 'register' ? (
        <p className="text-sm text-shop-mut leading-relaxed">
          Tiệm lưu thông tin để liên hệ xác nhận đơn và lưu lịch sử mua hàng của bạn (cả đơn mua tại cửa hàng). Đơn hoàn thành được tích điểm.
        </p>
      ) : null}
    </form>
  );
}
