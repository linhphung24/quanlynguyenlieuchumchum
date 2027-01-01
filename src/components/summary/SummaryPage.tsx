'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { foldText } from '@/lib/searchText';
import { TongHopRow } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { safeHeaderValue, fmtDate, todayStr } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook, type CellValue } from '@/lib/excelReport';
import type { PeriodMovement } from '@/lib/services/summaryReportService';
import StockCardModal from './StockCardModal';
import { pageCls, toolbarCls, tableWrapCls, tfootCls, btnPrimary, btnIcon, tdCls, KpiGrid, Kpi, Badge, Spinner, SearchInput, Icon, fmtMoney as fmt, fmtQty } from '@/components/shared/ui';
import { ItemName, MonthNav, ToolMenu } from '@/components/shared/controls';

export default function SummaryPage() {
  const { user, toast } = useApp();
  const now = new Date();
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [rows, setRows] = useState<TongHopRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [negativeOnly, setNegativeOnly] = useState(false);

  // Stock card state
  const [selectedProductForStockCard, setSelectedProductForStockCard] = useState<string | null>(null);

  // Period lock state
  const [periodLocked, setPeriodLocked] = useState(false);
  const [periodLockedBy, setPeriodLockedBy] = useState<string | null>(null);
  const [periodLockedAt, setPeriodLockedAt] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  // Đổi tháng nhanh: chỉ nhận kết quả của lần gọi sau cùng (số liệu + trạng thái khoá sổ đúng tháng đang xem)
  const statusSeq = useRef(0);
  const loadSeq = useRef(0);

  const loadPeriodStatus = useCallback(async () => {
    const seq = ++statusSeq.current;
    try {
      const res = await fetch(`/api/periods?year=${year}&month=${month}`);
      const data = await res.json();
      if (seq !== statusSeq.current) return;
      setPeriodLocked(Boolean(data.isLocked));
      setPeriodLockedBy(data.lockedBy || null);
      setPeriodLockedAt(data.lockedAt || null);
    } catch (err) {
      console.error(err);
    }
  }, [year, month]);

  const loadSummary = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/summary?year=${year}&month=${month}`);
      const data = await res.json();
      if (seq !== loadSeq.current) return;
      if (data.summary) {
        setRows(data.summary);
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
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
    const q = foldText(search.trim());
    return rows.filter(
      (r) =>
        foldText(r.Name).includes(q) ||
        (r.Code && foldText(r.Code).includes(q)) ||
        (r.Category && foldText(r.Category).includes(q))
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

  const canLock = ['admin', 'manager', 'ketoan'].includes(user?.Role || '');
  const lastDay = new Date(year, month, 0).getDate();
  const negativeCount = filteredRows.filter((r) => r.TonCuoi < 0 || r.TonDau < 0).length;
  const shownRows = negativeOnly ? filteredRows.filter((r) => r.TonCuoi < 0 || r.TonDau < 0) : filteredRows;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <MonthNav
            value={`${year}-${String(month).padStart(2, '0')}`}
            onChange={(m) => {
              const [y, mo] = m.split('-').map(Number);
              setYear(y);
              setMonth(mo);
            }}
          />
          {periodLocked && (
            <Badge tone="red" title={periodLockedBy ? `Khoá bởi ${periodLockedBy}` : undefined}>
              Đã khoá sổ{periodLockedBy ? ` · ${periodLockedBy}` : ''}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Mã, tên hàng, danh mục" className="w-52" />
          <button onClick={loadSummary} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
          <ToolMenu
            items={[
              {
                icon: periodLocked ? 'unlock' : 'lock',
                label: periodLocked ? `Mở khoá sổ ${month}/${year}` : `Khoá sổ ${month}/${year}`,
                hint: periodLocked ? 'Cho sửa lại chứng từ của tháng này' : 'Chặn thêm, sửa, xoá chứng từ kho và thu chi trong tháng',
                hidden: !canLock,
                disabled: locking || loading,
                onClick: handleTogglePeriodLock,
              },
            ]}
          />
          <button
            onClick={exportExcel}
            disabled={filteredRows.length === 0 || exporting || loading}
            className={btnPrimary}
            title="Tổng hợp, sổ chi tiết từng mặt hàng và danh sách phát sinh"
          >
            <Icon name="download" /> {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Tồn đầu kỳ" value={`${fmt(totals.tienDau)} ₫`} hint={`Ngày 01/${String(month).padStart(2, '0')}/${year}`} />
        <Kpi label="Nhập trong kỳ" value={`${fmt(totals.tienNhap)} ₫`} hint="Phiếu nhập đã duyệt" />
        <Kpi label="Xuất trong kỳ" value={`${fmt(totals.tienXuat)} ₫`} hint="Theo giá xuất từng lô" />
        <Kpi label="Tồn cuối kỳ" value={`${fmt(totals.tienCuoi)} ₫`} hint={`Đến ${lastDay}/${String(month).padStart(2, '0')}/${year}`} variant="warn" />
      </KpiGrid>

      {!loading && negativeCount > 0 && (
        <div className="shrink-0 px-4 md:px-5 py-2 bg-[#fbd9d6] text-[#8c1d16] text-[13px] flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <b>{negativeCount} mặt hàng tồn âm.</b> Thường do thiếu phiếu nhập hoặc tồn đầu kỳ khai sai.
          </span>
          <button className="font-bold underline underline-offset-2" onClick={() => setNegativeOnly((v) => !v)}>
            {negativeOnly ? 'Xem tất cả' : 'Chỉ xem các mặt hàng này'}
          </button>
        </div>
      )}

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[70rem]">
          <thead className="sticky top-0 bg-white text-[#5b4a3b] z-10 text-xs">
            <tr>
              <th rowSpan={2} className="px-3 md:pl-5 py-2 font-bold align-bottom border-b-2 border-[#1a0f07]">Tên hàng</th>
              <th rowSpan={2} className="px-2 py-2 w-14 font-bold align-bottom border-b-2 border-[#1a0f07]">ĐVT</th>
              <th rowSpan={2} className="px-2 py-2 w-24 text-right font-bold align-bottom border-b-2 border-[#1a0f07]">Đơn giá</th>
              {['Tồn đầu kỳ', 'Nhập', 'Xuất', 'Tồn cuối kỳ'].map((g) => (
                <th key={g} colSpan={2} className="px-2 pt-2 pb-0.5 text-center font-bold border-l border-[#e6dccf]">
                  {g}
                </th>
              ))}
            </tr>
            <tr>
              {['dau', 'nhap', 'xuat', 'cuoi'].map((k) => (
                <React.Fragment key={k}>
                  <th className="px-2 pb-2 w-20 text-right font-semibold border-b-2 border-b-[#1a0f07] border-l border-l-[#e6dccf]">SL</th>
                  <th className="px-2 pb-2 w-28 text-right font-semibold border-b-2 border-[#1a0f07]">Tiền</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading || shownRows.length === 0 ? (
              <tr>
                <td colSpan={11} className="p-8 text-center text-slate-500">
                  {loading ? <Spinner label="Đang tổng hợp..." /> : search ? 'Không có mặt hàng nào khớp từ khoá.' : `Tháng ${month}/${year} chưa có tồn hay phát sinh nào.`}
                </td>
              </tr>
            ) : (
              shownRows.map((r, i) => (
                <tr key={r.ProductId ?? `${r.Name}-${i}`} className="hover:bg-slate-50">
                  <td className="px-3 md:pl-5 py-2">
                    <ItemName name={r.Name} code={r.Code} sub={r.Category} onClick={() => setSelectedProductForStockCard(r.Name)} title="Xem thẻ kho" />
                  </td>
                  <td className="px-2 py-2 text-slate-600">{r.Unit}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-slate-600">{fmt(r.DonGia)}</td>
                  <Pair qty={r.TonDau} money={r.TienDau} />
                  <Pair qty={r.Nhap} money={r.TienNhap} />
                  <Pair qty={r.Xuat} money={r.TienXuat} />
                  <Pair qty={r.TonCuoi} money={r.TienCuoi} strong />
                </tr>
              ))
            )}
          </tbody>
          {!loading && shownRows.length > 0 && !negativeOnly && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={3} className={`${tdCls} md:pl-5 font-semibold`}>{fmtQty(filteredRows.length)} mặt hàng</td>
                {[totals.tienDau, totals.tienNhap, totals.tienXuat, totals.tienCuoi].map((v, k) => (
                  <td key={k} colSpan={2} className="px-2 py-2.5 text-right tabular-nums font-bold border-l border-[#e6dccf]">
                    {fmt(v)}
                  </td>
                ))}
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

/** 1 cặp ô Số lượng + Tiền. Trống khi không phát sinh; số lượng âm tô đỏ (dữ liệu lệch — xem Đối chiếu tồn kho). */
function Pair({ qty, money, strong }: { qty: number; money: number; strong?: boolean }) {
  const v = Number(qty) || 0;
  const bad = v < 0 ? 'bg-[#fbd9d6]/60 text-[#8c1d16] font-bold' : strong ? 'font-bold' : '';
  return (
    <>
      <td className={`px-2 py-2 text-right tabular-nums border-l border-slate-100 ${bad}`} title={v < 0 ? 'Tồn âm, kiểm tra ở Đối chiếu tồn kho' : undefined}>
        {v === 0 && !strong ? '' : fmtQty(v)}
      </td>
      <td className={`px-2 py-2 text-right tabular-nums ${v < 0 ? bad : strong ? 'font-semibold' : 'text-slate-600'}`}>{!money && !strong ? '' : fmt(money)}</td>
    </>
  );
}
