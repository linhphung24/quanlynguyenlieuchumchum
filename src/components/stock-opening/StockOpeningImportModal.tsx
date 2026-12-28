'use client';

import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { StockOpeningAdj, Product } from '@/types';
import { parseDecimal, ceilMoney } from '@/lib/utils';
import { suggestProducts } from '@/lib/productMatch';

import { btnPrimary, btnSecondary, Badge, Icon, Modal, fmtMoney, fmtQty } from '@/components/shared/ui';
interface StockOpeningImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (items: StockOpeningAdj[]) => Promise<void>;
  products: Product[];
  period: { month: number; year: number };
}

interface ParsedRow {
  productCode: string;
  productName: string;
  category: string;
  warehouse: string;
  unit: string;
  qty: number;
  costPrice: number;
  voucherCode: string;
  invDate: string;
  batchNo: string;
  expDate: string;
  isValid: boolean;
  error?: string;
}

export default function StockOpeningImportModal({
  isOpen,
  onClose,
  onImport,
  products,
  period,
}: StockOpeningImportModalProps) {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  // Tải file mẫu Excel
  const handleDownloadTemplate = () => {
    const templateData = [
      {
        'Ngày nhập kho': `${String(period.month).padStart(2, '0')}/01/${period.year}`,
        'Số phiếu nhập': 'OPN',
        'Mã hàng': products[0]?.Code || 'NL-001',
        'Tên hàng': products[0]?.Name || 'Bột mì số 8 Baker Choice',
        'Nhóm VTHH': products[0]?.Category || 'Nguyên liệu',
        'Mã kho': 'Kho Nguyên liệu',
        'Số lô': 'L260901',
        'Hạn sử dụng': '2026-12-31',
        'ĐVT': products[0]?.Unit || 'kg',
        'Số lượng tồn': 50.5,
        'Đơn giá tồn': products[0]?.CostPrice || 18500,
      },
      {
        'Ngày nhập kho': `${String(period.month).padStart(2, '0')}/01/${period.year}`,
        'Số phiếu nhập': 'OPN',
        'Mã hàng': products[1]?.Code || 'VL-002',
        'Tên hàng': products[1]?.Name || 'Hộp bánh gato 20cm',
        'Nhóm VTHH': products[1]?.Category || 'Vật liệu',
        'Mã kho': 'Kho Vật liệu',
        'Số lô': '',
        'Hạn sử dụng': '',
        'ĐVT': products[1]?.Unit || 'cái',
        'Số lượng tồn': 100,
        'Đơn giá tồn': products[1]?.CostPrice || 3500,
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TonKhoDauKy');
    XLSX.writeFile(wb, `Mau_Nhap_Ton_Kho_Dau_Ky_MISA_${period.month}_${period.year}.xlsx`);
  };

  // Đọc file Excel tải lên
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setErrorMsg('');

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const data = XLSX.utils.sheet_to_json<any>(ws);

        if (!data || data.length === 0) {
          setErrorMsg('File Excel không có dữ liệu!');
          return;
        }

        const parsed: ParsedRow[] = data.map((item, idx) => {
          // Linh hoạt lấy tên cột
          const name = (
            item['Tên hàng'] ||
            item['Tên sản phẩm'] ||
            item['TenHang'] ||
            item['ProductName'] ||
            ''
          ).toString().trim();

          const code = (
            item['Mã hàng'] ||
            item['Mã sản phẩm'] ||
            item['MaHang'] ||
            item['ProductCode'] ||
            ''
          ).toString().trim();

          const unit = (item['ĐVT'] || item['Đơn vị tính'] || item['Unit'] || 'kg').toString().trim();
          const category = (item['Nhóm VTHH'] || item['Nhóm'] || item['Category'] || 'Nguyên liệu').toString().trim();
          const warehouse = (item['Mã kho'] || item['Kho'] || item['Warehouse'] || 'Kho Tổng').toString().trim();
          const voucherCode = (item['Số phiếu nhập'] || item['Số phiếu'] || 'OPN').toString().trim();
          const invDate = (item['Ngày nhập kho'] || `${period.year}-${String(period.month).padStart(2, '0')}-01`).toString().trim();
          const batchNo = (item['Số lô'] || item['Lô'] || '').toString().trim();
          const expDate = (item['Hạn sử dụng'] || item['HSD'] || '').toString().trim();

          const rawQty = item['Số lượng tồn'] || item['Số lượng'] || item['SL Tồn'] || item['AdjQty'] || 0;
          const qty = parseDecimal(rawQty);

          let isValid = true;
          let error = '';

          if (!name) {
            isValid = false;
            error = 'Thiếu tên hàng';
          } else if (isNaN(qty) || qty <= 0) {
            isValid = false;
            error = 'SL tồn không hợp lệ';
          }

          // Kiểm tra xem có trong danh mục sản phẩm không
          const nameTrim = name.toLowerCase().trim();
          const codeTrim = code.toLowerCase().trim();
          const matchedProd = products.find(
            (p) =>
              (p.Name && p.Name.trim().toLowerCase() === nameTrim) ||
              (codeTrim && p.Code && p.Code.trim().toLowerCase() === codeTrim)
          );

          // Chặn tên không có trong danh mục — nếu không sẽ tạo lô "lạc" không gắn sản phẩm
          if (isValid && !matchedProd) {
            isValid = false;
            const hint = suggestProducts(name, products, 1)[0];
            error = hint
              ? `Không có trong danh mục — có phải "${hint.item.Name}"?`
              : 'Không có trong danh mục — thêm ở Kho hàng & Giá vốn trước';
          }

          const rawPrice = item['Đơn giá tồn'] || item['Đơn giá'] || item['Giá'] || item['CostPrice'] || 0;
          let parsedPrice = parseDecimal(rawPrice);
          if (isNaN(parsedPrice) || parsedPrice < 0) {
            parsedPrice = matchedProd?.CostPrice || 0;
          }

          return {
            productCode: matchedProd?.Code || code,
            productName: matchedProd?.Name || name,
            category: matchedProd?.Category || category,
            warehouse,
            unit: matchedProd?.Unit || unit,
            qty: isNaN(qty) ? 0 : qty,
            costPrice: parsedPrice,
            voucherCode,
            invDate,
            batchNo,
            expDate,
            isValid,
            error,
          };
        });

        setRows(parsed);
      } catch (err: any) {
        setErrorMsg('Không thể đọc file Excel: ' + err.message);
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleExecuteImport = async () => {
    const validRows = rows.filter((r) => r.isValid);
    if (validRows.length === 0) {
      alert('Không có dòng dữ liệu nào hợp lệ để nhập khẩu!');
      return;
    }

    setLoading(true);
    try {
      const itemsToSave: StockOpeningAdj[] = validRows.map((r) => ({
        ProductName: r.productName,
        ProductCode: r.productCode,
        Category: r.category,
        Warehouse: r.warehouse,
        VoucherCode: r.voucherCode,
        InvDate: r.invDate,
        BatchNo: r.batchNo,
        ExpDate: r.expDate || null,
        Unit: r.unit,
        CostPrice: r.costPrice,
        Year: period.year,
        Month: period.month,
        AdjQty: r.qty,
      }));

      await onImport(itemsToSave);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const validCount = rows.filter((r) => r.isValid).length;
  const invalidCount = rows.length - validCount;

  return (
    <Modal
      title="Nhập tồn đầu kỳ từ Excel"
      subtitle={`Tháng ${String(period.month).padStart(2, '0')}/${period.year}`}
      onClose={onClose}
      width="max-w-4xl"
      footer={
        <>
          <span className="mr-auto text-xs text-slate-600">Nhập xong hệ thống tính lại các lô hàng.</span>
          <button type="button" onClick={onClose} className={btnSecondary}>
            Huỷ
          </button>
          <button type="button" disabled={loading || validCount === 0} onClick={handleExecuteImport} className={btnPrimary}>
            {loading ? 'Đang nhập...' : `Nhập ${validCount} dòng`}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-5 text-[13px]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
          <div className="space-y-2">
            <h3 className="font-bold">Chưa có file</h3>
            <p className="text-slate-600">Tải file mẫu, điền số lượng và đơn giá từng mặt hàng.</p>
            <button type="button" onClick={handleDownloadTemplate} className={btnSecondary}>
              <Icon name="download" /> Tải file mẫu
            </button>
          </div>
          <div className="space-y-2">
            <h3 className="font-bold">Đã điền xong</h3>
            <p className="text-slate-600">Chọn file .xlsx hoặc .xls, xem lại rồi mới nhập.</p>
            <input
              type="file"
              accept=".xlsx, .xls"
              onChange={handleFileUpload}
              aria-label="Chọn file Excel tồn đầu kỳ"
              className="block w-full text-[13px] text-slate-600 file:mr-3 file:h-9 file:px-4 file:rounded-lg file:border-0 file:text-[13px] file:font-bold file:bg-[#1a0f07] file:text-white hover:file:bg-[#3a2616] cursor-pointer"
            />
          </div>
        </div>

        {errorMsg && <p role="alert" className="rounded-xl bg-[#fbd9d6] text-[#8c1d16] px-4 py-3">{errorMsg}</p>}

        {rows.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold mr-1">Xem trước {rows.length} dòng</h3>
              <Badge tone="green">{validCount} dòng nhập được</Badge>
              {invalidCount > 0 && <Badge tone="red">{invalidCount} dòng lỗi, sẽ bỏ qua</Badge>}
            </div>
            <div className="border border-[#e6dccf] rounded-xl overflow-auto max-h-72">
              <table className="w-full text-left text-[13px] border-collapse min-w-[40rem]">
                <thead className="bg-[#faf6f1] text-[#5b4a3b] text-xs sticky top-0">
                  <tr>
                    <th className="px-3 py-2 w-12 font-semibold">Dòng</th>
                    <th className="px-3 py-2 font-semibold">Tên hàng</th>
                    <th className="px-3 py-2 w-36 font-semibold">Kho</th>
                    <th className="px-3 py-2 w-28 text-right font-semibold">Tồn</th>
                    <th className="px-3 py-2 w-28 text-right font-semibold">Đơn giá</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {rows.map((r, i) => (
                    <tr key={i} className={r.isValid ? '' : 'bg-[#fbd9d6]/40'}>
                      <td className="px-3 py-2 text-slate-500 align-top">{i + 1}</td>
                      <td className="px-3 py-2">
                        <span className="font-semibold">{r.productName}</span>
                        {r.productCode && <span className="block text-xs text-slate-500">{r.productCode}</span>}
                        {!r.isValid && <span className="block text-xs text-[#8c1d16]">{r.error || 'Dòng lỗi'}</span>}
                      </td>
                      <td className="px-3 py-2 text-slate-600 align-top">{r.warehouse}</td>
                      <td className="px-3 py-2 text-right tabular-nums align-top whitespace-nowrap">
                        <b>{fmtQty(r.qty)}</b> {r.unit}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums align-top text-slate-600">{r.costPrice ? fmtMoney(r.costPrice) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
