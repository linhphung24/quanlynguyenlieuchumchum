'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { toLocalDateStr, fmtDate } from '@/lib/utils';
import { CashReportData, CompanyInfo } from '@/types';
import { useApp } from '@/contexts/AppContext';
import CashReportPrintModal from './CashReportPrintModal';
import CashOpeningModal from './CashOpeningModal';

export default function CashReportPage() {
  const { toast, setActivePage } = useApp();

  // Data states
  const [data, setData] = useState<CashReportData | null>(null);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [loading, setLoading] = useState(false);

  // Filters
  const [period, setPeriod] = useState<string>('this_month');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [keyword, setKeyword] = useState<string>('');

  // Modals
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [openingModalOpen, setOpeningModalOpen] = useState(false);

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

  // Load company info
  useEffect(() => {
    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null))
      .catch((err) => console.error(err));
  }, []);

  // Fetch cash report
  const loadReport = useCallback(async () => {
    if (!fromDate || !toDate) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ fromDate, toDate });
      if (keyword.trim()) params.set('keyword', keyword.trim());

      const res = await fetch(`/api/cash-report?${params.toString()}`);
      const json = await res.json();
      if (json.report) {
        setData(json.report);
      }
    } catch (err) {
      console.error(err);
      toast('Lỗi khi tải báo cáo sổ quỹ tiền mặt', 'error');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, keyword, toast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  // Export CSV
  const handleExportCSV = () => {
    if (!data) return;

    const headers = [
      'STT',
      'Ngày ghi sổ',
      'Ngày chứng từ',
      'Số phiếu Thu',
      'Số phiếu Chi',
      'Đối tượng nộp/nhận',
      'Lý do diễn giải',
      'Thu (đ)',
      'Chi (đ)',
      'Tồn quỹ sau giao dịch (đ)',
    ];

    const rows: (string | number)[][] = [
      [
        '—',
        data.fromDate,
        data.fromDate,
        '—',
        '—',
        '—',
        'Số dư tồn quỹ đầu kỳ',
        '',
        '',
        data.openingCash,
      ],
    ];

    data.items.forEach((it, idx) => {
      rows.push([
        idx + 1,
        it.VoucherDate,
        it.VoucherDate,
        it.Type === 'thu' ? it.Code : '',
        it.Type === 'chi' ? it.Code : '',
        `"${(it.Partner || '').replace(/"/g, '""')}"`,
        `"${(it.Reason || '').replace(/"/g, '""')}"`,
        it.ThuAmount > 0 ? it.ThuAmount : '',
        it.ChiAmount > 0 ? it.ChiAmount : '',
        it.RunningBalance,
      ]);
    });

    // Summary rows
    rows.push([
      '—',
      '—',
      '—',
      '—',
      '—',
      'CỘNG PHÁT SINH TRONG KỲ',
      '',
      data.totalThu,
      data.totalChi,
      '',
    ]);
    rows.push([
      '—',
      '—',
      '—',
      '—',
      '—',
      'SỐ DƯ TỒN QUỸ CUỐI KỲ',
      '',
      '',
      '',
      data.closingCash,
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `So_Quy_Tien_Mat_${fromDate}_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast('Đã xuất báo cáo sổ quỹ tiền mặt ra file Excel thành công', 'success');
  };

  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');
  const thuCount = data?.items.filter((i) => i.Type === 'thu').length || 0;
  const chiCount = data?.items.filter((i) => i.Type === 'chi').length || 0;

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block">
      <div className="print:hidden no-print flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setPrintModalOpen(true)} disabled={!data} className={btnPrimary}>
              <Icon name="print" />
              In sổ quỹ
            </button>
            <button onClick={handleExportCSV} disabled={!data || data.items.length === 0} className={btnSecondary}>
              <Icon name="download" />
              Excel
            </button>
            <button onClick={() => setOpeningModalOpen(true)} className={btnSecondary}>
              <Icon name="edit" />
              Tồn quỹ đầu kỳ
            </button>

            <div className="h-5 w-px bg-slate-200 mx-1" />

            <button onClick={() => setActivePage('vouchers')} className={btnSecondary}>
              <Icon name="book" />
              Phiếu thu / chi
            </button>
            <button onClick={loadReport} title="Nạp lại" className={btnIcon}>
              <span className={loading ? 'animate-spin' : ''}>
                <Icon name="refresh" />
              </span>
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

            <div className="relative">
              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
                <Icon name="search" />
              </span>
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadReport()}
                placeholder="Tìm số phiếu, đối tác, lý do..."
                className={`${inputCls} pl-7 w-56`}
              />
            </div>
          </div>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
          <Kpi label="Tồn quỹ đầu kỳ" value={`${fmt(data?.openingCash || 0)} ₫`} hint="Số dư trước kỳ này" tone="text-slate-900" />
          <Kpi label="Tổng thu trong kỳ" value={`${fmt(data?.totalThu || 0)} ₫`} hint={`${thuCount} phiếu thu`} tone="text-emerald-700" />
          <Kpi label="Tổng chi trong kỳ" value={`${fmt(data?.totalChi || 0)} ₫`} hint={`${chiCount} phiếu chi`} tone="text-rose-700" />
          <Kpi
            label="Tồn quỹ cuối kỳ"
            value={`${fmt(data?.closingCash || 0)} ₫`}
            hint="= Đầu kỳ + Thu − Chi"
            tone={(data?.closingCash || 0) < 0 ? 'text-rose-700' : 'text-[#c8773a]'}
          />
        </div>

        {/* Sổ quỹ */}
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2 w-10 text-center font-medium">#</th>
                <th className="px-3 py-2 w-24 font-medium">Ngày</th>
                <th className="px-3 py-2 w-28 font-medium">Số phiếu</th>
                <th className="px-3 py-2 font-medium">Đối tượng nộp / nhận</th>
                <th className="px-3 py-2 font-medium">Lý do</th>
                <th className="px-3 py-2 w-32 text-right font-medium">Thu</th>
                <th className="px-3 py-2 w-32 text-right font-medium">Chi</th>
                <th className="px-3 py-2 w-36 text-right font-medium">Tồn quỹ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-2">
                      <span className="w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                      <span>Đang tải...</span>
                    </div>
                  </td>
                </tr>
              ) : !data ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Chưa có số liệu báo cáo.
                  </td>
                </tr>
              ) : (
                <>
                  <tr className="bg-slate-50/60 text-slate-500">
                    <td className="px-3 py-2" />
                    <td className="px-3 py-2">{fmtDate(data.fromDate)}</td>
                    <td className="px-3 py-2" colSpan={3}>
                      Tồn quỹ đầu kỳ
                    </td>
                    <td className="px-3 py-2" />
                    <td className="px-3 py-2" />
                    <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{fmt(data.openingCash)}</td>
                  </tr>

                  {data.items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-400">
                        Không có phát sinh thu chi trong kỳ {fmtDate(data.fromDate)} – {fmtDate(data.toDate)}.
                      </td>
                    </tr>
                  ) : (
                    data.items.map((it, idx) => (
                      <tr key={it.Id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2 text-slate-600">{it.VoucherDate ? fmtDate(it.VoucherDate) : ''}</td>
                        <td className="px-3 py-2 font-mono font-medium text-slate-800">{it.Code}</td>
                        <td className="px-3 py-2 font-medium text-slate-800 truncate max-w-xs">
                          {it.Partner || it.Receiver || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-600 truncate max-w-sm">{it.Reason}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-700">
                          {it.ThuAmount > 0 ? fmt(it.ThuAmount) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-rose-700">
                          {it.ChiAmount > 0 ? fmt(it.ChiAmount) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">{fmt(it.RunningBalance)}</td>
                      </tr>
                    ))
                  )}
                </>
              )}
            </tbody>
            {data && !loading && (
              <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
                <tr>
                  <td colSpan={5} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                    Cộng phát sinh · tồn cuối kỳ {fmtDate(data.toDate)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">{fmt(data.totalThu)}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-rose-700">{fmt(data.totalChi)}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{fmt(data.closingCash)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Print Modal */}
      {printModalOpen && data && (
        <CashReportPrintModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          report={data}
          companyInfo={companyInfo}
        />
      )}

      {/* Opening Cash Modal */}
      {openingModalOpen && (
        <CashOpeningModal
          isOpen={openingModalOpen}
          onClose={() => setOpeningModalOpen(false)}
          onSaved={loadReport}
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
