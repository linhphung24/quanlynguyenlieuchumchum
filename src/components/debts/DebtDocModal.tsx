'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CashVoucher, CashVoucherDetail, CompanyInfo, Invoice, InvoiceDetail, Product, Recipe, SupplierDebtTransaction } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { fmtDate } from '@/lib/utils';
import { Icon, Modal, btnDanger, btnPrimary, btnSecondary, fmtMoney } from '@/components/shared/ui';
import { Tabs } from '@/components/shared/controls';
import InvoiceVoucherModal from '@/components/invoices/InvoiceVoucherModal';
import InvoicePrintModal from '@/components/invoices/InvoicePrintModal';
import { InvoiceLines, StatusBadge, approvedNote } from '@/components/invoices/InvoiceLines';
import CashVoucherModal from '@/components/vouchers/CashVoucherModal';
import VoucherPrintModal from '@/components/vouchers/VoucherPrintModal';
import { VoucherLines } from '@/components/vouchers/VoucherLines';

type Doc =
  | { kind: 'invoice'; head: Invoice; lines: InvoiceDetail[] }
  | { kind: 'voucher'; head: CashVoucher; lines: CashVoucherDetail[] };

async function getJson(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Không kết nối được máy chủ');
  return data;
}

async function fetchDoc(kind: Doc['kind'], id: number): Promise<Doc> {
  if (kind === 'voucher') {
    const d = await getJson(`/api/cash-vouchers/${id}`);
    return { kind, head: d.voucher, lines: d.details || [] };
  }
  const [h, l] = await Promise.all([getJson(`/api/invoices/${id}`), getJson(`/api/invoices/${id}/details`)]);
  return { kind, head: h.invoice, lines: l.details || [] };
}

/**
 * Xem 1 chứng từ của Sổ công nợ và thao tác tại chỗ: sửa, in, bỏ duyệt / duyệt lại (phiếu nhập), xoá.
 * Hộp sửa / in thay chỗ hộp xem (không chồng lên), đóng lại thì về hộp xem.
 */
