'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { desktopInvoke, desktopListen, isDesktopApp } from '@/lib/desktop';

/**
 * Chỉ chạy trong app máy POS (desktop/pos):
 *  - Lưu sẵn dữ liệu bán offline (menu, tồn, mẫu bill, ca đang mở) vào app — khi mở trang + mỗi 5 phút
 *  - Gửi các đơn đã bán offline lên server khi có mạng — khi mở trang + mỗi phút
 *  - Mất kết nối máy chủ → thanh báo + nút chuyển sang màn bán offline của app
 */
const CACHE_EVERY_MS = 5 * 60_000;
const SYNC_EVERY_MS = 60_000;
const BATCH = 20;

interface QueuedOrder {
  offlineId: string;
  [k: string]: unknown;
}

export default function DesktopBridge() {
  const { user, canAccess, toast } = useApp();
  const [desktop, setDesktop] = useState(false);
  const [offline, setOffline] = useState(false);
  const syncing = useRef(false);
  const canSell = !!user && canAccess('pos-tables');

  useEffect(() => setDesktop(isDesktopApp()), []);

  const saveCache = useCallback(async () => {
    try {
      const res = await fetch('/api/pos/offline-cache', { cache: 'no-store' });
      if (!res.ok) return;
      const cache = await res.json();
      await desktopInvoke('offline_cache_save', { cache });
    } catch (e) {
      console.warn('[desktop] lưu dữ liệu offline lỗi', e);
    }
  }, []);

  const syncQueue = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      const pending = await desktopInvoke<QueuedOrder[]>('offline_queue_list');
      if (!pending?.length) return;
      let created = 0;
      let failed = 0;
      for (let i = 0; i < pending.length; i += BATCH) {
        const res = await fetch('/api/pos/offline-orders', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ orders: pending.slice(i, i + BATCH) }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
        const results = Array.isArray(d.results) ? d.results : [];
        await desktopInvoke('offline_queue_ack', { results });
        for (const r of results) {
          if (r.status === 'created') created++;
          else if (r.status === 'error') failed++;
        }
      }
      if (created) toast(`Đã đồng bộ ${created} đơn bán offline lên máy chủ`, 'success');
      if (failed) toast(`${failed} đơn bán offline chưa đồng bộ được — xem ở Cài đặt máy POS`, 'error');
    } catch (e) {
      console.warn('[desktop] đồng bộ đơn offline lỗi', e);
    } finally {
      syncing.current = false;
    }
  }, [toast]);

  useEffect(() => {
    if (!desktop || !canSell) return;
    void syncQueue().then(saveCache);
    const a = setInterval(saveCache, CACHE_EVERY_MS);
    const b = setInterval(syncQueue, SYNC_EVERY_MS);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [desktop, canSell, saveCache, syncQueue]);

  useEffect(() => {
    if (!desktop) return;
    void desktopInvoke<{ online: boolean }>('net_status')
      .then((s) => setOffline(!s.online))
      .catch(() => undefined);
    return desktopListen<{ online: boolean }>('cc-net', (s) => {
      setOffline(!s.online);
      if (s.online && canSell) void syncQueue().then(saveCache);
    });
  }, [desktop, canSell, syncQueue, saveCache]);

  if (!desktop || !offline) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[9999] bg-red-600 text-white text-sm flex items-center justify-center gap-3 px-3 py-2 shadow print:hidden">
      <span className="font-semibold">Mất kết nối máy chủ.</span>
      <span className="hidden md:inline">Đơn đang mở trên màn này có thể chưa lưu.</span>
      {canSell && (
        <button
          type="button"
          onClick={() => void desktopInvoke('go_offline').catch((e) => alert((e as Error).message))}
          className="h-9 px-4 rounded-md bg-white text-red-700 font-semibold"
        >
          Chuyển sang bán offline
        </button>
      )}
    </div>
  );
}
