'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/shared/ui';
import { tBtnPrimary, tIconBtn, tInput } from './posUi';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
}

export default function PosCameraScannerModal({ isOpen, onClose, onScan }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [hasCamera, setHasCamera] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [supportedFormats, setSupportedFormats] = useState<string[]>([]);
  const isDetectingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      // Stop camera stream when closed
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      return;
    }

    let isMounted = true;

    async function initCamera() {
      try {
        setErrorMsg('');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });

        if (!isMounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        // Check if BarcodeDetector is supported in browser
        if ('BarcodeDetector' in window) {
          try {
            const formats = await (window as any).BarcodeDetector.getSupportedFormats();
            setSupportedFormats(formats);
            startDetectionLoop();
          } catch {
            setSupportedFormats([]);
          }
        }
      } catch (err: any) {
        console.error('Camera access error:', err);
        setHasCamera(false);
        setErrorMsg(err.message || 'Không thể truy cập camera. Vui lòng cấp quyền hoặc nhập mã thủ công.');
      }
    }

    function startDetectionLoop() {
      if (!('BarcodeDetector' in window)) return;

      const barcodeDetector = new (window as any).BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'],
      });

      const interval = setInterval(async () => {
        if (!videoRef.current || isDetectingRef.current || videoRef.current.readyState < 2) return;

        try {
          isDetectingRef.current = true;
          const barcodes = await barcodeDetector.detect(videoRef.current);
          if (barcodes && barcodes.length > 0) {
            const rawValue = barcodes[0].rawValue;
            if (rawValue) {
              onScan(rawValue);
              onClose();
              clearInterval(interval);
            }
          }
        } catch {
          // ignore detection frame errors
        } finally {
          isDetectingRef.current = false;
        }
      }, 250);

      return () => clearInterval(interval);
    }

    initCamera();

    return () => {
      isMounted = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, onScan, onClose]);

  if (!isOpen) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onScan(manualCode.trim());
    setManualCode('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 text-slate-800 rounded-xl w-full max-w-md overflow-hidden shadow-xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-[#fdf6ec] text-[#c8773a] flex items-center justify-center shrink-0">
              <Icon name="camera" size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900">Quét mã vạch bằng camera</h3>
              <p className="text-[11px] text-slate-500">Hướng camera về phía mã vạch của sản phẩm</p>
            </div>
          </div>
          <button type="button" onClick={onClose} title="Đóng" className={`${tIconBtn} text-slate-500 hover:bg-slate-100`}>
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* Viewfinder Body */}
        <div className="relative bg-black flex flex-col items-center justify-center h-72 overflow-hidden">
          {errorMsg ? (
            <div className="p-6 text-center text-rose-200 text-xs space-y-2 flex flex-col items-center">
              <Icon name="alert" size={28} />
              <p className="font-semibold">{errorMsg}</p>
              <p className="text-slate-400 text-[11px]">Bạn vẫn có thể dùng máy quét mã vạch USB hoặc gõ mã bên dưới.</p>
            </div>
          ) : (
            <>
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />

              {/* Khung ngắm */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-64 h-36 border-2 border-[#c8773a]/80 rounded-xl relative">
                  <div className="absolute -top-1 -left-1 w-4 h-4 border-t-4 border-l-4 border-[#e8a06a] rounded-tl-md" />
                  <div className="absolute -top-1 -right-1 w-4 h-4 border-t-4 border-r-4 border-[#e8a06a] rounded-tr-md" />
                  <div className="absolute -bottom-1 -left-1 w-4 h-4 border-b-4 border-l-4 border-[#e8a06a] rounded-bl-md" />
                  <div className="absolute -bottom-1 -right-1 w-4 h-4 border-b-4 border-r-4 border-[#e8a06a] rounded-br-md" />
                  <div className="w-full h-0.5 bg-[#e8a06a] animate-pulse absolute top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="absolute bottom-2 text-center text-[11px] text-white/85 bg-black/60 px-3 py-1 rounded-full">
                Căn chỉnh mã vạch vào giữa khung ngắm
              </div>
            </>
          )}
        </div>

        {/* Nhập tay */}
        <form onSubmit={handleManualSubmit} className="p-4 border-t border-slate-200 space-y-2">
          <label className="block text-xs text-slate-500">Hoặc gõ / quét mã trực tiếp</label>
          <div className="flex gap-2">
            <input
              type="text"
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Nhập mã vạch hoặc mã bánh..."
              className={`${tInput} flex-1 min-w-0 font-mono`}
            />
            <button type="submit" className={tBtnPrimary}>
              Thêm
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
