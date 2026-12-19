'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PosOrder, PosReceiptTemplate } from '@/types';
import { Icon } from '@/components/shared/ui';
import { tBtnPrimary, tIconBtn } from './posUi';
import { printReceiptElement } from '@/lib/printReceipt';
import { ceilMoney } from '@/lib/utils';

/** Số tiền trên bill: 50.000 (không dùng fmtPrice — nó tự thêm "₫" và trả "—" khi 0) */
const num = (n: number | null | undefined) => ceilMoney(n).toLocaleString('vi-VN');
const vnd = (n: number | null | undefined) => `${num(n)} đ`;

interface Props {
  order: PosOrder | null;
  template: PosReceiptTemplate | null;
  isOpen: boolean;
  onClose: () => void;
  /** Tự in ngay khi mở (đơn đã thanh toán qua QR) rồi gọi onAutoPrinted — dùng để tự kết thúc bàn */
  autoPrint?: boolean;
  onAutoPrinted?: () => void;
}

/** Chờ QR xuất hóa đơn công ty tải xong tối đa chừng này rồi mới tự in (không có QR thì in luôn sau khi tải xong / hết hạn) */
const AUTO_PRINT_WAIT_MS = 2500;

/** QR cho khách tự xuất hóa đơn công ty — chỉ với đơn đã thanh toán và khi bật hóa đơn điện tử */
function useEInvoiceQr(orderId: number | undefined, paid: boolean, isOpen: boolean) {
  const [qr, setQr] = useState<{ svg: string; hours: number } | null>(null);
  /** Đã tải xong (có hay không có QR) — để tự in không phải chờ hết thời gian */
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    setQr(null);
    setSettled(false);
    if (!isOpen || !paid || !orderId) return;
    let alive = true;
    fetch(`/api/einvoices/request-link?orderId=${orderId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.enabled && d.svg) setQr({ svg: d.svg, hours: d.hours || 3 });
      })
      .catch(() => {})
      .finally(() => alive && setSettled(true));
    return () => {
      alive = false;
    };
  }, [orderId, paid, isOpen]);
  return { qr, settled };
}

interface BankInfo {
  bin: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  prefix: string;
}

/** Tài khoản nhận chuyển khoản (POS → Cấu hình Ngân hàng QR) — chỉ tải khi cần in QR thanh toán.
 *  Chưa cấu hình (API trả dòng mặc định không có Id) → không in QR, tránh in số tài khoản giả */
function usePaymentBank(enabled: boolean) {
  const [bank, setBank] = useState<BankInfo | null>(null);
  useEffect(() => {
    setBank(null);
    if (!enabled) return;
    let alive = true;
    fetch('/api/pos/payment-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d?.Id || !d.BankBin || !d.AccountNumber) return;
        setBank({
          bin: d.BankBin,
          bankName: d.BankName || '',
          accountNumber: d.AccountNumber,
          accountHolder: d.AccountHolder || '',
          prefix: d.QrPrefix || 'CCB',
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled]);
  return bank;
}

export default function PosPrintReceiptModal({
  order,
  template,
  isOpen,
  onClose,
  autoPrint,
  onAutoPrinted,
}: Props) {
  const showEInvoiceQr = template?.ShowEInvoiceQr !== false;
  const showPaymentQr = template?.ShowPaymentQr !== false;
  const { qr: einvoiceQr, settled: qrSettled } = useEInvoiceQr(
    order?.Id,
    order?.PaymentStatus === 'paid' && showEInvoiceQr,
    isOpen
  );
  // QR thanh toán chỉ in trên hóa đơn tạm tính (chưa thanh toán) còn số tiền phải trả
  const needPaymentQr = isOpen && showPaymentQr && !!order && order.PaymentStatus !== 'paid' && order.FinalAmount > 0;
  const bank = usePaymentBank(needPaymentQr);
  const printedFor = useRef<number | null>(null);
  const k57 = template?.PaperSize === 'k57';

  // Tự in 1 lần cho mỗi đơn: đợi QR hóa đơn công ty (nếu có) để bill in ra có QR, tối đa AUTO_PRINT_WAIT_MS
  useEffect(() => {
    if (!isOpen || !autoPrint || !order?.Id || order.PaymentStatus !== 'paid') return;
    if (printedFor.current === order.Id) return;
    const run = () => {
      if (printedFor.current === order.Id) return;
      const area = document.getElementById('receipt-print-area');
      if (!area) return;
      printedFor.current = order.Id;
      printReceiptElement(area, k57 ? 58 : 80);
      // Hộp thoại in của Chrome chặn luồng JS → tới đây là đã in / đã đóng hộp thoại
      setTimeout(() => onAutoPrinted?.(), 800);
    };
    // Tải QR xong → đợi 1 nhịp cho React vẽ QR vào bill rồi in; chưa xong → in khi hết thời gian chờ
    const t = setTimeout(run, qrSettled ? 300 : AUTO_PRINT_WAIT_MS);
    return () => clearTimeout(t);
  }, [isOpen, autoPrint, order?.Id, order?.PaymentStatus, qrSettled, k57, onAutoPrinted]);

  if (!isOpen || !order) return null;

  const tpl = template || {
    TemplateName: 'Mẫu chuẩn K80',
    PaperSize: 'k80',
    ShopName: 'CHUM CHUM BAKERY',
    ShopAddress: 'Số 18 Ngõ 120 Trần Cung, Cầu Giấy, Hà Nội',
    ShopPhone: '0988.123.456',
    WifiInfo: 'WiFi: ChumChum / Pass: chumchum68',
    HeaderTitle: 'PHIẾU THANH TOÁN',
    FooterMessage: 'Cảm ơn Quý khách & Hẹn gặp lại!',
    ShowLogo: true,
    ShowCashier: true,
    ShowTable: true,
    ShowCustomer: false,
    ShowItemNote: true,
    ShowQrCode: true,
    QrType: 'vietqr',
    CustomQrUrl: null,
    Id: 1,
    IsDefault: true,
  };

  // Chỉ đơn đã thanh toán mới in "phiếu thanh toán"; còn lại là hóa đơn tạm tính (kiểm món / báo khách)
  const isPaid = order.PaymentStatus === 'paid';
  const title = isPaid ? tpl.HeaderTitle || 'PHIẾU THANH TOÁN' : 'HÓA ĐƠN TẠM TÍNH';

  const isK57 = tpl.PaperSize === 'k57';
  const widthClass = isK57 ? 'w-[58mm] max-w-[280px]' : 'w-[80mm] max-w-[340px]';

  // Nội dung chuyển khoản giống popup Quét VietQR (`CCB ORD-...`) → SMS ngân hàng tự xác nhận đơn
  const transferContent = `${bank?.prefix || 'CCB'} ${order.OrderCode}`;
  const paymentQrUrl =
    needPaymentQr && bank
      ? `https://img.vietqr.io/image/${bank.bin}-${bank.accountNumber}-qr_only.png?amount=${Math.round(
          order.FinalAmount
        )}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(bank.accountHolder)}`
      : '';

  const handlePrint = () => {
    const area = document.getElementById('receipt-print-area');
    if (!area) return;
    printReceiptElement(area, isK57 ? 58 : 80);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:p-0 print:bg-white print:fixed print:inset-0">
      <div className="bg-white rounded-xl max-w-lg w-full shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh] print:max-h-none print:shadow-none print:border-none print:w-full print:rounded-none">
        {/* Thanh trên (ẩn khi in) */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2 min-w-0 text-slate-800">
            <span className="text-[#c8773a]">
              <Icon name="print" size={18} />
            </span>
            <span className="font-semibold text-sm truncate">
              {isPaid ? 'Xem trước & in hóa đơn' : 'In hóa đơn tạm tính'} ({tpl.PaperSize.toUpperCase()})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handlePrint} className={tBtnPrimary}>
              <Icon name="print" size={16} />
              <span>{isPaid ? 'In hóa đơn' : 'In tạm tính'}</span>
            </button>
            <button type="button" onClick={onClose} title="Đóng" className={`${tIconBtn} text-slate-500 hover:bg-slate-100`}>
              <Icon name="x" size={18} />
            </button>
          </div>
        </div>

        {/* Receipt Container */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100 flex justify-center print:bg-white print:p-0">
          <div
            id="receipt-print-area"
            className={`bg-white shadow-md print:shadow-none p-4 rounded-xl border border-slate-200 print:border-none text-slate-900 font-mono text-[12px] leading-tight ${widthClass}`}
          >
            {/* Header */}
            <div className="text-center pb-3 border-b border-dashed border-slate-400 space-y-1">
              {tpl.ShowLogo && (
                <div className="flex justify-center mb-1">
                  <Icon name="store" size={26} />
                </div>
              )}
              <h2 className="font-bold text-base tracking-wide uppercase">{tpl.ShopName}</h2>
              {tpl.ShopAddress && <p className="text-[11px] text-slate-600">{tpl.ShopAddress}</p>}
              {tpl.ShopPhone && <p className="text-[11px] text-slate-600">Hotline: {tpl.ShopPhone}</p>}
              {tpl.WifiInfo && <p className="text-[10px] text-slate-500 italic">{tpl.WifiInfo}</p>}
              
              <div className="pt-2">
                <h3 className="font-bold text-sm tracking-wider uppercase">{title}</h3>
                <p className="text-[10px] text-slate-500">Mã đơn: #{order.OrderCode}</p>
              </div>
            </div>

            {/* Info Section */}
            <div className="py-2.5 border-b border-dashed border-slate-400 space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>Thời gian:</span>
                <span>{new Date().toLocaleDateString('vi-VN')} {new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              {tpl.ShowCashier && (
                <div className="flex justify-between">
                  <span>Thu ngân:</span>
                  <span>{order.CreatedBy || 'Thu ngân'}</span>
                </div>
              )}
              {tpl.ShowTable && (
                <div className="flex justify-between">
                  <span>Vị trí:</span>
                  <span className="font-bold">{order.TableName || 'Mang về (Takeaway)'}</span>
                </div>
              )}
              {order.CustomerName && (
                <div className="flex justify-between">
                  <span>Khách hàng:</span>
                  <span className="font-bold">
                    {order.CustomerName} {order.CustomerPhone ? `(${order.CustomerPhone})` : ''}
                  </span>
                </div>
              )}
              {((order.PointsEarned && order.PointsEarned > 0) || (order.PointsUsed && order.PointsUsed > 0)) && (
                <div className="flex justify-between text-amber-700 font-semibold">
                  <span>Tích điểm:</span>
                  <span>
                    {order.PointsEarned && order.PointsEarned > 0 ? `+${order.PointsEarned} điểm ` : ''}
                    {order.PointsUsed && order.PointsUsed > 0 ? `(Dùng -${order.PointsUsed}đ)` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Order Multiline Note */}
            {order.Note && (
              <div className="py-2 border-b border-dashed border-slate-400 text-[11px] text-slate-800">
                <div className="font-bold text-slate-700">Ghi chú đơn hàng:</div>
                <div className="whitespace-pre-wrap pl-2 italic text-slate-600 mt-0.5 leading-snug">
                  {order.Note}
                </div>
              </div>
            )}

            {/* Items Table */}
            <div className="py-2.5 border-b border-dashed border-slate-400">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b border-slate-300 pb-1 text-slate-600">
                    <th className="text-left font-semibold pb-1">Món</th>
                    <th className="text-center font-semibold pb-1 w-8">SL</th>
                    <th className="text-right font-semibold pb-1">Đ.Giá</th>
                    <th className="text-right font-semibold pb-1">T.Tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dotted divide-slate-200">
                  {(order.Details || []).map((it, idx) => (
                    <tr key={idx} className="align-top">
                      <td className="py-1 pr-1">
                        <div className="font-semibold text-slate-900">{it.ProductName}</div>
                        {tpl.ShowItemNote && it.Note && (
                          <div className="text-[10px] text-slate-500 italic">↳ {it.Note}</div>
                        )}
                        {(Number(it.Discount) || 0) > 0 && (
                          <div className="text-[10px] text-slate-600">
                            CK{it.DiscountPercent ? ` ${Number(it.DiscountPercent)}%` : ''}: -{num(it.Discount)}
                          </div>
                        )}
                      </td>
                      <td className="py-1 text-center font-bold text-slate-800">{it.Quantity}</td>
                      <td className="py-1 text-right text-slate-600">{num(it.Price)}</td>
                      <td className="py-1 text-right font-semibold text-slate-900">{num(it.Subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals */}
            <div className="py-2.5 border-b border-dashed border-slate-400 space-y-1.5 text-[11px]">
              {(order.Details || []).some((it) => (Number(it.Discount) || 0) > 0) && (
                <div className="flex justify-between text-slate-600">
                  <span>Chiết khấu món:</span>
                  <span>-{vnd((order.Details || []).reduce((a, it) => a + (Number(it.Discount) || 0), 0))}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Tạm tính:</span>
                <span>{vnd(order.Subtotal)}</span>
              </div>
              {order.DiscountAmount > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Chiết khấu / Giảm giá:</span>
                  <span>-{vnd(order.DiscountAmount)}</span>
                </div>
              )}
              {order.VatAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Thuế VAT:</span>
                  <span>+{vnd(order.VatAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-300">
                <span>{isPaid ? 'TỔNG CỘNG:' : 'CẦN THANH TOÁN:'}</span>
                <span className="text-base">{vnd(order.FinalAmount)}</span>
              </div>

              {isPaid && order.PaymentMethod && (
                <div className="pt-1.5 border-t border-dotted border-slate-200 space-y-1 text-[11px] text-slate-600">
                  <div className="flex justify-between">
                    <span>Hình thức:</span>
                    <span className="font-semibold">
                      {order.PaymentMethod === 'cash'
                        ? 'Tiền mặt'
                        : order.PaymentMethod === 'qr_transfer'
                        ? 'Chuyển khoản QR'
                        : 'Thẻ / Khác'}
                    </span>
                  </div>
                  {order.PaymentMethod === 'cash' && order.CashReceived > 0 && (
                    <>
                      <div className="flex justify-between">
                        <span>Tiền khách đưa:</span>
                        <span>{vnd(order.CashReceived)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Tiền thối lại:</span>
                        <span>{vnd(order.CashChange)}</span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {!isPaid && (
              <div className="py-2 border-b border-dashed border-slate-400 text-center text-[11px] font-semibold italic">
                Chưa thanh toán — phiếu không có giá trị thanh toán
              </div>
            )}

            {/* Footer */}
            <div className="text-center pt-3 space-y-2">
              <p className="font-semibold text-[11px] italic text-slate-800">{tpl.FooterMessage}</p>

              {paymentQrUrl && bank && (
                <div className="flex flex-col items-center pt-1 pb-1 border-t border-dashed border-slate-400">
                  <span className="text-[11px] font-bold uppercase pt-2">Quét mã để chuyển khoản</span>
                  <img src={paymentQrUrl} alt="QR thanh toán" className="w-32 h-32 object-contain bg-white" />
                  <span className="text-[10px] text-slate-700 leading-snug">
                    {bank.bankName ? `${bank.bankName} · ` : ''}
                    {bank.accountNumber}
                    {bank.accountHolder && (
                      <>
                        <br />
                        {bank.accountHolder}
                      </>
                    )}
                    <br />
                    Số tiền: <b>{vnd(order.FinalAmount)}</b>
                    <br />
                    Nội dung: <b>{transferContent}</b>
                  </span>
                </div>
              )}

              {einvoiceQr && (
                <div className="flex flex-col items-center pt-1 pb-1 border-t border-dashed border-slate-400">
                  <span className="text-[11px] font-bold uppercase pt-2">Xuất hóa đơn công ty</span>
                  <div
                    className="w-28 h-28 p-1 bg-white [&>svg]:w-full [&>svg]:h-full"
                    // SVG sinh tại máy chủ bằng thư viện qrcode (không chứa dữ liệu người dùng)
                    dangerouslySetInnerHTML={{ __html: einvoiceQr.svg }}
                  />
                  <span className="text-[10px] text-slate-600 leading-snug">
                    Quét mã, nhập MST để nhận hóa đơn qua email
                    <br />
                    trong vòng {einvoiceQr.hours} giờ sau thanh toán
                  </span>
                </div>
              )}

              {tpl.ShowQrCode && (
                <div className="flex flex-col items-center pt-1">
                  <div className="w-20 h-20 border border-slate-300 rounded-lg p-1 bg-white">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(
                        tpl.CustomQrUrl || 'https://facebook.com'
                      )}`}
                      alt="QR"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <span className="text-[9px] text-slate-400 mt-0.5">Quét để theo dõi tiệm</span>
                </div>
              )}

              <p className="text-[9px] text-slate-400 pt-1">
                Phần mềm Chum Chum POS • Powered by Antigravity
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
