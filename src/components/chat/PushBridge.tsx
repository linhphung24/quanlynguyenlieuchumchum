'use client';

import { useEffect, useRef } from 'react';
import { useApp } from '@/contexts/AppContext';
import { OPEN_THREAD_EVENT, OPEN_THREAD_KEY, playPing } from './chatClient';
import { getPushSupport, registerServiceWorker } from './pushClient';

/**
 * Nối service worker với app (gắn 1 lần ở trang chính, mọi phân hệ):
 * - Bấm thông báo / mở URL `?thread=` → chuyển sang Hộp thư và mở đúng hội thoại.
 * - Tin đến khi app đang mở (Chrome không hiện thông báo hệ thống) → toast nếu không ở Hộp thư.
 */
export default function PushBridge() {
  const { activePage, setActivePage, canAccess, toast } = useApp();
  const pageRef = useRef(activePage);
  const accessRef = useRef(canAccess);
  pageRef.current = activePage;
  accessRef.current = canAccess;

  useEffect(() => {
    const openThread = (id: number) => {
      if (!id || !accessRef.current('chat-inbox')) return;
      try {
        sessionStorage.setItem(OPEN_THREAD_KEY, String(id));
      } catch {}
      setActivePage('chat-inbox');
      window.dispatchEvent(new Event(OPEN_THREAD_EVENT));
    };

    // Mở từ thông báo khi app chưa chạy: /?tab=chat-inbox&thread=123
    try {
      const url = new URL(window.location.href);
      const t = Number(url.searchParams.get('thread'));
      if (t) {
        url.searchParams.delete('thread');
        window.history.replaceState(window.history.state, '', url.toString());
        openThread(t);
      }
    } catch {}

    if (getPushSupport() !== 'ok') return;
    // Đăng ký lại mỗi lần mở app để service worker luôn là bản mới
    registerServiceWorker().catch(() => {});
    const onMsg = (e: MessageEvent) => {
      const d = e.data || {};
      if (d.type === 'chat-open-thread') openThread(Number(d.threadId));
      if (d.type === 'chat-push' && pageRef.current !== 'chat-inbox') {
        playPing();
        toast(`${d.payload?.title || 'Tin nhắn mới'}: ${d.payload?.body || ''}`, 'info');
      }
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
