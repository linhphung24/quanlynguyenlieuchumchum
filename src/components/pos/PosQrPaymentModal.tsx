'use client';

import React, { useState, useEffect, useRef } from 'react';
import { PosOrder, PosReceiptTemplate, PosPaymentSettings } from '@/types';
import { fmtVnd } from '@/lib/utils';
import { playPaymentSuccessSound } from './sound';
import {
  broadcastCustomerOrder,
  broadcastPaymentSuccess,
  openCustomerDisplayWindow,
} from '@/lib/customerDisplaySync';
import { VIETNAM_BANKS } from './PosPaymentSettingsPage';
import { Icon } from '@/components/shared/ui';
import { tBtnPrimary, tBtnSecondary, tIconBtn, tInput } from './posUi';

interface Props {
  order: PosOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onPaymentSuccess: (order: PosOrder) => void;
  receiptTemplate?: PosReceiptTemplate | null;
}

export default function PosQrPaymentModal({
  order,
  isOpen,
  onClose,
  onPaymentSuccess,
  receiptTemplate,
}: Props) {
  const [settings, setSettings] = useState<PosPaymentSettings | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isPaidSuccess, setIsPaidSuccess] = useState(false);
  const [manualConfirming, setManualConfirming] = useState(false);
  const [showQuickSettings, setShowQuickSettings] = useState(false);
  const [savingQuickSettings, setSavingQuickSettings] = useState(false);

  // Edit settings form
  const [editBankBin, setEditBankBin] = useState('');
  const [editBankName, setEditBankName] = useState('');
  const [editAccountNumber, setEditAccountNumber] = useState('');
  const [editAccountHolder, setEditAccountHolder] = useState('');

  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);

  const loadSettings = async () => {
    try {
      const res = await fetch('/api/pos/payment-settings');
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
        setEditBankBin(data.BankBin || '970422');
        setEditBankName(data.BankName || 'MBBank');
        setEditAccountNumber(data.AccountNumber || '');
        setEditAccountHolder(data.AccountHolder || '');
      }
    } catch (err) {
      console.error('Failed to load payment settings:', err);
    } finally {
      setLoadingSettings(false);
    }
  };

  // Load payment settings
  useEffect(() => {
    if (!isOpen) return;
    setIsPaidSuccess(false);
    setShowQuickSettings(false);
    loadSettings();
  }, [isOpen]);

  const bankBin = settings?.BankBin || '970422';
  const accountNumber = settings?.AccountNumber || '';
  const accountHolder = settings?.AccountHolder || 'CHUM CHUM BAKERY';
  const bankName = settings?.BankName || 'MBBank';
  const qrPrefix = settings?.QrPrefix || 'CCB';
  const transferContent = order ? `${qrPrefix} ${order.OrderCode}` : '';

  // Chưa có số tài khoản thật → không tạo QR (khách sẽ chuyển nhầm người)
  const vietQrUrl = order && accountNumber
    ? `https://img.vietqr.io/image/${bankBin}-${accountNumber}-compact2.png?amount=${order.FinalAmount}&addInfo=${encodeURIComponent(
        transferContent
      )}&accountName=${encodeURIComponent(accountHolder)}`
    : '';

  // Broadcast to Customer Display whenever QR is ready or order changes
  useEffect(() => {
    if (!isOpen || !order) return;
    broadcastCustomerOrder(
      order,
      true,
      {
        vietQrUrl,
        bankName,
        accountNumber,
        accountHolder,
        transferContent,
        amount: order.FinalAmount,
      },
      'qr_transfer'
    );
  }, [isOpen, order, vietQrUrl, bankName, accountNumber, accountHolder, transferContent]);

  // Polling order status (only when order.Id > 0)
  useEffect(() => {
    if (!isOpen || !order || isPaidSuccess || !order.Id || order.Id <= 0) return;

    setIsVerifying(true);
    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/pos/orders/${order.Id}/status`);
        if (res.ok) {
          const data = await res.json();
          if (data.isPaid) {
            // Success!
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setIsVerifying(false);
            setIsPaidSuccess(true);
            playPaymentSuccessSound();
            broadcastPaymentSuccess(order);

            setTimeout(() => {
              onPaymentSuccess({
                ...order,
                PaymentStatus: 'paid',
                OrderStatus: 'completed',
                PaymentMethod: 'qr_transfer',
              });
            }, 1200);
          }
        }
      } catch (err) {
        console.error('Polling payment status error:', err);
      }
    }, 2000);

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [isOpen, order, isPaidSuccess, onPaymentSuccess]);

  if (!isOpen || !order) return null;

  const handleManualConfirm = async () => {
    if (!confirm('Xác nhận khách đã chuyển khoản thành công vào tài khoản tiệm?')) return;
    setManualConfirming(true);
    try {
      const res = await fetch(`/api/pos/orders/${order.Id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: 'qr_transfer',
          cashReceived: order.FinalAmount,
          cashChange: 0,
          transactionRef: 'Thu ngân xác nhận thủ công',
        }),
      });
      if (res.ok) {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        setIsPaidSuccess(true);
        playPaymentSuccessSound();
        broadcastPaymentSuccess(order);
        setTimeout(() => {
          onPaymentSuccess({
            ...order,
            PaymentStatus: 'paid',
            OrderStatus: 'completed',
            PaymentMethod: 'qr_transfer',
          });
        }, 1000);
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Lỗi xác nhận thanh toán thủ công');
      }
    } catch (err) {
      alert('Lỗi xác nhận thanh toán thủ công');
    } finally {
      setManualConfirming(false);
    }
  };

  const handleOpenCustomerDisplay = () => {
    openCustomerDisplayWindow(order.Id);
  };

  const handleSaveQuickSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAccountNumber.trim() || !editAccountHolder.trim()) {
      alert('Vui lòng điền đủ STK và Tên chủ tài khoản');
      return;
    }
    setSavingQuickSettings(true);
    try {
      const res = await fetch('/api/pos/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          BankBin: editBankBin.trim(),
          BankName: editBankName.trim(),
          AccountNumber: editAccountNumber.trim(),
          AccountHolder: editAccountHolder.trim().toUpperCase(),
          QrPrefix: settings?.QrPrefix || 'CCB',
        }),
      });
      if (res.ok) {
        await loadSettings();
        setShowQuickSettings(false);
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Lỗi lưu cài đặt');
      }
    } catch (e) {
      alert('Lỗi kết nối máy chủ');
    } finally {
      setSavingQuickSettings(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl max-w-md w-full shadow-xl border border-slate-200 overflow-hidden max-h-[96vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <h3 className="font-bold text-lg text-slate-900 leading-tight">Chuyển khoản QR</h3>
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
        <div className="p-5 short:p-4 flex flex-col items-center overflow-y-auto">
          {showQuickSettings ? (
            <form onSubmit={handleSaveQuickSettings} className="w-full space-y-4 text-left">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <h4 className="font-semibold text-sm text-slate-800">Cấu hình nhanh tài khoản nhận tiền</h4>
                <button
                  type="button"
                  onClick={() => setShowQuickSettings(false)}
                  title="Đóng"
                  className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <Icon name="x" size={16} />
                </button>
              </div>

              <div>
                <label className="block text-sm text-slate-700 mb-1">Ngân hàng</label>
                <select
                  value={editBankBin}
                  onChange={(e) => {
                    setEditBankBin(e.target.value);
                    const b = VIETNAM_BANKS.find((x) => x.bin === e.target.value);
                    if (b) setEditBankName(b.shortName);
                  }}
                  className={`${tInput} w-full text-sm`}
                >
                  {VIETNAM_BANKS.map((b) => (
                    <option key={b.bin} value={b.bin}>
                      {b.shortName} - {b.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm text-slate-700 mb-1">Số tài khoản</label>
                <input
                  type="text"
                  value={editAccountNumber}
                  onChange={(e) => setEditAccountNumber(e.target.value)}
                  className={`${tInput} w-full tabular-nums font-semibold`}
                  placeholder="Nhập số tài khoản"
                />
              </div>

              <div>
                <label className="block text-sm text-slate-700 mb-1">Tên chủ tài khoản</label>
                <input
                  type="text"
                  value={editAccountHolder}
                  onChange={(e) => setEditAccountHolder(e.target.value.toUpperCase())}
                  className={`${tInput} w-full font-semibold uppercase`}
                  placeholder="TIEM BANH CHUM CHUM"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickSettings(false)}
                  className={`${tBtnSecondary} flex-1 min-h-12`}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingQuickSettings}
                  className={`${tBtnPrimary} flex-1 min-h-12`}
                >
                  {savingQuickSettings ? 'Đang lưu...' : 'Lưu và đổi mã QR'}
                </button>
              </div>
            </form>
          ) : isPaidSuccess ? (
            <div className="py-12 flex flex-col items-center text-center animate-in zoom-in-95 duration-300">
              <div className="w-20 h-20 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
                <Icon name="check" size={40} />
              </div>
              <h4 className="text-xl font-bold text-slate-900">Đã nhận tiền</h4>
              <p className="text-sm text-slate-500 mt-1">
                Số tiền: <strong className="text-emerald-600">{fmtVnd(order.FinalAmount)} đ</strong>
              </p>
              <span className="mt-4 px-3 py-1 bg-emerald-50 text-emerald-700 text-xs font-semibold rounded-full border border-emerald-200 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Đang in hóa đơn và trả bàn
              </span>
            </div>
          ) : (
            <>
              <p className="mb-3 short:mb-2 text-[32px] leading-tight font-extrabold tracking-tight tabular-nums text-slate-900">
                {fmtVnd(order.FinalAmount)} đ
              </p>

              {/* QR Image Frame */}
              <div className="relative p-2.5 bg-white rounded-xl border border-slate-200 flex flex-col items-center">
                {loadingSettings ? (
                  <div className="w-60 h-60 short:w-52 short:h-52 flex items-center justify-center text-slate-400">
                    <span className="w-8 h-8 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                  </div>
                ) : !vietQrUrl ? (
                  <div className="w-72 max-w-full p-4 flex flex-col items-center gap-3 text-center">
                    <p className="text-base font-bold text-[#8c1d16]">
                      {settings ? 'Chưa có số tài khoản của tiệm' : 'Không tải được tài khoản nhận tiền'}
                    </p>
                    <p className="text-sm text-slate-700">
                      {settings ? 'Nhập số tài khoản thật để tạo mã QR cho khách.' : 'Kiểm tra mạng rồi thử lại.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => (settings ? setShowQuickSettings(true) : loadSettings())}
                      className={`${tBtnPrimary} w-full`}
                    >
                      {settings ? 'Nhập số tài khoản' : 'Thử lại'}
                    </button>
                  </div>
                ) : (
                  <img
                    src={vietQrUrl}
                    alt="Mã VietQR"
                    className="w-60 h-60 short:w-52 short:h-52 object-contain rounded-xl"
                  />
                )}

              </div>
              {vietQrUrl && (
              <>
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-emerald-800">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-700 motion-safe:animate-pulse" />
                Đang chờ tiền về, nhận được sẽ tự in hóa đơn
              </p>

              {/* Tài khoản nhận — gọn 2 dòng, để thu ngân đối chiếu khi khách không quét được */}
              <div className="w-full mt-3 border-t border-slate-200 pt-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 tabular-nums">
                    {bankName} {accountNumber}
                  </p>
                  <p className="text-slate-700">
                    <span className="uppercase">{accountHolder}</span>, nội dung <b className="text-slate-900">{transferContent}</b>
                  </p>
                </div>
                <button type="button" onClick={() => setShowQuickSettings(true)} className={`${tBtnSecondary} shrink-0 !px-3`}>
                  Đổi
                </button>
              </div>
              </>
              )}

              {/* Actions */}
              <div className="w-full grid grid-cols-2 gap-2 mt-4">
                <button
                  type="button"
                  onClick={handleOpenCustomerDisplay}
                  className={`${tBtnSecondary} min-h-14`}
                >
                  <Icon name="monitor" size={18} />
                  <span>Màn hình khách</span>
                </button>

                <button
                  type="button"
                  onClick={handleManualConfirm}
                  disabled={manualConfirming}
                  className={`${tBtnPrimary} min-h-14`}
                >
                  {manualConfirming ? (
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Icon name="check" size={18} />
                  )}
                  <span>Đã nhận tiền</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
