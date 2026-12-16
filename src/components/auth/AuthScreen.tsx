'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { Icon } from '@/components/shared/ui';
import DesktopWindowControls from '@/components/layout/DesktopWindowControls';

/**
 * Màn đăng nhập.
 * - Người đã "Ghi nhớ trên máy này" hiện thành thẻ (ảnh + tên) → bấm thẻ, nhập mã PIN là vào (máy POS / máy quầy).
 * - Token máy lưu localStorage `cc_quick_logins`; PIN kiểm tra ở server (services/quickLoginService).
 */

interface QuickEntry {
  userId: number;
  username: string;
  name: string;
  avatarUrl: string;
  position: string;
  token: string;
  /** Độ dài PIN nếu biết (đặt PIN trên máy này) → nhập đủ là tự đăng nhập */
  pinLen?: number;
  lastAt: number;
}

const STORE_KEY = 'cc_quick_logins';
const REMEMBER_KEY = 'cc_quick_remember';
const MAX_ENTRIES = 12;

function readEntries(): QuickEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(v) ? v.filter((e) => e && e.token && e.userId) : [];
  } catch {
    return [];
  }
}

function writeEntries(list: QuickEntry[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  } catch {}
}

const sortEntries = (list: QuickEntry[]) => [...list].sort((a, b) => b.lastAt - a.lastAt);

function deviceName() {
  if (typeof navigator === 'undefined') return '';
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : 'Máy khác';
  const app = (window as any).__TAURI__ ? 'ChumChum POS' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Trình duyệt';
  return `${app} · ${os}`;
}

