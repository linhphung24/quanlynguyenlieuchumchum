'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Invoice, InvoiceDetail, Product, Recipe, CompanyInfo } from '@/types';
import { safeHeaderValue, toLocalDateStr, fmtDate } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import InvoiceVoucherModal from './InvoiceVoucherModal';
import InvoicePrintModal from './InvoicePrintModal';
import DateInput from '@/components/shared/DateInput';
import {
  pageCls, toolbarCls, inputCls, fieldCls, labelCls, btnPrimary, btnSecondary, btnDanger, btnIcon, theadCls, thCls, tdCls, tfootCls, selectedRowCls,
  KpiGrid, Kpi, Badge, Spinner, SearchInput, Icon, fmtMoney, fmtQty,
} from '@/components/shared/ui';
import { FilterMenu, ItemName, Tabs, ToolMenu } from '@/components/shared/controls';
import SupplierPicker from '@/components/shared/SupplierPicker';

export default function InvoicesPage() {
  const { user, hasPermission, toast } = useApp();
  const canApprove = ['admin', 'manager', 'ketoan', 'accountant'].includes((user?.Role || '').toLowerCase());

  // Data states
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<InvoiceDetail[]>([]);
  const [detailsOf, setDetailsOf] = useState<number | null>(null); // Id phiếu mà selectedDetails thuộc về
  const [loading, setLoading] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false); // Điện thoại: chi tiết mở toàn màn khi bấm 1 phiếu
  const selectedIdRef = useRef<number | null>(null);
  selectedIdRef.current = selectedInvoice?.Id ?? null;
  const listSeq = useRef(0);
  const detailSeq = useRef(0);
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);

  // Filter states
  const [period, setPeriod] = useState<string>('this_month');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');
  const [supplierFilter, setSupplierFilter] = useState<number | null>(null);

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [modalType, setModalType] = useState<'in' | 'out'>('in');
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  // Detail panel tab
  const [detailTab, setDetailTab] = useState<'items' | 'image'>('items');

  // Initialize dates based on period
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

  // Load invoices
  const loadInvoices = useCallback(async () => {
    const seq = ++listSeq.current;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (keyword) params.set('keyword', keyword);
      if (supplierFilter) params.set('supplierId', String(supplierFilter));
      if (filterType) params.set('type', filterType);

      const res = await fetch(`/api/invoices?${params.toString()}`);
      const data = await res.json();
      if (seq !== listSeq.current) return; // đã đổi bộ lọc, bỏ kết quả cũ
      if (data.invoices) {
        setInvoices(data.invoices);
        if (data.invoices.length > 0) {
          // Keep current selection or default to first
          const existing = data.invoices.find((i: Invoice) => i.Id === selectedIdRef.current);
          setSelectedInvoice(existing || data.invoices[0]);
        } else {
          setSelectedInvoice(null);
          setSelectedDetails([]);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (seq === listSeq.current) setLoading(false);
    }
  }, [fromDate, toDate, keyword, supplierFilter, filterType]);

  // Load details when selected invoice changes
  const loadSelectedDetails = useCallback((invoiceId: number) => {
    const seq = ++detailSeq.current;
    fetch(`/api/invoices/${invoiceId}/details`)
      .then((res) => res.json())
      .then((data) => {
        if (seq !== detailSeq.current) return; // đã chọn phiếu khác
        setSelectedDetails(data.details || []);
        setDetailsOf(invoiceId);
      })
      .catch((err) => console.error(err));
  }, []);

  useEffect(() => {
    if (!selectedInvoice) {
      setSelectedDetails([]);
      return;
    }
    loadSelectedDetails(selectedInvoice.Id);
  }, [selectedInvoice, loadSelectedDetails]);

  // Load products & recipes & company info
  useEffect(() => {
    fetch('/api/products')
      .then((res) => res.json())
      .then((d) => setProducts(d.products || []));

    fetch('/api/recipes')
      .then((res) => res.json())
      .then((d) => setRecipes(d.recipes || []));

    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null));
  }, []);

  useEffect(() => {
    if (fromDate && toDate) {
      loadInvoices();
    }
  }, [fromDate, toDate, loadInvoices]);

  // Filtered invoices by status
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (filterStatus && inv.ApprovalStatus !== filterStatus) return false;
      return true;
    });
  }, [invoices, filterStatus]);

  // Summary totals
  const totals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const inv of filteredInvoices) {
      if (inv.Type === 'in') {
        if (!filterStatus ? inv.ApprovalStatus === 'approved' : true) totalIn += inv.TotalAmount;
      } else {
        if (!filterStatus ? inv.ApprovalStatus === 'approved' : true) totalOut += inv.TotalAmount;
      }
    }
    return {
      count: filteredInvoices.length,
      totalIn,
      totalOut,
      diff: totalIn - totalOut,
    };
  }, [filteredInvoices, filterStatus]);

  const pendingCount = useMemo(() => {
    return invoices.filter((i) => i.ApprovalStatus === 'pending').length;
  }, [invoices]);

  const handleDelete = async () => {
    if (!selectedInvoice) return;
    if (!hasPermission('Menu_Invoices_Import', 'delete')) {
      alert('Bạn không có quyền xóa chứng từ này.');
      return;
    }
    const ok = confirm(`Bạn có chắc muốn xóa vĩnh viễn chứng từ ${selectedInvoice.Code}? Dữ liệu lô hàng FIFO sẽ được tính toán lại.`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/invoices/${selectedInvoice.Id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Đã xóa chứng từ và rebuild lô FIFO', 'success');
        loadInvoices();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi xóa chứng từ');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleApproval = async (status: 'approved' | 'rejected' | 'pending') => {
    if (!selectedInvoice) return;
    if (!canApprove) {
      alert('Chỉ tài khoản Kế toán hoặc Quản trị viên mới có quyền phê duyệt chứng từ kho!');
      return;
    }
    const isImport = selectedInvoice.Type === 'in';
    const confirmMsg =
      status === 'approved'
        ? `Bạn có chắc muốn DUYỆT chứng từ ${isImport ? 'nhập' : 'xuất'} kho ${selectedInvoice.Code}? Lô hàng FIFO và tồn kho sẽ được cập nhật ngay lập tức.`
        : status === 'rejected'
        ? `Bạn có chắc muốn TỪ CHỐI duyệt chứng từ kho ${selectedInvoice.Code}?`
        : `Bạn có chắc muốn chuyển chứng từ kho ${selectedInvoice.Code} về trạng thái Chờ duyệt?`;

    if (!confirm(confirmMsg)) return;

    try {
      const userName = user?.FullName || user?.Username || 'ketoan';
      const userRole = user?.Role || 'ketoan';
      const res = await fetch(`/api/invoices/${selectedInvoice.Id}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user': safeHeaderValue(userName, 'ketoan'),
          'x-user-role': safeHeaderValue(userRole, 'ketoan'),
        },
        body: JSON.stringify({ status, currentUser: userName }),
      });
      if (res.ok) {
        toast(
          status === 'approved'
            ? `Đã duyệt thành công chứng từ ${isImport ? 'nhập kho' : 'xuất kho'} ${selectedInvoice.Code}`
            : status === 'rejected'
            ? `Đã từ chối chứng từ kho ${selectedInvoice.Code}`
            : `Đã chuyển chứng từ ${selectedInvoice.Code} về Chờ duyệt`,
          'success'
        );
        loadInvoices();
        if (selectedInvoice) loadSelectedDetails(selectedInvoice.Id);
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi phê duyệt chứng từ');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const openNew = (type: 'in' | 'out') => {
    setEditingInvoice(null);
    setModalType(type);
    setModalOpen(true);
  };

  const openEdit = (inv: Invoice) => {
    setEditingInvoice(inv);
    setModalType(inv.Type);
    setModalOpen(true);
  };

  const reloadAll = () => {
    loadInvoices();
    fetch('/api/products')
      .then((res) => res.json())
      .then((d) => setProducts(d.products || []));
    if (selectedInvoice) loadSelectedDetails(selectedInvoice.Id);
  };

  const approvedNote = (inv: Invoice) =>
    `${inv.ApprovedBy || 'Kế toán'}${inv.ApprovedAt ? ` · ${new Date(inv.ApprovedAt).toLocaleDateString('vi-VN')}` : ''}`;

  const detailsReady = !!selectedInvoice && detailsOf === selectedInvoice.Id;
  const details = detailsReady ? selectedDetails : [];
  const showImage = detailTab === 'image' && !!selectedInvoice?.ImageUrl;
  const listTotal = filteredInvoices.reduce((s, i) => s + (i.TotalAmount || 0), 0);
  const kpiNote = filterStatus ? 'theo trạng thái đang lọc' : 'đã duyệt';
  const range = fromDate && toDate ? `${fmtDate(fromDate)} – ${fmtDate(toDate)}` : '';

  return (
    <div className={`${pageCls} print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block`}>
      <div className="print:hidden no-print flex flex-col flex-none md:flex-1 md:min-h-0">
        <div className={toolbarCls}>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => openNew('in')} className={btnPrimary}>
              <Icon name="import" /> Phiếu nhập
            </button>
            <button onClick={() => openNew('out')} className={btnPrimary}>
              <Icon name="export" /> Phiếu xuất
            </button>
            <button onClick={reloadAll} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
              <Icon name="refresh" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className={inputCls} aria-label="Kỳ xem">
              <option value="today">Hôm nay</option>
              <option value="this_month">Tháng này</option>
              <option value="last_month">Tháng trước</option>
              <option value="this_year">Năm nay</option>
              <option value="custom">Chọn ngày...</option>
            </select>
            {period === 'custom' && (
              <div className="flex items-center gap-1.5 text-[13px] text-slate-500">
                <DateInput value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
                đến
                <DateInput value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
              </div>
            )}
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={inputCls} aria-label="Loại phiếu">
              <option value="">Nhập và xuất</option>
              <option value="in">Chỉ phiếu nhập</option>
              <option value="out">Chỉ phiếu xuất</option>
            </select>
            <FilterMenu
              count={(filterStatus ? 1 : 0) + (supplierFilter ? 1 : 0)}
              onClear={() => {
                setFilterStatus('');
                setSupplierFilter(null);
              }}
            >
              <div>
                <label className={labelCls}>Trạng thái duyệt</label>
                <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={fieldCls}>
                  <option value="">Tất cả</option>
                  <option value="approved">Đã duyệt</option>
                  <option value="pending">Chờ duyệt</option>
                  <option value="rejected">Từ chối</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Nhà cung cấp</label>
                <SupplierPicker value={supplierFilter} onChange={(id) => setSupplierFilter(id)} className="w-full" />
              </div>
            </FilterMenu>
            <SearchInput value={keyword} onChange={setKeyword} placeholder="Số phiếu, đối tác, tên hàng" className="w-52" />
          </div>
        </div>

        <KpiGrid cols={3}>
          <Kpi label={`Tổng nhập, ${kpiNote}`} value={`${fmtMoney(totals.totalIn)} ₫`} hint={range} />
          <Kpi label={`Tổng xuất, ${kpiNote}`} value={`${fmtMoney(totals.totalOut)} ₫`} hint={range} />
          <Kpi
            label="Chờ kế toán duyệt"
            value={pendingCount}
            hint={filterStatus === 'pending' ? 'Đang lọc, bấm để bỏ lọc' : 'Bấm để xem các phiếu này'}
            variant={pendingCount > 0 ? 'warn' : 'plain'}
            active={filterStatus === 'pending'}
            onClick={() => setFilterStatus(filterStatus === 'pending' ? '' : 'pending')}
          />
        </KpiGrid>

        <div className="flex-none md:flex-1 flex flex-col md:min-h-0">
          {/* Danh sách phiếu */}
          <div className="flex-none md:flex-[52] md:min-h-0 md:overflow-y-auto custom-scrollbar bg-white">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} md:pl-5 w-28 hidden md:table-cell`}>Ngày</th>
                  <th className={`${thCls} md:w-44`}>Số phiếu</th>
                  <th className={`${thCls} hidden md:table-cell`}>Đối tác</th>
                  <th className={`${thCls} hidden xl:table-cell`}>Diễn giải</th>
                  <th className={`${thCls} w-36 text-right`}>Tổng tiền</th>
                  <th className={`${thCls} w-28 hidden md:table-cell`}>Trạng thái</th>
                  <th className={`${thCls} w-32 hidden xl:table-cell`}>Người lập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      {loading ? <Spinner /> : 'Không có phiếu nào khớp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const isSelected = selectedInvoice?.Id === inv.Id;
                    return (
                      <tr
                        key={inv.Id}
                        onClick={() => {
                          setSelectedInvoice(inv);
                          setSheetOpen(true);
                        }}
                        onDoubleClick={() => openEdit(inv)}
                        aria-selected={isSelected}
                        className={`cursor-pointer align-top md:align-middle ${isSelected ? selectedRowCls : 'hover:bg-slate-50'}`}
                      >
                        <td className={`${tdCls} md:pl-5 hidden md:table-cell text-slate-600 tabular-nums`}>{inv.InvDate ? fmtDate(inv.InvDate) : ''}</td>
                        <td className={tdCls}>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{inv.Code}</span>
                          <span className="ml-2 text-xs text-slate-500">{inv.Type === 'in' ? 'Nhập' : 'Xuất'}</span>
                          <span className="block md:hidden text-xs text-slate-500 mt-0.5">
                            {inv.InvDate ? fmtDate(inv.InvDate) : ''} · {inv.Partner || 'Chưa ghi đối tác'}
                          </span>
                        </td>
                        <td className={`${tdCls} hidden md:table-cell max-w-[16rem] truncate`}>{inv.Partner || <span className="text-slate-500">Chưa ghi</span>}</td>
                        <td className={`${tdCls} hidden xl:table-cell max-w-[20rem] truncate text-slate-600`}>{inv.Note}</td>
                        <td className={`${tdCls} text-right font-semibold tabular-nums whitespace-nowrap`}>
                          {fmtMoney(inv.TotalAmount)}
                          <span className="block md:hidden mt-1">
                            <StatusBadge status={inv.ApprovalStatus} />
                          </span>
                        </td>
                        <td className={`${tdCls} hidden md:table-cell`}>
                          <StatusBadge status={inv.ApprovalStatus} title={inv.ApprovalStatus === 'approved' ? `Duyệt bởi ${approvedNote(inv)}` : undefined} />
                        </td>
                        <td className={`${tdCls} hidden xl:table-cell max-w-[9rem] truncate text-slate-600`}>{inv.CreatedBy}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredInvoices.length > 0 && (
                <tfoot className={tfootCls}>
                  <tr>
                    <td className={`${tdCls} font-semibold md:hidden`}>{totals.count} phiếu</td>
                    <td colSpan={3} className={`${tdCls} md:pl-5 font-semibold hidden md:table-cell xl:hidden`}>{totals.count} phiếu</td>
                    <td colSpan={4} className={`${tdCls} md:pl-5 font-semibold hidden xl:table-cell`}>{totals.count} phiếu</td>
                    <td className={`${tdCls} text-right font-bold tabular-nums whitespace-nowrap`}>{fmtMoney(listTotal)}</td>
                    <td className="hidden md:table-cell" />
                    <td className="hidden xl:table-cell" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Phiếu đang chọn: nửa dưới trên máy tính, toàn màn trên điện thoại */}
          <section
            aria-label="Phiếu đang chọn"
            className={`${sheetOpen && selectedInvoice ? 'flex fixed inset-0 z-40' : 'hidden'} md:static md:z-auto md:flex md:flex-[48] flex-col min-h-0 bg-white md:border-t-2 md:border-[#1a0f07]`}
          >
            {!selectedInvoice ? (
              <p className="m-auto p-6 text-[13px] text-slate-500">Chọn một phiếu ở trên để xem hàng hoá.</p>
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
                      <h2 className="text-[15px] font-extrabold flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="tabular-nums">{selectedInvoice.Code}</span>
                        <StatusBadge status={selectedInvoice.ApprovalStatus} />
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {[
                          selectedInvoice.Type === 'in' ? 'Nhập kho' : 'Xuất kho',
                          selectedInvoice.Partner,
                          selectedInvoice.InvDate && fmtDate(selectedInvoice.InvDate),
                          selectedInvoice.ApprovalStatus === 'approved'
                            ? `duyệt bởi ${approvedNote(selectedInvoice)}`
                            : selectedInvoice.ApprovalStatus === 'rejected'
                            ? 'không ghi sổ kho'
                            : 'chưa ghi sổ kho',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canApprove && selectedInvoice.ApprovalStatus !== 'approved' && (
                      <button onClick={() => handleApproval('approved')} title="Duyệt để ghi sổ kho và phân bổ lô" className={btnPrimary}>
                        <Icon name="check" /> {selectedInvoice.ApprovalStatus === 'rejected' ? 'Duyệt lại' : selectedInvoice.Type === 'in' ? 'Duyệt nhập' : 'Duyệt xuất'}
                      </button>
                    )}
                    {canApprove && selectedInvoice.ApprovalStatus === 'pending' && (
                      <button onClick={() => handleApproval('rejected')} className={btnDanger}>
                        Từ chối
                      </button>
                    )}
                    <button onClick={() => openEdit(selectedInvoice)} className={btnSecondary}>
                      <Icon name="edit" /> Sửa
                    </button>
                    <button disabled={!detailsReady} onClick={() => setPrintModalOpen(true)} className={btnSecondary}>
                      <Icon name="print" /> In
                    </button>
                    <ToolMenu
                      label="Khác"
                      items={[
                        {
                          icon: 'undo',
                          label: 'Bỏ duyệt',
                          hint: 'Chuyển phiếu về chờ duyệt, rút khỏi sổ kho',
                          hidden: !canApprove || selectedInvoice.ApprovalStatus !== 'approved',
                          onClick: () => handleApproval('pending'),
                        },
                        { icon: 'trash', label: 'Xoá phiếu', hint: 'Xoá hẳn và tính lại lô', onClick: handleDelete },
                      ]}
                    />
                  </div>
                </div>

                {selectedInvoice.ImageUrl && (
                  <div className="shrink-0 px-3 md:px-4 border-b border-[#efe6db]">
                    <Tabs
                      value={showImage ? 'image' : 'items'}
                      onChange={setDetailTab}
                      options={[
                        ['items', 'Hàng hoá'],
                        ['image', 'Ảnh chứng từ gốc'],
                      ]}
                    />
                  </div>
                )}

                <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
                  {showImage ? (
                    <a href={selectedInvoice.ImageUrl!} target="_blank" rel="noreferrer" className="block p-4" title="Mở ảnh cỡ đầy đủ">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={selectedInvoice.ImageUrl!} alt={`Chứng từ gốc của phiếu ${selectedInvoice.Code}`} className="mx-auto max-h-[70vh] max-w-full rounded-lg object-contain" />
                    </a>
                  ) : (
                    <table className="w-full text-left text-[13px] border-collapse">
                      <thead className="sticky top-0 z-10 bg-white text-[#5b4a3b] text-xs border-b border-[#ddd0c1]">
                        <tr>
                          <th className="px-3 md:px-5 py-2 font-semibold">Tên hàng</th>
                          <th className="px-3 py-2 w-28 text-right font-semibold">Số lượng</th>
                          <th className="px-3 py-2 w-28 text-right font-semibold hidden md:table-cell">Đơn giá</th>
                          <th className="px-3 py-2 w-32 text-right font-semibold">Thành tiền</th>
                          <th className="px-3 md:px-5 py-2 w-32 font-semibold hidden md:table-cell">Hạn dùng</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {details.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="p-6 text-center text-slate-500">
                              {detailsReady ? 'Phiếu không có dòng hàng nào.' : <Spinner />}
                            </td>
                          </tr>
                        ) : (
                          details.map((d, i) => (
                            <tr key={i}>
                              <td className="px-3 md:px-5 py-2">
                                <ItemName name={d.ProductName} code={d.ProductCode} />
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                {fmtQty(Number(d.Amount))} {d.Unit}
                                <span className="block md:hidden text-xs text-slate-500">× {fmtMoney(Number(d.Price))}</span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-600 hidden md:table-cell">{fmtMoney(Number(d.Price))}</td>
                              <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtMoney(Number(d.Amount) * Number(d.Price))}</td>
                              <td className="px-3 md:px-5 py-2 text-slate-600 tabular-nums hidden md:table-cell">
                                {d.ExpDate ? fmtDate(String(d.ExpDate).slice(0, 10)) : ''}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {details.length > 0 && (
                        <tfoot className={tfootCls}>
                          <tr>
                            <td className="px-3 md:px-5 py-2 font-semibold">{details.length} dòng hàng</td>
                            <td />
                            <td className="hidden md:table-cell" />
                            <td className="px-3 py-2 text-right font-bold tabular-nums">{fmtMoney(details.reduce((t, d) => t + Number(d.Amount) * Number(d.Price), 0))}</td>
                            <td className="hidden md:table-cell" />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  )}
                  {selectedInvoice.Note && !showImage && <p className="px-3 md:px-5 py-2.5 text-[13px] text-slate-600">Diễn giải: {selectedInvoice.Note}</p>}
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      {/* Modals */}
      {modalOpen && (
        <InvoiceVoucherModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            loadInvoices();
            if (selectedInvoice) loadSelectedDetails(selectedInvoice.Id);
          }}
          initialType={modalType}
          editingInvoice={editingInvoice}
          products={products}
          recipes={recipes}
          onProductsUpdated={setProducts}
        />
      )}

      {printModalOpen && selectedInvoice && (
        <InvoicePrintModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          invoice={selectedInvoice}
          details={selectedDetails}
          companyInfo={companyInfo}
        />
      )}
    </div>
  );
}

function StatusBadge({ status, title }: { status: Invoice['ApprovalStatus']; title?: string }) {
  if (status === 'approved') return <Badge tone="green" title={title}>Đã duyệt</Badge>;
  if (status === 'rejected') return <Badge tone="red" title={title}>Từ chối</Badge>;
  return <Badge tone="amber" title={title}>Chờ duyệt</Badge>;
}