export default function DebtDocModal({
  tx,
  companyInfo,
  products,
  recipes,
  onProductsUpdated,
  onClose,
  onChanged,
}: {
  tx: SupplierDebtTransaction;
  companyInfo: CompanyInfo | null;
  products: Product[];
  recipes: Recipe[];
  onProductsUpdated: (products: Product[]) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { user, hasPermission, toast } = useApp();
  const canApprove = ['admin', 'manager', 'ketoan', 'accountant'].includes((user?.Role || '').toLowerCase());
  const canDeleteInvoice = hasPermission('Menu_Invoices_Import', 'delete');

  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'read' | 'edit' | 'print'>('read');
  const [tab, setTab] = useState<'items' | 'image'>('items');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setDoc(await fetchDoc(tx.DocKind, tx.DocId));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tx.DocKind, tx.DocId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (view !== 'read' || busy) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, busy, onClose]);

  const saved = () => {
    load();
    onChanged();
    toast(`Đã lưu ${tx.DocCode}, công nợ đã cập nhật`, 'success');
  };

  const setApproval = async (status: 'approved' | 'pending') => {
    const question =
      status === 'approved'
        ? `Duyệt phiếu ${tx.DocCode}? Tồn kho và công nợ sẽ tính phiếu này.`
        : `Bỏ duyệt phiếu ${tx.DocCode}? Phiếu về chờ duyệt, tồn kho và công nợ không tính phiếu này nữa.`;
    if (!confirm(question)) return;
    setBusy(true);
    try {
      await getJson(`/api/invoices/${tx.DocId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      toast(status === 'approved' ? `Đã duyệt ${tx.DocCode}` : `Đã bỏ duyệt ${tx.DocCode}`, 'success');
      onChanged();
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const effect = tx.DocKind === 'invoice' ? 'Tồn kho, lô hàng và công nợ sẽ tính lại.' : 'Sổ quỹ và công nợ sẽ tính lại.';
    if (!confirm(`Xoá hẳn ${tx.DocTypeName.toLowerCase()} ${tx.DocCode}? ${effect}`)) return;
    setBusy(true);
    try {
      await getJson(tx.DocKind === 'invoice' ? `/api/invoices/${tx.DocId}` : `/api/cash-vouchers/${tx.DocId}`, { method: 'DELETE' });
      toast(`Đã xoá ${tx.DocCode}`, 'success');
      onChanged();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  if (doc && view === 'edit') {
    const back = () => setView('read');
    return doc.kind === 'invoice' ? (
      <InvoiceVoucherModal
        isOpen
        onClose={back}
        onSaved={saved}
        initialType={doc.head.Type}
        editingInvoice={doc.head}
        products={products}
        recipes={recipes}
        onProductsUpdated={onProductsUpdated}
      />
    ) : (
      <CashVoucherModal isOpen onClose={back} onSaved={saved} initialType={doc.head.Type} editingVoucher={doc.head} />
    );
  }

  if (doc && view === 'print') {
    const back = () => setView('read');
    return doc.kind === 'invoice' ? (
      <InvoicePrintModal isOpen onClose={back} invoice={doc.head} details={doc.lines} companyInfo={companyInfo} />
    ) : (
      <VoucherPrintModal isOpen onClose={back} voucher={doc.head} details={doc.lines} companyInfo={companyInfo} />
    );
  }

  const invoice = doc?.kind === 'invoice' ? doc.head : null;
  const voucher = doc?.kind === 'voucher' ? doc.head : null;
  const approved = invoice?.ApprovalStatus === 'approved';
  const canDelete = tx.DocKind === 'voucher' || canDeleteInvoice;
  const showImage = tab === 'image' && !!invoice?.ImageUrl;
  const amount = doc ? (invoice ? invoice.TotalAmount : voucher!.Amount) : tx.AmountIncrease || tx.AmountDecrease;

  const facts: [string, React.ReactNode][] = invoice
    ? [
        ['Nhà cung cấp', invoice.Partner],
        ['Diễn giải', invoice.Note],
        ['Người lập', invoice.CreatedBy],
        ['Người duyệt', approved ? approvedNote(invoice) : ''],
      ]
    : voucher
    ? [
        ['Đối tượng', voucher.Partner],
        [voucher.Type === 'thu' ? 'Người nộp' : 'Người nhận', voucher.Receiver !== voucher.Partner ? voucher.Receiver : ''],
        ['Lý do', voucher.Reason],
        ['Hình thức', voucher.PaymentMethod],
        ['Chứng từ kèm theo', voucher.AttachedDocs],
        ['Người lập', voucher.CreatedBy],
      ]
    : [];

  return (
    <Modal
      width="max-w-4xl"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <span className="tabular-nums">{doc?.head.Code || tx.DocCode}</span>
          {invoice && <StatusBadge status={invoice.ApprovalStatus} />}
        </span>
      }
      subtitle={`${tx.DocTypeName} · ${fmtDate((invoice ? invoice.InvDate : voucher?.VoucherDate) || tx.DocDate)} · ${fmtMoney(amount)} ₫`}
      footer={
        doc && (
          <>
            {canDelete && (
              <button onClick={remove} disabled={busy} className={`${btnDanger} mr-auto`}>
                <Icon name="trash" /> Xoá
              </button>
            )}
            {invoice && approved && canApprove && (
              <button onClick={() => setApproval('pending')} disabled={busy} className={btnSecondary}>
                <Icon name="undo" /> Bỏ duyệt
              </button>
            )}
            <button onClick={() => setView('print')} disabled={busy} className={btnSecondary}>
              <Icon name="print" /> In
            </button>
            <button onClick={() => setView('edit')} disabled={busy} className={invoice && !approved && canApprove ? btnSecondary : btnPrimary}>
              <Icon name="edit" /> Sửa
            </button>
            {invoice && !approved && canApprove && (
              <button onClick={() => setApproval('approved')} disabled={busy} className={btnPrimary}>
                <Icon name="check" /> Duyệt
              </button>
            )}
          </>
        )
      }
    >
      {error && (
        <div className="m-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#fbd9d6] px-4 py-3 text-[13px] text-[#8c1d16]">
          {error}
          <button onClick={load} className={btnSecondary}>
            Tải lại
          </button>
        </div>
      )}
      {invoice && !approved && (
        <p className="mx-5 mt-4 rounded-xl bg-[#ffe7c7] px-4 py-2.5 text-[13px] text-[#6b3a10]">
          Phiếu chưa duyệt nên không còn trong sổ công nợ. Đóng hộp này rồi muốn mở lại thì vào Hóa đơn Mua hàng / Kho.
        </p>
      )}
      {doc && (
        <dl className="grid gap-x-6 gap-y-2.5 px-5 py-4 text-[13px] sm:grid-cols-2">
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-[#7a6656]">{label}</dt>
                <dd className="font-medium break-words">{value}</dd>
              </div>
            ))}
        </dl>
      )}
      {invoice?.ImageUrl && (
        <div className="px-3 border-b border-[#efe6db]">
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              ['items', 'Hàng hoá'],
              ['image', 'Ảnh chứng từ gốc'],
            ]}
          />
        </div>
      )}
      {showImage ? (
        <a href={invoice!.ImageUrl} target="_blank" rel="noreferrer" className="block p-4" title="Mở ảnh cỡ đầy đủ">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={invoice!.ImageUrl} alt={`Chứng từ gốc của phiếu ${invoice!.Code}`} className="mx-auto max-h-[60vh] max-w-full rounded-lg object-contain" />
        </a>
      ) : doc?.kind === 'voucher' ? (
        <VoucherLines details={doc.lines} ready />
      ) : (
        !error && <InvoiceLines details={doc?.kind === 'invoice' ? doc.lines : []} ready={!!doc} />
      )}
    </Modal>
  );
}
