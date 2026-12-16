'use client';

/**
 * Nút "Cập nhật" / thu nhỏ (–) / tắt app (✕) — CHỈ hiện khi trang chạy trong app máy POS Windows (kiosk toàn màn,
 * không có thanh tiêu đề). Máy có đặt mã PIN thì tắt app phải nhập PIN.
 */
import React, { useEffect, useState } from 'react';
import { desktopInvoke, desktopListen, isDesktopApp } from '@/lib/desktop';
import { Icon, Modal, btnPrimary, btnSecondary, inputCls } from '@/components/shared/ui';

type Props = { onError?: (msg: string) => void; className?: string };

const btn =
  'h-8 w-8 rounded-lg bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200/80 flex items-center justify-center shadow-2xs transition-colors';

export default function DesktopWindowControls({ onError, className = '' }: Props) {
  const [inApp, setInApp] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [askPin, setAskPin] = useState(false);
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');

  useEffect(() => {
    if (!isDesktopApp()) return;
    setInApp(true);
    desktopInvoke<{ pending: string | null }>('update_status')
      .then((s) => setPending(s?.pending ?? null))
      .catch(() => undefined); // app bản cũ chưa có lệnh này
    const offReady = desktopListen<{ version: string }>('cc-update-ready', (p) => setPending(p?.version ?? null));
    const offProgress = desktopListen<{ percent: number }>('cc-update-progress', (p) => {
      if (p && p.percent >= 0) setUpdating(`Đang tải ${p.percent}%`);
    });
    return () => {
      offReady();
      offProgress();
    };
  }, []);

  if (!inApp) return null;

  const report = (e: unknown) => onError?.((e as Error).message);

  const minimize = () => desktopInvoke('window_minimize').catch(report);

  const quit = async () => {
    if (!window.confirm('Tắt phần mềm bán hàng?')) return;
    try {
      await desktopInvoke('app_quit', { pin: null });
    } catch (e) {
      if ((e as Error).message === 'PIN_REQUIRED') {
        setPin('');
        setPinErr('');
        setAskPin(true);
      } else report(e);
    }
  };

  const quitWithPin = async () => {
    try {
      await desktopInvoke('app_quit', { pin });
    } catch (e) {
      setPinErr((e as Error).message);
    }
  };

  const update = async () => {
    if (!window.confirm(`Cài bản mới ${pending}? Phần mềm sẽ tắt và tự mở lại sau khoảng 1 phút.`)) return;
    setUpdating('Đang cài…');
    try {
      await desktopInvoke('update_install');
    } catch (e) {
      setUpdating(null);
      report(e);
    }
  };

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      {pending && (
        <button
          type="button"
          onClick={update}
          disabled={!!updating}
          title={`Có bản mới ${pending}`}
          className="h-8 px-2.5 rounded-lg bg-[#c8773a] hover:bg-[#b0662f] text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-70"
        >
          <Icon name="download" size={13} />
          <span className="hidden sm:inline">{updating || 'Cập nhật'}</span>
        </button>
      )}
      <button type="button" onClick={minimize} title="Thu nhỏ" className={btn}>
        <Icon name="minus" size={14} />
      </button>
      <button type="button" onClick={quit} title="Tắt phần mềm bán hàng" className={`${btn} hover:!bg-red-50 hover:!text-red-700`}>
        <Icon name="x" size={14} />
      </button>

      {askPin && (
        <Modal
          title="Tắt phần mềm bán hàng"
          onClose={() => setAskPin(false)}
          width="max-w-xs"
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={() => setAskPin(false)}>
                Huỷ
              </button>
              <button type="button" className={btnPrimary} onClick={quitWithPin} disabled={!pin}>
                Tắt
              </button>
            </div>
          }
        >
          <div className="p-5 space-y-2">
            <label className="text-xs text-slate-600">Mã PIN của máy POS</label>
            <input
              autoFocus
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && pin) void quitWithPin();
              }}
              className={inputCls + ' w-full'}
            />
            {pinErr && <p className="text-xs text-red-600">{pinErr}</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}
