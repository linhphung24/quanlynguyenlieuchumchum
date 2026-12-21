'use client';

// Phiếu nhập / phiếu thu-chi TK 331 có tên đối tác không khớp NCC nào trong danh mục
// → không vào Sổ công nợ. Hộp này cho gắn từng phiếu vào đúng NCC.

import React, { useEffect, useMemo, useState } from 'react';
import { fmtDate } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import * as ui from '@/components/shared/ui';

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
  const [suppliers, setSuppliers] = useState<{ Id: number; Name: string }[]>([]);
  const [choice, setChoice] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/suppliers')
      .then((r) => r.json())
      .then((d) =>
        setSuppliers(
          (d.suppliers || [])
            .filter((s: any) => s.IsActive !== false)
            .map((s: any) => ({ Id: Number(s.Id), Name: String(s.Name || '').trim() }))
            .sort((a: any, b: any) => a.Name.localeCompare(b.Name, 'vi'))
        )
      )
      .catch(() => {});
  }, []);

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
      subtitle="Tên đối tác không khớp NCC nào trong danh mục nên chưa được tính vào Sổ công nợ"
      onClose={onClose}
      width="max-w-5xl"
    >
      <div className="p-5 space-y-3 overflow-y-auto">
        <p className="text-xs text-[#5b4a3b]">
          Chọn đúng nhà cung cấp rồi bấm <strong>Gắn</strong>. Chỉ đổi tên đối tác + mã NCC của phiếu — không đổi số tiền, hàng hoá, tồn kho.
          Chưa có NCC phù hợp → thêm ở <em>Danh mục Nhà cung cấp</em> rồi mở lại hộp này.
          {total > 0 && (
            <>
              {' '}Tiền hàng nhập đang nằm ngoài công nợ: <strong>{ui.fmtMoney(total)} ₫</strong>.
            </>
          )}
        </p>
        {docs.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#7a6656]">Mọi chứng từ đều đã gắn nhà cung cấp.</div>
        ) : (
          <table className="w-full text-left text-xs border-collapse">
            <thead className={ui.theadCls}>
              <tr>
                <th className={ui.thCls}>Số chứng từ</th>
                <th className={ui.thCls}>Ngày</th>
                <th className={ui.thCls}>Loại</th>
                <th className={ui.thCls}>Đối tác ghi trên phiếu</th>
                <th className={`${ui.thCls} text-right`}>Số tiền</th>
                <th className={ui.thCls}>Gắn vào NCC</th>
                <th className={ui.thCls} />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efe6db]">
              {docs.map((d) => {
                const key = `${d.Kind}-${d.Id}`;
                const suggestedIds = new Set(d.Suggestions.map((s) => s.Id));
                return (
                  <tr key={key}>
                    <td className="px-3 py-2 font-mono font-medium">{d.Code}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{d.DocDate ? fmtDate(d.DocDate) : ''}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{TYPE_LABEL[d.DocType] || d.DocType}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold">{d.Partner || '(trống)'}</div>
                      {d.Description && <div className="text-[11px] text-[#7a6656] truncate max-w-xs">{d.Description}</div>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{ui.fmtMoney(d.Amount)}</td>
                    <td className="px-3 py-2">
                      <select
                        value={choice[key] ?? ''}
                        onChange={(e) => setChoice((c) => ({ ...c, [key]: Number(e.target.value) }))}
                        className={`${ui.inputCls} w-72 max-w-full`}
                      >
                        <option value="">— Chọn nhà cung cấp —</option>
                        {d.Suggestions.length > 0 && (
                          <optgroup label="Gợi ý (tên gần giống)">
                            {d.Suggestions.map((s) => (
                              <option key={s.Id} value={s.Id}>
                                {s.Name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Tất cả nhà cung cấp">
                          {suppliers
                            .filter((s) => !suggestedIds.has(s.Id))
                            .map((s) => (
                              <option key={s.Id} value={s.Id}>
                                {s.Name}
                              </option>
                            ))}
                        </optgroup>
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => link(d)}
                        disabled={!choice[key] || busy !== null}
                        className={ui.btnPrimary}
                      >
                        {busy === key ? 'Đang gắn...' : 'Gắn'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </ui.Modal>
  );
}
