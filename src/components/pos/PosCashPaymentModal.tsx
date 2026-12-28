'use client';

import React, { useState, useEffect } from 'react';
import { desktopOpenDrawer } from '@/lib/desktop';
import { PosOrder } from '@/types';
import { fmtVnd } from '@/lib/utils';
import { playPaymentSuccessSound } from './sound';
import { Icon } from '@/components/shared/ui';
import { tBtnPrimary, tBtnSecondary, tChip, tIconBtn, tInput } from './posUi';
import { broadcastCashPayment, broadcastPaymentSuccess } from '@/lib/customerDisplaySync';

interface Props {
  order: PosOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onPaymentSuccess: (order: PosOrder) => void;
}

export default function PosCashPaymentModal({
  order,
  isOpen,
  onClose,
  onPaymentSuccess,
}: Props) {
  const [cashReceived, setCashReceived] = useState<number>(order ? order.FinalAmount : 0);
  const [loading, setLoading] = useState(false);

  // Mở popup cho đơn mới → mặc định khách đưa đúng số tiền cần trả (trước đây giữ số của lần mở đầu tiên)
  useEffect(() => {
    if (isOpen && order) setCashReceived(order.FinalAmount);
  }, [isOpen, order?.Id, order?.FinalAmount]); // eslint-disable-line react-hooks/exhaustive-deps

  // Màn hình phụ: cần trả / khách đưa / tiền thừa — cập nhật theo số thu ngân nhập
  useEffect(() => {
    if (!isOpen || !order) return;
    broadcastCashPayment(order, cashReceived, Math.max(0, cashReceived - order.FinalAmount));
  }, [isOpen, order, cashReceived]);

  if (!isOpen || !order) return null;

  const finalAmount = order.FinalAmount;
  const cashChange = Math.max(0, cashReceived - finalAmount);

  const quickAmounts = [
    finalAmount,
    Math.ceil(finalAmount / 50000) * 50000,
    Math.ceil(finalAmount / 100000) * 100000,
    500000,
  ].filter((v, idx, arr) => v >= finalAmount && arr.indexOf(v) === idx);

  const handleConfirm = async () => {
    if (cashReceived < finalAmount) {
      alert('Số tiền khách đưa chưa đủ!');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/pos/orders/${order.Id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: 'cash',
          cashReceived,
          cashChange,
        }),
      });

      if (res.ok) {
        const completedOrder: PosOrder = {
          ...order,
          PaymentStatus: 'paid',
          OrderStatus: 'completed',
          PaymentMethod: 'cash',
          CashReceived: cashReceived,
          CashChange: cashChange,
        };
        playPaymentSuccessSound();
        broadcastPaymentSuccess(completedOrder);
        // App máy POS: mở két ngay khi thu tiền mặt xong (máy in bill có cổng két)
        void desktopOpenDrawer('cash');
        onPaymentSuccess(completedOrder);
      } else {
        const data = await res.json();
        alert(data.error || 'Lỗi xử lý thanh toán');
      }
    } catch (err: any) {
      alert('Lỗi kết nối máy chủ');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl max-w-md w-full shadow-xl border border-slate-200 overflow-hidden max-h-[96vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <h3 className="font-bold text-lg text-slate-900 leading-tight">Thu tiền mặt</h3>
              <p className="text-sm text-slate-600 mt-0.5 truncate">
                {order.TableName ? (/^bàn/i.test(order.TableName) ? order.TableName : `Bàn ${order.TableName}`) : 'Đơn mang về'} · #{order.OrderCode}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} title="Đóng" className={`${tIconBtn} text-slate-500 hover:bg-slate-100`}>
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 short:p-4 space-y-4 short:space-y-3 overflow-y-auto">
          {/* Phải thu · tiền thừa — hai con số thu ngân cần đọc */}
          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="min-w-0 py-2">
              <p className="text-sm text-slate-700">Phải thu</p>
              <p className="text-[28px] leading-tight font-extrabold tracking-tight text-slate-900">{fmtVnd(finalAmount)} đ</p>
            </div>
            <div className={`min-w-0 rounded-xl px-3 py-2 ${cashChange > 0 ? 'bg-[#ffe7c7] text-[#6b3a10]' : 'bg-slate-100 text-slate-900'}`}>
              <p className="text-sm">{cashReceived < finalAmount ? 'Khách đưa còn thiếu' : 'Trả lại khách'}</p>
              <p className="text-[28px] leading-tight font-extrabold tracking-tight">
                {fmtVnd(cashReceived < finalAmount ? finalAmount - cashReceived : cashChange)} đ
              </p>
            </div>
          </div>

          {/* Tiền khách đưa */}
          <div>
            <label className="block text-sm text-slate-700 mb-1.5">Khách đưa</label>
            <div className="relative">
              <input
                type="number"
                inputMode="numeric"
                step="1000"
                value={cashReceived || ''}
                onChange={(e) => setCashReceived(Number(e.target.value) || 0)}
                className={`${tInput} w-full h-14 tabular-nums text-xl font-bold pr-12`}
                placeholder="Nhập số tiền..."
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-600 font-semibold text-sm">đ</span>
            </div>
          </div>

          {/* Mệnh giá nhanh */}
          <div className="grid grid-cols-3 gap-2">
            {quickAmounts.map((amt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setCashReceived(amt)}
                className={`${tChip(cashReceived === amt)} min-h-12 px-2 text-base`}
              >
                {amt === finalAmount ? 'Đúng số tiền' : `${fmtVnd(amt)} đ`}
              </button>
            ))}
          </div>

          {/* Nút */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button type="button" onClick={onClose} className={`${tBtnSecondary} min-h-14 text-base`}>
              Quay lại
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={loading || cashReceived < finalAmount}
              className={`${tBtnPrimary} min-h-14 text-base`}
            >
              {loading ? (
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Icon name="check" size={18} />
              )}
              <span>Xong, in hóa đơn</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