function Avatar({ name, url, size }: { name: string; url?: string; size: number }) {
  const [broken, setBroken] = useState(false);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(-2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?';
  if (url && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        onError={() => setBroken(true)}
        className="rounded-full object-cover bg-[#fdf6ec] border border-[#ead9c4]"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full bg-[#c8773a] text-white font-semibold flex items-center justify-center select-none"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials}
    </div>
  );
}

const inputCls =
  'w-full h-11 px-3 bg-white border border-slate-300 rounded-lg text-slate-900 text-[15px] focus:outline-none focus:border-[#c8773a] focus:ring-1 focus:ring-[#c8773a]';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1.5';
const primaryBtn =
  'w-full h-12 rounded-lg bg-[#c8773a] hover:bg-[#b5672d] text-white font-semibold text-[15px] disabled:opacity-50 flex items-center justify-center gap-2';

export default function AuthScreen() {
  const { login, loginWithPin, loading } = useApp();

  const [entries, setEntries] = useState<QuickEntry[]>([]);
  const [mode, setMode] = useState<'pick' | 'pin' | 'password'>('password');
  const [selected, setSelected] = useState<QuickEntry | null>(null);

  // Mật khẩu
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [needPin, setNeedPin] = useState(false); // server báo chưa có PIN / người dùng muốn đổi PIN
  const [newPin, setNewPin] = useState('');
  const [newPin2, setNewPin2] = useState('');

  // PIN
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);

  const [error, setError] = useState('');
  const busy = useRef(false);

  useEffect(() => {
    const list = sortEntries(readEntries());
    setEntries(list);
    setMode(list.length ? 'pick' : 'password');
    try {
      setRemember(localStorage.getItem(REMEMBER_KEY) === '1');
    } catch {}
  }, []);

  const saveEntry = (e: QuickEntry) => {
    const old = readEntries().filter((x) => x.userId === e.userId && x.token !== e.token);
    // Token cũ của cùng người trên máy này → thu hồi ở server
    for (const o of old) {
      fetch('/api/auth/pin', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: o.token }) }).catch(() => {});
    }
    writeEntries(sortEntries([e, ...readEntries().filter((x) => x.userId !== e.userId)]));
  };

  const dropEntry = (token: string) => {
    const list = readEntries().filter((x) => x.token !== token);
    writeEntries(list);
    setEntries(sortEntries(list));
    return list;
  };

  const forget = (e: QuickEntry) => {
    if (!window.confirm(`Bỏ ghi nhớ "${e.name}" trên máy này?`)) return;
    fetch('/api/auth/pin', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: e.token }) }).catch(() => {});
    const list = dropEntry(e.token);
    if (!list.length) setMode('password');
  };

  const openPin = (e: QuickEntry) => {
    setSelected(e);
    setPin('');
    setError('');
    setMode('pin');
  };

  const goPassword = (prefill = '') => {
    setUsername(prefill);
    setPassword('');
    setNeedPin(false);
    setNewPin('');
    setNewPin2('');
    setError('');
    setMode('password');
  };

  // ── Đăng nhập PIN ──
  const submitPin = useCallback(
    async (value: string) => {
      if (!selected || busy.current) return;
      if (value.length < 4) {
        setError('Mã PIN gồm 4–6 chữ số.');
        return;
      }
      busy.current = true;
      setError('');
      const res = await loginWithPin(selected.token, value);
      busy.current = false;
      if (res.success) {
        const c = res.card || {};
        saveEntry({
          ...selected,
          name: c.name || selected.name,
          avatarUrl: c.avatarUrl ?? selected.avatarUrl,
          position: c.position ?? selected.position,
          pinLen: value.length,
          lastAt: Date.now(),
        });
        return;
      }
      setPin('');
      setShake(true);
      setTimeout(() => setShake(false), 400);
      if (res.code === 'device_revoked' || res.code === 'no_pin') {
        dropEntry(selected.token);
        const name = selected.username;
        setSelected(null);
        goPassword(name);
        setRemember(true);
        setError(res.error || 'Vui lòng đăng nhập lại bằng mật khẩu.');
        return;
      }
      setError(res.left != null ? `${res.error} Còn ${res.left} lần thử.` : res.error || 'Đăng nhập không thành công.');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, loginWithPin]
  );

  const pressDigit = useCallback(
    (d: string) => {
      if (busy.current) return;
      setError('');
      setPin((p) => {
        if (p.length >= 6) return p;
        const next = p + d;
        if (selected?.pinLen && next.length === selected.pinLen) setTimeout(() => submitPin(next), 60);
        return next;
      });
    },
    [selected, submitPin]
  );

  // Bàn phím vật lý ở màn nhập PIN
  useEffect(() => {
    if (mode !== 'pin') return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) pressDigit(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
      else if (e.key === 'Enter') submitPin(pin);
      else if (e.key === 'Escape') setMode('pick');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, pin, pressDigit, submitPin]);

  // ── Đăng nhập mật khẩu ──
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (remember && needPin && newPin) {
      if (!/^\d{4,6}$/.test(newPin)) return setError('Mã PIN phải gồm 4–6 chữ số.');
      if (newPin !== newPin2) return setError('Hai lần nhập mã PIN không khớp.');
    }
    try {
      localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
    } catch {}
    const res = await login(username.trim(), password, remember ? { remember: true, pin: needPin && newPin ? newPin : undefined, deviceName: deviceName() } : undefined);
    if (res.success) {
      if (res.quick?.token) {
        const c = res.quick.card || {};
        saveEntry({
          userId: Number(c.userId),
          username: c.username || username.trim(),
          name: c.name || username.trim(),
          avatarUrl: c.avatarUrl || '',
          position: c.position || '',
          token: res.quick.token,
          pinLen: needPin && newPin ? newPin.length : readEntries().find((x) => x.userId === Number(c.userId))?.pinLen,
          lastAt: Date.now(),
        });
      }
      return;
    }
    if (res.code === 'pin_required') {
      setNeedPin(true);
      setError('Tài khoản chưa có mã PIN — đặt mã PIN 4–6 số để lần sau đăng nhập nhanh.');
      return;
    }
    setError(res.error || 'Đăng nhập không thành công');
  };

  const header = (
    <div className="text-center mb-6">
      <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-[#c8773a] text-white mb-3">
        <Icon name="store" size={28} />
      </div>
      <h1 className="text-xl font-bold text-[#1a0f07] tracking-wide">CHUM CHUM BAKERY</h1>
      <p className="text-xs text-slate-500 mt-1">
        {mode === 'pick' ? 'Chọn tài khoản để đăng nhập' : mode === 'pin' ? 'Nhập mã PIN' : 'Đăng nhập hệ thống'}
      </p>
    </div>
  );

  const errorBox = error ? (
    <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
      <span className="mt-0.5 shrink-0">
        <Icon name="alert" size={15} />
      </span>
      <span>{error}</span>
    </div>
  ) : null;

  return (
    <div className="min-h-[100dvh] bg-[#fdf6ec] flex items-center justify-center p-4">
      {/* App máy POS (kiosk toàn màn): thu nhỏ / tắt app ngay từ màn đăng nhập */}
      <DesktopWindowControls className="fixed top-3 right-3 z-40" onError={(m) => setError(m)} />
      <div className={`w-full ${mode === 'pick' ? 'max-w-2xl' : 'max-w-sm'} bg-white border border-[#ead9c4] rounded-2xl p-6 sm:p-8 shadow-sm`}>
        {header}

        {/* ── Chọn người dùng đã ghi nhớ ── */}
        {mode === 'pick' && (
          <>
            {errorBox}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {entries.map((e) => (
                <div key={e.token} className="relative group">
                  <button
                    type="button"
                    onClick={() => openPin(e)}
                    className="w-full flex flex-col items-center gap-2 p-4 rounded-xl border border-slate-200 hover:border-[#c8773a] hover:bg-[#fdf6ec] active:scale-[0.98] transition"
                  >
                    <Avatar name={e.name} url={e.avatarUrl} size={64} />
                    <div className="text-center min-w-0 w-full">
                      <div className="text-sm font-semibold text-[#1a0f07] truncate">{e.name}</div>
                      <div className="text-xs text-slate-500 truncate">{e.position || e.username}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    title="Bỏ ghi nhớ trên máy này"
                    onClick={() => forget(e)}
                    className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => goPassword()}
                className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-slate-300 text-slate-500 hover:border-[#c8773a] hover:text-[#c8773a] min-h-[140px]"
              >
                <div className="w-16 h-16 rounded-full border border-current flex items-center justify-center">
                  <Icon name="plus" size={24} />
                </div>
                <span className="text-sm font-medium">Tài khoản khác</span>
              </button>
            </div>
          </>
        )}

        {/* ── Nhập PIN ── */}
        {mode === 'pin' && selected && (
          <div className="flex flex-col items-center">
            <Avatar name={selected.name} url={selected.avatarUrl} size={72} />
            <div className="mt-2 text-base font-semibold text-[#1a0f07]">{selected.name}</div>
            <div className="text-xs text-slate-500 mb-4">{selected.position || selected.username}</div>

            <div className={`flex gap-3 mb-4 h-4 ${shake ? 'animate-[pinshake_0.4s]' : ''}`}>
              {Array.from({ length: Math.max(selected.pinLen || 4, pin.length) }).map((_, i) => (
                <span
                  key={i}
                  className={`w-3.5 h-3.5 rounded-full border ${i < pin.length ? 'bg-[#c8773a] border-[#c8773a]' : 'border-slate-300'}`}
                />
              ))}
            </div>
            <style>{`@keyframes pinshake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}`}</style>

            <div className="w-full">{errorBox}</div>

            <div className="grid grid-cols-3 gap-2.5 w-full max-w-[280px]">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={loading}
                  onClick={() => pressDigit(d)}
                  className="h-16 rounded-xl border border-slate-200 text-2xl font-semibold text-[#1a0f07] hover:bg-[#fdf6ec] active:bg-[#f5e6d3] disabled:opacity-50"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                title="Xoá"
                disabled={loading || !pin}
                onClick={() => setPin((p) => p.slice(0, -1))}
                className="h-16 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 flex items-center justify-center disabled:opacity-40"
              >
                <Icon name="undo" size={22} />
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => pressDigit('0')}
                className="h-16 rounded-xl border border-slate-200 text-2xl font-semibold text-[#1a0f07] hover:bg-[#fdf6ec] active:bg-[#f5e6d3] disabled:opacity-50"
              >
                0
              </button>
              <button
                type="button"
                title="Đăng nhập"
                disabled={loading || pin.length < 4}
                onClick={() => submitPin(pin)}
                className="h-16 rounded-xl bg-[#c8773a] hover:bg-[#b5672d] text-white flex items-center justify-center disabled:opacity-40"
              >
                {loading ? (
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Icon name="check" size={24} />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between w-full max-w-[280px] mt-5 text-sm">
              <button type="button" onClick={() => setMode('pick')} className="text-slate-500 hover:text-[#c8773a]">
                ← Chọn người khác
              </button>
              <button
                type="button"
                onClick={() => {
                  const name = selected.username;
                  goPassword(name);
                  setRemember(true);
                }}
                className="text-slate-500 hover:text-[#c8773a]"
              >
                Quên PIN?
              </button>
            </div>
          </div>
        )}

        {/* ── Mật khẩu ── */}
        {mode === 'password' && (
          <>
            {errorBox}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className={labelCls}>Tên đăng nhập</label>
                <input
                  type="text"
                  required
                  autoFocus={!username}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nhập tên đăng nhập"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Mật khẩu</label>
                <input
                  type="password"
                  required
                  autoFocus={!!username}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className={inputCls}
                />
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => {
                    setRemember(e.target.checked);
                    if (!e.target.checked) setNeedPin(false);
                  }}
                  className="mt-0.5 w-4 h-4 accent-[#c8773a]"
                />
                <span className="text-sm text-slate-700">
                  Ghi nhớ trên máy này
                  <span className="block text-xs text-slate-500">Lần sau chỉ cần bấm vào tên và nhập mã PIN</span>
                </span>
              </label>

              {remember && !needPin && (
                <button type="button" onClick={() => setNeedPin(true)} className="text-xs text-[#c8773a] hover:underline">
                  Đặt / đổi mã PIN
                </button>
              )}

              {remember && needPin && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-[#fdf6ec] border border-[#ead9c4]">
                  <div>
                    <label className={labelCls}>Mã PIN mới (4–6 số)</label>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                      className={`${inputCls} tracking-[0.4em] text-center`}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Nhập lại mã PIN</label>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={newPin2}
                      onChange={(e) => setNewPin2(e.target.value.replace(/\D/g, ''))}
                      className={`${inputCls} tracking-[0.4em] text-center`}
                    />
                  </div>
                  <p className="col-span-2 text-xs text-slate-500">
                    Mã PIN dùng chung cho mọi máy bạn đã ghi nhớ. Không dùng số lặp (1111) hay dãy liên tiếp (1234).
                  </p>
                </div>
              )}

              <button type="submit" disabled={loading} className={primaryBtn}>
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Đang đăng nhập...</span>
                  </>
                ) : (
                  <span>Đăng nhập</span>
                )}
              </button>
            </form>

            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('pick');
                }}
                className="mt-4 w-full text-sm text-slate-500 hover:text-[#c8773a]"
              >
                ← Chọn tài khoản đã ghi nhớ
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
