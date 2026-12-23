'use client';

import React, { useState, useEffect } from 'react';
import { useApp } from '@/contexts/AppContext';
import DateInput from '@/components/shared/DateInput';
import { Modal, Spinner, btnPrimary, btnSecondary, fieldCls, labelCls, textareaCls } from '@/components/shared/ui';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function CashOpeningModal({ isOpen, onClose, onSaved }: Props) {
  const { toast } = useApp();
  const [openingDate, setOpeningDate] = useState('2026-01-01');
  const [openingAmount, setOpeningAmount] = useState<number>(0);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      fetch('/api/cash-opening')
        .then((res) => res.json())
        .then((data) => {
          if (data.opening) {
            setOpeningDate(data.opening.OpeningDate || '2026-01-01');
            setOpeningAmount(Number(data.opening.OpeningAmount) || 0);
            setNote(data.opening.Note || '');
          }
        })
        .catch((err) => console.error(err))
        .finally(() => setLoading(false));
    }
  }, [isOpen]);

  const handleAmountChange = (valStr: string) => {
    const cleanStr = valStr.replace(/[^0-9]/g, '');
    const num = Number(cleanStr) || 0;
    setOpeningAmount(num);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/cash-opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          openingDate,
          openingAmount,
          note,
        }),
      });

      if (res.ok) {
        toast('Đã lưu tồn quỹ ban đầu', 'success');
        onSaved();
        onClose();
      } else {
        const d = await res.json();
        toast(d.error || 'Không lưu được tồn quỹ ban đầu', 'error');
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
      title="Tồn quỹ tiền mặt ban đầu"
      subtitle="Số tiền thật trong két khi bắt đầu ghi sổ (TK 111)"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={btnSecondary}>
            Huỷ
          </button>
          <button type="submit" form="cash-opening-form" disabled={saving || loading} className={btnPrimary}>
            {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
        </>
      }
    >
      <form id="cash-opening-form" onSubmit={handleSave} className="p-5 space-y-4">
        {loading ? (
          <div className="py-8 text-[13px]">
            <Spinner />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Ngày chốt *</label>
                <DateInput required value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} className={fieldCls} />
              </div>
              <div>
                <label className={labelCls}>Số tiền (₫) *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={openingAmount === 0 ? '' : openingAmount.toLocaleString('vi-VN')}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  placeholder="0"
                  className={`${fieldCls} text-right font-semibold tabular-nums`}
                />
              </div>
            </div>
            <p className="text-xs text-slate-600">Tồn quỹ = số này + các phiếu thu − các phiếu chi từ ngày chốt trở đi. Phiếu trước ngày chốt không tính.</p>
            <div>
              <label className={labelCls}>Ghi chú</label>
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: tiền trong két chuyển sang từ năm 2025" className={textareaCls} />
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}
