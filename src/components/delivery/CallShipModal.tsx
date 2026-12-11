'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Modal, Spinner, btnPrimary, btnSecondary, fieldCls, fmtMoney, labelCls, textareaCls } from '@/components/shared/ui';

interface Provider {
  id: 'ahamove' | 'lalamove';
  label: string;
  feePayer: 'recipient' | 'shop';
  cod: boolean;
  test: boolean;
}

interface Ctx {
  task: { Id: number; Code: string; OrderCode: string | null };
  defaults: { name: string; phone: string; address: string; cod: number; note: string; itemName: string };
  providers: Provider[];
  pickupReady: boolean;
  bookings: { Id: number; Active: boolean; ProviderLabel: string; StatusLabel: string }[];
}

interface QuoteRow {
  provider: 'ahamove' | 'lalamove';
  label: string;
  quote: {
    fee: number;
    distanceKm: number | null;
    durationMin: number | null;
    feePayer: 'recipient' | 'shop';
    codSupported: boolean;
    warnings: string[];
    serviceId: string;
  } | null;
  error: string | null;
}

interface QuoteResult {
  drop: { lat: number; lng: number; label: string | null; source: string; mapLink: string };
  cod: number;
  quotes: QuoteRow[];
}

/** Hộp "Gọi ship": sửa người nhận / địa chỉ / thu hộ → báo giá Ahamove + Lalamove cạnh nhau → đặt 1 hãng. */
export default function CallShipModal({ taskId, onClose, onDone }: { taskId: number; onClose: () => void; onDone: () => void }) {
  const api = useChatApi();
  const { toast } = useApp();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', address: '', coords: '', cod: '0', note: '' });
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Ctx>(`/api/production/tasks/${taskId}/delivery`)
      .then((c) => {
        setCtx(c);
        setForm({ name: c.defaults.name, phone: c.defaults.phone, address: c.defaults.address, coords: '', cod: String(c.defaults.cod || 0), note: c.defaults.note });
      })
      .catch((e) => setError((e as Error).message));
  }, [api, taskId]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setResult(null);
  };
  const payload = () => ({ ...form, cod: Number(String(form.cod).replace(/[^\d]/g, '')) || 0 });

  const quote = async () => {
    setBusy('quote');
    setError(null);
    try {
      setResult(await api<QuoteResult>(`/api/production/tasks/${taskId}/delivery`, { method: 'POST', body: { action: 'quote', ...payload() } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const book = async (q: QuoteRow) => {
    const fee = q.quote ? `${fmtMoney(q.quote.fee)}đ` : '';
    const who = q.quote?.feePayer === 'recipient' ? 'người nhận trả tài xế' : 'trừ ví của tiệm';
    if (!window.confirm(`Đặt tài xế ${q.label}? Phí khoảng ${fee} (${who}).`)) return;
    setBusy(q.provider);
    setError(null);
    try {
      await api(`/api/production/tasks/${taskId}/delivery`, { method: 'POST', body: { action: 'book', provider: q.provider, ...payload() } });
      toast(`Đã gọi ${q.label} — đang tìm tài xế`, 'success');
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const active = ctx?.bookings.find((b) => b.Active);

  return (
    <Modal
      title="Gọi ship"
      subtitle={ctx ? `${ctx.task.OrderCode || ctx.task.Code} · ${ctx.defaults.itemName}` : undefined}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnPrimary} disabled={!ctx || !!busy || !!active || !ctx.providers.length || !ctx.pickupReady} onClick={quote}>
            {busy === 'quote' ? <Spinner /> : <Icon name="truck" />} Báo giá
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-xs">
        {!ctx && !error && (
          <div className="py-6 flex justify-center">
            <Spinner />
          </div>
        )}
        {ctx && !ctx.providers.length && (
          <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-800 p-2.5">
            Chưa bật hãng vận chuyển nào. Quản trị → Vận chuyển (gọi ship) để nhập khoá Ahamove / Lalamove.
          </div>
        )}
        {ctx && ctx.providers.length > 0 && !ctx.pickupReady && (
          <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-800 p-2.5">
            Chưa cấu hình điểm lấy hàng (địa chỉ, toạ độ, SĐT tiệm) ở Quản trị → Vận chuyển (gọi ship).
          </div>
        )}
        {active && (
          <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-800 p-2.5">
            Đang có chuyến {active.ProviderLabel} ({active.StatusLabel}). Huỷ chuyến đó trước khi gọi lại.
          </div>
        )}
        {ctx && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Người nhận *</label>
                <input className={fieldCls} value={form.name} onChange={set('name')} />
              </div>
              <div>
                <label className={labelCls}>SĐT người nhận *</label>
                <input className={fieldCls} value={form.phone} onChange={set('phone')} inputMode="tel" />
              </div>
            </div>
            <div>
              <label className={labelCls}>Địa chỉ giao * (số nhà, đường, phường, quận, thành phố)</label>
              <input className={fieldCls} value={form.address} onChange={set('address')} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Toạ độ / link Google Maps (nếu địa chỉ khó tìm)</label>
                <input className={fieldCls} value={form.coords} onChange={set('coords')} placeholder="21.0285, 105.8542" />
              </div>
              <div>
                <label className={labelCls}>Tài xế thu hộ tiền bánh (đ)</label>
                <input className={fieldCls} value={form.cod} onChange={set('cod')} inputMode="numeric" />
              </div>
            </div>
            <div>
              <label className={labelCls}>Ghi chú cho tài xế</label>
              <textarea className={textareaCls} rows={2} value={form.note} onChange={set('note')} />
            </div>
            <p className="text-slate-500">
              Phí ship: {ctx.providers.find((p) => p.id === 'ahamove')?.feePayer === 'recipient' ? 'Ahamove — người nhận trả tiền mặt cho tài xế. ' : ''}
              {ctx.providers.some((p) => p.id === 'lalamove') ? 'Lalamove — trừ ví Lalamove của tiệm (không thu hộ).' : ''}
            </p>
          </>
        )}

        {error && <div className="rounded-md border border-rose-200 bg-rose-50 text-rose-700 p-2.5 whitespace-pre-wrap">{error}</div>}

        {result && (
          <div className="space-y-2 pt-1">
            <div className="text-slate-600">
              Điểm giao: <b>{result.drop.label || `${result.drop.lat.toFixed(5)}, ${result.drop.lng.toFixed(5)}`}</b>{' '}
              <a href={result.drop.mapLink} target="_blank" rel="noreferrer" className="text-[#c8773a] hover:underline">
                Xem bản đồ
              </a>
              {result.drop.source !== 'manual' && <span className="text-slate-400"> — kiểm tra đúng vị trí trước khi đặt</span>}
            </div>
            {result.quotes.map((q) => {
              const prov = ctx?.providers.find((p) => p.id === q.provider);
              return (
                <div key={q.provider} className="rounded-lg border border-slate-200 p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-800">{q.label}</span>
                      {prov?.test && <Badge tone="amber">Thử nghiệm</Badge>}
                    </div>
                    {q.quote ? (
                      <>
                        <div className="mt-0.5 text-slate-700">
                          <b className="text-base font-mono">{fmtMoney(q.quote.fee)}đ</b>
                          {q.quote.distanceKm != null && ` · ${q.quote.distanceKm} km`}
                          {q.quote.durationMin != null && ` · ~${q.quote.durationMin} phút`}
                          <span className="text-slate-500"> · {q.quote.feePayer === 'recipient' ? 'người nhận trả tài xế' : 'tiệm trả'}</span>
                        </div>
                        {q.quote.codSupported && result.cod > 0 && <div className="text-slate-500">Thu hộ {fmtMoney(result.cod)}đ</div>}
                        {q.quote.warnings.map((w) => (
                          <div key={w} className="text-amber-700">
                            {w}
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="mt-0.5 text-rose-600">{q.error}</div>
                    )}
                  </div>
                  {q.quote && (
                    <button className={btnPrimary} disabled={!!busy} onClick={() => book(q)}>
                      {busy === q.provider ? <Spinner /> : null} Đặt {q.label}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
