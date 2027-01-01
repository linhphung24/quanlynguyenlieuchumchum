'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';

import { pageCls, toolbarCls, inputCls, tdCls, tfootCls, tableWrapCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Badge, BadgeTone, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ItemName } from '@/components/shared/controls';
import { ceilMoney, toLocalDateStr } from '@/lib/utils';

type Status = 'out' | 'low' | 'ok' | 'unset';

interface Row {
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  Supplier: string;
  StockQty: number;
  MinStock: number;
  Shortage: number;
  CostPrice: number;
  ShortageValue: number;
  Status: Status;
}

const STATUS_META: Record<Status, { label: string; tone: BadgeTone }> = {
  out: { label: 'Hết hàng', tone: 'red' },
  low: { label: 'Dưới định mức', tone: 'amber' },
  ok: { label: 'Đủ hàng', tone: 'green' },
  unset: { label: 'Chưa đặt định mức', tone: 'neutral' },
};

const qty = (n: number) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
const money = (n: number) => ceilMoney(n).toLocaleString('vi-VN');

export default function MinStockReportPage() {
  const { toast, setActivePage } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<'need' | Status | 'all'>('need');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports/inventory?type=minstock');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được báo cáo');
      setRows(data.rows || []);
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { out: 0, low: 0, ok: 0, unset: 0 };
    for (const r of rows) c[r.Status]++;
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = foldText(search.trim());
    return rows
      .filter((r) =>
        filter === 'all' ? true : filter === 'need' ? r.Status === 'out' || r.Status === 'low' : r.Status === filter
      )
      .filter(
        (r) =>
          !q ||
          foldText(r.Name).includes(q) ||
          foldText(r.Code).includes(q) ||
          foldText(r.Supplier).includes(q)
      )
      .sort((a, b) => b.ShortageValue - a.ShortageValue);
  }, [rows, filter, search]);

  const totalShortage = useMemo(() => filtered.reduce((s, r) => s + r.ShortageValue, 0), [filtered]);

  const exportExcel = () => {
    const data = filtered.map((r, i) => ({
      STT: i + 1,
      'Mã hàng': r.Code,
      'Tên hàng': r.Name,
      'Danh mục': r.Category,
      'Nhà cung cấp': r.Supplier,
      ĐVT: r.Unit,
      'Tồn hiện tại': r.StockQty,
      'Định mức tối thiểu': r.MinStock,
      'Cần bổ sung': r.Shortage,
      'Đơn giá vốn (₫)': r.CostPrice,
      'Dự toán tiền (₫)': Math.round(r.ShortageValue),
      'Tình trạng': STATUS_META[r.Status].label,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DuoiDinhMuc');
    XLSX.writeFile(wb, `TonKho_DuoiDinhMuc_${toLocalDateStr(new Date())}.xlsx`);
  };

  const toggleFilter = (key: typeof filter) => setFilter((cur) => (cur === key ? 'all' : key));

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={exportExcel} disabled={filtered.length === 0} className={btnPrimary}>
            <Icon name="download" />
            Xuất Excel
          </button>
          <button onClick={load} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
          <button onClick={() => setActivePage('products')} className="text-[13px] font-semibold underline underline-offset-2 ml-1">
            Sửa mức tối thiểu ở Kho hàng
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className={inputCls}>
            <option value="need">Cần nhập thêm ({counts.out + counts.low})</option>
            {(Object.keys(STATUS_META) as Status[]).map((k) => (
              <option key={k} value={k}>
                {STATUS_META[k].label} ({counts[k]})
              </option>
            ))}
            <option value="all">Tất cả ({rows.length})</option>
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Mã, tên hàng, NCC" className="w-52" />
        </div>
      </div>

      <KpiGrid>
        <Kpi
          label="Cần nhập thêm"
          value={counts.out + counts.low}
          hint={filter === 'need' ? 'Đang lọc, bấm để bỏ lọc' : 'Hết hàng + dưới định mức'}
          variant={counts.out + counts.low > 0 ? 'warn' : 'plain'}
          active={filter === 'need'}
          onClick={() => toggleFilter('need')}
        />
        <Kpi
          label="Hết hàng"
          value={counts.out}
          hint={filter === 'out' ? 'Đang lọc, bấm để bỏ lọc' : 'Tồn từ 0 trở xuống'}
          tone={counts.out > 0 ? 'text-rose-700' : 'text-slate-500'}
          active={filter === 'out'}
          onClick={() => toggleFilter('out')}
        />
        <Kpi
          label="Chưa đặt định mức"
          value={counts.unset}
          hint={filter === 'unset' ? 'Đang lọc, bấm để bỏ lọc' : 'Không cảnh báo được'}
          tone={counts.unset > 0 ? 'text-slate-900' : 'text-slate-500'}
          active={filter === 'unset'}
          onClick={() => toggleFilter('unset')}
        />
        <Kpi label="Dự toán tiền nhập bổ sung" value={`${money(totalShortage)} ₫`} hint="Theo giá vốn, các dòng đang hiển thị" />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[58rem]">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-40`}>Nhà cung cấp</th>
              <th className={`${thCls} w-32 text-right`}>Hiện còn</th>
              <th className={`${thCls} w-24 text-right`}>Định mức</th>
              <th className={`${thCls} w-28 whitespace-nowrap text-right`}>Cần nhập</th>
              <th className={`${thCls} w-28 text-right`}>Giá vốn</th>
              <th className={`${thCls} w-32 whitespace-nowrap text-right`}>Tiền dự kiến</th>
              <th className={`${thCls} w-32 text-center`}>Tình trạng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="p-8 text-center">
                  <Spinner />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-500">
                  Không có mặt hàng phù hợp.
                </td>
              </tr>
            ) : (
              filtered.map((r, i) => (
                <tr key={r.Name} className="hover:bg-slate-50">
                  <td className={`${tdCls} md:pl-5`}>
                    <ItemName name={r.Name} code={r.Code} sub={r.Category} />
                  </td>
                  <td className="px-3 py-2 text-slate-600 truncate max-w-[10rem]">{r.Supplier}</td>
                  <td className={`px-3 py-2 text-right tabular-nums font-semibold ${r.Status === 'out' ? 'text-rose-700' : 'text-slate-900'}`}>{qty(r.StockQty)} <span className="font-normal text-slate-600">{r.Unit}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-500">{r.MinStock ? qty(r.MinStock) : ''}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold">{r.Shortage ? qty(r.Shortage) : ''}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-500">{money(r.CostPrice)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-900">{r.ShortageValue ? money(r.ShortageValue) : ''}</td>
                  <td className="px-3 py-2 text-center">
                    <Badge tone={STATUS_META[r.Status].tone}>{STATUS_META[r.Status].label}</Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && filtered.length > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={6} className="px-3 py-2.5 text-[13px] font-semibold">
                  Cộng {filtered.length} mặt hàng
                </td>
                <td className="px-3 py-2 text-right tabular-nums font-bold text-slate-900">{money(totalShortage)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
