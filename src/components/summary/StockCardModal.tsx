'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toLocalDateStr, fmtDate } from '@/lib/utils';
import * as XLSX from 'xlsx';
import DateInput from '@/components/shared/DateInput';
import { inputCls, btnSecondary, theadCls, thCls, tdCls, tfootCls, KpiGrid, Kpi, Modal, Spinner, fmtQty as qty } from '@/components/shared/ui';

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

  const loadSeq = useRef(0);
  const loadStockCard = useCallback(async () => {
    if (!productName || !fromDate || !toDate) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        productName,
        fromDate,
        toDate,
      });
      const res = await fetch(`/api/summary/stock-card?${params.toString()}`);
      const data = await res.json();
      if (seq !== loadSeq.current) return; // đã đổi ngày
      if (data.report) {
        setReport(data.report);
      }
    } catch (err) {
      console.error('Failed to load stock card:', err);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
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

  return (
    <Modal
      title={`Thẻ kho: ${productName}`}
      subtitle={[report?.ProductCode, report && `đơn vị ${report.Unit}`].filter(Boolean).join(' · ')}
      onClose={onClose}
      width="max-w-5xl"
    >
      <div className="px-4 md:px-5 py-3 bg-[#f4efe8] flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <div className="flex flex-wrap items-center gap-2 text-slate-600">
          Từ
          <DateInput value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
          đến
          <DateInput value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportExcel} disabled={loading || !report || report.Transactions.length === 0} className={btnSecondary}>
            Xuất Excel
          </button>
          <button onClick={handlePrint} disabled={loading || !report} className={btnSecondary}>
            In thẻ kho
          </button>
        </div>
      </div>

      {report && (
        <KpiGrid>
          <Kpi label="Tồn đầu" value={qty(report.OpeningBalance)} hint={fromDate ? fmtDate(fromDate) : undefined} />
          <Kpi label="Nhập" value={qty(report.TotalIn)} />
          <Kpi label="Xuất" value={qty(report.TotalOut)} />
          <Kpi label="Tồn cuối" value={qty(report.ClosingBalance)} hint={toDate ? fmtDate(toDate) : undefined} variant={report.ClosingBalance < 0 ? 'danger' : 'warn'} />
        </KpiGrid>
      )}

      {loading ? (
        <div className="py-12 text-[13px]">
          <Spinner />
        </div>
      ) : report && report.Transactions.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px] border-collapse min-w-[44rem]">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} md:pl-5 w-28`}>Ngày</th>
                <th className={`${thCls} w-40`}>Số phiếu</th>
                <th className={thCls}>Đối tác, diễn giải</th>
                <th className={`${thCls} w-24 text-right`}>Nhập</th>
                <th className={`${thCls} w-24 text-right`}>Xuất</th>
                <th className={`${thCls} md:pr-5 w-28 text-right`}>Tồn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="text-slate-600">
                <td className={`${tdCls} md:pl-5 tabular-nums`}>{fromDate ? fmtDate(fromDate) : ''}</td>
                <td className={tdCls} colSpan={4}>
                  Tồn đầu kỳ
                </td>
                <td className={`${tdCls} md:pr-5 text-right tabular-nums font-semibold`}>{qty(report.OpeningBalance)}</td>
              </tr>
              {report.Transactions.map((t, idx) => (
                <tr key={`${t.InvoiceId}-${idx}`} className="hover:bg-slate-50">
                  <td className={`${tdCls} md:pl-5 tabular-nums`}>{t.InvDate ? fmtDate(String(t.InvDate).slice(0, 10)) : ''}</td>
                  <td className={`${tdCls} font-semibold tabular-nums whitespace-nowrap`}>{t.Code}</td>
                  <td className={tdCls}>
                    {t.Partner}
                    {t.Note && <span className="block text-xs text-slate-500">{t.Note}</span>}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>{t.QtyIn > 0 ? qty(t.QtyIn) : ''}</td>
                  <td className={`${tdCls} text-right tabular-nums`}>{t.QtyOut > 0 ? qty(t.QtyOut) : ''}</td>
                  <td className={`${tdCls} md:pr-5 text-right tabular-nums font-semibold ${t.RunningBalance < 0 ? 'text-[#8c1d16]' : ''}`}>{qty(t.RunningBalance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={3} className={`${tdCls} md:pl-5 font-semibold`}>{report.Transactions.length} lần nhập xuất</td>
                <td className={`${tdCls} text-right tabular-nums font-bold`}>{qty(report.TotalIn)}</td>
                <td className={`${tdCls} text-right tabular-nums font-bold`}>{qty(report.TotalOut)}</td>
                <td className={`${tdCls} md:pr-5 text-right tabular-nums font-bold`}>{qty(report.ClosingBalance)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <p className="py-12 text-center text-slate-500 text-[13px]">Không có nhập xuất trong khoảng ngày này.</p>
      )}
    </Modal>
  );
}
