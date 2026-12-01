'use client';

import { useCallback, useEffect, useState } from 'react';
import { useChatApi } from './chatClient';

/** ok | ios-install (iPhone chưa cài lên MH chính) | insecure (không phải HTTPS) | unsupported */
export type PushSupport = 'ok' | 'ios-install' | 'insecure' | 'unsupported';

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

export function getPushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported';
  if (!window.isSecureContext) return 'insecure';
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios && !isStandalone()) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ok';
}

export function registerServiceWorker() {
  return navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

function urlBase64ToUint8Array(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) || null;
}

export type PushMode = 'all' | 'mine';

/** Trạng thái + thao tác bật/tắt thông báo đẩy trên thiết bị hiện tại. */
export function usePushNotifications() {
  const api = useChatApi();
  const [support, setSupport] = useState<PushSupport>('unsupported');
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<PushMode>('all');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const s = getPushSupport();
    setSupport(s);
    if (s !== 'ok') return;
    setPermission(Notification.permission);
    try {
      const sub = await currentSubscription();
      if (!sub) return setEnabled(false);
      const d = await api<{ subscription: { Mode: PushMode } | null }>(`/api/chat/push?endpoint=${encodeURIComponent(sub.endpoint)}`);
      setEnabled(!!d.subscription);
      if (d.subscription) setMode(d.subscription.Mode);
    } catch {
      setEnabled(false);
    }
  }, [api]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const enable = useCallback(
    async (nextMode: PushMode = mode) => {
      setBusy(true);
      try {
        // Hỏi quyền NGAY trong thao tác bấm (iOS bắt buộc)
        const perm = await Notification.requestPermission();
        setPermission(perm);
        if (perm !== 'granted') throw new Error('Chưa cấp quyền thông báo cho trình duyệt');
        await registerServiceWorker();
        const reg = await navigator.serviceWorker.ready;
        const { publicKey } = await api<{ publicKey: string }>('/api/chat/push');
        const key = urlBase64ToUint8Array(publicKey);
        let sub = await reg.pushManager.getSubscription();
        if (sub) {
          // Khoá VAPID trên server đổi → đăng ký cũ không dùng được nữa
          const old = sub.options?.applicationServerKey;
          const same = old && new Uint8Array(old).every((b, i) => b === key[i]);
          if (!same) {
            await sub.unsubscribe().catch(() => {});
            sub = null;
          }
        }
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await api('/api/chat/push', { method: 'POST', body: { subscription: sub.toJSON(), mode: nextMode } });
        setMode(nextMode);
        setEnabled(true);
      } finally {
        setBusy(false);
      }
    },
    [api, mode]
  );

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await api('/api/chat/push', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setEnabled(false);
    } finally {
      setBusy(false);
    }
  }, [api]);

  const test = useCallback(async () => {
    const sub = await currentSubscription();
    if (!sub) throw new Error('Thiết bị này chưa bật thông báo');
    try {
      await api('/api/chat/push', { method: 'POST', body: { action: 'test', endpoint: sub.endpoint } });
    } catch (e) {
      // Đăng ký hết hạn bị server xoá → cập nhật công tắc về Tắt để người dùng bật lại
      refresh();
      throw e;
    }
  }, [api, refresh]);

  return { support, permission, enabled, mode, busy, enable, disable, test, refresh };
}
