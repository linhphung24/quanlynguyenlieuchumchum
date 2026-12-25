'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useApp } from '@/contexts/AppContext';
import { safeHeaderValue, ceilMoney } from '@/lib/utils';

export type Channel = 'facebook' | 'zalo_oa' | 'zalo_personal';

export const CHANNEL_META: Record<Channel, { label: string; short: string; chip: string; dot: string }> = {
  facebook: { label: 'Facebook Messenger', short: 'Messenger', chip: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500' },
  zalo_oa: { label: 'Zalo Official Account', short: 'Zalo OA', chip: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500' },
  zalo_personal: { label: 'Zalo cá nhân', short: 'Zalo cá nhân', chip: 'bg-cyan-50 text-cyan-700 border-cyan-200', dot: 'bg-cyan-500' },
};

export const RANK_META: Record<string, { label: string; cls: string }> = {
  regular: { label: 'Thường', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  member: { label: 'Thành viên', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  vip: { label: 'VIP', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  diamond: { label: 'Kim cương', cls: 'bg-[#1a0f07] text-white border-[#1a0f07]' },
};

export const SEGMENT_META: Record<string, { label: string; cls: string }> = {
  vip: { label: 'VIP', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  loyal: { label: 'Trung thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  new: { label: 'Khách mới', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  at_risk: { label: 'Sắp rời bỏ', cls: 'bg-red-50 text-red-700 border-red-200' },
  lead: { label: 'Tiềm năng', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const ORDER_STATUS_META: Record<string, { label: string; cls: string }> = {
  new: { label: 'Mới', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  confirmed: { label: 'Đã xác nhận', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  making: { label: 'Đang làm', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  delivering: { label: 'Đang giao', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  done: { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cancelled: { label: 'Đã huỷ', cls: 'bg-red-50 text-red-600 border-red-200' },
};

/** sessionStorage key: trang CRM yêu cầu hộp thư mở sẵn 1 hội thoại */
export const OPEN_THREAD_KEY = 'chumchum_chat_open_thread';
/** Sự kiện window: yêu cầu hộp thư (đang mở) đọc OPEN_THREAD_KEY và mở hội thoại */
export const OPEN_THREAD_EVENT = 'chumchum:open-thread';

export const vnd = (n: number | string | null | undefined) => `${ceilMoney(Number(n) || 0).toLocaleString('vi-VN')}đ`;

export function fmtTime(d: string | Date | null | undefined) {
  if (!d) return '';
  const date = new Date(d);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const diffDays = (now.getTime() - date.getTime()) / 86400000;
  if (diffDays < 7) return date.toLocaleDateString('vi-VN', { weekday: 'short' }) + ' ' + date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function fmtDateTime(d: string | Date | null | undefined) {
  if (!d) return '—';
  return new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function initialsOf(name?: string | null) {
  const parts = String(name || '?').trim().split(/\s+/);
  return ((parts[parts.length - 1]?.[0] || '') + (parts.length > 1 ? parts[0][0] : '')).toUpperCase() || '?';
}

/** fetch JSON kèm header người dùng hiện tại; ném lỗi với thông điệp từ server. */
export function useChatApi() {
  const { user } = useApp();
  return useCallback(
    async <T = any>(url: string, init?: { method?: string; body?: unknown }): Promise<T> => {
      const isForm = typeof FormData !== 'undefined' && init?.body instanceof FormData;
      const headers: Record<string, string> = {
        'x-user': safeHeaderValue(user?.FullName || user?.Username || 'staff', 'staff'),
        'x-user-role': safeHeaderValue(user?.Role || 'staff', 'staff'),
      };
      // FormData: để trình duyệt tự đặt Content-Type kèm boundary
      if (!isForm) headers['Content-Type'] = 'application/json';
      const res = await fetch(url, {
        method: init?.method || 'GET',
        headers,
        body: init?.body === undefined ? undefined : isForm ? (init.body as FormData) : JSON.stringify(init.body),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (data?.code === 'pay_locked') {
        // Hết 15 phút mở khoá phần lương → màn lương (PayLock) hiện lại ô nhập mật khẩu
        document.cookie = 'cc_pay_on=; Max-Age=0; path=/';
        window.dispatchEvent(new Event('cc-pay-lock'));
      }
      if (!res.ok || data?.error) throw new Error(data?.error || `Lỗi ${res.status}`);
      return data as T;
    },
    [user]
  );
}

export interface ChatStreamEvent {
  type: 'message' | 'thread' | 'account' | 'order';
  threadId?: number;
  messageId?: number;
  direction?: 'in' | 'out';
  msgType?: string;
  accountId?: number;
  orderId?: number;
}

/** Lắng nghe SSE realtime; tự kết nối lại. Fallback: gọi onTick mỗi 30s. */
export function useChatStream(onEvent: (e: ChatStreamEvent) => void, onTick?: () => void) {
  const cb = useRef(onEvent);
  const tick = useRef(onTick);
  cb.current = onEvent;
  tick.current = onTick;

  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      if (closed) return;
      es = new EventSource('/api/chat/stream');
      es.addEventListener('chat', (ev) => {
        try {
          cb.current(JSON.parse((ev as MessageEvent).data));
        } catch {}
      });
      es.addEventListener('ready', () => tick.current?.());
      es.onerror = () => {
        es?.close();
        if (!closed) retry = setTimeout(connect, 5000);
      };
    };
    connect();
    const iv = setInterval(() => tick.current?.(), 30000);
    return () => {
      closed = true;
      es?.close();
      if (retry) clearTimeout(retry);
      clearInterval(iv);
    };
  }, []);
}

/** Âm báo tin mới (ngắn, không cần file âm thanh). */
export function playPing() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 880;
    gn.gain.setValueAtTime(0.0001, ctx.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    gn.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    o.connect(gn).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.3);
    setTimeout(() => ctx.close(), 500);
  } catch {}
}
