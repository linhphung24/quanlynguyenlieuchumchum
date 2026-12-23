'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { btnPrimary, btnSecondary, fmtMoney, Icon, labelCls, Modal, Spinner, textareaCls } from '@/components/shared/ui';
import { Buyer, BuyerFields, buyerOf, EInvoice, einvoiceApi, invNumber, openInvoicePdf, StatusBadge } from './common';

interface Preview {
  details: { ItemName: string; Quantity: number; UnitName: string; AmountWithoutVATOC: number; VATAmountOC: number }[];
  totals: { TotalAmountWithoutVATOC: number; TotalVATAmountOC: number; TotalAmountOC: number; TotalDiscountAmountOC: number };
}

export function PreviewTable({ preview, vatRate }: { preview: Preview; vatRate: number }) {
  return (
    <table className="w-full text-[13px]">
      <thead className="text-xs text-[#5b4a3b] border-b border-[#ddd0c1]">
        <tr>
          <th className="text-left py-1.5">Hàng hóa</th>
          <th className="text-right py-1.5">SL</th>
          <th className="text-right py-1.5 hidden sm:table-cell">Trước thuế</th>
          <th className="text-right py-1.5 hidden sm:table-cell">Thuế {vatRate}%</th>
          <th className="text-right py-1.5">Thành tiền</th>
        </tr>
      </thead>
      <tbody>
        {preview.details.map((d, i) => (
          <tr key={i} className="border-b border-slate-100">
            <td className="py-1.5 pr-2">{d.ItemName}</td>
            <td className="py-1.5 text-right tabular-nums whitespace-nowrap">
              {d.Quantity} {d.UnitName}
            </td>
            <td className="py-1.5 text-right tabular-nums hidden sm:table-cell">{fmtMoney(d.AmountWithoutVATOC)}</td>
            <td className="py-1.5 text-right tabular-nums hidden sm:table-cell">{fmtMoney(d.VATAmountOC)}</td>
            <td className="py-1.5 text-right tabular-nums">{fmtMoney(d.AmountWithoutVATOC + d.VATAmountOC)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot className="font-semibold">
        <tr>
          <td className="py-1.5" colSpan={2}>
            Cộng{preview.totals.TotalDiscountAmountOC > 0 ? ` (đã trừ chiết khấu ${fmtMoney(preview.totals.TotalDiscountAmountOC)})` : ''}
          </td>
          <td className="py-1.5 text-right tabular-nums hidden sm:table-cell">{fmtMoney(preview.totals.TotalAmountWithoutVATOC)}</td>
          <td className="py-1.5 text-right tabular-nums hidden sm:table-cell">{fmtMoney(preview.totals.TotalVATAmountOC)}</td>
          <td className="py-1.5 text-right tabular-nums">{fmtMoney(preview.totals.TotalAmountOC)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function InvoiceSummary({ inv }: { inv: EInvoice }) {
  return (
    <div className="rounded-lg bg-[#f4efe8] px-3 py-2 text-[13px] space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-800">{invNumber(inv)}</span>
        <StatusBadge inv={inv} />
      </div>
      <div className="text-slate-600">
        {inv.BuyerLegalName || inv.BuyerFullName || 'Khách lẻ'}
        {inv.BuyerTaxCode ? ` · MST ${inv.BuyerTaxCode}` : ''}
      </div>
      <div className="text-slate-600">
        Tổng {fmtMoney(inv.TotalAmount)} ₫ (thuế {fmtMoney(inv.VatAmount)} ₫)
        {inv.IsSandbox ? <span className="ml-1">· bản thử, không gửi thuế</span> : null}
      </div>
      {inv.Status === 'error' && <div className="text-rose-700">{inv.ErrorMessage}</div>}
    </div>
  );
}

/** Lập hóa đơn thay thế (đổi / bổ sung thông tin người mua) cho 1 hóa đơn đã phát hành */
export function ReplaceInvoiceModal({ invoice, onClose, onDone }: { invoice: EInvoice; onClose: () => void; onDone: (inv: EInvoice) => void }) {
  const { toast } = useApp();
  const [buyer, setBuyer] = useState<Buyer>(buyerOf(invoice));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!confirm(`Lập hóa đơn THAY THẾ cho hóa đơn ${invNumber(invoice)}? Hóa đơn cũ sẽ bị thay thế, không dùng được nữa.`)) return;
    setBusy(true);
    try {
      const r = await einvoiceApi<{ invoice: EInvoice }>(`/api/einvoices/${invoice.Id}`, { method: 'POST', body: { action: 'replace', buyer, note } });
      if (r.invoice?.Status === 'published') toast(`Đã phát hành hóa đơn thay thế số ${r.invoice.InvNo}`, 'success');
      else toast(`Hóa đơn thay thế chưa phát hành được: ${r.invoice?.ErrorMessage || r.invoice?.Status}`, 'error');
      onDone(r.invoice);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Xuất hóa đơn thay thế"
      subtitle={`Thay cho ${invNumber(invoice)}${invoice.SourceCode ? `, đơn ${invoice.SourceCode}` : ''}`}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnPrimary} onClick={submit} disabled={busy}>
            <Icon name="send" /> {busy ? 'Đang phát hành...' : 'Phát hành thay thế'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4">
        <InvoiceSummary inv={invoice} />
        <p className="text-xs text-slate-600">
          Hóa đơn đã phát hành không sửa được. Hóa đơn thay thế giữ nguyên hàng hóa và số tiền, chỉ đổi thông tin người mua.
        </p>
        <BuyerFields value={buyer} onChange={setBuyer} />
        <div>
          <label className={labelCls}>Lý do thay thế</label>
          <textarea className={textareaCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bỏ trống: “Khách yêu cầu xuất hóa đơn đơn vị (bổ sung thông tin người mua)”" />
        </div>
      </div>
    </Modal>
  );
}

/** Hóa đơn điện tử cho 1 đơn POS / đơn chat: xem hóa đơn đã có, phát hành, phát hành lại khi lỗi, xuất thay thế */
export default function IssueEInvoiceModal({
  sourceType,
  sourceId,
  onClose,
  onChanged,
}: {
  sourceType: 'pos' | 'chat';
  sourceId: number;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { toast, hasPermission } = useApp();
  const canCreate = hasPermission('Menu_EInvoices', 'create');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [buyer, setBuyer] = useState<Buyer>({});
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await einvoiceApi(`/api/einvoices/source?type=${sourceType}&id=${sourceId}`);
      setData(d);
      setBuyer(d.current ? buyerOf(d.current) : d.source?.buyer || {});
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [sourceType, sourceId, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const current: EInvoice | null = data?.current || null;
  const canIssue = canCreate && data?.enabled && data?.source && (!current || current.Status === 'error');

  const issue = async () => {
    setBusy(true);
    try {
      const r = current
        ? await einvoiceApi<{ invoice: EInvoice }>(`/api/einvoices/${current.Id}`, { method: 'POST', body: { action: 'retry', buyer } })
        : await einvoiceApi<{ invoice: EInvoice }>('/api/einvoices', { method: 'POST', body: { source: sourceType, sourceId, buyer } });
      if (r.invoice?.Status === 'published') toast(`Đã phát hành hóa đơn số ${r.invoice.InvNo}`, 'success');
      else toast(`Chưa phát hành được: ${r.invoice?.ErrorMessage || r.invoice?.Status}`, 'error');
      onChanged?.();
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const view = async () => {
    if (!current) return;
    try {
      await openInvoicePdf(current.Id);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  if (replacing && current) {
    return (
      <ReplaceInvoiceModal
        invoice={current}
        onClose={() => setReplacing(false)}
        onDone={() => {
          setReplacing(false);
          onChanged?.();
          load();
        }}
      />
    );
  }

  return (
    <Modal
      title="Hóa đơn điện tử"
      subtitle={data?.source?.sourceCode ? `Đơn ${data.source.sourceCode}` : undefined}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          {current?.Status === 'published' && (
            <>
              <button className={btnSecondary} onClick={view}>
                <Icon name="eye" /> Xem hóa đơn
              </button>
              {canCreate && !current.ReplacedById && (
                <button className={btnPrimary} onClick={() => setReplacing(true)}>
                  <Icon name="refresh" /> Xuất thay thế (cho công ty)
                </button>
              )}
            </>
          )}
          {(current?.Status === 'pending' || current?.Status === 'publishing') && (
            <button className={btnSecondary} onClick={load}>
              <Icon name="refresh" /> Tải lại
            </button>
          )}
          {canIssue && (
            <button className={btnPrimary} onClick={issue} disabled={busy}>
              <Icon name="send" /> {busy ? 'Đang phát hành...' : current ? 'Phát hành lại' : 'Phát hành hóa đơn'}
            </button>
          )}
        </>
      }
    >
      <div className="p-5 space-y-4">
        {loading ? (
          <div className="py-8">
            <Spinner />
          </div>
        ) : !data ? null : (
          <>
            {!data.enabled && (
              <div className="rounded-lg bg-[#ffe7c7] px-3 py-2 text-[13px] text-[#6b3a10]">
                Chưa bật hóa đơn điện tử. Vào Kế toán, trang Hóa đơn điện tử, bấm Cấu hình.
              </div>
            )}
            {current && <InvoiceSummary inv={current} />}
            {data.sourceError && <div className="text-[13px] text-rose-700">{data.sourceError}</div>}
            {canIssue && (
              <>
                <div>
                  <h3 className="text-[13px] font-extrabold mb-2">Người mua</h3>
                  <BuyerFields value={buyer} onChange={setBuyer} />
                  <p className="text-xs text-slate-600 mt-1.5">Khách lẻ không lấy hóa đơn công ty: để trống mã số thuế.</p>
                </div>
              </>
            )}
            {data.preview && (
              <div>
                <h3 className="text-[13px] font-extrabold mb-1">Hàng hóa (giá đã gồm thuế GTGT {data.vatRate}%)</h3>
                <PreviewTable preview={data.preview} vatRate={data.vatRate} />
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
