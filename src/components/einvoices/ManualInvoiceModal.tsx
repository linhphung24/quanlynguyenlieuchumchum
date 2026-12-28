'use client';

import React, { useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { btnPrimary, btnSecondary, fieldCls, fmtMoney, Icon, labelCls, Modal, rowIconBtnDanger } from '@/components/shared/ui';
import { buildInvoiceData } from '@/lib/einvoice/build';
import { Buyer, BuyerFields, EInvoice, einvoiceApi } from './common';
import { PreviewTable } from './IssueEInvoiceModal';

interface Line {
  name: string;
  unit: string;
  qty: string;
  price: string;
}

const emptyLine = (): Line => ({ name: '', unit: 'Cái', qty: '1', price: '' });

/** Lập hóa đơn tay (đơn sỉ, khách công ty mua ngoài POS / chat). Đơn giá nhập là giá ĐÃ gồm thuế. */
export default function ManualInvoiceModal({ vatRate, onClose, onDone }: { vatRate: number; onClose: () => void; onDone: (inv: EInvoice) => void }) {
  const { toast } = useApp();
  const [code, setCode] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [buyer, setBuyer] = useState<Buyer>({});
  const [busy, setBusy] = useState(false);

  const parsed = lines
    .map((l) => ({ name: l.name.trim(), unit: l.unit.trim(), qty: Number(l.qty.replace(',', '.')) || 0, price: Number(l.price.replace(/[.\s]/g, '')) || 0 }))
    .filter((l) => l.name && l.qty > 0);
  const total = parsed.reduce((s, l) => s + Math.round(l.qty * l.price), 0);
  const preview = useMemo(() => {
    try {
      return parsed.length ? buildInvoiceData(parsed, total, vatRate) : null;
    } catch {
      return null;
    }
  }, [JSON.stringify(parsed), total, vatRate]); // eslint-disable-line react-hooks/exhaustive-deps

  const setLine = (i: number, k: keyof Line, v: string) => setLines((p) => p.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const submit = async () => {
    if (!parsed.length) return toast('Nhập ít nhất 1 dòng hàng có tên và số lượng', 'error');
    if (!confirm(`Phát hành hóa đơn ${fmtMoney(total)} ₫? Hóa đơn đã phát hành không sửa được.`)) return;
    setBusy(true);
    try {
      const r = await einvoiceApi<{ invoice: EInvoice }>('/api/einvoices', { method: 'POST', body: { source: 'manual', code, lines: parsed, buyer } });
      if (r.invoice?.Status === 'published') toast(`Đã phát hành hóa đơn số ${r.invoice.InvNo}`, 'success');
      else toast(`Chưa phát hành được: ${r.invoice?.ErrorMessage || r.invoice?.Status}`, 'error');
      onDone(r.invoice);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Lập hóa đơn"
      subtitle="Cho đơn sỉ và khách mua ngoài quầy. Đơn giá đã gồm thuế"
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnPrimary} onClick={submit} disabled={busy || !parsed.length}>
            <Icon name="send" /> {busy ? 'Đang phát hành...' : `Phát hành ${fmtMoney(total)} ₫`}
          </button>
        </>
      }
    >
      <div className="p-4 md:p-5 space-y-5 text-[13px]">
        <div className="sm:w-60">
          <label className={labelCls}>Mã đơn hoặc ghi chú</label>
          <input className={fieldCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: đơn sỉ 25/11" />
        </div>

        <div>
          <h3 className="font-extrabold mb-2">Hàng hóa</h3>
          <div className="divide-y divide-slate-100 sm:divide-y-0">
            <div className="hidden sm:grid grid-cols-[1fr_80px_70px_110px_110px_32px] gap-2 text-xs font-semibold text-[#5b4a3b] pb-1.5 border-b border-[#ddd0c1]">
              <span>Tên hàng</span>
              <span>ĐVT</span>
              <span className="text-right">SL</span>
              <span className="text-right">Đơn giá</span>
              <span className="text-right">Thành tiền</span>
              <span />
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-3 sm:grid-cols-[1fr_80px_70px_110px_110px_32px] gap-2 items-center py-3 sm:py-1">
                <input className={`${fieldCls} col-span-3 sm:col-span-1`} aria-label={`Tên hàng dòng ${i + 1}`} value={l.name} onChange={(e) => setLine(i, 'name', e.target.value)} placeholder="Tên hàng" />
                <input className={fieldCls} value={l.unit} onChange={(e) => setLine(i, 'unit', e.target.value)} aria-label="Đơn vị tính" placeholder="ĐVT" />
                <input className={`${fieldCls} text-right`} value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} aria-label="Số lượng" placeholder="SL" inputMode="decimal" />
                <input className={`${fieldCls} text-right`} value={l.price} onChange={(e) => setLine(i, 'price', e.target.value)} aria-label="Đơn giá đã gồm thuế" placeholder="Đơn giá" inputMode="numeric" />
                <span className="col-span-2 sm:col-span-1 text-right tabular-nums font-semibold">{fmtMoney(Math.round((Number(l.qty.replace(',', '.')) || 0) * (Number(l.price.replace(/[.\s]/g, '')) || 0)))}</span>
                <button className={`${rowIconBtnDanger} justify-self-end`} aria-label={`Xoá dòng ${i + 1}`} onClick={() => setLines((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : [emptyLine()]))} title="Xoá dòng">
                  <Icon name="trash" />
                </button>
              </div>
            ))}
          </div>
          <button className={`${btnSecondary} mt-2`} onClick={() => setLines((p) => [...p, emptyLine()])}>
            <Icon name="plus" /> Thêm dòng
          </button>
        </div>

        <div>
          <h3 className="font-extrabold mb-2">Người mua</h3>
          <BuyerFields value={buyer} onChange={setBuyer} />
        </div>

        {preview && (
          <div>
            <h3 className="font-extrabold mb-1">Xem trước (thuế GTGT {vatRate}%)</h3>
            <PreviewTable preview={preview} vatRate={vatRate} />
          </div>
        )}
      </div>
    </Modal>
  );
}
