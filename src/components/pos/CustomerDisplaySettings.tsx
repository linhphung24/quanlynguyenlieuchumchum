'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { btnSecondary, fieldCls, labelCls } from '@/components/shared/ui';

/** Hình nền + lời chào của màn hình phụ khi không mở bàn (lưu ở /api/pos/display-settings) */
export default function CustomerDisplaySettings() {
  const { toast } = useApp();
  const [bg, setBg] = useState('');
  const [welcome, setWelcome] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/pos/display-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setBg(d.backgroundUrl || '');
        setWelcome(d.welcomeText || '');
      })
      .catch(() => {});
  }, []);

  const call = async (init: RequestInit) => {
    setBusy(true);
    try {
      const res = await fetch('/api/pos/display-settings', init);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Lỗi lưu cấu hình màn hình phụ');
      setBg(d.backgroundUrl || '');
      setWelcome(d.welcomeText || '');
      toast('Đã lưu — mở lại màn hình phụ để thấy thay đổi', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File) => {
    const fd = new FormData();
    fd.append('photo', file);
    call({ method: 'POST', body: fd });
  };

  const put = (body: object) => call({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  return (
    <div className="pt-3 border-t border-slate-100 space-y-2">
      <p className={labelCls}>Hình nền khi không mở bàn</p>
      <div className="aspect-video w-full rounded-md overflow-hidden border border-slate-200 bg-[#1a0f07] flex items-center justify-center">
        {bg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={bg} alt="Hình nền màn hình phụ" className="w-full h-full object-cover" />
        ) : (
          <span className="text-[11px] text-[#e8d5c0]">Nền mặc định của tiệm</span>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = '';
        }}
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className={`${btnSecondary} flex-1`}
        >
          {busy ? 'Đang lưu...' : bg ? 'Đổi ảnh nền' : 'Tải ảnh nền'}
        </button>
        {bg && (
          <button
            type="button"
            disabled={busy}
            onClick={() => put({ backgroundUrl: '' })}
            className={btnSecondary}
          >
            Gỡ ảnh
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-400">Ảnh ngang 16:9 (vd 1920×1080), JPG/PNG/WEBP.</p>
      <label className="block">
        <span className={labelCls}>Lời chào trên nền (để trống = không hiện)</span>
        <input
          value={welcome}
          onChange={(e) => setWelcome(e.target.value)}
          onBlur={() => put({ welcomeText: welcome })}
          maxLength={200}
          className={fieldCls}
        />
      </label>
    </div>
  );
}
