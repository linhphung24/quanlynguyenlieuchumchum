'use client';

import React, { useState, useEffect } from 'react';
import { desktopOpenDrawer } from '@/lib/desktop';
import { PosOrder } from '@/types';
import { fmtPrice } from '@/lib/utils';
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
            <span className="w-10 h-10 rounded-lg bg-[#fdf6ec] text-[#c8773a] flex items-center justify-center shrink-0">
              <Icon name="cash" size={20} />
            </span>
            <div className="min-w-0">
              <h3 className="font-semibold text-base text-slate-900 leading-tight">Thanh toán tiền mặt</h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {order.TableName ? `Bàn: ${order.TableName}` : 'Đơn mang về'} · #{order.OrderCode}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} title="Đóng" className={`${tIconBtn} text-slate-500 hover:bg-slate-100`}>
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 short:p-4 space-y-4 short:space-y-3 overflow-y-auto">
          {/* Số cần thanh toán */}
          <div className="bg-[#fdf6ec] border border-[#f0dcc6] rounded-xl p-4 short:p-2.5 text-center">
            <span className="text-xs text-slate-500 block mb-0.5">Khách cần thanh toán</span>
            <span className="text-3xl font-bold font-mono text-slate-900">
              {fmtPrice(finalAmount)} <span className="text-lg font-semibold text-slate-500">đ</span>
            </span>
          </div>

          {/* Tiền khách đưa */}
          <div>
            <label className="block text-xs text-slate-500 mb-1.5">Tiền khách đưa (VNĐ)</label>
            <div className="relative">
              <input
                type="number"
                inputMode="numeric"
                step="1000"
                value={cashReceived || ''}
                onChange={(e) => setCashReceived(Number(e.target.value) || 0)}
                className={`${tInput} w-full h-14 font-mono text-xl font-bold pr-12`}
                placeholder="Nhập số tiền..."
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-semibold text-sm">đ</span>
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
                {amt === finalAmount ? 'Đúng số tiền' : `${fmtPrice(amt)} đ`}
              </button>
            ))}
          </div>

          {/* Tiền thừa */}
          <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-sm text-slate-600">Tiền thối lại cho khách</span>
            <span className={`text-xl font-bold font-mono ${cashChange > 0 ? 'text-[#a35f2c]' : 'text-slate-800'}`}>
              {fmtPrice(cashChange)} đ
            </span>
          </div>

          {/* Nút */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button type="button" onClick={onClose} className={`${tBtnSecondary} min-h-14 text-base`}>
              Huỷ bỏ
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
              <span>Hoàn tất & In hóa đơn</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
