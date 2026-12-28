'use client';

// Phiếu nhập / phiếu thu-chi TK 331 có tên đối tác không khớp NCC nào trong danh mục
// → không vào Sổ công nợ. Hộp này cho gắn từng phiếu vào đúng NCC.

import React, { useEffect, useMemo, useState } from 'react';
import { fmtDate } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import * as ui from '@/components/shared/ui';
import SupplierPicker from '@/components/shared/SupplierPicker';

export interface UnlinkedDoc {
  Kind: 'invoice' | 'voucher';
  Id: number;
  Code: string;
  DocDate: string;
  DocType: string;
  Partner: string;
  Amount: number;
  Description: string;
  Suggestions: { Id: number; Name: string }[];
}

const TYPE_LABEL: Record<string, string> = { in: 'Phiếu nhập', chi: 'Phiếu chi', thu: 'Phiếu thu' };

export default function UnlinkedDocsModal({
  docs,
  onClose,
  onLinked,
}: {
  docs: UnlinkedDoc[];
  onClose: () => void;
  onLinked: () => void;
}) {
  const { toast } = useApp();
  const [choice, setChoice] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);

  // Chọn sẵn gợi ý đầu tiên
  useEffect(() => {
    setChoice((prev) => {
      const next = { ...prev };
      for (const d of docs) {
        const key = `${d.Kind}-${d.Id}`;
        if (next[key] === undefined && d.Suggestions[0]) next[key] = d.Suggestions[0].Id;
      }
      return next;
    });
  }, [docs]);

  const total = useMemo(() => docs.reduce((s, d) => s + (d.DocType === 'in' ? d.Amount : 0), 0), [docs]);

  const link = async (d: UnlinkedDoc) => {
    const key = `${d.Kind}-${d.Id}`;
    const supplierId = choice[key];
    if (!supplierId) {
      toast('Chọn nhà cung cấp trước', 'error');
      return;
    }
    setBusy(key);
    try {
      const res = await fetch('/api/debts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'link', kind: d.Kind, id: d.Id, supplierId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không gắn được nhà cung cấp');
      toast(`Đã gắn ${data.code} vào ${data.newPartner}`, 'success');
      onLinked();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <ui.Modal
      title="Chứng từ chưa gắn nhà cung cấp"
      subtitle={`${docs.length} chứng từ chưa tính vào Sổ công nợ`}
      onClose={onClose}
      width="max-w-5xl"
    >
      <p className="px-4 md:px-5 py-3 text-[13px] text-slate-600">
        Tên ghi trên phiếu không khớp danh mục nhà cung cấp. Chọn đúng nhà cung cấp rồi bấm Gắn, số tiền và hàng hoá giữ nguyên. Chưa có trong danh mục thì thêm ở
        Nhà cung cấp trước.
        {total > 0 && (
          <>
            {' '}
            Tiền hàng nhập chưa tính: <strong className="text-[#1a0f07] tabular-nums">{ui.fmtMoney(total)} ₫</strong>.
          </>
        )}
      </p>
      {docs.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-slate-600">Mọi chứng từ đều đã gắn nhà cung cấp.</p>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-[#ddd0c1]">
          {docs.map((d) => {
            const key = `${d.Kind}-${d.Id}`;
            return (
              <li key={key} className="px-4 md:px-5 py-3 grid md:grid-cols-[1fr_8rem_22rem] gap-x-4 gap-y-2 items-center text-[13px]">
                <div className="min-w-0">
                  <p className="font-semibold">{d.Partner || 'Chưa ghi tên'}</p>
                  <p className="text-xs text-slate-600 truncate">
                    {[TYPE_LABEL[d.DocType] || d.DocType, d.Code, d.DocDate && fmtDate(d.DocDate), d.Description].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <p className="md:text-right tabular-nums font-semibold">{ui.fmtMoney(d.Amount)} ₫</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <SupplierPicker
                      value={choice[key] ?? null}
                      allowAll={false}
                      placeholder="Chọn nhà cung cấp"
                      suggestions={d.Suggestions}
                      onChange={(id) => setChoice((c) => ({ ...c, [key]: id || 0 }))}
                      className="w-full"
                    />
                  </div>
                  <button onClick={() => link(d)} disabled={!choice[key] || busy !== null} className={ui.btnPrimary}>
                    {busy === key ? 'Đang gắn...' : 'Gắn'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </ui.Modal>
  );
}
