'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PosOrder, PosPaymentSettings } from '@/types';
import { fmtPrice } from '@/lib/utils';
import { playPaymentSuccessSound } from '@/components/pos/sound';
import {
  subscribeCustomerDisplay,
  getActiveOrderFromStorage,
  CustomerDisplayPayload,
  CustomerDisplayMode,
} from '@/lib/customerDisplaySync';
import { isDesktopApp } from '@/lib/desktop';

/**
 * Màn hình phụ khách nhìn tại quầy (mở bằng cửa sổ riêng từ máy POS, nhận dữ liệu qua BroadcastChannel/localStorage).
 *  - Không mở bàn nào      → hình nền (cấu hình ở POS → Cấu hình Ngân hàng QR → Màn hình phụ)
 *  - Đang mở bàn / đơn     → hóa đơn + tổng tiền (không hiện QR)
 *  - Thu tiền mặt          → cần trả / khách đưa / tiền thừa
 *  - Khách chọn chuyển khoản → mã VietQR
 *  - Thanh toán xong       → cảm ơn, giữ PAID_HOLD_MS rồi về hình nền
 */

const PAID_HOLD_MS = 8000;

interface DisplaySettings {
  backgroundUrl: string;
  welcomeText: string;
}

function modeOf(p: CustomerDisplayPayload): CustomerDisplayMode {
  if (p.mode) return p.mode;
  if (p.isPaidSuccess) return 'paid';
  if (!p.order) return 'idle';
  if (p.showQr && p.paymentMethod === 'qr_transfer') return 'qr';
  if (p.paymentMethod === 'cash') return 'cash';
  return 'order';
}

const vnd = (n: number) => `${fmtPrice(Math.round(n || 0))} đ`;

