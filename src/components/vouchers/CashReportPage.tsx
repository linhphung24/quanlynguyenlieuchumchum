'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { fmtDate } from '@/lib/utils';
import { CashReportData, CompanyInfo } from '@/types';
import { useApp } from '@/contexts/AppContext';
import CashReportPrintModal from './CashReportPrintModal';
import CashOpeningModal from './CashOpeningModal';
import SupplierPicker from '@/components/shared/SupplierPicker';
import { FilterMenu } from '@/components/shared/controls';
import { PeriodPicker, usePeriod } from '@/components/shared/period';
import {
  Icon,
  Kpi,
  KpiGrid,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fmtMoney,
  labelCls,
  pageCls,
  tableWrapCls,
  tdCls,
  tfootCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

export default function CashReportPage() {
  const { toast, setActivePage } = useApp();
  const period = usePeriod('this_month');
  const { from: fromDate, to: toDate } = period;

  const [data, setData] = useState<CashReportData | null>(null);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [supplierFilter, setSupplierFilter] = useState<number | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [openingModalOpen, setOpeningModalOpen] = useState(false);

  // Load company info
  useEffect(() => {
    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null))
      .catch((err) => console.error(err));
  }, []);

  // Fetch cash report
  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ fromDate, toDate });
      if (keyword.trim()) params.set('keyword', keyword.trim());
      if (supplierFilter) params.set('supplierId', String(supplierFilter));

      const res = await fetch(`/api/cash-report?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.report) throw new Error(json.error || 'Không tải được sổ quỹ');
      setData(json.report);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, keyword, supplierFilter, toast]);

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
    toast('Đã xuất sổ quỹ ra file CSV, mở được bằng Excel', 'success');
  };

  const thuCount = data?.items.filter((i) => i.Type === 'thu').length || 0;
  const chiCount = data?.items.filter((i) => i.Type === 'chi').length || 0;
  const closing = data?.closingCash || 0;

  return (
    <div className={`${pageCls} print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block`}>
      <div className="print:hidden no-print flex flex-col flex-none md:flex-1 md:min-h-0">
        <div className={toolbarCls}>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setPrintModalOpen(true)} disabled={!data} className={btnPrimary}>
              <Icon name="print" /> In sổ quỹ
            </button>
            <button onClick={handleExportCSV} disabled={!data || data.items.length === 0} className={btnSecondary}>
              <Icon name="download" /> Xuất Excel
            </button>
            <button onClick={() => setOpeningModalOpen(true)} className={btnSecondary}>
              <Icon name="edit" /> Tồn quỹ ban đầu
            </button>
            <button onClick={() => setActivePage('vouchers')} className={btnSecondary}>
              <Icon name="cash" /> Phiếu thu chi
            </button>
            <button onClick={loadReport} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
              <Icon name="refresh" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker period={period} />
            <FilterMenu count={supplierFilter ? 1 : 0} onClear={() => setSupplierFilter(null)}>
              <div>
                <label className={labelCls}>Nhà cung cấp</label>
                <SupplierPicker value={supplierFilter} onChange={(id) => setSupplierFilter(id)} className="w-full" />
              </div>
            </FilterMenu>
            <SearchInput value={keyword} onChange={setKeyword} placeholder="Số phiếu, đối tượng, lý do" className="w-52" />
          </div>
        </div>

        <KpiGrid cols={4}>
          <Kpi label="Tồn quỹ đầu kỳ" value={`${fmtMoney(data?.openingCash || 0)} ₫`} hint={`Trước ngày ${fmtDate(fromDate)}`} />
          <Kpi label="Thu trong kỳ" value={`${fmtMoney(data?.totalThu || 0)} ₫`} hint={`${thuCount} phiếu thu`} variant={data?.totalThu ? 'good' : 'plain'} />
          <Kpi label="Chi trong kỳ" value={`${fmtMoney(data?.totalChi || 0)} ₫`} hint={`${chiCount} phiếu chi`} />
          <Kpi
            label="Tồn quỹ cuối kỳ"
            value={`${fmtMoney(closing)} ₫`}
            hint={closing < 0 ? 'Quỹ âm, cần kiểm tra lại phiếu' : 'Đầu kỳ + thu − chi'}
            variant={closing < 0 ? 'danger' : 'warn'}
          />
        </KpiGrid>

        <div className={tableWrapCls}>
          <table className="w-full text-left text-[13px] border-collapse">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} md:w-28`}>
                  <span className="hidden md:inline">Ngày</span>
                  <span className="md:hidden">Phiếu</span>
                </th>
                <th className={`${thCls} w-28 hidden md:table-cell`}>Số phiếu</th>
                <th className={`${thCls} hidden md:table-cell`}>Đối tượng</th>
                <th className={`${thCls} hidden xl:table-cell`}>Lý do</th>
                <th className={`${thCls} w-32 text-right hidden md:table-cell`}>Thu</th>
                <th className={`${thCls} w-32 text-right hidden md:table-cell`}>Chi</th>
                <th className={`${thCls} text-right md:hidden`}>Thu / chi</th>
                <th className={`${thCls} md:w-36 md:pr-5 text-right`}>Tồn quỹ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!data ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    {loading ? <Spinner /> : 'Chưa có số liệu.'}
                  </td>
                </tr>
              ) : (
                <>
                  <tr className="bg-[#faf6f1]">
                    <td className={`${tdCls} text-slate-600 tabular-nums`}>
                      {fmtDate(data.fromDate)}
                      <span className="block md:hidden text-xs">Tồn quỹ đầu kỳ</span>
                    </td>
                    <td colSpan={2} className={`${tdCls} hidden md:table-cell text-slate-600`}>
                      Tồn quỹ đầu kỳ
                    </td>
                    <td className="hidden xl:table-cell" />
                    <td colSpan={2} className="hidden md:table-cell" />
                    <td className="md:hidden" />
                    <td className={`${tdCls} md:pr-5 text-right tabular-nums font-semibold`}>{fmtMoney(data.openingCash)}</td>
                  </tr>
                  {data.items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500">
                        Không có phiếu thu chi nào khớp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    data.items.map((it) => {
                      const isThu = it.ThuAmount > 0;
                      const who = it.Partner || it.Receiver;
                      return (
                        <tr key={it.Id} className="align-top hover:bg-slate-50">
                          <td className={`${tdCls} text-slate-600 tabular-nums`}>
                            <span className="hidden md:inline">{it.VoucherDate ? fmtDate(it.VoucherDate) : ''}</span>
                            <span className="md:hidden">
                              <span className="block font-semibold text-[#1a0f07]">{it.Code}</span>
                              <span className="block text-xs">{it.VoucherDate ? fmtDate(it.VoucherDate) : ''}</span>
                              <span className="block text-xs">{who}</span>
                            </span>
                          </td>
                          <td className={`${tdCls} hidden md:table-cell font-semibold tabular-nums whitespace-nowrap`}>{it.Code}</td>
                          <td className={`${tdCls} hidden md:table-cell max-w-[18rem]`}>
                            <span className="block truncate font-medium">{who || <span className="font-normal text-slate-500">Chưa ghi</span>}</span>
                            {it.Reason && <span className="block xl:hidden text-xs text-slate-600 truncate">{it.Reason}</span>}
                          </td>
                          <td className={`${tdCls} hidden xl:table-cell max-w-[24rem] truncate text-slate-600`}>{it.Reason}</td>
                          <td className={`${tdCls} hidden md:table-cell text-right tabular-nums text-emerald-700`}>{isThu ? fmtMoney(it.ThuAmount) : ''}</td>
                          <td className={`${tdCls} hidden md:table-cell text-right tabular-nums`}>{it.ChiAmount > 0 ? fmtMoney(it.ChiAmount) : ''}</td>
                          <td className={`${tdCls} md:hidden text-right tabular-nums whitespace-nowrap ${isThu ? 'text-emerald-700' : ''}`}>
                            {isThu ? `+${fmtMoney(it.ThuAmount)}` : `−${fmtMoney(it.ChiAmount)}`}
                          </td>
                          <td className={`${tdCls} md:pr-5 text-right tabular-nums font-semibold ${it.RunningBalance < 0 ? 'text-rose-700' : ''}`}>
                            {fmtMoney(it.RunningBalance)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </>
              )}
            </tbody>
            {data && (
              <tfoot className={tfootCls}>
                <tr className="font-semibold">
                  <td className={`${tdCls} md:hidden`}>Cuối kỳ</td>
                  <td className="md:hidden" />
                  <td colSpan={3} className={`${tdCls} md:!pl-5 hidden md:table-cell`}>
                    Cộng {data.items.length} phiếu, tồn đến {fmtDate(data.toDate)}
                  </td>
                  <td className="hidden xl:table-cell" />
                  <td className={`${tdCls} hidden md:table-cell text-right tabular-nums text-emerald-700`}>{fmtMoney(data.totalThu)}</td>
                  <td className={`${tdCls} hidden md:table-cell text-right tabular-nums`}>{fmtMoney(data.totalChi)}</td>
                  <td className={`${tdCls} md:pr-5 text-right tabular-nums font-bold`}>{fmtMoney(data.closingCash)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {printModalOpen && data && (
        <CashReportPrintModal isOpen onClose={() => setPrintModalOpen(false)} report={data} companyInfo={companyInfo} />
      )}
      {openingModalOpen && <CashOpeningModal isOpen onClose={() => setOpeningModalOpen(false)} onSaved={loadReport} />}
    </div>
  );
}
