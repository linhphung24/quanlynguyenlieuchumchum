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
      toast(`Kết nối meInvoice thành công, có ${d.templates.length} mẫu hóa đơn`, 'success');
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
      subtitle="MISA meInvoice"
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
        <div className="p-5 space-y-5 text-[13px]">
          <section className="space-y-2">
            <h3 className="font-extrabold">Kết nối</h3>
            {conn?.configured ? (
              <div className="rounded-lg bg-[#f4efe8] px-3 py-2 space-y-0.5">
                <div>
                  MST: <b>{conn.taxCode}</b> · tài khoản {conn.username}
                </div>
                {conn.sandbox && <div className="text-[#6b3a10] font-semibold">Đang dùng tài khoản thử của MISA, hóa đơn không gửi cơ quan thuế.</div>}
              </div>
            ) : (
              <div className="rounded-lg bg-[#fbd9d6] px-3 py-2 text-[#8c1d16]">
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
                  <span className="text-rose-700">chưa có, chỉ phát hành được hóa đơn máy tính tiền (kiểu ký 5)</span>
                )}
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Ký hiệu hóa đơn</label>
              {test?.templates.length ? (
                <select className={fieldCls} value={s.invSeries} onChange={(e) => pickSeries(e.target.value)} disabled={!canEdit}>
                  <option value="">Chọn ký hiệu</option>
                  {test.templates.map((t) => (
                    <option key={t.InvSeries} value={t.InvSeries}>
                      {t.InvSeries} · {t.TemplateName}
                    </option>
                  ))}
                </select>
              ) : (
                <input className={fieldCls} value={s.invSeries} onChange={(e) => set('invSeries', e.target.value.toUpperCase())} placeholder="VD: 1C26MAA" disabled={!canEdit} />
              )}
              <p className="text-xs text-slate-600 mt-1">Ký tự thứ 5 là M: hóa đơn máy tính tiền, là T: hóa đơn thường. Năm trong ký hiệu tự đổi theo ngày hóa đơn.</p>
            </div>
            <div>
              <label className={labelCls}>Kiểu ký</label>
              <select className={fieldCls} value={s.signType} onChange={(e) => set('signType', Number(e.target.value))} disabled={!canEdit}>
                <option value={5}>Hóa đơn máy tính tiền, không ký số (5)</option>
                <option value={2}>Ký số từ xa MISA eSign (2)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Thuế GTGT (đã gồm trong giá)</label>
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
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 w-4 h-4 shrink-0 accent-[#1a0f07]" checked={s.enabled} onChange={(e) => set('enabled', e.target.checked)} disabled={!canEdit} />
              <span>Bật hóa đơn điện tử</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 w-4 h-4 shrink-0 accent-[#1a0f07]" checked={s.autoPos} onChange={(e) => set('autoPos', e.target.checked)} disabled={!canEdit} />
              <span>Tự xuất hóa đơn bán lẻ ngay khi thanh toán tại quầy</span>
            </label>
            <p className="text-xs text-slate-600">
              Hóa đơn công ty (khách cho mã số thuế) không tự xuất mà chờ Quản lý, Kế toán hoặc Thủ kho duyệt ở trang Duyệt đơn bán &amp; HĐĐT, nên duyệt trong
              ngày bán.
            </p>
          </section>
        </div>
      )}
    </Modal>
  );
}
