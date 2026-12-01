'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Invoice, InvoiceDetail, Product, Recipe, CompanyInfo } from '@/types';
import { safeHeaderValue, toLocalDateStr, fmtDate } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import InvoiceVoucherModal from './InvoiceVoucherModal';
import InvoicePrintModal from './InvoicePrintModal';

export default function InvoicesPage() {
  const { user, hasPermission, toast } = useApp();
  const canApprove = ['admin', 'manager', 'ketoan', 'accountant'].includes((user?.Role || '').toLowerCase());

  // Data states
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<InvoiceDetail[]>([]);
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
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (keyword) params.set('keyword', keyword);
      if (filterType) params.set('type', filterType);

      const res = await fetch(`/api/invoices?${params.toString()}`);
      const data = await res.json();
      if (data.invoices) {
        setInvoices(data.invoices);
        if (data.invoices.length > 0) {
          // Keep current selection or default to first
          const existing = data.invoices.find((i: Invoice) => i.Id === selectedInvoice?.Id);
          setSelectedInvoice(existing || data.invoices[0]);
        } else {
          setSelectedInvoice(null);
          setSelectedDetails([]);
        }
      }
    } catch (err) {
      console.error(err);
    }
  }, [fromDate, toDate, keyword, filterType, selectedInvoice?.Id]);

  // Load details when selected invoice changes
  const loadSelectedDetails = useCallback((invoiceId: number) => {
    fetch(`/api/invoices/${invoiceId}/details`)
      .then((res) => res.json())
      .then((data) => {
        setSelectedDetails(data.details || []);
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

  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');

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

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block">
      <div className="print:hidden no-print flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => openNew('in')} className={btnPrimary}>
              <Icon name="import" />
              Phiếu nhập
            </button>
            <button onClick={() => openNew('out')} className={btnPrimary}>
              <Icon name="export" />
              Phiếu xuất
            </button>
            <button disabled={!selectedInvoice} onClick={() => selectedInvoice && openEdit(selectedInvoice)} className={btnSecondary}>
              <Icon name="edit" />
              Sửa
            </button>
            <button
              disabled={!selectedInvoice}
              onClick={handleDelete}
              className={`${btnSecondary} hover:text-rose-700 hover:border-rose-300`}
            >
              <Icon name="trash" />
              Xoá
            </button>

            <div className="h-5 w-px bg-slate-200 mx-1" />

            {/* Duyệt chứng từ (kế toán / quản lý / admin) */}
            {canApprove && selectedInvoice?.ApprovalStatus === 'pending' && (
              <>
                <button
                  onClick={() => handleApproval('approved')}
                  title="Duyệt để ghi sổ kho và phân bổ lô FIFO"
                  className={`${btnSecondary} text-emerald-700 hover:border-emerald-400`}
                >
                  <Icon name="check" />
                  {selectedInvoice.Type === 'in' ? 'Duyệt nhập' : 'Duyệt xuất'}
                </button>
                <button
                  onClick={() => handleApproval('rejected')}
                  className={`${btnSecondary} hover:text-rose-700 hover:border-rose-300`}
                >
                  <Icon name="x" />
                  Từ chối
                </button>
              </>
            )}
            {canApprove && selectedInvoice?.ApprovalStatus === 'approved' && (
              <button
                onClick={() => handleApproval('pending')}
                title="Bỏ duyệt, chuyển chứng từ về Chờ duyệt"
                className={btnSecondary}
              >
                <Icon name="undo" />
                Bỏ duyệt
              </button>
            )}
            {canApprove && selectedInvoice?.ApprovalStatus === 'rejected' && (
              <button
                onClick={() => handleApproval('approved')}
                className={`${btnSecondary} text-emerald-700 hover:border-emerald-400`}
              >
                <Icon name="check" />
                Duyệt lại
              </button>
            )}

            <button disabled={!selectedInvoice} onClick={() => setPrintModalOpen(true)} className={btnSecondary}>
              <Icon name="print" />
              In chứng từ
            </button>
            <button onClick={reloadAll} title="Nạp lại" className={btnIcon}>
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
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
                <span className="text-slate-400">–</span>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
              </div>
            )}

            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={inputCls}>
              <option value="">Tất cả loại</option>
              <option value="in">Nhập kho</option>
              <option value="out">Xuất kho</option>
            </select>

            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={inputCls}>
              <option value="">Tất cả trạng thái</option>
              <option value="approved">Đã duyệt</option>
              <option value="pending">Chờ duyệt</option>
              <option value="rejected">Từ chối</option>
            </select>

            <div className="relative">
              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
                <Icon name="search" />
              </span>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadInvoices()}
                placeholder="Tìm số HĐ, đối tác, tên SP..."
                className={`${inputCls} pl-7 w-52`}
              />
            </div>
          </div>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
          <Kpi
            label="Kỳ đang xem"
            value={fromDate && toDate ? `${fmtDate(fromDate)} – ${fmtDate(toDate)}` : '—'}
            hint={`${totals.count} chứng từ`}
            tone="text-slate-900 !text-sm py-0.5"
          />
          <Kpi
            label="Tổng nhập"
            value={`${fmt(totals.totalIn)} ₫`}
            hint={filterStatus ? 'Theo trạng thái đang lọc' : 'Phiếu nhập đã duyệt'}
            tone="text-slate-900"
          />
          <Kpi
            label="Tổng xuất"
            value={`${fmt(totals.totalOut)} ₫`}
            hint={filterStatus ? 'Theo trạng thái đang lọc' : 'Phiếu xuất đã duyệt'}
            tone="text-slate-900"
          />
          <button
            type="button"
            onClick={() => setFilterStatus(filterStatus === 'pending' ? '' : 'pending')}
            title="Bấm để lọc chứng từ chờ duyệt"
            className={`text-left transition-colors ${filterStatus === 'pending' ? 'bg-[#fdf6ec]' : 'bg-white hover:bg-slate-50'}`}
          >
            <Kpi
              label="Chờ kế toán duyệt"
              value={pendingCount}
              hint={filterStatus === 'pending' ? 'Đang lọc · bấm để bỏ lọc' : 'Bấm để lọc'}
              tone={pendingCount > 0 ? 'text-[#c8773a]' : 'text-slate-400'}
              transparent
            />
          </button>
        </div>

        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Danh sách chứng từ */}
          <div className="flex-[55] overflow-y-auto border-b border-slate-200 custom-scrollbar bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2 w-10 text-center font-medium">#</th>
                  <th className="px-3 py-2 w-24 font-medium">Ngày lập</th>
                  <th className="px-3 py-2 w-32 font-medium">Số chứng từ</th>
                  <th className="px-3 py-2 w-20 font-medium">Loại</th>
                  <th className="px-3 py-2 font-medium">Đối tượng / NCC</th>
                  <th className="px-3 py-2 font-medium">Diễn giải</th>
                  <th className="px-3 py-2 w-32 text-right font-medium">Tổng tiền</th>
                  <th className="px-3 py-2 w-24 text-center font-medium">Trạng thái</th>
                  <th className="px-3 py-2 w-28 font-medium">Người lập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-400">
                      Không có chứng từ kho nào trong kỳ lọc.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv, idx) => {
                    const isSelected = selectedInvoice?.Id === inv.Id;
                    return (
                      <tr
                        key={inv.Id}
                        onClick={() => setSelectedInvoice(inv)}
                        onDoubleClick={() => openEdit(inv)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#fdf6ec] shadow-[inset_3px_0_0_#c8773a]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2 text-slate-600">{inv.InvDate ? fmtDate(inv.InvDate) : ''}</td>
                        <td className="px-3 py-2 font-mono font-medium text-slate-800">{inv.Code}</td>
                        <td className="px-3 py-2 text-slate-600">{inv.Type === 'in' ? 'Nhập' : 'Xuất'}</td>
                        <td className="px-3 py-2 font-medium text-slate-800 truncate max-w-xs">{inv.Partner || '—'}</td>
                        <td className="px-3 py-2 text-slate-600 truncate max-w-sm">{inv.Note || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-900">{fmt(inv.TotalAmount)}</td>
                        <td className="px-3 py-2 text-center">
                          <StatusBadge
                            status={inv.ApprovalStatus}
                            title={inv.ApprovalStatus === 'approved' ? `Duyệt bởi ${approvedNote(inv)}` : undefined}
                          />
                        </td>
                        <td className="px-3 py-2 truncate text-slate-500">{inv.CreatedBy || '—'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredInvoices.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
                  <tr>
                    <td colSpan={6} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                      Cộng {totals.count} chứng từ · nhập {fmt(totals.totalIn)} · xuất {fmt(totals.totalOut)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                      {fmt(filteredInvoices.reduce((s, i) => s + (i.TotalAmount || 0), 0))}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Chi tiết chứng từ đang chọn */}
          <div className="flex-[45] flex flex-col bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 border-b border-slate-200">
              <div className="flex items-center gap-4 min-w-0">
                <div className="flex items-center gap-3 text-xs">
                  <TabButton active={detailTab === 'items'} onClick={() => setDetailTab('items')}>
                    Hàng hoá ({selectedDetails.length})
                  </TabButton>
                  {selectedInvoice?.ImageUrl && (
                    <TabButton active={detailTab === 'image'} onClick={() => setDetailTab('image')}>
                      Ảnh chứng từ gốc
                    </TabButton>
                  )}
                </div>
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {selectedInvoice ? `${selectedInvoice.Code} · ${selectedInvoice.Partner || '—'}` : 'Chưa chọn chứng từ'}
                </span>
              </div>

              {selectedInvoice && (
                <div className="flex items-center gap-3 py-2 text-xs text-slate-500 whitespace-nowrap">
                  <span>
                    <StatusBadge status={selectedInvoice.ApprovalStatus} />
                    <span className="ml-1.5">
                      {selectedInvoice.ApprovalStatus === 'approved'
                        ? approvedNote(selectedInvoice)
                        : selectedInvoice.ApprovalStatus === 'rejected'
                        ? 'Không ghi sổ kho'
                        : 'Chưa ghi sổ kho, chờ kế toán'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      loadSelectedDetails(selectedInvoice.Id);
                      fetch('/api/products')
                        .then((r) => r.json())
                        .then((d) => setProducts(d.products || []));
                      toast('Đã làm mới dữ liệu chi tiết chứng từ', 'info');
                    }}
                    title="Tải lại chi tiết và đơn vị tính mới nhất"
                    className="h-6 w-6 rounded border border-slate-300 bg-white text-slate-500 hover:text-slate-700 flex items-center justify-center"
                  >
                    <Icon name="refresh" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar">
              {detailTab === 'items' ? (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                    <tr>
                      <th className="px-3 py-2 w-8 text-center font-medium">#</th>
                      <th className="px-3 py-2 w-24 font-medium">Mã SP</th>
                      <th className="px-3 py-2 font-medium">Tên hàng</th>
                      <th className="px-3 py-2 w-16 text-center font-medium">ĐVT</th>
                      <th className="px-3 py-2 w-24 text-right font-medium">Số lượng</th>
                      <th className="px-3 py-2 w-28 text-right font-medium">Đơn giá</th>
                      <th className="px-3 py-2 w-32 text-right font-medium">Thành tiền</th>
                      <th className="px-3 py-2 w-24 font-medium">Hạn dùng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedDetails.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-6 text-center text-slate-400">
                          {selectedInvoice ? 'Chứng từ không có dòng chi tiết.' : 'Chọn một chứng từ ở bảng trên để xem chi tiết.'}
                        </td>
                      </tr>
                    ) : (
                      selectedDetails.map((d, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="px-3 py-2 text-center text-slate-400">{i + 1}</td>
                          <td className="px-3 py-2 font-mono text-slate-500">{d.ProductCode || '—'}</td>
                          <td className="px-3 py-2 font-medium text-slate-800">{d.ProductName}</td>
                          <td className="px-3 py-2 text-center text-slate-600">{d.Unit}</td>
                          <td className="px-3 py-2 text-right font-mono text-slate-800">
                            {Number(d.Amount).toLocaleString('vi-VN', { maximumFractionDigits: 4 })}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-600">{fmt(Number(d.Price))}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                            {fmt(Number(d.Amount) * Number(d.Price))}
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {d.ExpDate ? fmtDate(String(d.ExpDate).slice(0, 10)) : <span className="text-slate-300">—</span>}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <div className="flex items-center justify-center p-4">
                  {selectedInvoice?.ImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selectedInvoice.ImageUrl}
                      alt="Chứng từ gốc"
                      className="max-h-72 max-w-full rounded-md border border-slate-200 object-contain bg-white p-2"
                    />
                  ) : null}
                </div>
              )}
            </div>
          </div>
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

const inputCls =
  'h-8 bg-white border border-slate-300 rounded-md px-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:border-[#c8773a]';
const btnPrimary =
  'h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 transition-colors';
const btnSecondary =
  'h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none';
const btnIcon =
  'h-8 w-8 bg-white hover:bg-slate-50 text-slate-600 border border-slate-300 rounded-md flex items-center justify-center transition-colors';

function Kpi({
  label,
  value,
  hint,
  tone,
  transparent,
}: {
  label: string;
  value: React.ReactNode;
  hint: string;
  tone: string;
  transparent?: boolean;
}) {
  return (
    <div className={`${transparent ? '' : 'bg-white'} px-4 py-2.5`}>
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`text-lg font-semibold font-mono leading-tight ${tone}`}>{value}</p>
      <p className="text-[10px] text-slate-400">{hint}</p>
    </div>
  );
}

function StatusBadge({ status, title }: { status: Invoice['ApprovalStatus']; title?: string }) {
  const map = {
    approved: { label: 'Đã duyệt', cls: 'text-emerald-700 bg-emerald-50' },
    rejected: { label: 'Từ chối', cls: 'text-rose-700 bg-rose-50' },
    pending: { label: 'Chờ duyệt', cls: 'text-[#a35f2c] bg-[#fdf6ec]' },
  } as const;
  const { label, cls } = map[status as keyof typeof map] || map.pending;
  return (
    <span title={title} className={`inline-block px-2 py-0.5 rounded text-[10px] font-medium ${cls}`}>
      {label}
    </span>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`py-2 border-b-2 -mb-px text-[11px] uppercase tracking-wide transition-colors ${
        active ? 'border-[#c8773a] text-slate-900 font-semibold' : 'border-transparent text-slate-500 hover:text-slate-700'
      }`}
    >
      {children}
    </button>
  );
}

// Icon đơn sắc (stroke = currentColor), không dùng thư viện ngoài
const ICON_PATHS = {
  import: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 19h16'],
  export: ['M12 15V3', 'M7 8l5-5 5 5', 'M4 19h16'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  check: ['M5 12l5 5L20 7'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  undo: ['M9 14L4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3'],
  print: ['M7 9V3h10v6', 'M7 17H4v-7h16v7h-3', 'M7 14h10v7H7z'],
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
