'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { StockOpeningAdj, Product } from '@/types';
import { DecimalInput } from '@/components/shared/DecimalInput';
import { parseDecimal, ceilMoney } from '@/lib/utils';

import { fieldCls, labelCls, btnPrimary, btnSecondary, Modal, fmtMoney } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
interface StockOpeningModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (item: StockOpeningAdj, andContinue?: boolean) => Promise<boolean>;
  editingItem: StockOpeningAdj | null;
  products: Product[];
  period: { month: number; year: number };
}

export default function StockOpeningModal({
  isOpen,
  onClose,
  onSave,
  editingItem,
  products,
  period,
}: StockOpeningModalProps) {
  const [productSearch, setProductSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const [invDate, setInvDate] = useState('');
  const [voucherCode, setVoucherCode] = useState('OPN');
  const [warehouse, setWarehouse] = useState('Kho Tổng');
  const [batchNo, setBatchNo] = useState('');
  const [expDate, setExpDate] = useState('');
  const [specification, setSpecification] = useState('');
  const [location, setLocation] = useState('');
  const [unit, setUnit] = useState('kg');
  const [adjQty, setAdjQty] = useState<number | string>(0);
  const [costPrice, setCostPrice] = useState<number | string>(0);
  const [saving, setSaving] = useState(false);

  // Khởi tạo form khi mở modal
  useEffect(() => {
    if (!isOpen) return;

    const defaultDate = `${period.year}-${String(period.month).padStart(2, '0')}-01`;

    if (editingItem) {
      const editNameTrim = (editingItem.ProductName || '').trim().toLowerCase();
      const editCodeTrim = (editingItem.ProductCode || '').trim().toLowerCase();
      const prod = products.find(
        (p) =>
          (p.Name && p.Name.trim().toLowerCase() === editNameTrim) ||
          (editCodeTrim && p.Code && p.Code.trim().toLowerCase() === editCodeTrim)
      );
      setSelectedProduct(prod || null);
      setProductSearch(prod ? prod.Name.trim() : (editingItem.ProductName || '').trim());
      setInvDate(editingItem.InvDate || defaultDate);
      setVoucherCode(editingItem.VoucherCode || 'OPN');
      setWarehouse(editingItem.Warehouse || (prod?.Category === 'Vật liệu' ? 'Kho Vật liệu' : 'Kho Nguyên liệu'));
      setBatchNo(editingItem.BatchNo || '');
      setExpDate(editingItem.ExpDate ? editingItem.ExpDate.substring(0, 10) : '');
      setSpecification(editingItem.Specification || '');
      setLocation(editingItem.Location || '');
      setUnit(editingItem.Unit || prod?.Unit || 'kg');
      setAdjQty(editingItem.AdjQty || 0);
      setCostPrice(
        editingItem.CostPrice !== undefined && editingItem.CostPrice !== null
          ? editingItem.CostPrice
          : (prod?.CostPrice || 0)
      );
    } else {
      resetForm();
    }
  }, [isOpen, editingItem, period, products]);

  const resetForm = () => {
    const defaultDate = `${period.year}-${String(period.month).padStart(2, '0')}-01`;
    setSelectedProduct(null);
    setProductSearch('');
    setInvDate(defaultDate);
    setVoucherCode('OPN');
    setWarehouse('Kho Tổng');
    setBatchNo('');
    setExpDate('');
    setSpecification('');
    setLocation('');
    setUnit('kg');
    setAdjQty(0);
    setCostPrice(0);
  };

  // Lọc sản phẩm theo từ khóa tìm kiếm
  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return products.slice(0, 25);
    const q = foldText(productSearch.trim());
    return products
      .filter(
        (p) =>
          (p.Name && foldText(p.Name).includes(q)) ||
          (p.Code && foldText(p.Code).includes(q))
      )
      .slice(0, 25);
  }, [products, productSearch]);

  const handleSelectProduct = (p: Product) => {
    setSelectedProduct(p);
    setProductSearch(p.Name.trim());
    setUnit(p.Unit || 'kg');
    setWarehouse(p.Category === 'Vật liệu' ? 'Kho Vật liệu' : 'Kho Nguyên liệu');
    if (Number(costPrice) <= 0 && p.CostPrice) {
      setCostPrice(p.CostPrice);
    }
    setIsDropdownOpen(false);
  };

  const handleSubmit = async (andContinue: boolean = false) => {
    const productName = (selectedProduct ? selectedProduct.Name : productSearch).trim();
    if (!productName) {
      alert('Vui lòng chọn hoặc nhập tên Hàng hóa!');
      return;
    }

    const qty = parseDecimal(adjQty);
    if (isNaN(qty) || qty <= 0) {
      alert('Số lượng tồn phải lớn hơn 0!');
      return;
    }

    const price = parseDecimal(costPrice);
    if (isNaN(price) || price < 0) {
      alert('Đơn giá tồn đầu không hợp lệ!');
      return;
    }

    setSaving(true);
    try {
      const itemToSave: StockOpeningAdj = {
        Id: editingItem?.Id,
        ProductName: productName,
        ProductCode: selectedProduct?.Code || editingItem?.ProductCode || '',
        Category: selectedProduct?.Category || editingItem?.Category || 'Nguyên liệu',
        Warehouse: warehouse,
        VoucherCode: voucherCode || 'OPN',
        InvDate: invDate,
        BatchNo: batchNo,
        ExpDate: expDate || null,
        Specification: specification,
        Location: location,
        Unit: selectedProduct?.Unit || unit || 'kg',
        CostPrice: price,
        Year: period.year,
        Month: period.month,
        AdjQty: qty,
      };

      const success = await onSave(itemToSave, andContinue);
      if (success) {
        if (andContinue) {
          resetForm();
        } else {
          onClose();
        }
      }
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      title={editingItem ? 'Sửa tồn đầu kỳ' : 'Khai tồn đầu kỳ'}
      subtitle={`Tháng ${String(period.month).padStart(2, '0')}/${period.year}`}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <button type="button" onClick={onClose} className={btnSecondary}>
            Huỷ
          </button>
          {!editingItem && (
            <button type="button" disabled={saving} onClick={() => handleSubmit(true)} className={btnSecondary}>
              Lưu và khai tiếp
            </button>
          )}
          <button type="button" disabled={saving} onClick={() => handleSubmit(false)} className={btnPrimary}>
            {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4 text-[13px]">
          {/* Hàng hóa */}
          <div className="relative">
            <label className={labelCls}>
              Hàng hóa <span className="text-red-500">*</span>
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    setIsDropdownOpen(true);
                  }}
                  onFocus={() => setIsDropdownOpen(true)}
                  placeholder="Gõ tìm kiếm mã hoặc tên vật tư hàng hóa..."
                  className={fieldCls}
                />
                {selectedProduct && (
                  <span className="absolute right-2.5 top-2 text-xs bg-slate-50 text-slate-900 tabular-nums px-1.5 py-0.5 rounded border border-slate-200">
                    {selectedProduct.Unit}
                  </span>
                )}
              </div>
            </div>

            {/* Dropdown danh sách gợi ý */}
            {isDropdownOpen && filteredProducts.length > 0 && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setIsDropdownOpen(false)}
                />
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-20 max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {filteredProducts.map((p) => (
                    <div
                      key={p.Id}
                      onClick={() => handleSelectProduct(p)}
                      className="p-2.5 hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                    >
                      <div>
                        <div className="font-semibold text-slate-800">{p.Name}</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          Mã: {p.Code || '—'} · {p.Category || 'Nguyên liệu'}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {p.Unit}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Ngày nhập kho & Số phiếu nhập */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>
                Ngày nhập kho
              </label>
              <DateInput
                value={invDate}
                onChange={(e) => setInvDate(e.target.value)}
                className={fieldCls}
              />
            </div>

            <div>
              <label className={labelCls}>
                Số phiếu nhập
              </label>
              <input
                type="text"
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value)}
                placeholder="OPN"
                className={fieldCls}
              />
            </div>
          </div>

          {/* Kho */}
          <div>
            <label className={labelCls}>
              Kho <span className="text-red-500">*</span>
            </label>
            <select
              value={warehouse}
              onChange={(e) => setWarehouse(e.target.value)}
              className={fieldCls}
            >
              <option value="Kho Tổng">Kho Tổng (Chính)</option>
              <option value="Kho Nguyên liệu">Kho Nguyên liệu (NL)</option>
              <option value="Kho Vật liệu">Kho Vật liệu & Bao bì (VL)</option>
              <option value="Kho Bánh">Kho Thành phẩm / Bánh (TP)</option>
            </select>
          </div>

          {/* Số lô, Hạn sử dụng, Mã quy cách, Vị trí */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>
                Số lô
              </label>
              <input
                type="text"
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="Lô hàng..."
                className={fieldCls}
              />
            </div>

            <div>
              <label className={labelCls}>
                Hạn sử dụng
              </label>
              <DateInput
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className={fieldCls}
              />
            </div>

            <div>
              <label className={labelCls}>
                Mã quy cách
              </label>
              <input
                type="text"
                value={specification}
                onChange={(e) => setSpecification(e.target.value)}
                placeholder="vd: Thùng 25kg..."
                className={fieldCls}
              />
            </div>

            <div>
              <label className={labelCls}>
                Vị trí
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Kệ A1, Tủ mát..."
                className={fieldCls}
              />
            </div>
          </div>

          {/* Đơn vị tính & Số lượng tồn & Đơn giá tồn đầu & Thành tiền */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#f4efe8] p-4 rounded-xl">
            <div>
              <label className={labelCls}>
                Đơn vị tính
              </label>
              <input
                type="text"
                readOnly
                tabIndex={-1}
                value={unit}
                title="Đơn vị tính mặc định theo danh mục sản phẩm (không thể chỉnh sửa)"
                className={`${fieldCls} !bg-[#f7f2ec] cursor-not-allowed`}
              />
            </div>

            <div>
              <label className={labelCls}>
                Số lượng tồn <span className="text-red-500">*</span>
              </label>
              <DecimalInput
                min={0}
                value={adjQty}
                onChange={(val, raw) => setAdjQty(raw)}
                className={`${fieldCls} text-right font-bold !border-[#c8773a]`}
                placeholder="0"
              />
            </div>

            <div>
              <label className={labelCls}>
                Đơn giá tồn đầu (₫)
              </label>
              <DecimalInput
                min={0}
                value={costPrice}
                onChange={(val, raw) => setCostPrice(raw)}
                placeholder="0"
                className={`${fieldCls} text-right`}
              />
            </div>

            <div>
              <label className={labelCls}>
                Thành tiền tồn đầu (₫)
              </label>
              <div className="h-9 flex items-center justify-end text-base font-extrabold tabular-nums">
                {fmtMoney(parseDecimal(adjQty) * parseDecimal(costPrice))}
              </div>
            </div>
          </div>
      </div>
    </Modal>
  );
}
