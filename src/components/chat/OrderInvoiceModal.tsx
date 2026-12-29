'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import type { OrderInvoice } from '@/lib/chat/orderInvoice';
import { btnPrimary, btnSecondary, Modal, Spinner } from '@/components/shared/ui';
import { useChatApi } from './chatClient';
import { drawInvoice } from './invoiceImage';

/** Xem trước hóa đơn + QR rồi gửi vào hội thoại */
export default function OrderInvoiceModal({
  threadId,
  orderId,
  recipient,
  isGroup,
  onClose,
  onSent,
}: {
  threadId: number;
  orderId: number;
  recipient: string;
  isGroup: boolean;
  onClose: () => void;
  onSent: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [inv, setInv] = useState<OrderInvoice | null>(null);
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    setError('');
    setImage(null);
    try {
      const { invoice } = await api<{ invoice: OrderInvoice }>(`/api/chat/threads/${threadId}/orders/${orderId}/invoice`);
      const blob = await drawInvoice(invoice);
      if (my !== seq.current) return;
      setInv(invoice);
      setText(invoice.message);
      setImage({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      if (my === seq.current) setError((e as Error).message);
    }
  }, [api, threadId, orderId]);

  useEffect(() => {
    load();
    return () => {
      seq.current++;
    };
  }, [load]);

  useEffect(() => () => void (image && URL.revokeObjectURL(image.url)), [image]);

  const send = async () => {
    if (!inv || !image) return;
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('image', image.blob, `hoa-don-${inv.code}.png`);
      fd.append('text', text.trim());
      fd.append('due', String(inv.due));
      fd.append('total', String(inv.total));
      const r = await api<{ warning?: string }>(`/api/chat/threads/${threadId}/orders/${orderId}/invoice`, { method: 'POST', body: fd });
      if (r.warning) toast(r.warning, 'error');
      else toast(`Đã gửi hóa đơn ${inv.code}`, 'success');
      onSent();
    } catch (e) {
      toast((e as Error).message, 'error');
      // Đơn có thể vừa đổi số tiền → dựng lại hóa đơn, giữ hộp thoại để xem lại
      await load();
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      title="Gửi hóa đơn cho khách"
      subtitle={`Gửi tới ${recipient}`}
      onClose={() => !sending && onClose()}
      width="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={sending} className={btnSecondary}>
            Đóng
          </button>
          <button type="button" onClick={send} disabled={!image || sending} className={btnPrimary}>
            {sending ? 'Đang gửi' : 'Gửi hóa đơn'}
          </button>
        </>
      }
    >
      <div className="p-4 sm:p-5 space-y-3">
        {isGroup && (
          <div className="rounded-lg bg-[#ffe7c7] text-[#6b3a10] px-3 py-2 text-[13px]">
            Đây là nhóm chat. Mọi người trong nhóm sẽ thấy tên, SĐT và địa chỉ trên hóa đơn.
          </div>
        )}
        {inv?.noQrReason && image && <div className="rounded-lg bg-[#ffe7c7] text-[#6b3a10] px-3 py-2 text-[13px]">{inv.noQrReason}</div>}
        {error ? (
          <div className="rounded-lg bg-[#fbd9d6] text-[#8c1d16] px-3 py-2 text-[13px]">{error}</div>
        ) : !image ? (
          <div className="py-16 flex justify-center">
            <Spinner label="Đang dựng hóa đơn" />
          </div>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.url} alt={`Hóa đơn ${inv?.code}`} className="w-full rounded-xl border border-[#e6dccf]" />
            <label className="block">
              <span className="block text-[13px] font-bold text-[#1a0f07] mb-1">Tin nhắn gửi kèm</span>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                maxLength={2000}
                className="w-full px-3 py-2 rounded-lg border border-[#ddd0c1] bg-white text-base md:text-[13px] text-[#1a0f07] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20"
              />
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}
