'use client';

import React, { useState, useRef } from 'react';
import { foldText } from '@/lib/searchText';
import * as XLSX from 'xlsx';
import { fmtPrice } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import { Badge, Icon, Modal, SearchInput, btnPrimary, btnSecondary, tdCls, thCls, theadCls } from '@/components/shared/ui';

interface PosMenuImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface ParsedMenuItemRow {
  index: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  costPrice: number;
  barcode: string;
  description: string;
  isActive: boolean;
  isValid: boolean;
  warnings: string[];
}

export default function PosMenuImportModal({
  isOpen,
  onClose,
  onSuccess,
}: PosMenuImportModalProps) {
  const { toast } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedMenuItemRow[]>([]);
  const [overwrite, setOverwrite] = useState(false);
  const [autoGenCode, setAutoGenCode] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchPreview, setSearchPreview] = useState('');

  if (!isOpen) return null;

  // 1. Tải file mẫu Excel chuẩn
  const handleDownloadTemplate = () => {
    const templateData = [
      {
        'Mã món': 'BM001',
        'Tên món': 'Bánh Mì Hoa Cúc Chum Chum',
        'Nhóm / Danh mục': 'Bánh tươi & Mì',
        'Đơn vị tính': 'ổ',
        'Giá bán': 65000,
        'Giá vốn ước tính': 28000,
        'Mã vạch / Barcode': '8936001001',
        'Mô tả': 'Bánh mì hoa cúc thơm mùi bơ Pháp và hoa cam tự nhiên',
        'Trạng thái': 1,
      },
      {
        'Mã món': 'BM002',
        'Tên món': 'Bánh Croissant Bơ Pháp',
        'Nhóm / Danh mục': 'Bánh tươi & Mì',
        'Đơn vị tính': 'cái',
        'Giá bán': 35000,
        'Giá vốn ước tính': 15000,
        'Mã vạch / Barcode': '8936001002',
        'Mô tả': 'Bánh sừng bò ngàn lớp giòn rụm, đẫm bơ cao cấp',
        'Trạng thái': 1,
      },
      {
        'Mã món': 'BN001',
        'Tên món': 'Bánh Su Kem Vani (Hộp 6 cái)',
        'Nhóm / Danh mục': 'Bánh ngọt',
        'Đơn vị tính': 'hộp',
        'Giá bán': 45000,
        'Giá vốn ước tính': 20000,
        'Mã vạch / Barcode': '8936002001',
        'Mô tả': 'Vỏ su giòn, nhân kem custard vani béo ngậy thanh mát',
        'Trạng thái': 1,
      },
      {
        'Mã món': 'BK001',
        'Tên món': 'Bánh Kem Bắp Mini (Size 12cm)',
        'Nhóm / Danh mục': 'Bánh kem',
        'Đơn vị tính': 'cái',
        'Giá bán': 120000,
        'Giá vốn ước tính': 55000,
        'Mã vạch / Barcode': '8936003001',
        'Mô tả': 'Bánh sinh nhật cốt gato mềm, kem tươi vị bắp thơm dịu',
        'Trạng thái': 1,
      },
      {
        'Mã món': 'CF001',
        'Tên món': 'Cà Phê Muối Kem Béo Chum Chum',
        'Nhóm / Danh mục': 'Cà phê',
        'Đơn vị tính': 'ly',
        'Giá bán': 35000,
        'Giá vốn ước tính': 12000,
        'Mã vạch / Barcode': '',
        'Mô tả': 'Cà phê phin truyền thống phủ lớp kem mặn béo ngậy',
        'Trạng thái': 1,
      },
      {
        'Mã món': 'TR001',
        'Tên món': 'Trà Đào Cam Sả Tươi',
        'Nhóm / Danh mục': 'Trà & Trà sữa',
        'Đơn vị tính': 'ly',
        'Giá bán': 39000,
        'Giá vốn ước tính': 14000,
        'Mã vạch / Barcode': '',
        'Mô tả': 'Trà đào thanh mát với miếng đào giòn và sả thơm',
        'Trạng thái': 1,
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);

    // Cấu hình độ rộng cột cho file mẫu đẹp
    ws['!cols'] = [
      { wch: 14 }, // Mã món
      { wch: 34 }, // Tên món
      { wch: 20 }, // Nhóm
      { wch: 12 }, // ĐVT
      { wch: 14 }, // Giá bán
      { wch: 16 }, // Giá vốn
      { wch: 18 }, // Mã vạch
      { wch: 45 }, // Mô tả
      { wch: 12 }, // Trạng thái
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MenuBanHang');
    XLSX.writeFile(wb, 'Mau_Import_Menu_Ban_Hang_ChumChum.xlsx');
  };

  // 2. Đọc file Excel người dùng chọn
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
          setErrorMsg('File Excel không có dữ liệu hoặc không đúng định dạng!');
          setParsedRows([]);
          return;
        }

        const seenCodes = new Set<string>();

        const rows: ParsedMenuItemRow[] = data.map((item, idx) => {
          // Bắt các tên cột linh hoạt
          const name = String(
            item['Tên món'] ||
            item['Tên món / Đồ uống'] ||
            item['Tên bánh'] ||
            item['Tên sản phẩm'] ||
            item['Tên hàng'] ||
            item['Name'] ||
            item['TenMon'] ||
            ''
          ).trim();

          let code = String(
            item['Mã món'] ||
            item['Mã'] ||
            item['Mã hàng'] ||
            item['Mã SP'] ||
            item['Code'] ||
            item['MaMon'] ||
            ''
          ).trim();

          const category = String(
            item['Nhóm / Danh mục'] ||
            item['Nhóm'] ||
            item['Danh mục'] ||
            item['Nhóm món'] ||
            item['Category'] ||
            item['Loại'] ||
            'Bánh ngọt'
          ).trim();

          const unit = String(
            item['Đơn vị tính'] ||
            item['ĐVT'] ||
            item['Đơn vị'] ||
            item['Unit'] ||
            'cái'
          ).trim();

          const rawPrice = item['Giá bán'] || item['Đơn giá'] || item['Giá'] || item['Price'] || item['SellPrice'] || 0;
          const price = Math.max(0, Number(String(rawPrice).replace(/[^0-9.-]+/g, '')) || 0);

          const rawCost = item['Giá vốn ước tính'] || item['Giá vốn'] || item['CostPrice'] || item['Cost'] || 0;
          const costPrice = Math.max(0, Number(String(rawCost).replace(/[^0-9.-]+/g, '')) || 0);

          const barcode = String(
            item['Mã vạch / Barcode'] ||
            item['Mã vạch'] ||
            item['Barcode'] ||
            ''
          ).trim();

          const description = String(
            item['Mô tả'] ||
            item['Ghi chú'] ||
            item['Description'] ||
            item['Note'] ||
            ''
          ).trim();

          const rawActive = item['Trạng thái'] !== undefined ? item['Trạng thái'] : item['Active'];
          const isActive = rawActive === 0 || rawActive === '0' || rawActive === false || String(rawActive).toLowerCase() === 'ngừng bán'
            ? false
            : true;

          const warnings: string[] = [];
          let isValid = true;

          if (!name) {
            isValid = false;
            warnings.push('Thiếu tên món');
          }

          if (price <= 0) {
            warnings.push('Giá bán 0đ');
          }

          if (!code) {
            if (autoGenCode) {
              code = `MN-${1000 + idx + 1}`;
            } else {
              warnings.push('Chưa có mã món');
            }
          } else {
            if (seenCodes.has(code.toLowerCase())) {
              warnings.push(`Mã trùng trong file: ${code}`);
            }
            seenCodes.add(code.toLowerCase());
          }

          return {
            index: idx + 1,
            code,
            name,
            category,
            unit,
            price,
            costPrice,
            barcode,
            description,
            isActive,
            isValid,
            warnings,
          };
        });

        setParsedRows(rows);
      } catch (err: any) {
        console.error('Lỗi đọc file Excel:', err);
        setErrorMsg('Không thể đọc file: ' + err.message);
      }
    };
    reader.readAsBinaryString(file);
  };

  // 3. Tiến hành gửi API import
  const handleImport = async () => {
    if (parsedRows.length === 0) {
      toast('Vui lòng chọn file Excel có dữ liệu món bán hàng', 'info');
      return;
    }

    const validRows = parsedRows.filter((r) => r.isValid);
    if (validRows.length === 0) {
      toast('Không có dòng dữ liệu nào hợp lệ để nhập', 'error');
      return;
    }

    if (overwrite && !confirm(`CẢNH BÁO QUAN TRỌNG:\nBạn đang chọn chế độ [XÓA SẠCH MENU CŨ].\nToàn bộ danh sách món menu hiện tại sẽ bị xóa sạch và thay thế bằng ${validRows.length} món mới từ file Excel.\n\nBạn có chắc chắn muốn thực hiện?`)) {
      return;
    }

    try {
      setLoading(true);

      const payload = {
        items: validRows.map((r, i) => ({
          Code: r.code,
          Name: r.name,
          Category: r.category,
          Unit: r.unit,
          Price: r.price,
          CostPrice: r.costPrice,
          Barcode: r.barcode,
          Description: r.description,
          IsActive: r.isActive,
          SortOrder: i + 1,
        })),
        overwrite,
      };

      const res = await fetch('/api/pos/menu/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      // Máy chủ quá tải / Nginx timeout trả về trang HTML, không phải JSON
      const data = await res.json().catch(() => ({} as any));

      if (!res.ok) {
        throw new Error(data.error || `Nhập menu thất bại (HTTP ${res.status})`);
      }

      toast(
        `Nhập Menu thành công! Đã thêm ${data.inserted ?? 0} món mới${data.updated > 0 ? `, cập nhật ${data.updated} món` : ''}.`,
        'success'
      );

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Lỗi khi import menu:', err);
      toast(err.message, 'error');
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Preview filtering
  const filteredRows = parsedRows.filter((r) => {
    if (!searchPreview) return true;
    const q = foldText(searchPreview.trim());
    return (
      foldText(r.name).includes(q) ||
      foldText(r.code).includes(q) ||
      foldText(r.category).includes(q)
    );
  });

  const validCount = parsedRows.filter((r) => r.isValid).length;
  const warningCount = parsedRows.filter((r) => r.warnings.length > 0).length;

  const importDisabled = loading || parsedRows.length === 0 || validCount === 0;

  return (
    <Modal
      title="Nhập menu bán hàng từ Excel"
      subtitle="Nhập danh sách món bánh, đồ uống tại quầy từ file Excel (.xlsx, .xls)"
      onClose={onClose}
      width="max-w-5xl"
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <button onClick={onClose} className={btnSecondary}>
            Đóng
          </button>
          <div className="flex items-center gap-3">
            {parsedRows.length > 0 && (
              <span className="text-xs text-slate-500">
                Sẵn sàng nhập <strong className="text-slate-900">{validCount}</strong> món
              </span>
            )}
            <button onClick={handleImport} disabled={importDisabled} className={btnPrimary}>
              <Icon name="import" />
              {loading ? 'Đang nhập dữ liệu...' : `Nhập ${validCount} món`}
            </button>
          </div>
        </div>
      }
    >
      <div className="p-5 space-y-4">
        {/* Hướng dẫn + file mẫu */}
        <div className="border border-slate-200 rounded-md p-3 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">Chuẩn bị dữ liệu</p>
            <p>
              Cột chính: <strong>Mã món</strong>, <strong>Tên món</strong>, <strong>Nhóm / Danh mục</strong>,{' '}
              <strong>Đơn vị tính</strong>, <strong>Giá bán</strong>.
            </p>
            <p>Không nhập mã món thì hệ thống tự sinh (MN-1001, MN-1002...).</p>
          </div>
          <button onClick={handleDownloadTemplate} className={`${btnSecondary} shrink-0`}>
            <Icon name="download" />
            Tải file mẫu Excel
          </button>
        </div>

        {/* Chọn file */}
        <div>
          <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".xlsx, .xls, .csv" className="hidden" />

          {!fileName ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border border-dashed border-slate-300 hover:border-[#c8773a] rounded-md p-8 flex flex-col items-center justify-center cursor-pointer transition-colors hover:bg-[#fdf6ec]/50"
            >
              <span className="text-slate-400 mb-2">
                <Icon name="upload" size={28} />
              </span>
              <p className="text-sm font-semibold text-slate-800">Bấm để chọn file Excel</p>
              <p className="text-xs text-slate-500 mt-1">Hỗ trợ .xlsx, .xls hoặc CSV</p>
            </div>
          ) : (
            <div className="flex items-center justify-between px-3 py-2.5 border border-slate-200 rounded-md">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-[#c8773a]">
                  <Icon name="folder" size={20} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">{fileName}</p>
                  <p className="text-xs text-emerald-600 mt-0.5">Đã nạp {parsedRows.length} dòng dữ liệu từ file</p>
                </div>
              </div>
              <button onClick={() => fileInputRef.current?.click()} className={btnSecondary}>
                Chọn file khác
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mt-3 px-3 py-2 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-md flex items-center gap-2">
              <Icon name="alert" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Tuỳ chọn */}
        {parsedRows.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <label
              className={`flex items-start gap-3 p-3 rounded-md border cursor-pointer transition-colors ${
                overwrite ? 'bg-rose-50 border-rose-300' : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <input
                type="checkbox"
                checked={overwrite}
                onChange={(e) => setOverwrite(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#c8773a]"
              />
              <div>
                <span className={`font-semibold ${overwrite ? 'text-rose-700' : 'text-slate-800'}`}>
                  Xoá toàn bộ món cũ trong Menu trước khi nhập
                </span>
                <p className="text-xs text-slate-500 mt-1">
                  Toàn bộ món hiện có sẽ bị xoá và thay bằng danh sách trong file Excel.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={autoGenCode}
                onChange={(e) => setAutoGenCode(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#c8773a]"
              />
              <div>
                <span className="font-semibold text-slate-800">Tự tạo mã món (MN-XXXX) nếu trống</span>
                <p className="text-xs text-slate-500 mt-1">Dòng chưa có mã món vẫn được nhập, không bị lỗi trùng mã.</p>
              </div>
            </label>
          </div>
        )}

        {/* Xem trước */}
        {parsedRows.length > 0 && (
          <div className="border border-slate-200 rounded-md overflow-hidden flex flex-col">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700">Xem trước</span>
                <Badge>{parsedRows.length} món</Badge>
                <Badge tone="green">{validCount} hợp lệ</Badge>
                {warningCount > 0 && <Badge tone="amber">{warningCount} có cảnh báo</Badge>}
              </div>
              <SearchInput value={searchPreview} onChange={setSearchPreview} placeholder="Tìm tên hoặc mã món..." />
            </div>

            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className={theadCls}>
                  <tr>
                    <th className={`${thCls} text-center w-12`}>#</th>
                    <th className={`${thCls} w-24`}>Mã món</th>
                    <th className={thCls}>Tên món / đồ uống</th>
                    <th className={`${thCls} w-28`}>Danh mục</th>
                    <th className={`${thCls} text-center w-16`}>ĐVT</th>
                    <th className={`${thCls} text-right w-24`}>Giá bán</th>
                    <th className={`${thCls} text-right w-24`}>Giá vốn</th>
                    <th className={`${thCls} text-center w-20`}>Trạng thái</th>
                    <th className={`${thCls} w-36`}>Kiểm tra</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((row) => (
                    <tr key={row.index} className={!row.isValid ? 'bg-rose-50/50' : ''}>
                      <td className={`${tdCls} text-center text-slate-400 tabular-nums text-xs`}>{row.index}</td>
                      <td className={`${tdCls} tabular-nums text-slate-800`}>{row.code}</td>
                      <td className={`${tdCls} text-slate-800`}>
                        <div>{row.name || <span className="text-rose-500 italic">Trống tên món</span>}</div>
                        {row.barcode && <span className="text-xs text-slate-400 tabular-nums">Mã vạch: {row.barcode}</span>}
                      </td>
                      <td className={tdCls}>{row.category}</td>
                      <td className={`${tdCls} text-center`}>{row.unit}</td>
                      <td className={`${tdCls} text-right tabular-nums font-semibold text-slate-800`}>{fmtPrice(row.price)}</td>
                      <td className={`${tdCls} text-right tabular-nums text-slate-500`}>
                        {row.costPrice > 0 ? fmtPrice(row.costPrice) : '-'}
                      </td>
                      <td className={`${tdCls} text-center`}>
                        <Badge tone={row.isActive ? 'green' : 'neutral'}>{row.isActive ? 'Đang bán' : 'Ngừng bán'}</Badge>
                      </td>
                      <td className={tdCls}>
                        {row.warnings.length > 0 ? (
                          <div className="flex flex-col gap-1 items-start">
                            {row.warnings.map((w, wIdx) => (
                              <Badge key={wIdx} tone={w.includes('Thiếu') ? 'red' : 'amber'}>
                                {w}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-emerald-600 text-xs flex items-center gap-1">
                            <Icon name="check" size={12} /> Hợp lệ
                          </span>
                        )}
                      </td>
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
