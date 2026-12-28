'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Spinner, btnPrimary, btnSecondary, fmtMoney } from '@/components/shared/ui';
import type { PayTransfer, Payslip } from './hrTypes';

type Slip = Pick<Payslip, 'UserId' | 'Net' | 'EmployeeStatus' | 'EmployeeNote' | 'TransferredAt' | 'TransferredBy' | 'TransferInfo'>;

/** Khung chuyển khoản cuối phiếu lương: mã QR đúng số tiền + nội dung, nút xác nhận đã chuyển từng người. */
export function PayTransferPanel({
  month,
  slip,
  canConfirm,
  busy,
  onConfirm,
  onUndo,
}: {
  month: string;
  slip: Slip;
  /** Quyền Sửa Bảng lương và bảng lương còn cho đổi trạng thái chuyển khoản. */
  canConfirm: boolean;
  busy: boolean;
  onConfirm: (t: PayTransfer) => void;
  onUndo: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [info, setInfo] = useState<PayTransfer | null>(null);
  const [error, setError] = useState('');
  const done = !!slip.TransferredAt;

  useEffect(() => {
    if (done || slip.Net <= 0) return;
    let alive = true;
    setInfo(null);
    setError('');
    api<PayTransfer>(`/api/hr/payroll/transfer?month=${month}&userId=${slip.UserId}`)
      .then((r) => alive && setInfo(r))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [api, month, slip.UserId, slip.Net, done]);

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Đã chép ${label}`, 'success');
    } catch {
      toast('Không chép được — bôi đen để chép tay', 'error');
    }
  };

  if (slip.Net <= 0) return <p className="text-[13px] text-[#7a6656]">Phiếu lương này không có tiền phải chuyển.</p>;

  if (done)
    return (
      <div className="rounded-2xl bg-[#dcefe2] text-[#1f5e3a] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-[13px]">
          <div className="flex items-center gap-2 font-bold text-base">
            <Icon name="check" /> Đã chuyển {fmtMoney(slip.Net)} đ
          </div>
          <div className="mt-1">
            {slip.TransferredBy} xác nhận lúc {new Date(slip.TransferredAt as string).toLocaleString('vi-VN')}
          </div>
          {slip.TransferInfo && <div className="break-words">{slip.TransferInfo}</div>}
        </div>
        {canConfirm && (
          <button className={btnSecondary} onClick={onUndo} disabled={busy}>
            <Icon name="undo" /> Bỏ xác nhận
          </button>
        )}
      </div>
    );

  if (error) return <p className="text-[13px] text-rose-700">{error}</p>;
  if (!info) return <Spinner />;

  const line = (label: string, value: string, copyText?: string) => (
    <div className="flex items-center justify-between gap-2 py-1.5 border-b border-[#efe6db]">
      <div className="min-w-0">
        <div className="text-xs text-[#7a6656]">{label}</div>
        <div className="font-semibold tabular-nums break-words">{value}</div>
      </div>
      {copyText && (
        <button
          type="button"
          className="h-9 w-9 shrink-0 rounded-lg text-[#5b4a3b] hover:bg-[#f4efe8] flex items-center justify-center"
          title={`Chép ${label.toLowerCase()}`}
          aria-label={`Chép ${label.toLowerCase()}`}
          onClick={() => copy(label.toLowerCase(), copyText)}
        >
          <Icon name="copy" />
        </button>
      )}
    </div>
  );

  return (
    <div>
      {slip.EmployeeStatus === 'feedback' && (
        <p className="mb-3 rounded-lg bg-[#fbd9d6] text-[#8c1d16] px-3 py-2 text-[13px]">
          Nhân viên đang phản hồi phiếu lương{slip.EmployeeNote ? `: ${slip.EmployeeNote}` : ''}. Xem lại trước khi chuyển.
        </p>
      )}
      <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
        {info.svg ? (
          <div className="shrink-0 text-center">
            <div
              className="w-52 h-52 p-3 bg-white border border-[#ddd0c1] rounded-xl [&>svg]:w-full [&>svg]:h-full"
              role="img"
              aria-label="Mã QR chuyển khoản lương"
              dangerouslySetInnerHTML={{ __html: info.svg }}
            />
            <p className="mt-1.5 text-xs text-[#7a6656]">Quét bằng app ngân hàng</p>
          </div>
        ) : (
          <div className="shrink-0 w-52 rounded-xl bg-[#ffe7c7] text-[#6b3a10] p-4 text-[13px]">
            {!info.account
              ? 'Chưa có số tài khoản. Thêm ở Hồ sơ nhân viên, mục Thông tin ngân hàng.'
              : `${info.bankUnknown ? `Không nhận ra ngân hàng "${info.bankName}"` : 'Chưa chọn ngân hàng'} nên chưa tạo được QR. Sửa tên ngân hàng ở Hồ sơ nhân viên.`}
          </div>
        )}
        <div className="flex-1 w-full min-w-0 text-[13px]">
          {line('Số tiền', `${fmtMoney(info.amount)} đ`, String(info.amount))}
          {info.account && (
            <>
              {line('Ngân hàng', info.bankName || 'Chưa có')}
              {line('Số tài khoản', info.account, info.account)}
              {line('Chủ tài khoản', info.holder)}
            </>
          )}
          {line('Nội dung', info.content, info.content)}
          {canConfirm && info.account && (
            <button className={`${btnPrimary} mt-3 w-full justify-center`} onClick={() => onConfirm(info)} disabled={busy}>
              <Icon name="check" /> Xác nhận đã chuyển
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
