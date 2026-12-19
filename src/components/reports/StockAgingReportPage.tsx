'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';

import { pageCls, toolbarCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ceilMoney } from '@/lib/utils';
// Giữ khớp với AGING_BUCKETS trong services/inventoryReportService.ts
const BUCKETS = [
  { key: 'b30', label: '0–30 ngày' },
  { key: 'b60', label: '31–60 ngày' },
  { key: 'b90', label: '61–90 ngày' },
  { key: 'b180', label: '91–180 ngày' },
  { key: 'bOver', label: 'Trên 180 ngày' },
] as const;

type BucketKey = (typeof BUCKETS)[number]['key'];

interface Row {
  ProductCode: string;
  ProductName: string;
  Category: string;
  Unit: string;
  TotalQty: number;
  TotalValue: number;
  OldestDate: string | null;
  MaxAgeDays: number;
  Qty: Record<BucketKey, number>;
  Value: Record<BucketKey, number>;
}

const qty = (n: number) => (n ? Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 4 }) : '');
const money = (n: number) => ceilMoney(n).toLocaleString('vi-VN');
const dmy = (s: string | null) => (s ? s.split('-').reverse().join('/') : '—');

export default function StockAgingReportPage() {
  const { toast } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [showValue, setShowValue] = useState(true);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports/inventory?type=aging');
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.ProductName.toLowerCase().includes(q) || r.ProductCode.toLowerCase().includes(q));
  }, [rows, search]);

  const totals = useMemo(() => {
    const t = { all: 0 } as Record<BucketKey | 'all', number>;
    for (const b of BUCKETS) t[b.key] = 0;
    for (const r of filtered) {
      t.all += r.TotalValue;
      for (const b of BUCKETS) t[b.key] += r.Value[b.key];
    }
    return t;
  }, [filtered]);

  const exportExcel = () => {
    const data = filtered.map((r, i) => {
      const row: Record<string, string | number> = {
        STT: i + 1,
        'Mã hàng': r.ProductCode,
        'Tên hàng': r.ProductName,
        ĐVT: r.Unit,
        'Tổng tồn': r.TotalQty,
        'Tổng giá trị (₫)': Math.round(r.TotalValue),
        'Lô cũ nhất': dmy(r.OldestDate),
        'Tuổi tối đa (ngày)': r.MaxAgeDays,
      };
      for (const b of BUCKETS) {
        row[`SL ${b.label}`] = r.Qty[b.key];
        row[`Tiền ${b.label} (₫)`] = Math.round(r.Value[b.key]);
      }
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TuoiTonKho');
    XLSX.writeFile(wb, `TuoiTonKho_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const over90 = totals.b180 + totals.bOver;
  const oldest = filtered.reduce<Row | null>((a, r) => (!a || r.MaxAgeDays > a.MaxAgeDays ? r : a), null);

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={exportExcel} disabled={filtered.length === 0} className={btnPrimary}>
            <Icon name="download" />
            Xuất Excel
          </button>
          <button onClick={load} title="Nạp lại" className={btnIcon}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
          <span className="text-[11px] text-slate-400 ml-1">Tuổi tính từ ngày nhập lô đến hôm nay, chỉ lô còn tồn</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex h-8 rounded-md border border-slate-300 overflow-hidden">
            <button
              onClick={() => setShowValue(true)}
              className={`px-3 ${showValue ? 'bg-[#fdf6ec] text-slate-900 font-medium' : 'bg-white text-slate-500 hover:bg-slate-50'}`}
            >
              Giá trị
            </button>
            <button
              onClick={() => setShowValue(false)}
              className={`px-3 border-l border-slate-300 ${!showValue ? 'bg-[#fdf6ec] text-slate-900 font-medium' : 'bg-white text-slate-500 hover:bg-slate-50'}`}
            >
              Số lượng
            </button>
          </div>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã hoặc tên hàng..." />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Giá trị tồn theo lô" value={`${money(totals.all)} ₫`} hint={`${filtered.length} mặt hàng`} tone="text-[#c8773a]" />
        <Kpi label="Tồn 0–90 ngày" value={`${money(totals.all - over90)} ₫`} hint={totals.all ? `${(((totals.all - over90) / totals.all) * 100).toFixed(1)}%` : undefined} />
        <Kpi
          label="Tồn trên 90 ngày"
          value={`${money(over90)} ₫`}
          hint={totals.all ? `${((over90 / totals.all) * 100).toFixed(1)}% giá trị tồn` : undefined}
          tone={over90 > 0 ? 'text-rose-700' : 'text-slate-400'}
        />
        <Kpi
          label="Lô cũ nhất"
          value={<span className="text-sm">{oldest ? `${oldest.MaxAgeDays} ngày` : '—'}</span>}
          hint={oldest ? oldest.ProductName : undefined}
        />
      </KpiGrid>

      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse min-w-[1150px]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} w-10 text-center`}>#</th>
              <th className={`${thCls} w-24`}>Mã hàng</th>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-14 text-center`}>ĐVT</th>
              <th className={`${thCls} w-24 text-center`}>Lô cũ nhất</th>
              {BUCKETS.map((b) => (
                <th key={b.key} className={`${thCls} w-28 text-right border-l border-slate-200`}>
                  {b.label}
                </th>
              ))}
              <th className={`${thCls} w-28 text-right border-l border-slate-200`}>Tổng {showValue ? 'giá trị' : 'tồn'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={11} className="p-8 text-center">
                  <Spinner label="Đang phân tích tuổi tồn..." />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={11} className="p-8 text-center text-slate-400">
                  Không có lô hàng còn tồn.
                </td>
              </tr>
            ) : (
              filtered.map((r, i) => (
                <tr key={r.ProductName} className="hover:bg-slate-50">
                  <td className="px-3 py-2 text-center text-slate-400">{i + 1}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{r.ProductCode || '—'}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{r.ProductName}</td>
                  <td className="px-3 py-2 text-center text-slate-600">{r.Unit}</td>
                  <td className="px-3 py-2 text-center text-slate-600">
                    {dmy(r.OldestDate)}
                    <div className={`text-[10px] ${r.MaxAgeDays > 90 ? 'text-rose-700 font-medium' : 'text-slate-400'}`}>{r.MaxAgeDays} ngày</div>
                  </td>
                  {BUCKETS.map((b) => (
                    <td key={b.key} className="px-3 py-2 text-right font-mono text-slate-700 border-l border-slate-100">
                      {showValue ? (r.Value[b.key] ? money(r.Value[b.key]) : '') : qty(r.Qty[b.key])}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 border-l border-slate-100">
                    {showValue ? money(r.TotalValue) : qty(r.TotalQty)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && filtered.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
              <tr>
                <td colSpan={5} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                  Cộng giá trị
                </td>
                {BUCKETS.map((b) => (
                  <td key={b.key} className="px-3 py-2 text-right font-mono font-semibold text-slate-800 border-l border-slate-200">
                    {money(totals[b.key])}
                    <div className="text-[10px] font-normal text-slate-500">
                      {totals.all ? ((totals[b.key] / totals.all) * 100).toFixed(1) : '0'}%
                    </div>
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 border-l border-slate-200">{money(totals.all)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
