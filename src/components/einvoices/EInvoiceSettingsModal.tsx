'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { btnPrimary, btnSecondary, fieldCls, Icon, labelCls, Modal, Spinner } from '@/components/shared/ui';
import { einvoiceApi } from './common';

interface Settings {
  enabled: boolean;
  autoPos: boolean;
  invSeries: string;
  invTemplateNo: string;
  signType: number;
  vatRate: number;
  paymentMethodName: string;
}

interface TestResult {
  templates: { InvSeries: string; InvTemplateNo: string; TemplateName: string }[];
  certificates: { serial: string; name: string; expires: string }[];
}

export default function EInvoiceSettingsModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { toast, hasPermission } = useApp();
  const canEdit = hasPermission('Menu_EInvoices', 'edit');
  const [s, setS] = useState<Settings | null>(null);
  const [conn, setConn] = useState<any>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    einvoiceApi('/api/einvoices/settings')
      .then((d) => {
        setS(d.settings);
        setConn(d.connection);
      })
      .catch((e) => toast(e.message, 'error'));
  }, [toast]);

  const runTest = async () => {
    setTesting(true);
    try {
      const d = await einvoiceApi<TestResult & { connection: any }>('/api/einvoices/settings', { method: 'POST', body: { action: 'test' } });
      setTest(d);
      setConn(d.connection);
      toast(`Kết nối meInvoice thành công — ${d.templates.length} mẫu hóa đơn`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!s) return;
    setSaving(true);
    try {
      await einvoiceApi('/api/einvoices/settings', { method: 'PUT', body: s });
      toast('Đã lưu cấu hình hóa đơn điện tử', 'success');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => (p ? { ...p, [k]: v } : p));
  const pickSeries = (series: string) => {
    const t = test?.templates.find((x) => x.InvSeries === series);
    setS((p) => (p ? { ...p, invSeries: series, invTemplateNo: t?.InvTemplateNo || p.invTemplateNo, signType: series.charAt(4) === 'M' ? 5 : 2 } : p));
  };

  return (
    <Modal
      title="Cấu hình hóa đơn điện tử"
      subtitle="MISA meInvoice — ký số từ xa MISA eSign"
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          {canEdit && (
            <button className={btnPrimary} onClick={save} disabled={saving || !s}>
              <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu cấu hình'}
            </button>
          )}
        </>
      }
    >
      {!s ? (
        <div className="py-10">
          <Spinner />
        </div>
      ) : (
        <div className="p-5 space-y-5 text-xs">
          <section className="space-y-2">
            <p className="font-semibold text-slate-700">Kết nối</p>
            {conn?.configured ? (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 space-y-0.5">
                <div>
                  MST: <b>{conn.taxCode}</b> · tài khoản {conn.username}
                </div>
                {conn.sandbox && <div className="text-[#a35f2c]">Đang dùng tài khoản THỬ (sandbox) của MISA — hóa đơn không gửi cơ quan thuế.</div>}
              </div>
            ) : (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                Máy chủ chưa có biến môi trường MEINVOICE_CLIENT_ID / _CLIENT_SECRET / _TAXCODE / _USERNAME / _PASSWORD trong .env.local.
              </div>
            )}
            {canEdit && conn?.configured && (
              <button className={btnSecondary} onClick={runTest} disabled={testing}>
                <Icon name="plug" /> {testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối & tải ký hiệu'}
              </button>
            )}
            {test && (
              <div className="text-slate-600">
                Chứng thư số ký từ xa:{' '}
                {test.certificates.length ? (
                  test.certificates.map((c) => `${c.name} (hết hạn ${new Date(c.expires).toLocaleDateString('vi-VN')})`).join('; ')
                ) : (
                  <span className="text-rose-700">chưa có — chỉ phát hành được hóa đơn máy tính tiền (kiểu ký 5)</span>
                )}
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Ký hiệu hóa đơn</label>
              {test?.templates.length ? (
                <select className={fieldCls} value={s.invSeries} onChange={(e) => pickSeries(e.target.value)} disabled={!canEdit}>
                  <option value="">— Chọn —</option>
                  {test.templates.map((t) => (
                    <option key={t.InvSeries} value={t.InvSeries}>
                      {t.InvSeries} — {t.TemplateName}
                    </option>
                  ))}
                </select>
              ) : (
                <input className={fieldCls} value={s.invSeries} onChange={(e) => set('invSeries', e.target.value.toUpperCase())} placeholder="vd 1C26MAA (bấm Kiểm tra kết nối để chọn)" disabled={!canEdit} />
              )}
              <p className="text-[10px] text-slate-400 mt-1">Ký tự thứ 5: M = hóa đơn máy tính tiền, T = hóa đơn thường. Năm trong ký hiệu MISA tự đổi theo ngày hóa đơn.</p>
            </div>
            <div>
              <label className={labelCls}>Kiểu ký</label>
              <select className={fieldCls} value={s.signType} onChange={(e) => set('signType', Number(e.target.value))} disabled={!canEdit}>
                <option value={5}>5 — Hóa đơn máy tính tiền (không ký số)</option>
                <option value={2}>2 — Ký số từ xa (MISA eSign / HSM)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Thuế suất GTGT (giá bán đã gồm thuế)</label>
              <select className={fieldCls} value={s.vatRate} onChange={(e) => set('vatRate', Number(e.target.value))} disabled={!canEdit}>
                {[8, 10, 5, 0].map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Hình thức thanh toán</label>
              <input className={fieldCls} value={s.paymentMethodName} onChange={(e) => set('paymentMethodName', e.target.value)} disabled={!canEdit} />
            </div>
          </section>

          <section className="space-y-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.enabled} onChange={(e) => set('enabled', e.target.checked)} disabled={!canEdit} />
              <span>Bật hóa đơn điện tử</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.autoPos} onChange={(e) => set('autoPos', e.target.checked)} disabled={!canEdit} />
              <span>Tự phát hành hóa đơn máy tính tiền khi thanh toán đơn POS (tiền mặt, thẻ, chuyển khoản)</span>
            </label>
            <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              Hóa đơn bán lẻ phát hành ngay khi thanh toán. Hóa đơn <b>công ty</b> (thu ngân nhập MST trước khi thanh toán, hoặc khách quét QR trên bill) chờ
              Quản lý / Kế toán / Thủ kho duyệt ở trang <b>Duyệt đơn bán &amp; HĐĐT</b> — nên duyệt trong ngày bán.
            </p>
          </section>
        </div>
      )}
    </Modal>
  );
}
