'use client';

import React, { useState, useEffect } from 'react';
import { PosPaymentSettings } from '@/types';
import { useApp } from '@/contexts/AppContext';
import {
  isSecondaryDisplayEnabled,
  setSecondaryDisplayEnabled,
  openCustomerDisplayWindow,
} from '@/lib/customerDisplaySync';
import CustomerDisplaySettings from './CustomerDisplaySettings';
import BankSmsSettings from './BankSmsSettings';
import {
  Badge,
  Icon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  labelCls,
  pageCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

export const VIETNAM_BANKS = [
  { bin: '970422', shortName: 'MBBank', fullName: 'Ngân hàng TMCP Quân Đội' },
  { bin: '970436', shortName: 'Vietcombank', fullName: 'Ngân hàng TMCP Ngoại Thương Việt Nam' },
  { bin: '970407', shortName: 'Techcombank', fullName: 'Ngân hàng TMCP Kỹ Thương Việt Nam' },
  { bin: '970454', shortName: 'VPBank', fullName: 'Ngân hàng TMCP Việt Nam Thịnh Vượng' },
  { bin: '970416', shortName: 'ACB', fullName: 'Ngân hàng TMCP Á Châu' },
  { bin: '970418', shortName: 'BIDV', fullName: 'Ngân hàng TMCP Đầu tư và Phát triển VN' },
  { bin: '970415', shortName: 'VietinBank', fullName: 'Ngân hàng TMCP Công Thương Việt Nam' },
  { bin: '970423', shortName: 'TPBank', fullName: 'Ngân hàng TMCP Tiên Phong' },
  { bin: '970405', shortName: 'Agribank', fullName: 'Ngân hàng Nông nghiệp & PTNT VN' },
  { bin: '970448', shortName: 'OCB', fullName: 'Ngân hàng TMCP Phương Đông' },
  { bin: '970441', shortName: 'VIB', fullName: 'Ngân hàng TMCP Quốc Tế Việt Nam' },
  { bin: '970403', shortName: 'Sacombank', fullName: 'Ngân hàng TMCP Sài Gòn Thương Tín' },
  { bin: '970426', shortName: 'MSB', fullName: 'Ngân hàng TMCP Hàng Hải Việt Nam' },
  { bin: '970449', shortName: 'LPBank', fullName: 'Ngân hàng TMCP Lộc Phát Việt Nam' },
  { bin: '970443', shortName: 'SHB', fullName: 'Ngân hàng TMCP Sài Gòn - Hà Nội' },
  { bin: '970437', shortName: 'HDBank', fullName: 'Ngân hàng TMCP Phát triển TP.HCM' },
  { bin: '970440', shortName: 'SeABank', fullName: 'Ngân hàng TMCP Đông Nam Á' },
  { bin: '546034', shortName: 'Cake by VPBank', fullName: 'Ngân hàng số Cake by VPBank' },
  { bin: '963388', shortName: 'Timo', fullName: 'Ngân hàng số Timo by BVBank' },
];

export default function PosPaymentSettingsPage() {
  const { toast } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [bankBin, setBankBin] = useState('970422');
  const [bankName, setBankName] = useState('MBBank');
  const [accountNumber, setAccountNumber] = useState('0988123456');
  const [accountHolder, setAccountHolder] = useState('TIEM BANH CHUM CHUM');
  const [qrPrefix, setQrPrefix] = useState('CCB');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [testAmount, setTestAmount] = useState('50000');
  const [secondaryDisplayEnabled, setSecondaryDisplayEnabledState] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');

  useEffect(() => {
    setSecondaryDisplayEnabledState(isSecondaryDisplayEnabled());
    if (typeof window !== 'undefined') {
      setWebhookUrl(`${window.location.origin}/api/pos/payments/webhook`);
    }
  }, []);

  useEffect(() => {
    async function loadSettings() {
      setLoading(true);
      try {
        const res = await fetch('/api/pos/payment-settings');
        if (res.ok) {
          const data: PosPaymentSettings = await res.json();
          if (data) {
            setBankBin(data.BankBin || '970422');
            setBankName(data.BankName || 'MBBank');
            setAccountNumber(data.AccountNumber || '');
            setAccountHolder(data.AccountHolder || '');
            setQrPrefix(data.QrPrefix || 'CCB');
            setWebhookSecret(data.WebhookSecret || '');
          }
        }
      } catch (err) {
        console.error('Failed to load payment settings:', err);
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, []);

  const handleSelectBank = (bin: string) => {
    setBankBin(bin);
    const found = VIETNAM_BANKS.find((b) => b.bin === bin);
    if (found) {
      setBankName(found.shortName);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountNumber.trim()) {
      toast('Vui lòng nhập số tài khoản ngân hàng', 'error');
      return;
    }
    if (!accountHolder.trim()) {
      toast('Vui lòng nhập tên chủ tài khoản', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/pos/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          BankBin: bankBin.trim(),
          BankName: bankName.trim(),
          AccountNumber: accountNumber.trim(),
          AccountHolder: accountHolder.trim().toUpperCase(),
          QrPrefix: qrPrefix.trim().toUpperCase() || 'CCB',
          WebhookSecret: webhookSecret.trim(),
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast('Đã lưu cấu hình tài khoản VietQR thành công!', 'success');
      } else if (res.status === 401) {
        toast('Phiên đăng nhập đã hết hạn — tải lại trang (F5) và đăng nhập lại', 'error');
      } else {
        toast(data?.error || `Lỗi lưu cấu hình (HTTP ${res.status})`, 'error');
      }
    } catch (err: any) {
      toast('Không gửi được tới máy chủ: ' + (err?.message || 'lỗi mạng'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyWebhookUrl = () => {
    if (!webhookUrl) return;
    navigator.clipboard.writeText(webhookUrl);
    setCopiedUrl(true);
    toast('Đã sao chép đường dẫn Webhook vào bộ nhớ tạm!', 'success');
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    try {
      const res = await fetch('/api/pos/payments/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transferType: 'in',
          transferAmount: 10000,
          content: `${qrPrefix || 'CCB'} TEST1234`,
          referenceCode: `TEST_${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast('Kết nối Webhook thành công! ' + (data.message || ''), 'success');
      } else {
        toast('Webhook đã nhận dữ liệu: ' + (data.message || 'Chưa có đơn chờ khớp'), 'info');
      }
    } catch {
      toast('Lỗi gửi yêu cầu tới Webhook', 'error');
    } finally {
      setTestingWebhook(false);
    }
  };

  // Preview VietQR Url
  const cleanAccountHolder = accountHolder.trim().toUpperCase();
  const cleanTestContent = `${qrPrefix || 'CCB'} TEST1234`;
  const previewVietQrUrl = `https://img.vietqr.io/image/${bankBin}-${accountNumber}-compact2.png?amount=${
    testAmount || '50000'
  }&addInfo=${encodeURIComponent(cleanTestContent)}&accountName=${encodeURIComponent(
    cleanAccountHolder
  )}`;

  // Các phương án tự xác nhận chuyển khoản (biến động số dư)
  const SOLUTIONS: { name: string; tag: string; desc: string; cost: string; delay: string; setup: string; recommended?: boolean }[] = [
    {
      name: 'SePay.vn',
      tag: 'Tự động 100%',
      desc: 'Kết nối trực tiếp tài khoản ngân hàng của tiệm (MB, Vietcombank, Techcombank, ACB, VPBank...). Tiền vào là POS tự xác nhận.',
      cost: 'Miễn phí 100 GD đầu, sau đó ~69k/tháng',
      delay: '1 – 3 giây',
      setup: 'Đăng ký SePay.vn → thêm tài khoản ngân hàng → tạo Webhook với URL ở trên.',
      recommended: true,
    },
    {
      name: 'Casso.vn',
      tag: 'Open Banking API',
      desc: 'Đồng bộ lịch sử giao dịch ngân hàng và gửi Webhook về POS theo cú pháp mã đơn.',
      cost: 'Từ 110.000đ/tháng',
      delay: '2 – 5 giây',
      setup: 'Đăng ký Casso.vn → đồng bộ tài khoản ngân hàng → cài Webhook URL của tiệm.',
    },
    {
      name: 'PayOS.vn',
      tag: 'Kênh VietQR miễn phí',
      desc: 'Cổng kết nối thanh toán VietQR, không mất phí giao dịch hàng tháng. Hỗ trợ MB, TPB, OCB...',
      cost: 'Miễn phí',
      delay: '1 – 2 giây',
      setup: 'Đăng ký payOS.vn → tạo kênh thanh toán VietQR → dán Webhook URL.',
    },
    {
      name: 'Loa báo thanh toán (Soundbox)',
      tag: 'Thiết bị tại quầy',
      desc: 'Loa 4G/Wifi đặt tại quầy (SePay Soundbox, MB Loa Thần Tài) đọc to số tiền vừa nhận. Không thể làm giả bill.',
      cost: 'Mua thiết bị',
      delay: 'Tức thì',
      setup: 'Phù hợp khi quán đông khách — thu ngân nghe loa rồi xác nhận đơn.',
    },
    {
      name: 'App chuyển tiếp Android',
      tag: 'MacroDroid / Tasker',
      desc: 'App bắt thông báo ngân hàng trên điện thoại Android, tự gửi HTTP POST về Webhook tiệm. Cần giữ điện thoại luôn có mạng.',
      cost: 'Miễn phí',
      delay: 'Vài giây',
      setup: 'Tự quản lý 100%, không qua bên thứ 3.',
    },
    {
      name: 'Thu ngân xác nhận thủ công',
      tag: 'Có sẵn trên POS',
      desc: 'Khách chuyển khoản xong, nhân viên kiểm tra rồi bấm "Xác nhận thủ công" trên hộp thoại QR. Cần nhìn kỹ bill.',
      cost: 'Không',
      delay: '—',
      setup: 'Luôn dùng được, làm phương án dự phòng khi mất mạng hoặc chưa có webhook.',
    },
  ];

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className={toolbarCls}>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">Cấu hình ngân hàng & thanh toán VietQR</h2>
          <p className="text-[11px] text-slate-500">
            Tài khoản nhận tiền để tạo mã QR động, tự điền đúng số tiền và nội dung đơn tại quầy thu ngân.
          </p>
        </div>
        <button type="button" onClick={handleSave} disabled={saving || loading} className={btnPrimary}>
          <Icon name="save" />
          {saving ? 'Đang lưu...' : 'Lưu cấu hình'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-4">
        <div className="max-w-5xl mx-auto w-full space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Tài khoản thụ hưởng */}
            <section className="lg:col-span-7 bg-white rounded-lg border border-slate-200">
              <h3 className="px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-2">
                <Icon name="bank" />
                Tài khoản thụ hưởng
              </h3>
              <div className="p-4 space-y-3">
                <div>
                  <label className={labelCls}>Ngân hàng thụ hưởng</label>
                  <select value={bankBin} onChange={(e) => handleSelectBank(e.target.value)} className={fieldCls}>
                    {VIETNAM_BANKS.map((b) => (
                      <option key={b.bin} value={b.bin}>
                        {b.shortName} - {b.fullName} (Mã BIN: {b.bin})
                      </option>
                    ))}
                    <option value="custom">-- Ngân hàng khác (nhập thủ công) --</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Tên ngân hàng (viết tắt)</label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="Ví dụ: MBBank, Vietcombank..."
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Mã BIN ngân hàng (Napas)</label>
                    <input
                      type="text"
                      value={bankBin}
                      onChange={(e) => setBankBin(e.target.value)}
                      placeholder="Ví dụ: 970422"
                      className={`${fieldCls} font-mono`}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>
                    Số tài khoản <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value.replace(/\s+/g, ''))}
                    placeholder="Ví dụ: 0988123456"
                    className={`${fieldCls} font-mono font-semibold`}
                  />
                  <p className="text-[11px] text-slate-400 mt-1">Số tài khoản của cửa hàng để nhận tiền chuyển khoản.</p>
                </div>

                <div>
                  <label className={labelCls}>
                    Tên chủ tài khoản (in hoa không dấu) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={accountHolder}
                    onChange={(e) => setAccountHolder(e.target.value.toUpperCase())}
                    placeholder="Ví dụ: TIEM BANH CHUM CHUM"
                    className={`${fieldCls} font-semibold uppercase`}
                  />
                  <p className="text-[11px] text-slate-400 mt-1">Hiển thị khi khách quét mã QR trên ứng dụng ngân hàng.</p>
                </div>

                <div>
                  <label className={labelCls}>Tiền tố nội dung chuyển khoản</label>
                  <input
                    type="text"
                    value={qrPrefix}
                    onChange={(e) => setQrPrefix(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                    placeholder="Ví dụ: CCB"
                    className={`${fieldCls} font-mono font-semibold`}
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Mã đơn <strong>ORD-20261009-0012</strong> → nội dung chuyển khoản tự động:{' '}
                    <strong className="font-mono">{qrPrefix || 'CCB'} ORD-20261009-0012</strong>
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <label className={`${labelCls} flex items-center justify-between`}>
                    <span>Mã bí mật Webhook (tự xác nhận biến động số dư)</span>
                    <span className="text-[10px] text-slate-400">Tuỳ chọn</span>
                  </label>
                  <input
                    type="text"
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    placeholder="Secret key từ dịch vụ đối soát ngân hàng (nếu có)"
                    className={`${fieldCls} font-mono`}
                  />
                </div>
              </div>
            </section>

            {/* Xem trước QR + màn hình phụ */}
            <div className="lg:col-span-5 space-y-4">
              <section className="bg-white rounded-lg border border-slate-200">
                <h3 className="px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-2">
                  <Icon name="qr" />
                  Xem trước mã VietQR
                </h3>
                <div className="p-4 flex flex-col items-center gap-3">
                  <p className="text-[11px] text-slate-500 text-center">
                    Mã QR thật sinh từ cấu hình bên trái — mở app ngân hàng quét thử để kiểm tra.
                  </p>
                  <div className="bg-white p-2 rounded-lg border border-slate-200">
                    {accountNumber ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewVietQrUrl} alt="VietQR Preview" className="w-52 h-52 object-contain" />
                    ) : (
                      <div className="w-52 h-52 flex items-center justify-center text-slate-400 text-xs">
                        Nhập số tài khoản để xem mã
                      </div>
                    )}
                  </div>
                  <dl className="w-full text-xs text-slate-700 divide-y divide-slate-100 border border-slate-200 rounded-md">
                    <div className="flex justify-between px-3 py-1.5">
                      <dt className="text-slate-500">Ngân hàng</dt>
                      <dd className="font-semibold">
                        {bankName} ({bankBin})
                      </dd>
                    </div>
                    <div className="flex justify-between px-3 py-1.5">
                      <dt className="text-slate-500">Số tài khoản</dt>
                      <dd className="font-mono font-semibold">{accountNumber || '—'}</dd>
                    </div>
                    <div className="flex justify-between px-3 py-1.5">
                      <dt className="text-slate-500">Chủ tài khoản</dt>
                      <dd className="font-semibold uppercase">{cleanAccountHolder || '—'}</dd>
                    </div>
                    <div className="flex justify-between px-3 py-1.5">
                      <dt className="text-slate-500">Nội dung mẫu</dt>
                      <dd className="font-mono text-[#a35f2c]">{cleanTestContent}</dd>
                    </div>
                  </dl>
                  <div className="w-full">
                    <label className={labelCls}>Số tiền thử trên mã QR (VNĐ)</label>
                    <input
                      type="number"
                      step="10000"
                      value={testAmount}
                      onChange={(e) => setTestAmount(e.target.value)}
                      className={`${fieldCls} font-mono`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 w-full">
                    Mã theo chuẩn VietQR Napas247 — khách dùng mọi app ngân hàng hoặc ví (MoMo, ZaloPay...) đều quét được.
                  </p>
                </div>
              </section>

              <section className="bg-white rounded-lg border border-slate-200">
                <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-700 flex items-center gap-2">
                    <Icon name="monitor" />
                    Màn hình phụ (2 màn)
                  </h3>
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={secondaryDisplayEnabled}
                      onChange={() => {
                        const next = !secondaryDisplayEnabled;
                        setSecondaryDisplayEnabledState(next);
                        setSecondaryDisplayEnabled(next);
                        toast(next ? 'Đã bật chế độ 2 màn hình cho máy này' : 'Đã tắt chế độ 2 màn hình', 'info');
                      }}
                      className="accent-[#c8773a]"
                    />
                    {secondaryDisplayEnabled ? 'Đang bật' : 'Đang tắt'}
                  </label>
                </div>
                <div className="p-4 space-y-3">
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Khi bật, thu ngân bấm Tiền mặt hoặc Chuyển khoản sẽ tự mở màn hình phụ toàn màn hình (F11). Không mở bàn → hình
                    nền; mở bàn → hóa đơn; QR chỉ hiện khi bấm Chuyển khoản. Cài đặt bật/tắt lưu theo từng máy.
                  </p>
                  <button type="button" onClick={() => openCustomerDisplayWindow()} className={`${btnSecondary} w-full`}>
                    <Icon name="maximize" />
                    Mở thử màn hình phụ
                  </button>
                  <CustomerDisplaySettings />
                </div>
              </section>
            </div>
          </div>

          {/* Tự xác nhận bằng SMS ngân hàng chuyển tiếp từ iPhone */}
          <BankSmsSettings />

          {/* Tự động xác nhận chuyển khoản */}
          <section className="bg-white rounded-lg border border-slate-200">
            <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-700 flex items-center gap-2">
                  <Icon name="link" />
                  Tự động xác nhận chuyển khoản (biến động số dư)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Quầy tự nhận biết khách đã chuyển khoản, tự đóng đơn và in hóa đơn mà không cần mở app ngân hàng.
                </p>
              </div>
              <button type="button" onClick={handleTestWebhook} disabled={testingWebhook} className={btnSecondary}>
                <Icon name="send" />
                {testingWebhook ? 'Đang gửi...' : 'Thử webhook'}
              </button>
            </div>

            <div className="p-4 space-y-4">
              <div>
                <label className={labelCls}>Địa chỉ webhook nhận biến động số dư của tiệm</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl || 'https://pos.chumchumbakery.vn/api/pos/payments/webhook'}
                    className={`${fieldCls} font-mono bg-slate-50 select-all`}
                  />
                  <button type="button" onClick={handleCopyWebhookUrl} className={`${btnSecondary} whitespace-nowrap`}>
                    <Icon name={copiedUrl ? 'check' : 'copy'} />
                    {copiedUrl ? 'Đã chép' : 'Sao chép'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Dán đường dẫn này vào cấu hình Webhook của dịch vụ đối soát (SePay / Casso / PayOS).
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <thead className={theadCls}>
                    <tr className="text-left">
                      <th className={thCls}>Phương án</th>
                      <th className={thCls}>Mô tả</th>
                      <th className={`${thCls} whitespace-nowrap`}>Chi phí</th>
                      <th className={`${thCls} whitespace-nowrap`}>Độ trễ</th>
                      <th className={thCls}>Cách dùng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {SOLUTIONS.map((s) => (
                      <tr key={s.name} className="align-top">
                        <td className="px-3 py-2 min-w-[10rem]">
                          <p className="font-semibold text-slate-800">{s.name}</p>
                          <p className="text-[11px] text-slate-500">{s.tag}</p>
                          {s.recommended && (
                            <span className="mt-1 inline-block">
                              <Badge tone="amber">Khuyên dùng</Badge>
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 min-w-[14rem]">{s.desc}</td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">{s.cost}</td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap font-mono">{s.delay}</td>
                        <td className="px-3 py-2 text-slate-500 min-w-[12rem]">{s.setup}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
