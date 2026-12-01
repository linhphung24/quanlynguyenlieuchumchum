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
    if (!confirm(`Phát hành hóa đơn ${fmtMoney(total)} đ? Hóa đơn đã phát hành không sửa được.`)) return;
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
      subtitle="Cho đơn sỉ / khách mua ngoài POS và chat — đơn giá đã gồm thuế"
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnPrimary} onClick={submit} disabled={busy || !parsed.length}>
            <Icon name="send" /> {busy ? 'Đang phát hành...' : `Phát hành ${fmtMoney(total)} đ`}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-5 text-xs">
        <div className="w-60">
          <label className={labelCls}>Mã đơn / ghi chú tham chiếu</label>
          <input className={fieldCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="vd đơn sỉ 25/11" />
        </div>

        <div>
          <p className="font-semibold text-slate-700 mb-2">Hàng hóa</p>
          <div className="space-y-1.5">
            <div className="hidden sm:grid grid-cols-[1fr_80px_70px_110px_100px_28px] gap-2 text-[10px] uppercase text-slate-500">
              <span>Tên hàng</span>
              <span>ĐVT</span>
              <span className="text-right">SL</span>
              <span className="text-right">Đơn giá (gồm thuế)</span>
              <span className="text-right">Thành tiền</span>
              <span />
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_80px_70px_110px_100px_28px] gap-2 items-center">
                <input className={fieldCls} value={l.name} onChange={(e) => setLine(i, 'name', e.target.value)} placeholder="Tên hàng" />
                <input className={fieldCls} value={l.unit} onChange={(e) => setLine(i, 'unit', e.target.value)} />
                <input className={`${fieldCls} text-right`} value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} inputMode="decimal" />
                <input className={`${fieldCls} text-right`} value={l.price} onChange={(e) => setLine(i, 'price', e.target.value)} inputMode="numeric" />
                <span className="text-right font-mono">{fmtMoney(Math.round((Number(l.qty.replace(',', '.')) || 0) * (Number(l.price.replace(/[.\s]/g, '')) || 0)))}</span>
                <button className={rowIconBtnDanger} onClick={() => setLines((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : [emptyLine()]))} title="Xoá dòng">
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
          <p className="font-semibold text-slate-700 mb-2">Người mua</p>
          <BuyerFields value={buyer} onChange={setBuyer} />
        </div>

        {preview && (
          <div>
            <p className="font-semibold text-slate-700 mb-1">Xem trước (thuế GTGT {vatRate}%)</p>
            <PreviewTable preview={preview} vatRate={vatRate} />
          </div>
        )}
      </div>
    </Modal>
  );
}
