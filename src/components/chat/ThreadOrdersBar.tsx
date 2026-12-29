'use client';

import React, { useEffect, useState } from 'react';
import { btnSecondary, Modal } from '@/components/shared/ui';
import { ORDER_STATUS_META, vnd } from './chatClient';
import PhoneOrdersSection, { canSendInvoice, isActiveOrder, PhoneOrder, useThreadOrders } from './PhoneOrdersSection';

/** Dải đơn hàng của khách ngay dưới tên khách trong khung chat; bấm để xem cả danh sách */
export default function ThreadOrdersBar({
  threadId,
  refreshKey,
  onSendInvoice,
}: {
  threadId: number;
  refreshKey?: number;
  onSendInvoice: (orderId: number) => void;
}) {
  const { data } = useThreadOrders(threadId, refreshKey);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [threadId]);

  if (!data?.orders.length) return null;
  const active = data.orders.filter(isActiveOrder);
  const o: PhoneOrder = active[0] || data.orders[0];
  const status = o.Source === 'pos' ? 'Mua tại quầy' : ORDER_STATUS_META[o.Status]?.label || o.Status;
  const money = o.Paid || o.Status === 'done' || o.Status === 'cancelled' ? vnd(o.Total) : `còn ${vnd(Math.max(0, o.Total - o.Deposit))}`;

  return (
    <>
      <div className="px-3 md:px-4 py-1.5 bg-white border-b border-[#e6dccf] flex items-center gap-2 text-[13px] text-[#5b4a3b]">
        <button type="button" onClick={() => setOpen(true)} className="flex-1 min-w-0 min-h-8 text-left truncate rounded-md hover:text-[#1a0f07]">
          <b className="text-[#1a0f07]">{active.length ? 'Đang xử lý' : 'Đơn gần nhất'}</b> {money} · {status} · {o.OrderCode}
        </button>
        {active.length > 0 && canSendInvoice(o) && (
          <button type="button" onClick={() => onSendInvoice(o.Id)} className={`${btnSecondary} shrink-0`}>
            {o.InvoiceSentAt ? (
              <>
                Gửi lại<span className="hidden sm:inline">&nbsp;hóa đơn</span>
              </>
            ) : (
              'Gửi hóa đơn'
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-8 px-1 shrink-0 font-bold text-[#1a0f07] underline underline-offset-4 decoration-[#c8773a] decoration-2"
        >
          {data.orders.length} đơn
        </button>
      </div>
      {open && (
        <Modal title="Đơn hàng của khách" onClose={() => setOpen(false)}>
          <div className="p-4 sm:p-5">
            <PhoneOrdersSection
              threadId={threadId}
              refreshKey={refreshKey}
              hideTitle
              onSendInvoice={(id) => {
                setOpen(false);
                onSendInvoice(id);
              }}
            />
          </div>
        </Modal>
      )}
    </>
  );
}
