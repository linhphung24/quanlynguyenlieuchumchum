'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { toLocalDateStr, fmtDate } from '@/lib/utils';
import { SupplierDebtSummary, SupplierDebtDetailReport, SupplierDebtTransaction, CompanyInfo, Product, Recipe } from '@/types';
import { useApp } from '@/contexts/AppContext';
import DebtPrintModal from './DebtPrintModal';
import DebtOpeningModal from './DebtOpeningModal';
import DebtDocModal from './DebtDocModal';
import UnlinkedDocsModal, { UnlinkedDoc } from './UnlinkedDocsModal';
import CashVoucherModal from '@/components/vouchers/CashVoucherModal';
import InvoiceVoucherModal from '@/components/invoices/InvoiceVoucherModal';
import SupplierPicker from '@/components/shared/SupplierPicker';
import { FilterMenu } from '@/components/shared/controls';
import { PeriodPicker, usePeriod } from '@/components/shared/period';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fmtMoney,
  fieldCls,
  labelCls,
  pageCls,
  selectedRowCls,
  tdCls,
  tfootCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

export default function DebtsPage() {
  const { toast } = useApp();
  const period = usePeriod('this_month');
  const { from: fromDate, to: toDate } = period;

  const [suppliers, setSuppliers] = useState<SupplierDebtSummary[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [detailReport, setDetailReport] = useState<SupplierDebtDetailReport | null>(null);
  const [detailTick, setDetailTick] = useState(0); // tăng lên để tải lại sổ chi tiết sau khi lập phiếu
  const [sheetOpen, setSheetOpen] = useState(false); // điện thoại: mở sổ chi tiết toàn màn
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);

  const [statusFilter, setStatusFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  // Lọc 1 NCC: theo mã, hoặc tên trùng (Sổ công nợ gộp các NCC trùng tên vào Id nhỏ nhất)
  const [supplierFilter, setSupplierFilter] = useState<{ id: number; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);

  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [debtOpeningModalOpen, setDebtOpeningModalOpen] = useState(false);
  const [cashVoucherOpen, setCashVoucherOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [openDoc, setOpenDoc] = useState<SupplierDebtTransaction | null>(null); // chứng từ đang xem
  // Chứng từ chưa gắn NCC (không vào công nợ)
  const [unlinked, setUnlinked] = useState<UnlinkedDoc[]>([]);
  const [unlinkedOpen, setUnlinkedOpen] = useState(false);
  const [kpi, setKpi] = useState({ totalPayable: 0, totalPurchased: 0, totalPaid: 0, suppliersInDebtCount: 0 });

  const loadUnlinked = useCallback(() => {
    fetch('/api/debts?unlinked=1')
      .then((r) => r.json())
      .then((d) => setUnlinked(d.docs || []))
      .catch(() => {});
  }, []);

  const loadDebts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ fromDate, toDate });
      if (keyword.trim()) params.set('keyword', keyword.trim());
      const res = await fetch(`/api/debts?${params}`);
      const data = await res.json();
      if (!res.ok || !data.suppliers) throw new Error(data.error || 'Không tải được công nợ');
      const list: SupplierDebtSummary[] = data.suppliers;
      setSuppliers(list);
      if (data.totals) setKpi(data.totals);
      setSelectedSupplierId((cur) => (list.some((s) => s.SupplierId === cur) ? cur : list[0]?.SupplierId ?? null));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, keyword, toast]);

  // Sổ chi tiết của NCC đang chọn (bỏ kết quả về trễ của NCC chọn trước)
  useEffect(() => {
    if (!selectedSupplierId) {
      setDetailReport(null);
      return;
    }
    let alive = true;
    setDetailLoading(true);
    setDetailReport((r) => (r?.SupplierId === selectedSupplierId ? r : null));
    fetch(`/api/debts?supplierId=${selectedSupplierId}&fromDate=${fromDate}&toDate=${toDate}`)
      .then((res) => res.json())
      .then((data) => alive && setDetailReport(data.detail || null))
      .catch((err) => console.error(err))
      .finally(() => alive && setDetailLoading(false));
    return () => {
      alive = false;
    };
  }, [selectedSupplierId, fromDate, toDate, detailTick]);

  useEffect(() => {
    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null))
      .catch((err) => console.error(err));
    fetch('/api/products')
      .then((res) => res.json())
      .then((d) => setProducts(d.products || []))
      .catch((err) => console.error(err));
    fetch('/api/recipes')
      .then((res) => res.json())
      .then((d) => setRecipes(d.recipes || []))
      .catch((err) => console.error(err));
  }, []);

  useEffect(() => {
    loadDebts();
  }, [loadDebts]);

  useEffect(() => {
    loadUnlinked();
  }, [loadUnlinked]);

  const reload = () => {
    loadDebts();
    loadUnlinked();
    setDetailTick((t) => t + 1);
  };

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

  const selectedSupplier = useMemo(() => suppliers.find((s) => s.SupplierId === selectedSupplierId) || null, [suppliers, selectedSupplierId]);

  const sums = useMemo(
    () =>
      filteredSuppliers.reduce(
        (t, s) => ({ dau: t.dau + s.DauKy, tang: t.tang + s.TangTrongKy, giam: t.giam + s.GiamTrongKy, cuoi: t.cuoi + s.CuoiKy }),
        { dau: 0, tang: 0, giam: 0, cuoi: 0 }
      ),
    [filteredSuppliers]
  );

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
    toast('Đã xuất công nợ ra file CSV, mở được bằng Excel', 'success');
  };

  const unlinkedImport = unlinked.filter((d) => d.DocType === 'in').reduce((t, d) => t + d.Amount, 0);
  const subTh = 'px-3 py-2 font-semibold';

  return (
    <div className={`${pageCls} print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block`}>
      <div className="print:hidden no-print flex flex-col flex-none md:flex-1 md:min-h-0">
        <div className={toolbarCls}>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setDebtOpeningModalOpen(true)} className={btnSecondary}>
              <Icon name="edit" /> Số dư ban đầu
            </button>
            <button onClick={handleExportCSV} disabled={!suppliers.length} className={btnSecondary}>
              <Icon name="download" /> Xuất Excel
            </button>
            <button onClick={reload} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
              <Icon name="refresh" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker period={period} />
            <FilterMenu
              count={(statusFilter ? 1 : 0) + (supplierFilter ? 1 : 0)}
              onClear={() => {
                setStatusFilter('');
                setSupplierFilter(null);
              }}
            >
              <div>
                <label className={labelCls}>Tình trạng nợ</label>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={fieldCls}>
                  <option value="">Tất cả</option>
                  <option value="in_debt">Còn nợ</option>
                  <option value="settled">Hết nợ</option>
                  <option value="overpaid">Trả dư</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Nhà cung cấp</label>
                <SupplierPicker
                  value={supplierFilter?.id ?? null}
                  onChange={(id, s) => {
                    setSupplierFilter(id && s ? { id, name: s.Name } : null);
                    if (id && s) {
                      const row = suppliers.find((x) => x.SupplierId === id || x.SupplierName.trim().toLowerCase() === s.Name.trim().toLowerCase());
                      if (row) setSelectedSupplierId(row.SupplierId);
                    }
                  }}
                  className="w-full"
                />
              </div>
            </FilterMenu>
            <SearchInput value={keyword} onChange={setKeyword} placeholder="Tên, SĐT, số phiếu" className="w-52" />
          </div>
        </div>

        <KpiGrid cols={3}>
          <Kpi
            label="Còn phải trả"
            value={`${fmtMoney(kpi.totalPayable)} ₫`}
            hint={`${kpi.suppliersInDebtCount} trên ${suppliers.length} nhà cung cấp${suppliers.some((s) => s.CuoiKy < 0) ? ', chưa trừ khoản trả dư' : ''}`}
            variant={kpi.totalPayable > 0 ? 'danger' : 'plain'}
          />
          <Kpi label="Nhập hàng trong kỳ" value={`${fmtMoney(kpi.totalPurchased)} ₫`} hint="Phiếu nhập đã duyệt" />
          <Kpi label="Đã trả trong kỳ" value={`${fmtMoney(kpi.totalPaid)} ₫`} hint="Theo phiếu chi" />
        </KpiGrid>

        {unlinked.length > 0 && (
          <div className="mx-4 md:mx-5 mb-3 px-4 py-2 rounded-xl bg-[#ffe7c7] text-[#6b3a10] text-[13px] flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>{unlinked.length} chứng từ chưa gắn nhà cung cấp</strong>, chưa tính vào công nợ
              {unlinkedImport > 0 && ` (${fmtMoney(unlinkedImport)} ₫ tiền hàng nhập)`}.
            </span>
            <button onClick={() => setUnlinkedOpen(true)} className={btnSecondary}>
              Xem và gắn
            </button>
          </div>
        )}

        <div className="flex-none md:flex-1 flex flex-col md:min-h-0">
          <div className="flex-none md:flex-[54] md:min-h-0 md:overflow-y-auto custom-scrollbar bg-white">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} md:pl-5`}>Nhà cung cấp</th>
                  <th className={`${thCls} w-32 text-right hidden xl:table-cell`}>Đầu kỳ</th>
                  <th className={`${thCls} w-28 text-right hidden md:table-cell`}>Nhập hàng</th>
                  <th className={`${thCls} w-28 text-right hidden md:table-cell`}>Đã trả</th>
                  <th className={`${thCls} w-36 text-right`}>Còn nợ</th>
                  <th className={`${thCls} w-32 hidden xl:table-cell`}>Nhập gần nhất</th>
                  <th className={`${thCls} w-32 hidden xl:table-cell`}>Trả gần nhất</th>
                  <th className={`${thCls} w-28 hidden md:table-cell`}>
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      {loading ? <Spinner /> : 'Không có nhà cung cấp nào khớp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((s) => {
                    const isSelected = selectedSupplierId === s.SupplierId;
                    return (
                      <tr
                        key={s.SupplierId}
                        onClick={() => {
                          setSelectedSupplierId(s.SupplierId);
                          setSheetOpen(true);
                        }}
                        aria-selected={isSelected}
                        className={`cursor-pointer ${isSelected ? selectedRowCls : 'hover:bg-slate-50'}`}
                      >
                        <td className={`${tdCls} md:pl-5`}>
                          <span className="font-semibold">{s.SupplierName}</span>
                          {(s.Phone || s.Address) && (
                            <span className="block text-xs text-slate-500 truncate max-w-[14rem] md:max-w-md">{[s.Phone, s.Address].filter(Boolean).join(' · ')}</span>
                          )}
                          {s.LastImportDate && <span className="block xl:hidden text-xs text-slate-500">Nhập gần nhất {fmtDate(s.LastImportDate)}</span>}
                        </td>
                        <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums text-slate-600`}>{fmtMoney(s.DauKy)}</td>
                        <td className={`${tdCls} hidden md:table-cell text-right tabular-nums`}>{s.TangTrongKy ? fmtMoney(s.TangTrongKy) : ''}</td>
                        <td className={`${tdCls} hidden md:table-cell text-right tabular-nums text-emerald-700`}>{s.GiamTrongKy ? fmtMoney(s.GiamTrongKy) : ''}</td>
                        <td className={`${tdCls} text-right tabular-nums whitespace-nowrap`}>
                          <span className={`font-bold ${s.CuoiKy > 0 ? '' : 'text-slate-500'}`}>{fmtMoney(s.CuoiKy)}</span>
                          {s.Status !== 'in_debt' && (
                            <span className="block">
                              <Badge tone={s.Status === 'overpaid' ? 'blue' : 'neutral'}>{s.Status === 'overpaid' ? 'Trả dư' : 'Hết nợ'}</Badge>
                            </span>
                          )}
                        </td>
                        <td className={`${tdCls} hidden xl:table-cell tabular-nums text-slate-600`}>{s.LastImportDate ? fmtDate(s.LastImportDate) : ''}</td>
                        <td className={`${tdCls} hidden xl:table-cell tabular-nums text-slate-600`}>{s.LastPaymentDate ? fmtDate(s.LastPaymentDate) : ''}</td>
                        <td className="px-3 py-1.5 hidden md:table-cell">
                          {s.CuoiKy > 0 && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSupplierId(s.SupplierId);
                                setCashVoucherOpen(true);
                              }}
                              className={`${btnSecondary} !h-8 ml-auto`}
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
              {filteredSuppliers.length > 0 && (
                <tfoot className={tfootCls}>
                  <tr className="font-semibold">
                    <td className={`${tdCls} md:pl-5`}>{filteredSuppliers.length} nhà cung cấp</td>
                    <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums`}>{fmtMoney(sums.dau)}</td>
                    <td className={`${tdCls} hidden md:table-cell text-right tabular-nums`}>{fmtMoney(sums.tang)}</td>
                    <td className={`${tdCls} hidden md:table-cell text-right tabular-nums text-emerald-700`}>{fmtMoney(sums.giam)}</td>
                    <td className={`${tdCls} text-right tabular-nums font-bold whitespace-nowrap`}>{fmtMoney(sums.cuoi)}</td>
                    <td colSpan={2} className="hidden xl:table-cell" />
                    <td className="hidden md:table-cell" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Sổ chi tiết của NCC đang chọn: nửa dưới trên máy tính, toàn màn trên điện thoại */}
          <section
            aria-label="Sổ chi tiết"
            className={`${sheetOpen && selectedSupplier ? 'flex fixed inset-0 z-40' : 'hidden'} md:static md:z-auto md:flex md:flex-[46] flex-col min-h-0 bg-white md:border-t-2 md:border-[#1a0f07]`}
          >
            {!selectedSupplier ? (
              <p className="m-auto p-6 text-[13px] text-slate-500">Chọn một nhà cung cấp ở trên để xem sổ chi tiết.</p>
            ) : (
              <>
                <div className="relative z-20 shrink-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 md:px-5 py-2.5 border-b border-[#efe6db]">
                  <div className="min-w-0 flex items-start gap-2">
                    <button className={`${btnIcon} md:hidden`} onClick={() => setSheetOpen(false)} title="Về danh sách" aria-label="Về danh sách">
                      <span className="rotate-180">
                        <Icon name="chevronRight" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-extrabold">{selectedSupplier.SupplierName}</h2>
                      <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                        {selectedSupplier.CuoiKy < 0 ? 'Trả dư' : 'Còn nợ'} {fmtMoney(Math.abs(selectedSupplier.CuoiKy))} ₫ đến {fmtDate(toDate)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => setCashVoucherOpen(true)} className={btnPrimary}>
                      <Icon name="pay" /> Trả tiền
                    </button>
                    <button onClick={() => setInvoiceModalOpen(true)} className={btnSecondary}>
                      <Icon name="import" /> Nhập hàng
                    </button>
                    <button disabled={!detailReport || detailReport.Transactions.length === 0} onClick={() => setPrintModalOpen(true)} className={btnSecondary}>
                      <Icon name="print" /> In đối soát
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
                  <table className="w-full text-left text-[13px] border-collapse">
                    <thead className="sticky top-0 z-10 bg-white text-[#5b4a3b] text-xs border-b border-[#ddd0c1]">
                      <tr>
                        <th className={`${subTh} md:pl-5 w-28 hidden md:table-cell`}>Ngày</th>
                        <th className={`${subTh} md:w-40`}>Chứng từ</th>
                        <th className={`${subTh} hidden md:table-cell`}>Diễn giải</th>
                        <th className={`${subTh} w-32 text-right hidden md:table-cell`}>Nhập hàng</th>
                        <th className={`${subTh} w-32 text-right hidden md:table-cell`}>Thanh toán</th>
                        <th className={`${subTh} text-right md:hidden`}>Nhập / trả</th>
                        <th className={`${subTh} md:pr-5 md:w-36 text-right`}>Còn nợ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {!detailReport ? (
                        <tr>
                          <td colSpan={7} className="p-6 text-center text-slate-500">
                            {detailLoading ? <Spinner /> : 'Không tải được sổ chi tiết.'}
                          </td>
                        </tr>
                      ) : (
                        <>
                          <tr className="bg-[#faf6f1] text-slate-600">
                            <td className="px-3 md:pl-5 py-2 tabular-nums hidden md:table-cell">{fmtDate(detailReport.FromDate)}</td>
                            <td colSpan={2} className="px-3 py-2">
                              Dư nợ đầu kỳ
                              {!!detailReport.InitialOpeningDebt && detailReport.InitialOpeningDebt > 0 && (
                                <span className="block md:inline md:ml-1.5 text-xs text-slate-500">
                                  Khai báo ban đầu {fmtMoney(detailReport.InitialOpeningDebt)} ₫
                                  {detailReport.InitialOpeningDate ? ` ngày ${fmtDate(detailReport.InitialOpeningDate)}` : ''}
                                </span>
                              )}
                            </td>
                            <td colSpan={2} className="hidden md:table-cell" />
                            <td className="px-3 md:pr-5 py-2 text-right tabular-nums font-semibold text-[#1a0f07]">{fmtMoney(detailReport.DauKy)}</td>
                          </tr>
                          {detailReport.Transactions.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="p-6 text-center text-slate-500">
                                Không có phiếu nhập hoặc thanh toán trong kỳ này.
                              </td>
                            </tr>
                          ) : (
                            detailReport.Transactions.map((tx) => (
                              <tr
                                key={`${tx.DocCode}-${tx.Id}`}
                                onClick={() => setOpenDoc(tx)}
                                title="Bấm để xem và sửa chứng từ"
                                className="align-top cursor-pointer hover:bg-slate-50"
                              >
                                <td className="px-3 md:pl-5 py-2 text-slate-600 tabular-nums hidden md:table-cell">{tx.DocDate ? fmtDate(tx.DocDate) : ''}</td>
                                <td className="px-3 py-2">
                                  <button type="button" className="font-semibold tabular-nums whitespace-nowrap underline decoration-[#ddd0c1] underline-offset-4 hover:decoration-[#1a0f07]">
                                    {tx.DocCode}
                                  </button>
                                  <span className="block text-xs text-slate-500">
                                    <span className="md:hidden">{tx.DocDate ? `${fmtDate(tx.DocDate)} · ` : ''}</span>
                                    {tx.DocTypeName}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-slate-600 hidden md:table-cell">{tx.Description}</td>
                                <td className="px-3 py-2 text-right tabular-nums hidden md:table-cell">{tx.AmountIncrease > 0 ? fmtMoney(tx.AmountIncrease) : ''}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-emerald-700 hidden md:table-cell">{tx.AmountDecrease > 0 ? fmtMoney(tx.AmountDecrease) : ''}</td>
                                <td className={`px-3 py-2 text-right tabular-nums whitespace-nowrap md:hidden ${tx.AmountIncrease > 0 ? '' : 'text-emerald-700'}`}>
                                  {tx.AmountIncrease > 0 ? `+${fmtMoney(tx.AmountIncrease)}` : `−${fmtMoney(tx.AmountDecrease)}`}
                                </td>
                                <td className="px-3 md:pr-5 py-2 text-right tabular-nums font-semibold">{fmtMoney(tx.RunningBalance)}</td>
                              </tr>
                            ))
                          )}
                        </>
                      )}
                    </tbody>
                    {detailReport && detailReport.Transactions.length > 0 && (
                      <tfoot className={tfootCls}>
                        <tr className="font-semibold">
                          <td colSpan={3} className="px-3 md:pl-5 py-2 hidden md:table-cell">
                            {detailReport.Transactions.length} chứng từ
                          </td>
                          <td className="px-3 py-2 md:hidden">Cuối kỳ</td>
                          <td className="md:hidden" />
                          <td className="px-3 py-2 text-right tabular-nums hidden md:table-cell">{fmtMoney(detailReport.TangTrongKy)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-700 hidden md:table-cell">{fmtMoney(detailReport.GiamTrongKy)}</td>
                          <td className="px-3 md:pr-5 py-2 text-right tabular-nums font-bold">{fmtMoney(detailReport.CuoiKy)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      {openDoc && (
        <DebtDocModal
          key={openDoc.Id}
          tx={openDoc}
          companyInfo={companyInfo}
          products={products}
          recipes={recipes}
          onProductsUpdated={setProducts}
          onClose={() => setOpenDoc(null)}
          onChanged={reload}
        />
      )}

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
            reload();
            toast('Đã lưu phiếu chi, công nợ đã cập nhật', 'success');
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
            reload();
            toast('Đã lưu phiếu nhập. Phiếu chờ duyệt chưa tính vào công nợ', 'success');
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
          onLinked={reload}
        />
      )}

      {/* Debt Opening Modal */}
      {debtOpeningModalOpen && (
        <DebtOpeningModal
          isOpen={debtOpeningModalOpen}
          onClose={() => setDebtOpeningModalOpen(false)}
          onSaved={reload}
        />
      )}
    </div>
  );
}
