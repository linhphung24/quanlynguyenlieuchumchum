'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { TongHopRow } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { safeHeaderValue, fmtDate, todayStr } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook, type CellValue } from '@/lib/excelReport';
import type { PeriodMovement } from '@/services/summaryReportService';
import StockCardModal from './StockCardModal';

export default function SummaryPage() {
  const { user, toast } = useApp();
  const now = new Date();
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [rows, setRows] = useState<TongHopRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  // Stock card state
  const [selectedProductForStockCard, setSelectedProductForStockCard] = useState<string | null>(null);

  // Period lock state
  const [periodLocked, setPeriodLocked] = useState(false);
  const [periodLockedBy, setPeriodLockedBy] = useState<string | null>(null);
  const [periodLockedAt, setPeriodLockedAt] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const loadPeriodStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/periods?year=${year}&month=${month}`);
      const data = await res.json();
      setPeriodLocked(Boolean(data.isLocked));
      setPeriodLockedBy(data.lockedBy || null);
      setPeriodLockedAt(data.lockedAt || null);
    } catch (err) {
      console.error(err);
    }
  }, [year, month]);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/summary?year=${year}&month=${month}`);
      const data = await res.json();
      if (data.summary) {
        setRows(data.summary);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    loadSummary();
    loadPeriodStatus();
  }, [loadSummary, loadPeriodStatus]);

  const handleTogglePeriodLock = async () => {
    const nextLocked = !periodLocked;
    const confirmMsg = nextLocked
      ? `Bạn có chắc muốn KHÓA SỔ kỳ kế toán Tháng ${month}/${year}? Sau khi khóa, hệ thống sẽ NGĂN CHẶN mọi hành vi thêm, sửa, xóa chứng từ kho và thu chi trong tháng này.`
      : `Bạn có chắc muốn MỞ KHÓA SỔ kỳ kế toán Tháng ${month}/${year}?`;
    if (!confirm(confirmMsg)) return;

    setLocking(true);
    try {
      const userName = user?.FullName || user?.Username || 'ketoan';
      const res = await fetch('/api/periods', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user': safeHeaderValue(userName, 'ketoan'),
        },
        body: JSON.stringify({
          year,
          month,
          isLocked: nextLocked,
          currentUser: userName,
        }),
      });

      if (res.ok) {
        toast(
          nextLocked
            ? `Đã khóa sổ kỳ Tháng ${month}/${year}`
            : `Đã mở khóa sổ kỳ Tháng ${month}/${year}`,
          'success'
        );
        loadPeriodStatus();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi cập nhật trạng thái khóa sổ');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLocking(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter(
      (r) =>
        r.Name.toLowerCase().includes(q) ||
        (r.Code && r.Code.toLowerCase().includes(q)) ||
        (r.Category && r.Category.toLowerCase().includes(q))
    );
  }, [rows, search]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        tienDau: acc.tienDau + r.TienDau,
        tienNhap: acc.tienNhap + r.TienNhap,
        tienXuat: acc.tienXuat + r.TienXuat,
        tienCuoi: acc.tienCuoi + r.TienCuoi,
      }),
      { tienDau: 0, tienNhap: 0, tienXuat: 0, tienCuoi: 0 }
    );
  }, [filteredRows]);

  const [exporting, setExporting] = useState(false);

  // Excel 3 sheet: Tổng hợp NXT · Sổ chi tiết từng mặt hàng (tồn đầu → phát sinh → tồn cuối) · Danh sách phát sinh (lọc/pivot)
  const exportExcel = async () => {
    setExporting(true);
    try {
      const pad = (n: number) => String(n).padStart(2, '0');
      const lastDayOfMonth = new Date(year, month, 0).getDate();
      const [companyLines, movRes] = await Promise.all([
        fetchCompanyLines(),
        fetch(`/api/summary/movements?year=${year}&month=${month}`).then((r) => r.json()),
      ]);
      if (movRes.error) throw new Error(movRes.error);
      const movements: PeriodMovement[] = movRes.movements || [];

      const infoLines = [
        ...companyLines,
        `Kỳ báo cáo: Tháng ${pad(month)}/${year} (từ 01/${pad(month)}/${year} đến ${lastDayOfMonth}/${pad(month)}/${year})`,
        ...(search.trim() ? [`Lọc theo: "${search.trim()}" (${filteredRows.length}/${rows.length} mặt hàng)`] : []),
      ];
      const createdLine = `Ngày lập: ${fmtDate(todayStr())} - Người lập: ${user?.FullName || user?.Username || ''}`;
      const dateCell = (d: string) => (d ? fmtDate(d) : '');
      const typeLabel = (t: string) => (t === 'in' ? 'Nhập' : 'Xuất');
      const qtyMoneyCols = (n: number) =>
        Array.from({ length: n }).flatMap(() => [
          { header: 'Số lượng', width: 11, format: 'qty' as const },
          { header: 'Thành tiền', width: 15, format: 'money' as const },
        ]);

      // --- Sheet 1: Tổng hợp ---
      // Chỉ cộng số lượng khi mọi dòng cùng ĐVT (chưa có bảng quy đổi đơn vị)
      const sameUnit = new Set(filteredRows.map((r) => r.Unit)).size === 1;
      const sumQty = (k: 'TonDau' | 'Nhap' | 'Xuat' | 'TonCuoi') =>
        sameUnit ? filteredRows.reduce((a, r) => a + (Number(r[k]) || 0), 0) : null;
      const summarySheet = buildReportSheet({
        title: 'BÁO CÁO TỔNG HỢP NHẬP - XUẤT - TỒN KHO',
        infoLines,
        groups: [
          { label: 'STT', span: 1 },
          { label: 'Mã hàng', span: 1 },
          { label: 'Tên hàng', span: 1 },
          { label: 'Danh mục', span: 1 },
          { label: 'ĐVT', span: 1 },
          { label: 'Đơn giá', span: 1 },
          { label: 'Tồn đầu kỳ', span: 2 },
          { label: 'Nhập trong kỳ', span: 2 },
          { label: 'Xuất trong kỳ', span: 2 },
          { label: 'Tồn cuối kỳ', span: 2 },
        ],
        columns: [
          { header: 'STT', width: 5 },
          { header: 'Mã hàng', width: 12 },
          { header: 'Tên hàng', width: 36 },
          { header: 'Danh mục', width: 14 },
          { header: 'ĐVT', width: 7 },
          { header: 'Đơn giá', width: 12, format: 'money' },
          ...qtyMoneyCols(4),
        ],
        rows: filteredRows.map((r, i) => [
          i + 1, r.Code, r.Name, r.Category, r.Unit, r.DonGia,
          r.TonDau, r.TienDau, r.Nhap, r.TienNhap, r.Xuat, r.TienXuat, r.TonCuoi, r.TienCuoi,
        ]),
        totalRow: [
          null, null, `Cộng ${filteredRows.length} mặt hàng`, null, null, null,
          sumQty('TonDau'), totals.tienDau, sumQty('Nhap'), totals.tienNhap,
          sumQty('Xuat'), totals.tienXuat, sumQty('TonCuoi'), totals.tienCuoi,
        ],
        footerLines: [createdLine],
      });

      // --- Sheet 2: Sổ chi tiết theo mặt hàng ---
      const byProduct = new Map<number, PeriodMovement[]>();
      for (const m of movements) {
        if (!byProduct.has(m.ProductId)) byProduct.set(m.ProductId, []);
        byProduct.get(m.ProductId)!.push(m);
      }
      const ledgerRows: CellValue[][] = [];
      for (const r of filteredRows) {
        const list = r.ProductId != null ? byProduct.get(r.ProductId) || [] : [];
        ledgerRows.push([`${r.Code ? r.Code + ' - ' : ''}${r.Name} (${r.Unit})`]);
        ledgerRows.push([null, null, null, null, 'Tồn đầu kỳ', null, null, null, null, null, r.TonDau, r.TienDau]);
        let bal = Number(r.TonDau) || 0;
        let qIn = 0;
        let tIn = 0;
        let qOut = 0;
        let tOut = 0;
        for (const m of list) {
          const isIn = m.Type === 'in';
          bal += isIn ? m.Qty : -m.Qty;
          if (isIn) {
            qIn += m.Qty;
            tIn += m.Amount;
          } else {
            qOut += m.Qty;
            tOut += m.Amount;
          }
          ledgerRows.push([
            dateCell(m.InvDate), m.InvoiceCode, typeLabel(m.Type), m.Partner, m.Note, m.Price,
            isIn ? m.Qty : null, isIn ? m.Amount : null,
            isIn ? null : m.Qty, isIn ? null : m.Amount,
            bal, null,
          ]);
        }
        ledgerRows.push([null, null, null, null, 'Cộng phát sinh', null, qIn, tIn, qOut, tOut, null, null]);
        ledgerRows.push([null, null, null, null, 'Tồn cuối kỳ', null, null, null, null, null, r.TonCuoi, r.TienCuoi]);
        ledgerRows.push([]);
      }
      const ledgerSheet = buildReportSheet({
        title: 'SỔ CHI TIẾT VẬT TƯ, HÀNG HOÁ',
        infoLines,
        groups: [
          { label: 'Ngày CT', span: 1 },
          { label: 'Số CT', span: 1 },
          { label: 'Loại', span: 1 },
          { label: 'Đối tác', span: 1 },
          { label: 'Diễn giải', span: 1 },
          { label: 'Đơn giá', span: 1 },
          { label: 'Nhập', span: 2 },
          { label: 'Xuất', span: 2 },
          { label: 'Tồn', span: 2 },
        ],
        columns: [
          { header: 'Ngày CT', width: 11 },
          { header: 'Số CT', width: 15 },
          { header: 'Loại', width: 7 },
          { header: 'Đối tác', width: 24 },
          { header: 'Diễn giải', width: 30 },
          { header: 'Đơn giá', width: 12, format: 'money' },
          ...qtyMoneyCols(3),
        ],
        rows: ledgerRows,
        footerLines: [createdLine],
      });

      // --- Sheet 3: Danh sách phát sinh (mỗi dòng phiếu 1 hàng) ---
      const shownIds = new Set(filteredRows.map((r) => r.ProductId));
      const flat = movements.filter((m) => shownIds.has(m.ProductId));
      const flatSheet = buildReportSheet({
        title: 'DANH SÁCH PHÁT SINH NHẬP - XUẤT',
        infoLines,
        columns: [
          { header: 'STT', width: 5 },
          { header: 'Ngày CT', width: 11 },
          { header: 'Số CT', width: 15 },
          { header: 'Loại', width: 7 },
          { header: 'Đối tác', width: 24 },
          { header: 'Mã hàng', width: 12 },
          { header: 'Tên hàng', width: 32 },
          { header: 'ĐVT', width: 7 },
          { header: 'SL nhập', width: 11, format: 'qty' },
          { header: 'SL xuất', width: 11, format: 'qty' },
          { header: 'Đơn giá', width: 12, format: 'money' },
          { header: 'Thành tiền', width: 15, format: 'money' },
          { header: 'Diễn giải', width: 30 },
        ],
        rows: flat.map((m, i) => [
          i + 1, dateCell(m.InvDate), m.InvoiceCode, typeLabel(m.Type), m.Partner,
          m.ProductCode, m.ProductName, m.Unit,
          m.Type === 'in' ? m.Qty : null, m.Type === 'in' ? null : m.Qty,
          m.Price, m.Amount, m.Note,
        ]),
      });

      writeWorkbook(
        [
          { name: 'Tổng hợp NXT', ws: summarySheet },
          { name: 'Sổ chi tiết', ws: ledgerSheet },
          { name: 'Phát sinh', ws: flatSheet },
        ],
        `NXT_chi_tiet_${pad(month)}_${year}.xlsx`
      );
    } catch (err: any) {
      toast('Lỗi xuất Excel: ' + (err?.message || String(err)), 'error');
    } finally {
      setExporting(false);
    }
  };

  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');
  const fmtQty = (n: number) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  const canLock = ['admin', 'manager', 'ketoan'].includes(user?.Role || '');
  const lastDay = new Date(year, month, 0).getDate();
  const yearOptions = Array.from({ length: now.getFullYear() - 2024 + 2 }, (_, i) => 2024 + i);
  const negativeCount = filteredRows.filter((r) => r.TonCuoi < 0 || r.TonDau < 0).length;

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportExcel}
            disabled={filteredRows.length === 0 || exporting}
            className={btnPrimary}
            title="Tổng hợp NXT + sổ chi tiết từng mặt hàng + danh sách phát sinh"
          >
            <Icon name="download" />
            {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>

          <div className="h-5 w-px bg-slate-200 mx-1" />

          {/* Khoá sổ kỳ */}
          {periodLocked ? (
            <span
              className="h-8 px-2.5 rounded-md bg-rose-50 text-rose-700 text-xs font-medium flex items-center gap-1.5"
              title={periodLockedBy ? `Khoá bởi ${periodLockedBy}` : undefined}
            >
              <Icon name="lock" />
              Đã khoá sổ {month}/{year}
              {periodLockedBy && <span className="font-normal text-rose-500">· {periodLockedBy}</span>}
            </span>
          ) : (
            <span className="h-8 px-2.5 rounded-md bg-slate-100 text-slate-600 text-xs flex items-center gap-1.5">
              <Icon name="unlock" />
              Kỳ đang mở
            </span>
          )}
          {canLock && (
            <button
              onClick={handleTogglePeriodLock}
              disabled={locking}
              className={`${btnSecondary} ${periodLocked ? '' : 'hover:text-rose-700 hover:border-rose-300'}`}
            >
              {locking ? (periodLocked ? 'Đang mở...' : 'Đang khoá...') : periodLocked ? 'Mở khoá sổ' : `Khoá sổ ${month}/${year}`}
            </button>
          )}

          <button onClick={loadSummary} title="Nạp lại" className={btnIcon}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>

        {/* Bộ lọc */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className={inputCls}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {m}
              </option>
            ))}
          </select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={inputCls}>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <div className="relative">
            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="search" />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã, tên hàng, danh mục..."
              className={`${inputCls} pl-7 w-56`}
            />
          </div>
        </div>
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
        <Kpi label="Tồn đầu kỳ" value={`${fmt(totals.tienDau)} ₫`} hint={`Ngày 01/${String(month).padStart(2, '0')}/${year}`} tone="text-slate-900" />
        <Kpi label="Nhập trong kỳ" value={`${fmt(totals.tienNhap)} ₫`} hint="Phiếu nhập đã duyệt" tone="text-slate-900" />
        <Kpi label="Xuất trong kỳ" value={`${fmt(totals.tienXuat)} ₫`} hint="Theo giá xuất FIFO" tone="text-slate-900" />
        <Kpi
          label="Tồn cuối kỳ"
          value={`${fmt(totals.tienCuoi)} ₫`}
          hint={
            negativeCount > 0
              ? `${filteredRows.length} mặt hàng · ${negativeCount} dòng tồn âm`
              : `${filteredRows.length} mặt hàng · đến ${lastDay}/${String(month).padStart(2, '0')}/${year}`
          }
          tone="text-[#c8773a]"
        />
      </div>

      {/* Bảng NXT */}
      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse min-w-[1280px]">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 z-10 text-[11px] uppercase tracking-wide">
            <tr>
              <th rowSpan={2} className="px-3 py-2 w-10 text-center font-medium border-b border-slate-200">#</th>
              <th rowSpan={2} className="px-3 py-2 w-24 font-medium border-b border-slate-200">Mã hàng</th>
              <th rowSpan={2} className="px-3 py-2 font-medium border-b border-slate-200">Tên hàng</th>
              <th rowSpan={2} className="px-3 py-2 w-14 text-center font-medium border-b border-slate-200">ĐVT</th>
              <th rowSpan={2} className="px-3 py-2 w-24 text-right font-medium border-b border-slate-200">Đơn giá</th>
              <th colSpan={2} className={groupTh}>Tồn đầu kỳ</th>
              <th colSpan={2} className={groupTh}>Nhập trong kỳ</th>
              <th colSpan={2} className={groupTh}>Xuất trong kỳ</th>
              <th colSpan={2} className={groupTh}>Tồn cuối kỳ</th>
              <th rowSpan={2} className="px-3 py-2 w-20 border-b border-slate-200" />
            </tr>
            <tr className="text-[10px]">
              {['dau', 'nhap', 'xuat', 'cuoi'].map((k) => (
                <React.Fragment key={k}>
                  <th className={`${subTh} w-20 border-l border-slate-200`}>SL</th>
                  <th className={`${subTh} w-28`}>Tiền</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={14} className="p-8 text-center text-slate-400">
                  <div className="flex items-center justify-center gap-2">
                    <span className="w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                    <span>Đang tổng hợp...</span>
                  </div>
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={14} className="p-8 text-center text-slate-400">
                  Không có phát sinh hàng hoá trong tháng {month}/{year}.
                </td>
              </tr>
            ) : (
              filteredRows.map((r, i) => (
                <tr key={r.ProductId ?? `${r.Name}-${i}`} className="group hover:bg-slate-50 transition-colors">
                  <td className="px-3 py-2 text-center text-slate-400">{i + 1}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{r.Code || '—'}</td>
                  <td className="px-3 py-2">
                    <button
                      onClick={() => setSelectedProductForStockCard(r.Name)}
                      className="text-left font-medium text-slate-800 hover:text-[#c8773a] hover:underline"
                      title="Xem thẻ kho"
                    >
                      {r.Name}
                    </button>
                    {r.Category && <div className="text-[11px] text-slate-400">{r.Category}</div>}
                  </td>
                  <td className="px-3 py-2 text-center text-slate-600">{r.Unit}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-500">{fmt(r.DonGia)}</td>

                  <QtyCell value={r.TonDau} fmtQty={fmtQty} />
                  <td className="px-3 py-2 text-right font-mono text-slate-600">{fmt(r.TienDau)}</td>

                  <QtyCell value={r.Nhap} fmtQty={fmtQty} />
                  <td className="px-3 py-2 text-right font-mono text-slate-600">
                    {r.TienNhap ? fmt(r.TienNhap) : <span className="text-slate-300">—</span>}
                  </td>

                  <QtyCell value={r.Xuat} fmtQty={fmtQty} />
                  <td className="px-3 py-2 text-right font-mono text-slate-600">
                    {r.TienXuat ? fmt(r.TienXuat) : <span className="text-slate-300">—</span>}
                  </td>

                  <QtyCell value={r.TonCuoi} fmtQty={fmtQty} strong />
                  <td className={`px-3 py-2 text-right font-mono font-semibold ${r.TienCuoi < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                    {fmt(r.TienCuoi)}
                  </td>

                  <td className="px-2 py-1.5 text-center">
                    <button
                      onClick={() => setSelectedProductForStockCard(r.Name)}
                      className="px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-600 hover:border-[#c8773a] hover:text-[#c8773a] text-[11px] font-medium opacity-70 group-hover:opacity-100 transition"
                      title="Xem thẻ kho chi tiết từng ngày"
                    >
                      Thẻ kho
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && filteredRows.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
              <tr>
                <td colSpan={5} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                  Cộng {filteredRows.length} mặt hàng
                </td>
                <td className="border-l border-slate-200" />
                <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{fmt(totals.tienDau)}</td>
                <td className="border-l border-slate-200" />
                <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{fmt(totals.tienNhap)}</td>
                <td className="border-l border-slate-200" />
                <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800">{fmt(totals.tienXuat)}</td>
                <td className="border-l border-slate-200" />
                <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{fmt(totals.tienCuoi)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Stock Card Modal */}
      {selectedProductForStockCard && (
        <StockCardModal
          isOpen={Boolean(selectedProductForStockCard)}
          onClose={() => setSelectedProductForStockCard(null)}
          productName={selectedProductForStockCard}
          initialFromDate={`${year}-${String(month).padStart(2, '0')}-01`}
          initialToDate={`${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`}
        />
      )}
    </div>
  );
}

const inputCls =
  'h-8 bg-white border border-slate-300 rounded-md px-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:border-[#c8773a]';
const btnPrimary =
  'h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 transition-colors disabled:opacity-40';
const btnSecondary =
  'h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors disabled:opacity-40';
const btnIcon =
  'h-8 w-8 bg-white hover:bg-slate-50 text-slate-600 border border-slate-300 rounded-md flex items-center justify-center transition-colors';
const groupTh = 'px-3 pt-2 pb-1 text-center font-medium text-slate-600 border-l border-slate-200';
const subTh = 'px-3 pb-1.5 pt-0.5 text-right font-medium border-b border-slate-200';

// Ô số lượng: trống thì gạch mờ, âm tô đỏ (dữ liệu lệch — xem Đối chiếu tồn kho)
function QtyCell({
  value,
  fmtQty,
  strong,
}: {
  value: number;
  fmtQty: (n: number) => string;
  strong?: boolean;
}) {
  const v = Number(value) || 0;
  return (
    <td
      className={`px-3 py-2 text-right font-mono border-l border-slate-100 ${
        v < 0 ? 'text-rose-700 bg-rose-50/60' : strong ? 'font-semibold text-slate-900' : 'text-slate-800'
      }`}
      title={v < 0 ? 'Tồn âm — dữ liệu lệch, kiểm tra ở Đối chiếu tồn kho' : undefined}
    >
      {v === 0 && !strong ? <span className="text-slate-300">—</span> : fmtQty(v)}
    </td>
  );
}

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
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 15v5h16v-5'],
  lock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  unlock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 7.5-2'],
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
