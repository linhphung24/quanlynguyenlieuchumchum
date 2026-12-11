'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, BadgeTone, Icon, btnDanger, btnPrimary, btnSecondary, fmtMoney } from '@/components/shared/ui';
import CallShipModal from './CallShipModal';

interface Booking {
  Id: number;
  Provider: 'ahamove' | 'lalamove';
  ProviderLabel: string;
  ExternalId: string | null;
  Status: string;
  StatusLabel: string;
  Active: boolean;
  Fee: number | null;
  FeePayer: string | null;
  Cod: number;
  ShareLink: string | null;
  DriverName: string | null;
  DriverPhone: string | null;
  DriverPlate: string | null;
  DropAddress: string | null;
  MapLink: string | null;
  Error: string | null;
  NotifyError: string | null;
  CreatedBy: string;
  CreatedAt: string;
}

export function shipTone(status: string): BadgeTone {
  if (status === 'completed') return 'green';
  if (status === 'cancelled' || status === 'failed') return 'red';
  if (status === 'picked_up' || status === 'accepted') return 'blue';
  return 'amber';
}

export const SHIP_STATUS_LABELS: Record<string, string> = {
  booking: 'Đang gửi yêu cầu',
  assigning: 'Đang tìm tài xế',
  accepted: 'Tài xế đang tới lấy hàng',
  picked_up: 'Đang giao',
  completed: 'Đã giao xong',
  cancelled: 'Đã huỷ',
  failed: 'Không giao được',
};

const fmtTime = (s: string) => {
  const d = new Date(s);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${d.getDate()}/${d.getMonth() + 1}`;
};

/** Mục "Giao hàng qua hãng" trong khung chi tiết việc: chuyến đang chạy + lịch sử, gọi / huỷ / cập nhật. */
export default function DeliverySection({ taskId, canBook, onChanged }: { taskId: number; canBook: boolean; onChanged: () => void }) {
  const api = useChatApi();
  const { toast } = useApp();
  const [list, setList] = useState<Booking[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ bookings: Booking[] }>(`/api/production/tasks/${taskId}/delivery`);
      setList(r.bookings);
    } catch {
      setList([]);
    }
  }, [api, taskId]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (b: Booking, action: 'sync' | 'cancel') => {
    let reason = '';
    if (action === 'cancel') {
      const r = window.prompt(`Huỷ chuyến ${b.ProviderLabel}? Lý do:`, 'Khách đổi giờ nhận');
      if (r === null) return;
      reason = r;
    }
    setBusy(true);
    try {
      await api(`/api/production/tasks/${taskId}/delivery`, { method: 'POST', body: { action, bookingId: b.Id, reason } });
      if (action === 'cancel') toast('Đã huỷ chuyến ship', 'success');
      await load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const active = list?.find((b) => b.Active);

  return (
    <div className="px-4 py-3 border-b border-slate-100">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold">Giao hàng qua hãng (Ahamove / Lalamove)</h3>
        {canBook && !active && (
          <button className={btnPrimary} onClick={() => setOpen(true)}>
            <Icon name="truck" /> Gọi ship
          </button>
        )}
      </div>
      {list === null ? (
        <p className="text-slate-400">Đang tải...</p>
      ) : !list.length ? (
        <p className="text-slate-500">Chưa gọi ship. Bánh sẵn sàng thì bấm "Gọi ship" để báo giá và đặt tài xế.</p>
      ) : (
        <div className="space-y-2">
          {list.map((b) => (
            <div key={b.Id} className={`rounded-md border p-2.5 ${b.Active ? 'border-[#f0dcc6] bg-[#fdf6ec]' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <b>{b.ProviderLabel}</b>
                  <span className="font-mono text-slate-500 truncate">{b.ExternalId}</span>
                </div>
                <Badge tone={shipTone(b.Status)}>{b.StatusLabel}</Badge>
              </div>
              {(b.DriverName || b.DriverPhone) && (
                <div className="mt-1 text-slate-700">
                  Tài xế: {b.DriverName}
                  {b.DriverPhone && (
                    <>
                      {' · '}
                      <a className="text-[#c8773a] hover:underline" href={`tel:${b.DriverPhone}`}>
                        {b.DriverPhone}
                      </a>
                    </>
                  )}
                  {b.DriverPlate && ` · ${b.DriverPlate}`}
                </div>
              )}
              <div className="mt-1 text-slate-500">
                {b.Fee != null && `Phí ${fmtMoney(b.Fee)}đ (${b.FeePayer === 'recipient' ? 'người nhận trả' : 'tiệm trả'})`}
                {b.Cod > 0 && ` · thu hộ ${fmtMoney(b.Cod)}đ`} · {b.CreatedBy} gọi lúc {fmtTime(b.CreatedAt)}
              </div>
              {b.DropAddress && (
                <div className="text-slate-500 truncate">
                  Giao tới: {b.DropAddress}{' '}
                  {b.MapLink && (
                    <a className="text-[#c8773a] hover:underline" href={b.MapLink} target="_blank" rel="noreferrer">
                      bản đồ
                    </a>
                  )}
                </div>
              )}
              {b.Error && <div className="text-rose-600">{b.Error}</div>}
              {b.NotifyError && <div className="text-amber-700">Chưa nhắn Zalo khách: {b.NotifyError}</div>}
              <div className="mt-2 flex flex-wrap gap-2">
                {b.ShareLink && (
                  <a className={btnSecondary} href={b.ShareLink} target="_blank" rel="noreferrer">
                    <Icon name="link" /> Theo dõi
                  </a>
                )}
                {b.Active && b.Status !== 'booking' && (
                  <button className={btnSecondary} disabled={busy} onClick={() => act(b, 'sync')}>
                    <Icon name="refresh" /> Cập nhật
                  </button>
                )}
                {canBook && b.Active && (b.Status === 'assigning' || b.Status === 'accepted') && (
                  <button className={btnDanger} disabled={busy} onClick={() => act(b, 'cancel')}>
                    Huỷ chuyến
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {open && (
        <CallShipModal
          taskId={taskId}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}