export default function CustomerDisplayPage() {
  const [view, setView] = useState<CustomerDisplayPayload | null>(null);
  const [settings, setSettings] = useState<PosPaymentSettings | null>(null);
  const [display, setDisplay] = useState<DisplaySettings | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFsPrompt, setShowFsPrompt] = useState(false);
  const holdUntil = useRef(0);
  const pending = useRef<CustomerDisplayPayload | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
        setShowFsPrompt(false);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch (err) {
      console.warn('Fullscreen request blocked or not supported:', err);
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) setShowFsPrompt(false);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleFullscreen]);

  useEffect(() => {
    fetch('/api/pos/payment-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSettings(d))
      .catch(() => {});
    fetch('/api/pos/display-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDisplay(d || { backgroundUrl: '', welcomeText: '' }))
      .catch(() => setDisplay({ backgroundUrl: '', welcomeText: '' }));
  }, []);

  /**
   * Nhận trạng thái mới. Sau khi thanh toán xong, máy POS xoá giỏ ngay → giữ màn "cảm ơn" vài giây,
   * trong lúc đó bỏ qua tín hiệu hình nền / đơn trống (áp dụng sau), nhưng đơn mới có món thì hiện ngay.
   */
  const apply = useCallback((p: CustomerDisplayPayload) => {
    const mode = modeOf(p);
    const now = Date.now();
    if (mode === 'paid') {
      playPaymentSuccessSound();
      holdUntil.current = now + PAID_HOLD_MS;
      pending.current = { order: null, showQr: false, mode: 'idle', timestamp: now };
      if (holdTimer.current) clearTimeout(holdTimer.current);
      holdTimer.current = setTimeout(() => {
        holdUntil.current = 0;
        if (pending.current) setView(pending.current);
      }, PAID_HOLD_MS);
      setView(p);
      return;
    }
    const empty = mode === 'idle' || !p.order?.Details?.length;
    if (now < holdUntil.current && empty) {
      pending.current = p;
      return;
    }
    holdUntil.current = 0;
    if (holdTimer.current) clearTimeout(holdTimer.current);
    setView(p);
  }, []);

  useEffect(() => {
    const cached = getActiveOrderFromStorage();
    // Mở lại màn hình phụ: chỉ khôi phục khi đang có đơn (không phát lại tiếng / màn cảm ơn cũ)
    if (cached && modeOf(cached) !== 'paid') setView(cached);

    const unsubscribe = subscribeCustomerDisplay(apply, undefined, () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => setShowFsPrompt(true));
      }
    });
    return () => {
      unsubscribe();
      if (holdTimer.current) clearTimeout(holdTimer.current);
    };
  }, [apply]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autoFullscreen') !== '1') return;
    // App máy POS đã đặt cửa sổ toàn màn hình ở màn 2 → không xin toàn màn hình của trình duyệt (tránh hiện nút nhắc)
    if (params.get('desktop') === '1' || isDesktopApp()) return;
    const t = setTimeout(() => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => setShowFsPrompt(true));
      }
    }, 300);
    return () => clearTimeout(t);
  }, []);

  const mode: CustomerDisplayMode = view ? modeOf(view) : 'idle';
  const order: PosOrder | null = view?.order || null;
  const items = order?.Details || [];
  const total = Number(order?.FinalAmount) || 0;

  const qr = view?.qrInfo;
  const bankBin = settings?.BankBin || '970422';
  const accountNumber = qr?.accountNumber || settings?.AccountNumber || '';
  const accountHolder = qr?.accountHolder || settings?.AccountHolder || '';
  const bankName = qr?.bankName || settings?.BankName || '';
  const transferContent = qr?.transferContent || (order ? `${settings?.QrPrefix || 'CCB'} ${order.OrderCode}` : '');
  const vietQrUrl =
    qr?.vietQrUrl ||
    (order && total > 0 && accountNumber
      ? `https://img.vietqr.io/image/${bankBin}-${accountNumber}-compact2.png?amount=${total}&addInfo=${encodeURIComponent(
          transferContent
        )}&accountName=${encodeURIComponent(accountHolder)}`
      : '');

  const fsButton = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        handleToggleFullscreen();
      }}
      className={`absolute top-4 right-4 z-40 px-3 py-1.5 rounded-lg text-xs font-semibold transition-opacity ${
        isFullscreen ? 'opacity-0 hover:opacity-80 bg-black/40 text-white' : 'bg-[#c8773a] text-white shadow-lg'
      }`}
      title="Toàn màn hình (F11)"
    >
      {isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình (F11)'}
    </button>
  );

  const fsPrompt = !isFullscreen && showFsPrompt && (
    <div
      onClick={(e) => {
        e.stopPropagation();
        handleToggleFullscreen();
      }}
      className="absolute top-16 right-4 z-50 cursor-pointer bg-[#c8773a] text-white px-4 py-2 rounded-xl shadow-2xl text-sm font-semibold"
    >
      Chạm vào đây hoặc bấm F11 để xem toàn màn hình
    </div>
  );

  /* ───────────── Hình nền: không mở bàn ───────────── */
  if (mode === 'idle') {
    return (
      <div
        onClick={() => !isFullscreen && showFsPrompt && handleToggleFullscreen()}
        className="h-screen w-screen overflow-hidden relative select-none bg-[#1a0f07]"
      >
        {display?.backgroundUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={display.backgroundUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_#3a2416_0%,_#1a0f07_70%)] flex flex-col items-center justify-center text-center px-8">
            <p className="text-[#c8773a] tracking-[0.4em] text-sm font-semibold uppercase">Chum Chum Bakery</p>
            <h1 className="text-[#fdf6ec] text-5xl md:text-7xl font-semibold mt-4" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
              Xin chào!
            </h1>
          </div>
        )}
        {display?.welcomeText && (
          <div className="absolute inset-x-0 bottom-0 p-8 bg-gradient-to-t from-black/60 to-transparent">
            <p className="text-center text-white text-2xl md:text-3xl font-semibold drop-shadow">{display.welcomeText}</p>
          </div>
        )}
        {fsButton}
        {fsPrompt}
      </div>
    );
  }

  /* ───────────── Có đơn: hóa đơn + bảng thanh toán ───────────── */
  const right = (() => {
    if (mode === 'paid') {
      const cash = view?.cash;
      return (
        <div className="flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-full bg-emerald-500 text-white flex items-center justify-center text-5xl mb-5 shadow-xl">✓</div>
          <h3 className="text-3xl font-bold text-[#fdf6ec]">Thanh toán thành công</h3>
          <p className="text-lg text-[#e8d5c0] mt-2">Cảm ơn Quý khách, hẹn gặp lại!</p>
          {cash && cash.received > 0 && (
            <div className="mt-6 w-full max-w-sm space-y-2 text-lg">
              <Row label="Khách đưa" value={vnd(cash.received)} />
              <Row label="Tiền thừa" value={vnd(cash.change)} strong />
            </div>
          )}
        </div>
      );
    }
    if (mode === 'qr' && vietQrUrl) {
      return (
        <div className="flex flex-col items-center text-center w-full max-w-md">
          <p className="text-sm uppercase tracking-[0.2em] text-[#e8b98f] font-semibold">Quét mã để chuyển khoản</p>
          <p className="text-5xl font-bold text-[#fdf6ec] mt-2 font-mono">{vnd(total)}</p>
          <div className="bg-white p-3 rounded-2xl shadow-2xl mt-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={vietQrUrl} alt="VietQR" className="w-64 h-64 md:w-72 md:h-72 object-contain" />
          </div>
          <div className="mt-4 space-y-1 text-base text-[#e8d5c0]">
            <p>
              {bankName} · <b className="text-[#fdf6ec] font-mono">{accountNumber}</b>
            </p>
            <p className="uppercase">{accountHolder}</p>
            <p className="font-mono text-[#e8b98f]">Nội dung: {transferContent}</p>
          </div>
        </div>
      );
    }
    if (mode === 'cash') {
      const cash = view?.cash || { received: 0, change: 0 };
      return (
        <div className="w-full max-w-md space-y-4">
          <p className="text-sm uppercase tracking-[0.2em] text-[#e8b98f] font-semibold text-center">Thanh toán tiền mặt</p>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-6 space-y-4">
            <Row label="Cần thanh toán" value={vnd(total)} big />
            <Row label="Khách đưa" value={cash.received > 0 ? vnd(cash.received) : '—'} big />
            <div className="border-t border-white/15 pt-4">
              <Row label="Tiền thừa trả lại" value={vnd(cash.change)} big strong />
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="text-center">
        <p className="text-sm uppercase tracking-[0.2em] text-[#e8b98f] font-semibold">Tổng cần thanh toán</p>
        <p className="text-6xl font-bold text-[#fdf6ec] mt-3 font-mono">{vnd(total)}</p>
        {!items.length && <p className="text-lg text-[#e8d5c0] mt-4">Đơn của Quý khách sẽ hiện ở đây khi thu ngân chọn món</p>}
      </div>
    );
  })();

  return (
    <div
      onClick={() => !isFullscreen && showFsPrompt && handleToggleFullscreen()}
      className="h-screen w-screen overflow-hidden bg-[#1a0f07] text-[#fdf6ec] flex flex-col p-5 md:p-8 select-none relative"
    >
      <header className="flex items-center justify-between pb-4 border-b border-white/10 shrink-0 pr-44">
        <div>
          <p className="text-[#c8773a] tracking-[0.3em] text-xs font-semibold uppercase">Chum Chum Bakery</p>
          <h1 className="text-2xl font-semibold mt-1" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
            Hóa đơn của Quý khách
          </h1>
        </div>
        {order?.TableName && <span className="px-4 py-1.5 rounded-xl bg-[#c8773a]/20 border border-[#c8773a]/40 text-[#f0c9a4] font-semibold">{order.TableName}</span>}
      </header>

      <main className="flex-1 min-h-0 mt-5 grid grid-cols-1 md:grid-cols-[1.1fr_1fr] gap-6">
        <section className="rounded-3xl bg-white/[0.04] border border-white/10 p-5 md:p-6 flex flex-col min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
            {!items.length ? (
              <div className="h-full flex items-center justify-center text-[#e8d5c0]/60 text-lg">Chưa có món nào</div>
            ) : (
              items.map((it, idx) => (
                <div key={idx} className="flex items-start justify-between gap-4 py-2.5 border-b border-white/5 last:border-0">
                  <div className="min-w-0">
                    <p className="text-lg font-medium leading-snug">{it.ProductName}</p>
                    <p className="text-sm text-[#e8d5c0]/80 font-mono">
                      {it.Quantity} × {fmtPrice(it.Price)}
                      {Number(it.Discount) > 0 && <span className="ml-2 text-[#f0c9a4]">giảm {fmtPrice(it.Discount)}</span>}
                    </p>
                  </div>
                  <span className="text-lg font-semibold font-mono whitespace-nowrap">{fmtPrice(it.Subtotal)}</span>
                </div>
              ))
            )}
          </div>
          {items.length > 0 && order && (
            <div className="pt-4 border-t border-white/10 space-y-1.5 shrink-0">
              {(order.DiscountAmount > 0 || order.VatAmount > 0) && <Row label="Tiền hàng" value={vnd(order.Subtotal)} />}
              {order.DiscountAmount > 0 && <Row label="Giảm giá" value={`-${vnd(order.DiscountAmount)}`} />}
              {order.VatAmount > 0 && <Row label="Phụ thu" value={vnd(order.VatAmount)} />}
              <Row label="Tổng cộng" value={vnd(total)} big strong />
            </div>
          )}
        </section>

        <section className="rounded-3xl bg-white/[0.04] border border-white/10 p-6 flex items-center justify-center min-h-0">{right}</section>
      </main>

      {fsButton}
      {fsPrompt}
    </div>
  );
}

function Row({ label, value, big, strong }: { label: string; value: string; big?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className={`${big ? 'text-xl' : 'text-base'} text-[#e8d5c0]`}>{label}</span>
      <span className={`font-mono ${big ? 'text-3xl' : 'text-lg'} ${strong ? 'font-bold text-[#f0a868]' : 'font-semibold text-[#fdf6ec]'}`}>{value}</span>
    </div>
  );
}
