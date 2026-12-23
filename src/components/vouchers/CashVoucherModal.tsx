'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { CashVoucher, CashVoucherDetail, Supplier } from '@/types';
import { toVietnameseWords } from '@/lib/amountInWords';
import { safeHeaderValue, toLocalDateStr } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import { ACCOUNT_LIST } from '@/lib/accounts';
import { DecimalInput } from '@/components/shared/DecimalInput';
import DateInput from '@/components/shared/DateInput';
import { Icon, Modal, btnPrimary, btnSecondary, fieldCls, fmtMoney, labelCls, rowIconBtnDanger } from '@/components/shared/ui';

interface CashVoucherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  initialType?: 'thu' | 'chi';
  editingVoucher?: CashVoucher | null;
}

export default function CashVoucherModal({
  isOpen,
  onClose,
  onSaved,
  initialType = 'chi',
  editingVoucher = null,
}: CashVoucherModalProps) {
  const { user, toast } = useApp();
  // Id = 0 là phiếu mới được điền sẵn (vd "Trả tiền NCC" ở Sổ công nợ), không phải sửa phiếu có sẵn.
  // Trước đây coi là sửa → PUT /api/cash-vouchers/0 → phiếu không được lưu mà vẫn báo thành công.
  const isEdit = !!editingVoucher?.Id;
  const [type, setType] = useState<'thu' | 'chi'>(initialType);
  const [voucherDate, setVoucherDate] = useState<string>(
    toLocalDateStr(new Date())
  );
  const [code, setCode] = useState<string>('');
  const [partner, setPartner] = useState<string>('');
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [currentDebt, setCurrentDebt] = useState<number | null>(null);
  const [partnerAddress, setPartnerAddress] = useState<string>('');
  const [receiver, setReceiver] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('Tiền mặt');
  const [attachedDocs, setAttachedDocs] = useState<string>('');
  const [note, setNote] = useState<string>('');

  const [details, setDetails] = useState<CashVoucherDetail[]>([
    { Description: '', DebitAccount: '111', CreditAccount: '', Amount: 0 },
  ]);

  const [saving, setSaving] = useState(false);

  // Load suppliers list
  useEffect(() => {
    fetch('/api/suppliers')
      .then((r) => r.json())
      .then((d) => {
        if (d.suppliers) setSuppliers(d.suppliers);
      })
      .catch((err) => console.error(err));
  }, []);

  // Track debt when partner changes
  useEffect(() => {
    if (!partner?.trim()) {
      setCurrentDebt(null);
      return;
    }
    const match = suppliers.find(
      (s) => s.Name.trim().toLowerCase() === partner.trim().toLowerCase()
    );
    if (match) {
      setSupplierId(match.Id);
      if (!partnerAddress && match.Address) setPartnerAddress(match.Address);
      if (!receiver) setReceiver(match.Name);
      fetch(`/api/debts?supplierId=${match.Id}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.detail) setCurrentDebt(d.detail.CuoiKy);
        })
        .catch(() => {});
    } else {
      setSupplierId(null);
      setCurrentDebt(null);
    }
  }, [partner, suppliers, partnerAddress, receiver]);

  // Auto fetch next code when type changes
  const fetchNextCode = async (voucherType: 'thu' | 'chi') => {
    try {
      const res = await fetch(`/api/cash-vouchers/next-code?type=${voucherType}`);
      const data = await res.json();
      if (data.code) setCode(data.code);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    if (isEdit && editingVoucher) {
      setType(editingVoucher.Type);
      setVoucherDate(editingVoucher.VoucherDate);
      setCode(editingVoucher.Code);
      setPartner(editingVoucher.Partner || '');
      setSupplierId(editingVoucher.SupplierId || null);
      setPartnerAddress(editingVoucher.PartnerAddress || '');
      setReceiver(editingVoucher.Receiver || '');
      setReason(editingVoucher.Reason || '');
      setPaymentMethod(editingVoucher.PaymentMethod || 'Tiền mặt');
      setAttachedDocs(editingVoucher.AttachedDocs || '');
      setNote(editingVoucher.Note || '');

      fetch(`/api/cash-vouchers/${editingVoucher.Id}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.details && data.details.length > 0) {
            setDetails(data.details);
          } else {
            setDetails([
              {
                Description: editingVoucher.Reason || '',
                DebitAccount: editingVoucher.Type === 'thu' ? '111' : '',
                CreditAccount: editingVoucher.Type === 'chi' ? '111' : '',
                Amount: editingVoucher.Amount || 0,
              },
            ]);
          }
        })
        .catch((err) => console.error(err));
    } else {
      const pre = editingVoucher; // điền sẵn (có thể null)
      setType(initialType);
      setVoucherDate(pre?.VoucherDate || toLocalDateStr(new Date()));
      setPartner(pre?.Partner || '');
      setSupplierId(pre?.SupplierId || null);
      setCurrentDebt(null);
      setPartnerAddress(pre?.PartnerAddress || '');
      setReceiver(pre?.Receiver || '');
      setReason(pre?.Reason || '');
      setPaymentMethod(pre?.PaymentMethod || 'Tiền mặt');
      setAttachedDocs('');
      setNote('');
      setDetails([
        {
          Description: pre?.Reason || '',
          DebitAccount: initialType === 'thu' ? '111' : '331',
          CreditAccount: initialType === 'thu' ? '131' : '111',
          Amount: pre?.Amount || 0,
        },
      ]);
      fetchNextCode(initialType);
    }
  }, [isOpen, editingVoucher?.Id, initialType]);

  const handleTypeChange = (newType: 'thu' | 'chi') => {
    setType(newType);
    if (!isEdit) {
      fetchNextCode(newType);
      // Swap default accounts
      setDetails((prev) =>
        prev.map((d) => ({
          ...d,
          DebitAccount: newType === 'thu' ? '111' : '331',
          CreditAccount: newType === 'thu' ? '131' : '111',
        }))
      );
    }
  };

  const totalAmount = useMemo(() => {
    return details.reduce((sum, d) => sum + Number(d.Amount || 0), 0);
  }, [details]);

  const handleDetailChange = (index: number, field: keyof CashVoucherDetail, val: any) => {
    const next = [...details];
    next[index] = { ...next[index], [field]: val };
    setDetails(next);
  };

  const addRow = () => {
    setDetails([
      ...details,
      {
        Description: reason,
        DebitAccount: type === 'thu' ? '111' : '331',
        CreditAccount: type === 'thu' ? '131' : '111',
        Amount: 0,
      },
    ]);
  };

  const removeRow = (index: number) => {
    if (details.length <= 1) return;
    setDetails(details.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    const validDetails = details.filter((d) => Number(d.Amount) > 0);
    if (validDetails.length === 0) {
      toast('Nhập số tiền cho ít nhất 1 dòng', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        voucher: {
          Type: type,
          VoucherDate: voucherDate,
          Code: code,
          Partner: partner,
          SupplierId: supplierId,
          PartnerAddress: partnerAddress,
          Receiver: receiver,
          Reason: reason,
          Amount: totalAmount,
          PaymentMethod: paymentMethod,
          AttachedDocs: attachedDocs,
          Note: note,
        },
        details: validDetails.map((d) => ({
          ...d,
          Description: d.Description.trim() || reason || 'Thu/chi tiền mặt',
        })),
      };

      const userName = user?.FullName || user?.Username || 'system';
      const requestPayload = {
        ...payload,
        currentUser: userName,
      };
      const requestHeaders = {
        'Content-Type': 'application/json',
        'x-user': safeHeaderValue(userName, 'system'),
      };

      let res;
      if (isEdit && editingVoucher) {
        res = await fetch(`/api/cash-vouchers/${editingVoucher.Id}`, {
          method: 'PUT',
          headers: requestHeaders,
          body: JSON.stringify(requestPayload),
        });
      } else {
        res = await fetch('/api/cash-vouchers', {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(requestPayload),
        });
      }

      if (!res.ok) {
        const d = await res.json();
        toast(d.error || 'Không lưu được phiếu', 'error');
        return;
      }

      onSaved();
      onClose();
    } catch (err: any) {
      toast(err.message || 'Không kết nối được máy chủ', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const isThu = type === 'thu';
  const name = isThu ? 'phiếu thu' : 'phiếu chi';
  // Phiếu chi TK 331 mà tên không khớp danh mục NCC sẽ nằm ngoài Sổ công nợ
  const outsideDebt = suppliers.length > 0 && !!partner.trim() && !supplierId && details.some((d) => (isThu ? d.CreditAccount : d.DebitAccount) === '331');

  const accountSelect = (index: number, field: 'DebitAccount' | 'CreditAccount', label: string) => {
    const value = details[index][field] || '';
    return (
      <select value={value} onChange={(e) => handleDetailChange(index, field, e.target.value)} className={fieldCls} aria-label={`${label} dòng ${index + 1}`}>
        <option value="">Chọn tài khoản</option>
        {ACCOUNT_LIST.map((acc) => (
          <option key={acc.code} value={acc.code}>
            {acc.code} - {acc.name}
          </option>
        ))}
        {value && !ACCOUNT_LIST.some((a) => a.code === value) && <option value={value}>{value}</option>}
      </select>
    );
  };
  const lineGrid = 'md:grid-cols-[1fr_11.5rem_11.5rem_9rem_2rem]';

  return (
    <Modal
      title={isEdit ? `Sửa ${name} ${code}` : `Lập ${name}`}
      subtitle={`Mẫu ${isThu ? '01-TT' : '02-TT'}, Thông tư 132/2018/TT-BTC`}
      onClose={onClose}
      width="max-w-4xl"
      footer={
        <div className="flex-1 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0">
            <span className="text-xs text-slate-600">Tổng tiền </span>
            <span className="text-lg font-extrabold tabular-nums">{fmtMoney(totalAmount)} ₫</span>
            {totalAmount > 0 && <span className="block text-xs text-slate-600">{toVietnameseWords(totalAmount)}</span>}
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Huỷ
            </button>
            <button type="button" disabled={saving} onClick={handleSave} className={btnPrimary}>
              <Icon name="save" /> {saving ? 'Đang lưu...' : `Lưu ${name}`}
            </button>
          </div>
        </div>
      }
    >
      <div className="p-4 md:p-5 space-y-5">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>Loại phiếu</label>
            <select disabled={isEdit} value={type} onChange={(e) => handleTypeChange(e.target.value as 'thu' | 'chi')} className={fieldCls}>
              <option value="thu">Phiếu thu</option>
              <option value="chi">Phiếu chi</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Số phiếu</label>
            <input type="text" value={code} onChange={(e) => setCode(e.target.value)} className={`${fieldCls} font-semibold tabular-nums`} />
          </div>
          <div>
            <label className={labelCls}>Ngày lập</label>
            <DateInput value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} className={fieldCls} />
          </div>
          <div>
            <label className={labelCls}>Hình thức</label>
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={fieldCls}>
              <option value="Tiền mặt">Tiền mặt</option>
              <option value="Chuyển khoản">Chuyển khoản</option>
              <option value="Thẻ">Thẻ ngân hàng</option>
            </select>
          </div>

          <div className="col-span-2">
            <label className={labelCls}>{isThu ? 'Đối tượng nộp tiền' : 'Nhà cung cấp / đối tượng nhận tiền'}</label>
            <input
              list="voucher-suppliers-datalist"
              type="text"
              value={partner}
              onChange={(e) => setPartner(e.target.value)}
              placeholder="Chọn nhà cung cấp hoặc gõ tên"
              className={fieldCls}
            />
            <datalist id="voucher-suppliers-datalist">
              {suppliers.map((s) => (
                <option key={s.Id} value={s.Name}>
                  {s.Phone ? `SĐT: ${s.Phone}` : ''}
                </option>
              ))}
            </datalist>
            {currentDebt !== null && (
              <p className="mt-1 text-xs text-slate-600">
                {currentDebt < 0 ? 'Đang trả dư' : 'Đang nợ'} <b className="tabular-nums text-[#1a0f07]">{fmtMoney(Math.abs(currentDebt))} ₫</b>
                {currentDebt > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setDetails((prev) => prev.map((d, i) => (i === 0 ? { ...d, Amount: currentDebt, Description: `Thanh toán tiền hàng cho ${partner}` } : d)))
                    }
                    className="ml-2 font-semibold underline underline-offset-2 text-[#1a0f07]"
                  >
                    Điền số nợ vào phiếu
                  </button>
                )}
              </p>
            )}
            {outsideDebt && (
              <p className="mt-1 text-xs text-[#8c1d16]">Tên này chưa có trong danh mục nhà cung cấp nên phiếu không tính vào Sổ công nợ.</p>
            )}
          </div>
          <div>
            <label className={labelCls}>{isThu ? 'Người nộp' : 'Người nhận'}</label>
            <input type="text" value={receiver} onChange={(e) => setReceiver(e.target.value)} placeholder="Họ tên" className={fieldCls} />
          </div>
          <div>
            <label className={labelCls}>Chứng từ kèm theo</label>
            <input type="text" value={attachedDocs} onChange={(e) => setAttachedDocs(e.target.value)} placeholder="VD: HĐ số 0128" className={fieldCls} />
          </div>
          <div className="col-span-2">
            <label className={labelCls}>Địa chỉ</label>
            <input type="text" value={partnerAddress} onChange={(e) => setPartnerAddress(e.target.value)} className={fieldCls} />
          </div>
          <div className="col-span-2">
            <label className={labelCls}>Lý do {isThu ? 'thu' : 'chi'}</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isThu ? 'VD: thu tiền bán hàng' : 'VD: trả tiền nguyên liệu, tiền điện'}
              className={fieldCls}
            />
          </div>
        </div>

        <div>
          <h3 className="text-[13px] font-extrabold mb-2">Định khoản</h3>
          <div className={`hidden md:grid ${lineGrid} gap-2 text-xs font-semibold text-[#5b4a3b] pb-1.5 border-b border-[#ddd0c1]`}>
            <span>Diễn giải</span>
            <span>TK Nợ</span>
            <span>TK Có</span>
            <span className="text-right">Số tiền</span>
            <span />
          </div>
          <div className="divide-y divide-slate-100 md:divide-y-0">
            {details.map((d, index) => (
              <div key={index} className={`grid grid-cols-2 ${lineGrid} gap-2 items-center py-3 md:py-1`}>
                <input
                  type="text"
                  value={d.Description}
                  onChange={(e) => handleDetailChange(index, 'Description', e.target.value)}
                  placeholder={reason || 'Diễn giải'}
                  aria-label={`Diễn giải dòng ${index + 1}`}
                  className={`${fieldCls} col-span-2 md:col-span-1`}
                />
                <div>
                  <span className="md:hidden text-xs text-slate-600">TK Nợ</span>
                  {accountSelect(index, 'DebitAccount', 'TK Nợ')}
                </div>
                <div>
                  <span className="md:hidden text-xs text-slate-600">TK Có</span>
                  {accountSelect(index, 'CreditAccount', 'TK Có')}
                </div>
                <DecimalInput
                  min={0}
                  value={d.Amount}
                  onChange={(val) => handleDetailChange(index, 'Amount', val)}
                  className={`${fieldCls} text-right tabular-nums font-semibold`}
                  placeholder="Số tiền"
                  aria-label={`Số tiền dòng ${index + 1}`}
                />
                <button
                  type="button"
                  onClick={() => removeRow(index)}
                  disabled={details.length <= 1}
                  title="Xoá dòng"
                  aria-label={`Xoá dòng ${index + 1}`}
                  className={`${rowIconBtnDanger} justify-self-start disabled:opacity-30`}
                >
                  <Icon name="trash" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" onClick={addRow} className={`${btnSecondary} mt-2`}>
            <Icon name="plus" /> Thêm dòng
          </button>
        </div>
      </div>
    </Modal>
  );
}
