'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Modal, btnPrimary, btnSecondary, fieldCls, labelCls } from '@/components/shared/ui';

/**
 * Khoá phần lương trên web (máy chủ: src/lib/hr/payLock.ts). Mở bằng mật khẩu tài khoản, giữ 15 phút tính từ thao tác gần nhất.
 * Cookie `cc_pay_on` hết hạn cùng lúc với khoá thật nên giao diện chỉ cần xem nó còn hay không.
 */
const EVENT = 'cc-pay-lock';
const isOn = () => typeof document !== 'undefined' && /(?:^|;\s*)cc_pay_on=1/.test(document.cookie);

/** true khi phần lương đang mở khoá (tự cập nhật khi hết hạn hoặc mở ở tab khác). */
export function usePayUnlocked(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const check = () => setOn(isOn());
    check();
    const t = setInterval(check, 2000);
    window.addEventListener(EVENT, check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(t);
      window.removeEventListener(EVENT, check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return on;
}

/** Hộp nhập mật khẩu. `onClose` = người dùng bấm đóng, không nhập. */
export function PayPasswordModal({ onClose, onUnlocked }: { onClose: () => void; onUnlocked?: () => void }) {
  const { user } = useApp();
  const api = useChatApi();
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) return setError('Nhập mật khẩu');
    setBusy(true);
    setError('');
    try {
      await api('/api/hr/pay-unlock', { method: 'POST', body: { password: pw } });
      window.dispatchEvent(new Event(EVENT));
      onUnlocked?.();
    } catch (err) {
      setError((err as Error).message);
      setPw('');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  return (
    <Modal title="Mở phần lương" onClose={onClose} width="max-w-sm">
      <form onSubmit={submit} className="p-5 space-y-4 text-left" autoComplete="off">
        <p className="text-[13px] text-[#5b4a3b]">Nhập mật khẩu đăng nhập của {user?.FullName || user?.Username}. Phần lương tự khoá lại sau 15 phút không dùng.</p>
        <div>
          <label className={labelCls} htmlFor="pay-password">
            Mật khẩu
          </label>
          <input id="pay-password" type="password" className={fieldCls} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" aria-invalid={!!error} />
          {error && (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-[#8c1d16]">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button type="submit" className={btnPrimary} disabled={busy}>
            <Icon name="unlock" /> {busy ? 'Đang kiểm tra...' : 'Mở khoá'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Nút nhỏ mở khoá, dùng ở nơi lương chỉ là một phần của màn hình. */
export function PayUnlockButton({ label = 'Xem lương' }: { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={btnSecondary} onClick={() => setOpen(true)}>
        <Icon name="lock" /> {label}
      </button>
      {open && <PayPasswordModal onClose={() => setOpen(false)} onUnlocked={() => setOpen(false)} />}
    </>
  );
}

/**
 * Bọc nội dung về lương: chưa mở khoá thì KHÔNG dựng `children` (không gọi API, không giữ số liệu cũ trên màn).
 * `onClose` = bấm đóng popup thì rời khỏi phần lương.
 */
export function PayGate({ children, onClose, className = '' }: { children: React.ReactNode; onClose?: () => void; className?: string }) {
  const on = usePayUnlocked();
  const api = useChatApi();
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const lastTouch = useRef(Date.now());

  useEffect(() => setReady(true), []);
  useEffect(() => {
    if (on) {
      setDismissed(false);
      lastTouch.current = Date.now();
    }
  }, [on]);

  // Đang bấm / gõ trong màn lương thì gia hạn (tối đa 1 lần / phút)
  const touch = useCallback(() => {
    if (!isOn() || Date.now() - lastTouch.current < 60_000) return;
    lastTouch.current = Date.now();
    api('/api/hr/pay-unlock', { method: 'POST', body: { action: 'touch' } }).catch(() => {});
  }, [api]);

  if (!ready) return null;
  if (on) {
    return (
      <div className={className} onPointerDownCapture={touch} onKeyDownCapture={touch} onWheelCapture={touch}>
        {children}
      </div>
    );
  }
  return (
    <div className="p-8 flex flex-col items-center gap-3 text-center">
      <span className="w-12 h-12 rounded-2xl bg-white text-[#5b4a3b] flex items-center justify-center">
        <Icon name="lock" size={22} />
      </span>
      <p className="text-sm text-[#5b4a3b]">Phần lương đang khoá.</p>
      <button type="button" className={btnPrimary} onClick={() => setDismissed(false)}>
        Nhập mật khẩu
      </button>
      {!dismissed && (
        <PayPasswordModal
          onClose={() => {
            setDismissed(true);
            onClose?.();
          }}
        />
      )}
    </div>
  );
}

/** Cả trang là phần lương: đóng popup thì về Tổng quan nhân sự (nếu được xem). */
export function PayPage({ children }: { children: React.ReactNode }) {
  const { canAccess, setActivePage } = useApp();
  return <PayGate onClose={() => canAccess('hr-dashboard') && setActivePage('hr-dashboard')}>{children}</PayGate>;
}
