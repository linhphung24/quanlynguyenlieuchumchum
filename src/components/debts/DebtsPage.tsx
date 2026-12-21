'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { toLocalDateStr, fmtDate, ceilMoney } from '@/lib/utils';
import {
  SupplierDebtSummary,
  SupplierDebtDetailReport,
  CompanyInfo,
  Product,
  Recipe,
} from '@/types';
import { useApp } from '@/contexts/AppContext';
import DebtPrintModal from './DebtPrintModal';
import DebtOpeningModal from './DebtOpeningModal';
import UnlinkedDocsModal, { UnlinkedDoc } from './UnlinkedDocsModal';
import CashVoucherModal from '@/components/vouchers/CashVoucherModal';
import InvoiceVoucherModal from '@/components/invoices/InvoiceVoucherModal';
import DateInput from '@/components/shared/DateInput';
import * as ui from '@/components/shared/ui';
import { SearchInput } from '@/components/shared/ui';
import SupplierPicker from '@/components/shared/SupplierPicker';

export default function DebtsPage() {
  const { toast } = useApp();

  // Data states
  const [suppliers, setSuppliers] = useState<SupplierDebtSummary[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [detailReport, setDetailReport] = useState<SupplierDebtDetailReport | null>(null);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);

  // Filter states
  const [period, setPeriod] = useState<string>('this_month');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');
  // Lọc 1 NCC: theo mã, hoặc tên trùng (Sổ công nợ gộp các NCC trùng tên vào Id nhỏ nhất)
  const [supplierFilter, setSupplierFilter] = useState<{ id: number; name: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  // Modals
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [debtOpeningModalOpen, setDebtOpeningModalOpen] = useState(false);
  const [cashVoucherOpen, setCashVoucherOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  // Chứng từ chưa gắn NCC (không vào công nợ)
  const [unlinked, setUnlinked] = useState<UnlinkedDoc[]>([]);
  const [unlinkedOpen, setUnlinkedOpen] = useState(false);

  const loadUnlinked = useCallback(() => {
    fetch('/api/debts?unlinked=1')
      .then((r) => r.json())
      .then((d) => setUnlinked(d.docs || []))
      .catch(() => {});
  }, []);

  // KPI Totals from API
  const [kpiTotals, setKpiTotals] = useState({
    totalPayable: 0,
    totalPurchased: 0,
    totalPaid: 0,
    suppliersInDebtCount: 0,
  });

  // Initialize dates
  useEffect(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();

    if (period === 'today') {
      const today = toLocalDateStr(now);
      setFromDate(today);
      setToDate(today);
    } else if (period === 'this_month') {
      const start = toLocalDateStr(new Date(y, m, 1));
      const end = toLocalDateStr(new Date(y, m + 1, 0));
      setFromDate(start);
      setToDate(end);
    } else if (period === 'last_month') {
      const start = toLocalDateStr(new Date(y, m - 1, 1));
      const end = toLocalDateStr(new Date(y, m, 0));
      setFromDate(start);
      setToDate(end);
    } else if (period === 'this_year') {
      const start = toLocalDateStr(new Date(y, 0, 1));
      const end = toLocalDateStr(new Date(y, 11, 31));
      setFromDate(start);
      setToDate(end);
    }
  }, [period]);

  // Load summary
  const loadDebts = useCallback(async () => {
    if (!fromDate || !toDate) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        fromDate,
        toDate,
      });
      if (keyword.trim()) params.set('keyword', keyword.trim());

      const res = await fetch(`/api/debts?${params.toString()}`);
      const data = await res.json();

      if (data.suppliers) {
        setSuppliers(data.suppliers);
        if (data.totals) setKpiTotals(data.totals);

        // Keep current selection or select first
        if (data.suppliers.length > 0) {
          const current = data.suppliers.find((s: SupplierDebtSummary) => s.SupplierId === selectedSupplierId);
          setSelectedSupplierId(current ? current.SupplierId : data.suppliers[0].SupplierId);
        } else {
          setSelectedSupplierId(null);
          setDetailReport(null);
        }
      }
    } catch (err: any) {
      console.error(err);
      toast('Lỗi khi tải dữ liệu công nợ', 'error');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, keyword, selectedSupplierId, toast]);

  // Load detail report when selected supplier changes
  useEffect(() => {
    if (!selectedSupplierId || !fromDate || !toDate) {
      setDetailReport(null);
      return;
    }

    setDetailLoading(true);
    fetch(`/api/debts?supplierId=${selectedSupplierId}&fromDate=${fromDate}&toDate=${toDate}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.detail) {
          setDetailReport(data.detail);
        }
      })
      .catch((err) => console.error(err))
      .finally(() => setDetailLoading(false));
  }, [selectedSupplierId, fromDate, toDate]);

  // Load ancillary data
  useEffect(() => {
    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null));

    fetch('/api/products')
      .then((res) => res.json())
      .then((d) => setProducts(d.products || []));

    fetch('/api/recipes')
      .then((res) => res.json())
      .then((d) => setRecipes(d.recipes || []));
  }, []);

  useEffect(() => {
    if (fromDate && toDate) {
      loadDebts();
    }
  }, [fromDate, toDate, loadDebts]);

  useEffect(() => {
    loadUnlinked();
  }, [loadUnlinked]);

  // Filtered suppliers
  // Sắp xếp theo ngày nhập gần nhất giảm dần (NCC chưa nhập lần nào xuống cuối)
  const filteredSuppliers = useMemo(() => {
    return suppliers
      .filter((s) => !statusFilter || s.Status === statusFilter)
      .filter(
        (s) =>
          !supplierFilter ||
          s.SupplierId === supplierFilter.id ||
          s.SupplierName.trim().toLowerCase() === supplierFilter.name.trim().toLowerCase()
      )
      .sort(
        (a, b) =>
          (b.LastImportDate || '').localeCompare(a.LastImportDate || '') ||
          a.SupplierName.localeCompare(b.SupplierName, 'vi')
      );
  }, [suppliers, statusFilter, supplierFilter]);

  const selectedSupplier = useMemo(() => {
    return suppliers.find((s) => s.SupplierId === selectedSupplierId) || null;
  }, [suppliers, selectedSupplierId]);

  // Export CSV
  const handleExportCSV = () => {
    if (suppliers.length === 0) return;
    const headers = [
      'STT',
      'Tên Nhà Cung Cấp',
      'Điện thoại',
      'Địa chỉ',
      'Dư nợ Đầu Kỳ (đ)',
      'Nhập hàng trong kỳ (đ)',
      'Đã trả trong kỳ (đ)',
      'Dư nợ Cuối Kỳ (đ)',
      'Nhập gần nhất',
      'Trả gần nhất',
      'Trạng thái',
    ];

    const rows = filteredSuppliers.map((s, idx) => [
      idx + 1,
      `"${s.SupplierName.replace(/"/g, '""')}"`,
      `"${s.Phone || ''}"`,
      `"${(s.Address || '').replace(/"/g, '""')}"`,
      s.DauKy,
      s.TangTrongKy,
      s.GiamTrongKy,
      s.CuoiKy,
      s.LastImportDate ? fmtDate(s.LastImportDate) : '',
      s.LastPaymentDate ? fmtDate(s.LastPaymentDate) : '',
      s.Status === 'in_debt' ? 'Còn nợ' : s.Status === 'settled' ? 'Hết nợ' : 'Trả dư',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Bao_Cao_Cong_No_NCC_${fromDate}_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast('Đã xuất báo cáo công nợ ra file Excel thành công', 'success');
  };

  const fmt = (n: number) => ceilMoney(n).toLocaleString('vi-VN');

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-[#f4efe8] text-[#1a0f07] overflow-hidden print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block">
      <div className="print:hidden no-print flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Toolbar */}
        <div className={ui.toolbarCls}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={!selectedSupplier}
              onClick={() => setCashVoucherOpen(true)}
              className="h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 transition-colors disabled:opacity-40"
            >
              <Icon name="pay" />
              Trả tiền NCC
            </button>
            <button disabled={!selectedSupplier} onClick={() => setInvoiceModalOpen(true)} className={btnSecondary}>
              <Icon name="import" />
              Nhập kho
            </button>
            <button onClick={() => setDebtOpeningModalOpen(true)} className={btnSecondary}>
              <Icon name="edit" />
              Số dư đầu kỳ
            </button>

            <div className="h-5 w-px bg-slate-200 mx-1" />

            <button
              disabled={!detailReport || detailReport.Transactions.length === 0}
              onClick={() => setPrintModalOpen(true)}
              title="In biên bản đối soát công nợ"
              className={btnSecondary}
            >
              <Icon name="print" />
              In đối soát
            </button>
            <button onClick={handleExportCSV} title="Xuất Excel" className={btnSecondary}>
              <Icon name="download" />
              Excel
            </button>
            <button
              onClick={() => {
                loadDebts();
                loadUnlinked();
              }}
              title="Nạp lại"
              className={btnIcon}
            >
              <Icon name="refresh" />
            </button>
          </div>

          {/* Bộ lọc */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className={inputCls}>
              <option value="today">Hôm nay</option>
              <option value="this_month">Tháng này</option>
              <option value="last_month">Tháng trước</option>
              <option value="this_year">Năm nay</option>
              <option value="custom">Tùy chọn...</option>
            </select>

            {period === 'custom' && (
              <div className="flex items-center gap-1">
                <DateInput value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
                <span className="text-slate-400">–</span>
                <DateInput value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
              </div>
            )}

            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
              <option value="">Tất cả trạng thái</option>
              <option value="in_debt">Còn nợ</option>
              <option value="settled">Hết nợ</option>
              <option value="overpaid">Trả dư</option>
            </select>

            <SupplierPicker
              value={supplierFilter?.id ?? null}
              onChange={(id, s) => {
                setSupplierFilter(id && s ? { id, name: s.Name } : null);
                if (id && s) {
                  const row = suppliers.find(
                    (x) => x.SupplierId === id || x.SupplierName.trim().toLowerCase() === s.Name.trim().toLowerCase()
                  );
                  if (row) setSelectedSupplierId(row.SupplierId);
                }
              }}
              className="w-56"
            />
            <SearchInput value={keyword} onChange={setKeyword} placeholder="Tìm NCC, SĐT, số phiếu..." className="w-56" />
          </div>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 px-4 md:px-5 pb-3">
          <Kpi label="Còn phải trả" value={`${fmt(kpiTotals.totalPayable)} ₫`} hint="Tổng dư nợ cuối kỳ" tone="text-rose-700" />
          <Kpi label="Tiền hàng nhập trong kỳ" value={`${fmt(kpiTotals.totalPurchased)} ₫`} hint="Từ phiếu nhập kho đã duyệt" tone="text-slate-900" />
          <Kpi label="Đã thanh toán trong kỳ" value={`${fmt(kpiTotals.totalPaid)} ₫`} hint="Qua phiếu chi" tone="text-emerald-700" />
          <Kpi
            label="NCC còn nợ"
            value={
              <>
                {kpiTotals.suppliersInDebtCount}
                <span className="text-xs font-normal text-slate-500"> / {suppliers.length}</span>
              </>
            }
            hint="Dư nợ cuối kỳ > 0"
            tone="text-slate-900"
          />
        </div>

        {unlinked.length > 0 && (
          <div className="mx-4 md:mx-5 mb-3 px-4 py-2.5 rounded-xl bg-[#fbd9d6] text-[#8c1d16] text-xs flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>{unlinked.length} chứng từ chưa gắn nhà cung cấp</strong> (tên đối tác không khớp danh mục NCC) —
              chưa được tính vào công nợ
              {unlinked.some((d) => d.DocType === 'in') &&
                `, gồm ${fmt(unlinked.filter((d) => d.DocType === 'in').reduce((t, d) => t + d.Amount, 0))} ₫ tiền hàng nhập`}
              .
            </span>
            <button onClick={() => setUnlinkedOpen(true)} className={btnSecondary}>
              Xem &amp; gắn NCC
            </button>
          </div>
        )}

        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Bảng tổng hợp theo NCC */}
          <div className="flex-[52] overflow-y-auto border-b border-slate-200 custom-scrollbar bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-white text-[#5b4a3b] border-b-2 border-[#1a0f07] z-10 text-[11px] uppercase tracking-wide font-bold">
                <tr>
                  <th className="px-3 py-2 w-10 text-center font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Nhà cung cấp</th>
                  <th className="px-3 py-2 w-32 text-right font-medium">Đầu kỳ</th>
                  <th className="px-3 py-2 w-36 text-right font-medium">Nhập hàng</th>
                  <th className="px-3 py-2 w-36 text-right font-medium">Đã trả</th>
                  <th className="px-3 py-2 w-36 text-right font-medium">Cuối kỳ</th>
                  <th className="px-3 py-2 w-28 text-center font-medium">Nhập gần nhất</th>
                  <th className="px-3 py-2 w-28 text-center font-medium">Trả gần nhất</th>
                  <th className="px-3 py-2 w-24 text-center font-medium">Trạng thái</th>
                  <th className="px-3 py-2 w-20" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      <div className="flex items-center justify-center gap-2">
                        <span className="w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                        <span>Đang tải...</span>
                      </div>
                    </td>
                  </tr>
                ) : filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      Không có công nợ nhập hàng nào trong kỳ.
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((s, idx) => {
                    const isSelected = selectedSupplierId === s.SupplierId;
                    return (
                      <tr
                        key={s.SupplierId}
                        onClick={() => setSelectedSupplierId(s.SupplierId)}
                        className={`group cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#fdf6ec] shadow-[inset_3px_0_0_#c8773a]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-800">{s.SupplierName}</div>
                          {(s.Phone || s.Address) && (
                            <div className="text-[11px] text-slate-400 truncate max-w-md">
                              {[s.Phone, s.Address].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">{fmt(s.DauKy)}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800">
                          {s.TangTrongKy ? fmt(s.TangTrongKy) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">
                          {s.GiamTrongKy ? fmt(s.GiamTrongKy) : <span className="text-slate-300">—</span>}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-semibold ${
                            s.CuoiKy > 0 ? 'text-rose-700' : s.CuoiKy < 0 ? 'text-blue-700' : 'text-slate-500'
                          }`}
                        >
                          {fmt(s.CuoiKy)}
                        </td>
                        <td className="px-3 py-2 text-center text-slate-600">
                          {s.LastImportDate ? fmtDate(s.LastImportDate) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center text-slate-600">
                          {s.LastPaymentDate ? fmtDate(s.LastPaymentDate) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <StatusBadge status={s.Status} />
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          {s.CuoiKy > 0 && (
                            <button
                              title="Lập phiếu chi trả NCC này"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSupplierId(s.SupplierId);
                                setCashVoucherOpen(true);
                              }}
                              className="px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-600 hover:border-[#c8773a] hover:text-[#c8773a] text-[11px] font-medium opacity-70 group-hover:opacity-100 transition"
                            >
                              Trả tiền
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Sổ chi tiết của NCC đang chọn */}
          <div className="flex-[48] flex flex-col bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-200">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-[11px] uppercase tracking-wide text-slate-500">Sổ chi tiết</span>
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {selectedSupplier?.SupplierName || 'Chưa chọn NCC'}
                </span>
              </div>
              {detailReport && (
                <div className="flex items-center gap-4 text-xs text-slate-500 whitespace-nowrap">
                  <span>
                    Nhập: <strong className="font-mono text-slate-800">{fmt(detailReport.TangTrongKy)}</strong>
                  </span>
                  <span>
                    Trả: <strong className="font-mono text-emerald-700">{fmt(detailReport.GiamTrongKy)}</strong>
                  </span>
                  <span>
                    Còn nợ:{' '}
                    <strong className={`font-mono ${detailReport.CuoiKy > 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                      {fmt(detailReport.CuoiKy)} ₫
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                  <tr>
                    <th className="px-3 py-2 w-8 text-center font-medium">#</th>
                    <th className="px-3 py-2 w-24 font-medium">Ngày</th>
                    <th className="px-3 py-2 w-32 font-medium">Số chứng từ</th>
                    <th className="px-3 py-2 w-24 font-medium">Loại</th>
                    <th className="px-3 py-2 font-medium">Diễn giải</th>
                    <th className="px-3 py-2 w-32 text-right font-medium">Nhập hàng</th>
                    <th className="px-3 py-2 w-32 text-right font-medium">Thanh toán</th>
                    <th className="px-3 py-2 w-32 text-right font-medium">Còn nợ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailLoading ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-400">
                        <div className="flex items-center justify-center gap-2">
                          <span className="w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                          <span>Đang tải...</span>
                        </div>
                      </td>
                    </tr>
                  ) : !detailReport ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-400">
                        Chọn một nhà cung cấp ở bảng trên để xem chi tiết.
                      </td>
                    </tr>
                  ) : (
                    <>
                      <tr className="bg-slate-50/60 text-slate-500">
                        <td className="px-3 py-2" />
                        <td className="px-3 py-2">{fmtDate(detailReport.FromDate)}</td>
                        <td className="px-3 py-2" colSpan={3}>
                          Dư nợ đầu kỳ
                          {!!detailReport.InitialOpeningDebt && detailReport.InitialOpeningDebt > 0 && (
                            <span className="ml-1.5 text-[11px] text-slate-400">
                              (khai báo ban đầu {fmt(detailReport.InitialOpeningDebt)} ₫
                              {detailReport.InitialOpeningDate ? ` ngày ${fmtDate(detailReport.InitialOpeningDate)}` : ''})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2" />
                        <td className="px-3 py-2" />
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">
                          {fmt(detailReport.DauKy)}
                        </td>
                      </tr>

                      {detailReport.Transactions.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-6 text-center text-slate-400">
                            Không có phiếu nhập hoặc thanh toán trong kỳ này.
                          </td>
                        </tr>
                      ) : (
                        detailReport.Transactions.map((tx, idx) => (
                          <tr key={tx.Id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                            <td className="px-3 py-2 text-slate-600">{tx.DocDate ? fmtDate(tx.DocDate) : ''}</td>
                            <td className="px-3 py-2 font-mono font-medium text-slate-800">{tx.DocCode}</td>
                            <td className="px-3 py-2 text-slate-600">{tx.DocTypeName}</td>
                            <td className="px-3 py-2 text-slate-700">{tx.Description}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-800">
                              {tx.AmountIncrease > 0 ? fmt(tx.AmountIncrease) : <span className="text-slate-300">—</span>}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-700">
                              {tx.AmountDecrease > 0 ? fmt(tx.AmountDecrease) : <span className="text-slate-300">—</span>}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                              {fmt(tx.RunningBalance)}
                            </td>
                          </tr>
                        ))
                      )}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Debt Print Modal */}
      {printModalOpen && detailReport && (
        <DebtPrintModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          report={detailReport}
          companyInfo={companyInfo}
        />
      )}

      {/* Cash Voucher Modal for quick payment to supplier */}
      {cashVoucherOpen && selectedSupplier && (
        <CashVoucherModal
          isOpen={cashVoucherOpen}
          onClose={() => setCashVoucherOpen(false)}
          onSaved={() => {
            loadDebts();
            loadUnlinked();
            toast('Đã ghi nhận phiếu chi thanh toán công nợ thành công', 'success');
          }}
          initialType="chi"
          editingVoucher={
            {
              Id: 0,
              Type: 'chi',
              VoucherDate: toLocalDateStr(new Date()),
              Code: '',
              Partner: selectedSupplier.SupplierName,
              SupplierId: selectedSupplier.SupplierId,
              PartnerAddress: selectedSupplier.Address || '',
              Receiver: selectedSupplier.SupplierName,
              Reason: `Chi thanh toán tiền hàng cho ${selectedSupplier.SupplierName}`,
              Amount: Math.max(0, selectedSupplier.CuoiKy),
              PaymentMethod: 'Tiền mặt',
            } as any
          }
        />
      )}

      {/* Invoice Modal for quick receiving from supplier */}
      {invoiceModalOpen && selectedSupplier && (
        <InvoiceVoucherModal
          isOpen={invoiceModalOpen}
          onClose={() => setInvoiceModalOpen(false)}
          onSaved={() => {
            loadDebts();
            toast('Đã ghi nhận phiếu nhập kho và cập nhật công nợ thành công', 'success');
          }}
          initialType="in"
          editingInvoice={
            {
              Id: 0,
              Type: 'in',
              InvDate: toLocalDateStr(new Date()),
              Code: '',
              Partner: selectedSupplier.SupplierName,
              SupplierId: selectedSupplier.SupplierId,
              Note: `Nhập kho nguyên vật liệu từ ${selectedSupplier.SupplierName}`,
              TotalAmount: 0,
            } as any
          }
          products={products}
          recipes={recipes}
          onProductsUpdated={setProducts}
        />
      )}

      {unlinkedOpen && (
        <UnlinkedDocsModal
          docs={unlinked}
          onClose={() => setUnlinkedOpen(false)}
          onLinked={() => {
            loadUnlinked();
            loadDebts();
          }}
        />
      )}

      {/* Debt Opening Modal */}
      {debtOpeningModalOpen && (
        <DebtOpeningModal
          isOpen={debtOpeningModalOpen}
          onClose={() => setDebtOpeningModalOpen(false)}
          onSaved={() => {
            loadDebts();
          }}
        />
      )}
    </div>
  );
}

const inputCls = ui.inputCls;
const btnSecondary = ui.btnSecondary;
const btnIcon = ui.btnIcon;

function Kpi({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint: string; tone: string }) {
  return <ui.Kpi label={label} value={value} hint={hint} tone={tone} />;
}

function StatusBadge({ status }: { status: SupplierDebtSummary['Status'] }) {
  const map = {
    in_debt: { label: 'Còn nợ', cls: 'text-rose-700 bg-rose-50' },
    overpaid: { label: 'Trả dư', cls: 'text-blue-700 bg-blue-50' },
    settled: { label: 'Hết nợ', cls: 'text-slate-500 bg-slate-100' },
  } as const;
  const { label, cls } = map[status];
  return <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-medium ${cls}`}>{label}</span>;
}

// Icon đơn sắc (stroke = currentColor), không dùng thư viện ngoài
const ICON_PATHS = {
  pay: ['M3 7h18v10H3z', 'M3 10h18', 'M7 14h3'],
  import: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 19h16'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  print: ['M7 9V3h10v6', 'M7 17H4v-7h16v7h-3', 'M7 14h10v7H7z'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 15v5h16v-5'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'],
  search: ['M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z', 'M20 20l-4-4'],
};

function Icon({ name }: { name: keyof typeof ICON_PATHS }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
