'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { PushMode, usePushNotifications } from './pushClient';

const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** Nút 🔔 + bảng bật/tắt thông báo đẩy cho thiết bị đang dùng. */
export default function PushSettingsPopover() {
  const { toast } = useApp();
  const push = usePushNotifications();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);

  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    try {
      await fn();
      toast(okMsg, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const changeMode = (m: PushMode) => {
    if (push.enabled) run(() => push.enable(m), 'Đã cập nhật chế độ nhận thông báo');
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        onClick={() => {
          setOpen((v) => !v);
          push.refresh();
        }}
        title="Thông báo trên thiết bị này"
        className={`px-2 py-1 rounded-lg border text-[12px] ${
          push.enabled ? 'border-teal-300 bg-teal-50 text-teal-700' : 'border-slate-200 bg-white text-slate-500'
        }`}
      >
        {push.enabled ? '🔔' : '🔕'}
      </button>
      {open && <div className="sm:hidden fixed inset-0 z-40 bg-slate-900/40" onClick={() => setOpen(false)} aria-hidden />}
      {open && (
        // Điện thoại: ngăn trượt từ đáy (nút 🔔 nằm giữa màn nên hộp neo theo nút sẽ tràn mép). sm+: hộp nổi dưới nút
        <div
          className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs
            sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-1 sm:z-30 sm:w-72 sm:max-h-none sm:rounded-xl sm:p-3 sm:text-[11px]
            bg-white border border-slate-200 shadow-xl text-slate-600 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="text-sm sm:text-xs font-semibold text-slate-800">Thông báo tin nhắn mới</div>
            <button onClick={() => setOpen(false)} className="sm:hidden text-slate-400 text-xl leading-none px-2" aria-label="Đóng">
              ×
            </button>
          </div>

          {push.support === 'ios-install' && (
            <div className="leading-relaxed bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-2">
              iPhone/iPad chỉ nhận thông báo khi đã cài app lên màn hình chính:
              <ol className="list-decimal ml-4 mt-1 space-y-0.5">
                <li>Mở trang này bằng Safari</li>
                <li>Bấm nút Chia sẻ (ô vuông có mũi tên lên)</li>
                <li>Chọn “Thêm vào MH chính”</li>
                <li>Mở app Chum Chum từ biểu tượng mới, vào Hộp thư và bật lại ở đây</li>
              </ol>
              <div className="mt-1 text-amber-700">Cần iOS 16.4 trở lên.</div>
            </div>
          )}
          {push.support === 'insecure' && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-2">
              Thông báo đẩy chỉ chạy khi mở app qua địa chỉ HTTPS (tên miền), không chạy qua địa chỉ IP / http.
            </div>
          )}
          {push.support === 'unsupported' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">Trình duyệt này không hỗ trợ thông báo đẩy. Hãy dùng Chrome, Edge, Firefox hoặc Safari mới.</div>
          )}

          {push.support === 'ok' && (
            <>
              {push.permission === 'denied' ? (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-2 leading-relaxed">
                  {isIOS() ? (
                    <>
                      iPhone đang chặn thông báo của app này. Vào <b>Cài đặt → Thông báo</b> → chọn app <b>Chum Chum</b> → bật <b>Cho phép thông báo</b>.
                      Sau đó tắt hẳn app (vuốt lên khỏi đa nhiệm), mở lại từ biểu tượng và bật lại ở đây.
                      <div className="mt-1">Nếu không thấy app trong danh sách: xoá biểu tượng khỏi màn hình chính, thêm lại từ Safari, mở app và bật thông báo — khi iPhone hỏi thì chọn <b>Cho phép</b>.</div>
                    </>
                  ) : (
                    'Trình duyệt đang chặn thông báo của trang này. Mở cài đặt trang (biểu tượng ổ khoá cạnh địa chỉ) → Thông báo → Cho phép, rồi bật lại.'
                  )}
                </div>
              ) : (
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Nhận thông báo trên thiết bị này</span>
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-teal-600"
                    checked={push.enabled}
                    disabled={push.busy}
                    onChange={(e) =>
                      e.target.checked
                        ? run(() => push.enable(), 'Đã bật thông báo trên thiết bị này')
                        : run(() => push.disable(), 'Đã tắt thông báo trên thiết bị này')
                    }
                  />
                </label>
              )}
              <div className={`space-y-1 ${push.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
                {(
                  [
                    ['all', 'Mọi hội thoại'],
                    ['mine', 'Chỉ hội thoại tôi phụ trách hoặc chưa ai nhận'],
                  ] as [PushMode, string][]
                ).map(([m, label]) => (
                  <label key={m} className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="push-mode" className="accent-teal-600" checked={push.mode === m} onChange={() => changeMode(m)} />
                    {label}
                  </label>
                ))}
              </div>
              {push.enabled && (
                <button
                  onClick={() => run(push.test, 'Đã gửi thông báo thử')}
                  className="w-full py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                >
                  Gửi thông báo thử
                </button>
              )}
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Mỗi điện thoại / máy tính bật riêng. Thông báo hiện cả khi đã đóng app; bấm vào sẽ mở đúng hội thoại.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
