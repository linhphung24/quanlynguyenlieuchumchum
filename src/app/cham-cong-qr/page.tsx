'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Màn hình mã QR chấm công đặt tại quầy (máy tính / máy POS / tablet): /cham-cong-qr?loc=<Id địa điểm>.
 * Cần đăng nhập web bằng tài khoản có quyền Xem "Nhân sự & Chấm công". Mã đổi mỗi 20 giây.
 */
export default function ChamCongQrPage() {
  const [loc, setLoc] = useState<number | null>(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(new Date());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setLoc(Number(new URLSearchParams(window.location.search).get('loc')) || null);
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    if (!loc) return;
    if (timer.current) clearTimeout(timer.current);
    let next = 5000;
    try {
      const res = await fetch(`/api/hr/locations/${loc}/qr`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error('Chưa đăng nhập. Mở trang chính, đăng nhập rồi quay lại trang này');
      if (!res.ok) throw new Error(d.error || `Lỗi ${res.status}`);
      setSvg(d.svg);
      setError('');
      next = Math.max(1000, Number(d.expiresInMs) || 20000) + 300;
    } catch (e) {
      setError((e as Error).message);
    }
    timer.current = setTimeout(load, next);
  }, [loc]);

  useEffect(() => {
    load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  return (
    <div className="min-h-[100dvh] bg-[#fdf6ec] flex flex-col items-center justify-center gap-6 p-6 text-[#1a0f07]">
      <h1 className="text-2xl md:text-4xl font-bold tracking-tight" style={{ fontFamily: 'var(--font-playfair, serif)' }}>
        Chấm công Chum Chum
      </h1>
      <p className="text-lg md:text-2xl tabular-nums">
        {now.toLocaleTimeString('vi-VN', { hour12: false })} · {now.toLocaleDateString('vi-VN')}
      </p>
      {!loc ? (
        <p className="text-rose-700">Thiếu mã địa điểm (?loc=...). Mở từ trang Ca làm & Địa điểm.</p>
      ) : error ? (
        <p className="text-rose-700 text-center max-w-md">{error}</p>
      ) : svg ? (
        <div
          className="bg-white p-6 rounded-2xl shadow-lg w-[min(80vw,70vh)] aspect-square [&>svg]:w-full [&>svg]:h-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <p className="text-slate-500">Đang tải mã...</p>
      )}
      <p className="text-sm md:text-base text-slate-600 text-center max-w-md">
        Mở app ChumChumBakery → Chấm công → <b>Quét mã QR</b>. Mã tự đổi mỗi 20 giây.
      </p>
    </div>
  );
}
