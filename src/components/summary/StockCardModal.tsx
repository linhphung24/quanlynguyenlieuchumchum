'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { toLocalDateStr, fmtDate } from '@/lib/utils';
import * as XLSX from 'xlsx';
import DateInput from '@/components/shared/DateInput';

interface StockCardItem {
  InvoiceId: number;
  InvDate: string;
  Code: string;
  Type: 'in' | 'out';
  Partner: string;
  Note: string;
  Unit: string;
  Price: number;
  QtyIn: number;
  QtyOut: number;
  RunningBalance: number;
}

interface StockCardReport {
  ProductName: string;
  ProductCode?: string;
  Category?: string;
  Unit: string;
  CostPrice: number;
  FromDate: string;
  ToDate: string;
  OpeningBalance: number;
  TotalIn: number;
  TotalOut: number;
  ClosingBalance: number;
  Transactions: StockCardItem[];
}

interface StockCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  productName: string;
  initialFromDate?: string;
  initialToDate?: string;
}

export default function StockCardModal({
  isOpen,
  onClose,
  productName,
  initialFromDate,
  initialToDate,
}: StockCardModalProps) {
  const [report, setReport] = useState<StockCardReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [fromDate, setFromDate] = useState(initialFromDate || '');
  const [toDate, setToDate] = useState(initialToDate || '');

  // Default to current month if not provided
  useEffect(() => {
    if (!fromDate || !toDate) {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth();
      const start = toLocalDateStr(new Date(y, m, 1));
      const end = toLocalDateStr(new Date(y, m + 1, 0));
      setFromDate(start);
      setToDate(end);
    }
  }, [fromDate, toDate]);

  const loadStockCard = useCallback(async () => {
    if (!productName || !fromDate || !toDate) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        productName,
        fromDate,
        toDate,
      });
      const res = await fetch(`/api/summary/stock-card?${params.toString()}`);
      const data = await res.json();
      if (data.report) {
        setReport(data.report);
      }
    } catch (err) {
      console.error('Failed to load stock card:', err);
    } finally {
      setLoading(false);
    }
  }, [productName, fromDate, toDate]);

  useEffect(() => {
    if (isOpen) {
      loadStockCard();
    }
  }, [isOpen, loadStockCard]);

  if (!isOpen) return null;

  const exportExcel = () => {
    if (!report) return;
    const excelData = report.Transactions.map((t, idx) => ({
      STT: idx + 1,
      'Ngày CT': t.InvDate,
      'Số chứng từ': t.Code,
      'Loại': t.Type === 'in' ? 'Nhập kho' : 'Xuất kho',
      'Đối tác': t.Partner,
      'Diễn giải': t.Note,
      'ĐVT': t.Unit,
      'SL Nhập': t.QtyIn || 0,
      'SL Xuất': t.QtyOut || 0,
      'Tồn lũy kế': t.RunningBalance,
    }));

    const ws = XLSX.utils.json_to_sheet(excelData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TheKho');
    XLSX.writeFile(wb, `TheKho_${report.ProductName}_${fromDate}_${toDate}.xlsx`);
  };

  const handlePrint = () => {
    window.print();
  };

  const qty = (n: number) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 4 });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-5xl rounded-lg shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Thẻ kho</p>
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {productName}
              <span className="ml-2 font-normal text-slate-500">
                {report?.ProductCode && `${report.ProductCode} · `}ĐVT: {report?.Unit || 'kg'}
              </span>
            </h2>
          </div>

          <button
            onClick={onClose}
            title="Đóng"
            className="h-7 w-7 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 flex items-center justify-center"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12" />
              <path d="M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Date Filter & KPI Bar */}
        <div className="px-5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <DateInput
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 bg-white border border-slate-300 rounded-md px-2.5 text-slate-700 focus:outline-none focus:border-[#c8773a]"
            />
            <span className="text-slate-400">–</span>
            <DateInput
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 bg-white border border-slate-300 rounded-md px-2.5 text-slate-700 focus:outline-none focus:border-[#c8773a]"
            />
            <button
              onClick={loadStockCard}
              disabled={loading}
              className="h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white font-semibold rounded-md transition-colors disabled:opacity-40"
            >
              {loading ? 'Đang tải...' : 'Xem thẻ kho'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={exportExcel}
              disabled={!report || report.Transactions.length === 0}
              className="h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-medium rounded-md transition-colors disabled:opacity-40"
            >
              Xuất Excel
            </button>
            <button
              onClick={handlePrint}
              disabled={!report}
              className="h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-medium rounded-md transition-colors disabled:opacity-40"
            >
              In thẻ kho
            </button>
          </div>
        </div>

        {/* KPI Summary Cards */}
        {report && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
            {[
              { label: 'Tồn đầu kỳ', value: report.OpeningBalance, tone: 'text-slate-900' },
              { label: 'Nhập trong kỳ', value: report.TotalIn, tone: 'text-slate-900' },
              { label: 'Xuất trong kỳ', value: report.TotalOut, tone: 'text-slate-900' },
              { label: 'Tồn cuối kỳ', value: report.ClosingBalance, tone: report.ClosingBalance < 0 ? 'text-rose-700' : 'text-[#c8773a]' },
            ].map((k) => (
              <div key={k.label} className="bg-white px-4 py-2.5">
                <p className="text-[11px] text-slate-500">{k.label}</p>
                <p className={`text-lg font-semibold font-mono leading-tight ${k.tone}`}>
                  {qty(k.value)} <span className="text-xs font-normal text-slate-500">{report.Unit}</span>
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Transactions Table */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-xs">
              <span className="w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
              <span>Đang tải...</span>
            </div>
          ) : report && report.Transactions.length > 0 ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2 w-10 text-center font-medium">#</th>
                  <th className="px-3 py-2 w-24 font-medium">Ngày</th>
                  <th className="px-3 py-2 w-28 font-medium">Số chứng từ</th>
                  <th className="px-3 py-2 w-16 font-medium">Loại</th>
                  <th className="px-3 py-2 font-medium">Đối tác</th>
                  <th className="px-3 py-2 font-medium">Diễn giải</th>
                  <th className="px-3 py-2 w-24 text-right font-medium">Nhập</th>
                  <th className="px-3 py-2 w-24 text-right font-medium">Xuất</th>
                  <th className="px-3 py-2 w-28 text-right font-medium">Tồn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-slate-50/60 text-slate-500">
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2">{fromDate ? fmtDate(fromDate) : ''}</td>
                  <td className="px-3 py-2" colSpan={4}>
                    Tồn đầu kỳ
                  </td>
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{qty(report.OpeningBalance)}</td>
                </tr>

                {report.Transactions.map((t, idx) => (
                  <tr key={t.InvoiceId} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 text-slate-600">{t.InvDate ? fmtDate(String(t.InvDate).slice(0, 10)) : ''}</td>
                    <td className="px-3 py-2 font-mono font-medium text-slate-800">{t.Code}</td>
                    <td className="px-3 py-2 text-slate-600">{t.Type === 'in' ? 'Nhập' : 'Xuất'}</td>
                    <td className="px-3 py-2 text-slate-700 truncate max-w-xs">{t.Partner || '—'}</td>
                    <td className="px-3 py-2 text-slate-600 truncate max-w-xs">{t.Note || '—'}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-800">
                      {t.QtyIn > 0 ? qty(t.QtyIn) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-800">
                      {t.QtyOut > 0 ? qty(t.QtyOut) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className={`px-3 py-2 text-right font-mono font-semibold ${t.RunningBalance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                      {qty(t.RunningBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
                <tr>
                  <td colSpan={6} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                    Cộng {report.Transactions.length} phát sinh
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{qty(report.TotalIn)}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{qty(report.TotalOut)}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{qty(report.ClosingBalance)}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="py-12 text-center text-slate-400 text-xs">
              Không có phát sinh nhập xuất trong khoảng thời gian đã chọn.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
