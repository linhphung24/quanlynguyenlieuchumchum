'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { CashVoucher, CashVoucherDetail, CompanyInfo } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { getAccountName } from '@/lib/accounts';
import { toLocalDateStr, fmtDate } from '@/lib/utils';
import CashVoucherModal from './CashVoucherModal';
import VoucherPrintModal from './VoucherPrintModal';

export default function CashVouchersPage() {
  const { toast, setActivePage } = useApp();

  // Data states
  const [vouchers, setVouchers] = useState<CashVoucher[]>([]);
  const [selectedVoucher, setSelectedVoucher] = useState<CashVoucher | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<CashVoucherDetail[]>([]);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);

  // Filters
  const [period, setPeriod] = useState<string>('this_month');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [modalType, setModalType] = useState<'thu' | 'chi'>('chi');
  const [editingVoucher, setEditingVoucher] = useState<CashVoucher | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);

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

  const loadVouchers = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (keyword) params.set('keyword', keyword);
      if (filterType) params.set('type', filterType);

      const res = await fetch(`/api/cash-vouchers?${params.toString()}`);
      const data = await res.json();
      if (data.vouchers) {
        setVouchers(data.vouchers);
        if (data.vouchers.length > 0) {
          const existing = data.vouchers.find((v: CashVoucher) => v.Id === selectedVoucher?.Id);
          setSelectedVoucher(existing || data.vouchers[0]);
        } else {
          setSelectedVoucher(null);
          setSelectedDetails([]);
        }
      }
    } catch (err) {
      console.error(err);
    }
  }, [fromDate, toDate, keyword, filterType, selectedVoucher?.Id]);

  // Load details when voucher selected
  useEffect(() => {
    if (!selectedVoucher) {
      setSelectedDetails([]);
      return;
    }
    fetch(`/api/cash-vouchers/${selectedVoucher.Id}`)
      .then((res) => res.json())
      .then((data) => {
        setSelectedDetails(data.details || []);
      })
      .catch((err) => console.error(err));
  }, [selectedVoucher]);

  // Load company info
  useEffect(() => {
    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null));
  }, []);

  useEffect(() => {
    if (fromDate && toDate) {
      loadVouchers();
    }
  }, [fromDate, toDate, loadVouchers]);

  // Summary Totals
  const totals = useMemo(() => {
    let totalThu = 0;
    let totalChi = 0;
    for (const v of vouchers) {
      if (v.Type === 'thu') totalThu += v.Amount;
      else totalChi += v.Amount;
    }
    return {
      count: vouchers.length,
      totalThu,
      totalChi,
      balance: totalThu - totalChi,
    };
  }, [vouchers]);

  const handleDelete = async () => {
    if (!selectedVoucher) return;
    const ok = confirm(`Bạn có chắc chắn muốn xóa phiếu ${selectedVoucher.Code}?`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/cash-vouchers/${selectedVoucher.Id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Đã xóa phiếu thu chi thành công', 'success');
        loadVouchers();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi xóa phiếu');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');

  const openEdit = (v: CashVoucher) => {
    setEditingVoucher(v);
    setModalType(v.Type);
    setModalOpen(true);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block">
      <div className="print:hidden no-print flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setEditingVoucher(null);
                setModalType('thu');
                setModalOpen(true);
              }}
              className={btnPrimary}
            >
              <Icon name="plus" />
              Phiếu thu
            </button>
            <button
              onClick={() => {
                setEditingVoucher(null);
                setModalType('chi');
                setModalOpen(true);
              }}
              className={btnPrimary}
            >
              <Icon name="minus" />
              Phiếu chi
            </button>
            <button disabled={!selectedVoucher} onClick={() => selectedVoucher && openEdit(selectedVoucher)} className={btnSecondary}>
              <Icon name="edit" />
              Sửa
            </button>
            <button
              disabled={!selectedVoucher}
              onClick={handleDelete}
              className={`${btnSecondary} hover:text-rose-700 hover:border-rose-300`}
            >
              <Icon name="trash" />
              Xoá
            </button>

            <div className="h-5 w-px bg-slate-200 mx-1" />

            <button disabled={!selectedVoucher} onClick={() => setPrintModalOpen(true)} className={btnSecondary}>
              <Icon name="print" />
              In phiếu
            </button>
            <button onClick={() => setActivePage('cash-report')} className={btnSecondary}>
              <Icon name="book" />
              Sổ quỹ
            </button>
            <button onClick={loadVouchers} title="Nạp lại" className={btnIcon}>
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
              <option value="">Tất cả loại phiếu</option>
              <option value="thu">Phiếu thu (PT)</option>
              <option value="chi">Phiếu chi (PC)</option>
            </select>

            <div className="relative">
              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
                <Icon name="search" />
              </span>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadVouchers()}
                placeholder="Tìm số phiếu, đối tượng, lý do..."
                className={`${inputCls} pl-7 w-56`}
              />
            </div>
          </div>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
          <Kpi
            label="Kỳ đang xem"
            value={fromDate && toDate ? `${fmtDate(fromDate)} – ${fmtDate(toDate)}` : '—'}
            hint={`${totals.count} phiếu`}
            tone="text-slate-900 !text-sm py-0.5"
          />
          <Kpi label="Tổng thu" value={`${fmt(totals.totalThu)} ₫`} hint="Phiếu thu (PT)" tone="text-emerald-700" />
          <Kpi label="Tổng chi" value={`${fmt(totals.totalChi)} ₫`} hint="Phiếu chi (PC)" tone="text-rose-700" />
          <Kpi
            label="Chênh lệch thu − chi"
            value={`${fmt(totals.balance)} ₫`}
            hint="Tồn quỹ đầy đủ xem ở Sổ quỹ"
            tone={totals.balance < 0 ? 'text-rose-700' : 'text-slate-900'}
          />
        </div>

        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Danh sách phiếu */}
          <div className="flex-[58] overflow-y-auto border-b border-slate-200 custom-scrollbar bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2 w-10 text-center font-medium">#</th>
                  <th className="px-3 py-2 w-24 font-medium">Ngày lập</th>
                  <th className="px-3 py-2 w-28 font-medium">Số phiếu</th>
                  <th className="px-3 py-2 font-medium">Đối tượng</th>
                  <th className="px-3 py-2 font-medium">Lý do thu / chi</th>
                  <th className="px-3 py-2 w-32 text-right font-medium">Thu</th>
                  <th className="px-3 py-2 w-32 text-right font-medium">Chi</th>
                  <th className="px-3 py-2 w-28 font-medium">Hình thức</th>
                  <th className="px-3 py-2 w-28 font-medium">Người lập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vouchers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-400">
                      Không có phiếu thu chi nào trong kỳ lọc.
                    </td>
                  </tr>
                ) : (
                  vouchers.map((v, idx) => {
                    const isSelected = selectedVoucher?.Id === v.Id;
                    const isThu = v.Type === 'thu';
                    const person = v.Receiver && v.Receiver !== v.Partner ? v.Receiver : '';
                    return (
                      <tr
                        key={v.Id}
                        onClick={() => setSelectedVoucher(v)}
                        onDoubleClick={() => openEdit(v)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#fdf6ec] shadow-[inset_3px_0_0_#c8773a]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2 text-slate-600">{v.VoucherDate ? fmtDate(v.VoucherDate) : ''}</td>
                        <td className="px-3 py-2 font-mono font-medium text-slate-800">{v.Code}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800 truncate max-w-xs">{v.Partner || '—'}</div>
                          {person && (
                            <div className="text-[11px] text-slate-400 truncate max-w-xs">
                              {isThu ? 'Người nộp' : 'Người nhận'}: {person}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 truncate max-w-sm">{v.Reason || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">
                          {isThu ? fmt(v.Amount) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-rose-700">
                          {!isThu ? fmt(v.Amount) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 truncate text-slate-500">{v.PaymentMethod}</td>
                        <td className="px-3 py-2 truncate text-slate-500">{v.CreatedBy || '—'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {vouchers.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
                  <tr>
                    <td colSpan={5} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                      Cộng {totals.count} phiếu
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">{fmt(totals.totalThu)}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-rose-700">{fmt(totals.totalChi)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Định khoản của phiếu đang chọn */}
          <div className="flex-[42] flex flex-col bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-200">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-[11px] uppercase tracking-wide text-slate-500">Định khoản</span>
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {selectedVoucher ? `${selectedVoucher.Code} · ${selectedVoucher.Partner || '—'}` : 'Chưa chọn phiếu'}
                </span>
              </div>
              {selectedVoucher && (
                <div className="flex items-center gap-4 text-xs text-slate-500 whitespace-nowrap">
                  <span>
                    Ngày: <strong className="text-slate-800">{selectedVoucher.VoucherDate ? fmtDate(selectedVoucher.VoucherDate) : ''}</strong>
                  </span>
                  <span>
                    Số tiền:{' '}
                    <strong className={`font-mono ${selectedVoucher.Type === 'thu' ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {fmt(selectedVoucher.Amount)} ₫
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
                    <th className="px-3 py-2 font-medium">Diễn giải</th>
                    <th className="px-3 py-2 w-64 font-medium">TK Nợ</th>
                    <th className="px-3 py-2 w-64 font-medium">TK Có</th>
                    <th className="px-3 py-2 w-36 text-right font-medium">Số tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedDetails.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400">
                        {selectedVoucher ? 'Phiếu không có dòng định khoản.' : 'Chọn một phiếu ở bảng trên để xem định khoản.'}
                      </td>
                    </tr>
                  ) : (
                    selectedDetails.map((d, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="px-3 py-2 text-center text-slate-400">{i + 1}</td>
                        <td className="px-3 py-2 text-slate-700">{d.Description}</td>
                        <td className="px-3 py-2">
                          <AccountCell code={d.DebitAccount} />
                        </td>
                        <td className="px-3 py-2">
                          <AccountCell code={d.CreditAccount} />
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">{fmt(Number(d.Amount))}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      {modalOpen && (
        <CashVoucherModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSaved={loadVouchers}
          initialType={modalType}
          editingVoucher={editingVoucher}
        />
      )}

      {printModalOpen && selectedVoucher && (
        <VoucherPrintModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          voucher={selectedVoucher}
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

function Kpi({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint: string; tone: string }) {
  return (
    <div className="bg-white px-4 py-2.5">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`text-lg font-semibold font-mono leading-tight ${tone}`}>{value}</p>
      <p className="text-[10px] text-slate-400">{hint}</p>
    </div>
  );
}

function AccountCell({ code }: { code?: string }) {
  if (!code) return <span className="text-slate-300">—</span>;
  const name = getAccountName(code);
  return (
    <span className="text-slate-700">
      <span className="font-mono font-semibold text-slate-900">{code}</span>
      {name && <span className="text-slate-500"> · {name}</span>}
    </span>
  );
}

// Icon đơn sắc (stroke = currentColor), không dùng thư viện ngoài
const ICON_PATHS = {
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  print: ['M7 9V3h10v6', 'M7 17H4v-7h16v7h-3', 'M7 14h10v7H7z'],
  book: ['M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z', 'M4 17a3 3 0 0 1 3-3h11'],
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
