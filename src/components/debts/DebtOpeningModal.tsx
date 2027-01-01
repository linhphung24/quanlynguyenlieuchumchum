'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { SupplierOpeningDebtItem } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { Modal, SearchInput, Spinner, btnPrimary, btnSecondary, fieldCls, fmtMoney, inputCls, thCls, theadCls } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
import { ceilMoney, fmtDate } from '@/lib/utils';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function DebtOpeningModal({ isOpen, onClose, onSaved }: Props) {
  const { toast } = useApp();
  const [suppliers, setSuppliers] = useState<SupplierOpeningDebtItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [bulkDate, setBulkDate] = useState('2026-01-01');

  // Load suppliers and their opening debt
  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/debts/opening');
      const data = await res.json();
      if (data.suppliers) {
        setSuppliers(data.suppliers);
      }
    } catch (err: any) {
      console.error(err);
      toast('Lỗi khi tải danh sách số dư đầu kỳ', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  const filteredSuppliers = useMemo(() => {
    const kw = foldText(keyword.trim());
    if (!kw) return suppliers;
    return suppliers.filter(
      (s) =>
        foldText(s.SupplierName).includes(kw) ||
        (s.Phone && foldText(s.Phone).includes(kw)) ||
        (s.Address && foldText(s.Address).includes(kw))
    );
  }, [suppliers, keyword]);

  // Overall totals
  const totalOpeningDebt = useMemo(() => {
    return suppliers.reduce((sum, s) => sum + (Number(s.OpeningDebt) || 0), 0);
  }, [suppliers]);

  const countWithOpening = useMemo(() => {
    return suppliers.filter((s) => Number(s.OpeningDebt) !== 0).length;
  }, [suppliers]);

  const handleDebtChange = (supplierId: number, valStr: string) => {
    // Strip non-digits and negative sign
    const cleanStr = valStr.replace(/[^0-9-]/g, '');
    const num = Number(cleanStr) || 0;
    setSuppliers((prev) =>
      prev.map((s) => (s.SupplierId === supplierId ? { ...s, OpeningDebt: num } : s))
    );
  };

  const handleDateChange = (supplierId: number, dateStr: string) => {
    setSuppliers((prev) =>
      prev.map((s) => (s.SupplierId === supplierId ? { ...s, OpeningDate: dateStr } : s))
    );
  };

  const handleNoteChange = (supplierId: number, noteStr: string) => {
    setSuppliers((prev) =>
      prev.map((s) => (s.SupplierId === supplierId ? { ...s, Note: noteStr } : s))
    );
  };

  const handleApplyBulkDate = () => {
    if (!bulkDate) return;
    setSuppliers((prev) => prev.map((s) => ({ ...s, OpeningDate: bulkDate })));
    toast(`Đã đặt ngày ${fmtDate(bulkDate)} cho mọi nhà cung cấp, bấm Lưu tất cả để ghi`, 'info');
  };

  const handleSaveSingle = async (item: SupplierOpeningDebtItem) => {
    try {
      const res = await fetch('/api/debts/opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierId: item.SupplierId,
          openingDebt: item.OpeningDebt,
          openingDate: item.OpeningDate,
          note: item.Note,
        }),
      });
      if (res.ok) {
        toast(`Đã lưu số dư đầu kỳ cho ${item.SupplierName}`, 'success');
        onSaved();
      } else {
        const d = await res.json();
        toast(d.error || 'Không lưu được số dư ban đầu', 'error');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const itemsToSave = suppliers.map((s) => ({
        supplierId: s.SupplierId,
        openingDebt: s.OpeningDebt,
        openingDate: s.OpeningDate || '2026-01-01',
        note: s.Note || '',
      }));

      const res = await fetch('/api/debts/opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: itemsToSave }),
      });

      if (res.ok) {
        toast('Đã lưu số dư ban đầu của mọi nhà cung cấp', 'success');
        onSaved();
        onClose();
      } else {
        const d = await res.json();
        toast(d.error || 'Không lưu được số dư ban đầu', 'error');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      title="Số dư nợ ban đầu"
      subtitle="Tiền tiệm còn nợ từng nhà cung cấp khi bắt đầu dùng phần mềm (TK 331)"
      onClose={onClose}
      width="max-w-5xl"
      footer={
        <div className="flex-1 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px]">
            <b className="tabular-nums">{fmtMoney(totalOpeningDebt)} ₫</b>
            <span className="text-slate-600">
              , {countWithOpening} trên {suppliers.length} nhà cung cấp có số dư
            </span>
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Đóng
            </button>
            <button type="button" onClick={handleSaveAll} disabled={saving || loading} className={btnPrimary}>
              {saving ? 'Đang lưu...' : 'Lưu tất cả'}
            </button>
          </div>
        </div>
      }
    >
      <div className="px-4 md:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <SearchInput value={keyword} onChange={setKeyword} placeholder="Tên, SĐT, địa chỉ" className="w-56" />
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          Ngày chốt chung
          <DateInput value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} className={`${inputCls} w-36`} />
          <button type="button" onClick={handleApplyBulkDate} className={btnSecondary}>
            Đặt cho tất cả
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-16 text-[13px]">
          <Spinner />
        </div>
      ) : filteredSuppliers.length === 0 ? (
        <p className="py-16 text-center text-[13px] text-slate-600">Không có nhà cung cấp nào khớp từ khoá.</p>
      ) : (
        <table className="w-full text-left text-[13px] border-collapse">
          <thead className={`${theadCls} hidden md:table-header-group`}>
            <tr>
              <th className={`${thCls} md:pl-5`}>Nhà cung cấp</th>
              <th className={`${thCls} w-40`}>Ngày chốt</th>
              <th className={`${thCls} w-40 text-right`}>Số dư nợ (₫)</th>
              <th className={`${thCls} w-64`}>Ghi chú</th>
              <th className={`${thCls} w-20`}>
                <span className="sr-only">Lưu</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredSuppliers.map((s) => (
              <tr key={s.SupplierId} className="grid grid-cols-2 gap-2 px-4 py-3 md:table-row md:p-0">
                <td className="col-span-2 md:px-3 md:pl-5 md:py-2">
                  <span className="font-semibold">{s.SupplierName}</span>
                  {(s.Phone || s.Address) && <span className="block text-xs text-slate-500 md:max-w-xs truncate">{[s.Phone, s.Address].filter(Boolean).join(' · ')}</span>}
                </td>
                <td className="md:px-3 md:py-2">
                  <DateInput value={s.OpeningDate || '2026-01-01'} onChange={(e) => handleDateChange(s.SupplierId, e.target.value)} className={fieldCls} />
                </td>
                <td className="md:px-3 md:py-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(s.OpeningDebt) ? ceilMoney(Number(s.OpeningDebt)).toLocaleString('vi-VN') : ''}
                    onChange={(e) => handleDebtChange(s.SupplierId, e.target.value)}
                    placeholder="0"
                    aria-label={`Số dư nợ ${s.SupplierName}`}
                    className={`${fieldCls} text-right tabular-nums font-semibold`}
                  />
                </td>
                <td className="md:px-3 md:py-2">
                  <input
                    type="text"
                    value={s.Note || ''}
                    onChange={(e) => handleNoteChange(s.SupplierId, e.target.value)}
                    placeholder="Ghi chú"
                    aria-label={`Ghi chú ${s.SupplierName}`}
                    className={fieldCls}
                  />
                </td>
                <td className="md:px-3 md:py-2">
                  <button type="button" onClick={() => handleSaveSingle(s)} className={`${btnSecondary} w-full md:w-auto`}>
                    Lưu
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
