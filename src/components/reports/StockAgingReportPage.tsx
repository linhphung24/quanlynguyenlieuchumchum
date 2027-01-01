'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';
import { toLocalDateStr } from '@/lib/utils';

import { pageCls, toolbarCls, btnPrimary, tdCls, tfootCls, tableWrapCls, btnIcon, theadCls, thCls, KpiGrid, Kpi, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ItemName, Segmented } from '@/components/shared/controls';
import { ceilMoney } from '@/lib/utils';
// Giữ khớp với AGING_BUCKETS trong lib/services/inventoryReportService.ts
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
    const q = foldText(search.trim());
    if (!q) return rows;
    return rows.filter((r) => foldText(r.ProductName).includes(q) || foldText(r.ProductCode).includes(q));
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
    XLSX.writeFile(wb, `TuoiTonKho_${toLocalDateStr(new Date())}.xlsx`);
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
          <button onClick={load} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
          <span className="text-xs text-slate-500 ml-1">Tuổi tính từ ngày nhập lô đến hôm nay, chỉ lô còn tồn</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Segmented value={showValue ? 'value' : 'qty'} onChange={(v) => setShowValue(v === 'value')} options={[['value', 'Giá trị'], ['qty', 'Số lượng']]} label="Xem theo" />
          <SearchInput value={search} onChange={setSearch} placeholder="Mã, tên hàng" />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Giá trị tồn theo lô" value={`${money(totals.all)} ₫`} hint={`${filtered.length} mặt hàng`} variant="warn" />
        <Kpi label="Tồn 0–90 ngày" value={`${money(totals.all - over90)} ₫`} hint={totals.all ? `${(((totals.all - over90) / totals.all) * 100).toFixed(1).replace('.', ',')}%` : undefined} />
        <Kpi
          label="Tồn trên 90 ngày"
          value={`${money(over90)} ₫`}
          hint={totals.all ? `${((over90 / totals.all) * 100).toFixed(1).replace('.', ',')}% giá trị tồn` : undefined}
          tone={over90 > 0 ? 'text-rose-700' : 'text-slate-500'}
        />
        <Kpi
          label="Lô cũ nhất"
          value={<span className="text-lg">{oldest ? `${oldest.MaxAgeDays} ngày` : '—'}</span>}
          hint={oldest ? oldest.ProductName : undefined}
        />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[62rem]">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-24 text-center`}>Lô cũ nhất</th>
              {BUCKETS.map((b) => (
                <th key={b.key} className={`${thCls} w-28 text-right border-l border-slate-200 whitespace-nowrap`}>
                  {b.label}
                </th>
              ))}
              <th className={`${thCls} w-28 text-right border-l border-slate-200`}>Tổng {showValue ? 'giá trị' : 'tồn'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="p-8 text-center">
                  <Spinner label="Đang phân tích tuổi tồn..." />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-500">
                  Không có lô hàng còn tồn.
                </td>
              </tr>
            ) : (
              filtered.map((r, i) => (
                <tr key={r.ProductName} className="hover:bg-slate-50">
                  <td className={`${tdCls} md:pl-5`}>
                    <ItemName name={r.ProductName} code={r.ProductCode} sub={r.Unit} />
                  </td>
                  <td className="px-3 py-2 text-center text-slate-600">
                    {dmy(r.OldestDate)}
                    <div className={`text-xs ${r.MaxAgeDays > 90 ? 'text-rose-700 font-medium' : 'text-slate-500'}`}>{r.MaxAgeDays} ngày</div>
                  </td>
                  {BUCKETS.map((b) => (
                    <td key={b.key} className="px-3 py-2 text-right tabular-nums text-slate-700 border-l border-slate-100">
                      {showValue ? (r.Value[b.key] ? money(r.Value[b.key]) : '') : qty(r.Qty[b.key])}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900 border-l border-slate-100">
                    {showValue ? money(r.TotalValue) : qty(r.TotalQty)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && filtered.length > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={2} className="px-3 py-2.5 text-[13px] font-semibold">
                  Cộng giá trị
                </td>
                {BUCKETS.map((b) => (
                  <td key={b.key} className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 border-l border-slate-200">
                    {money(totals[b.key])}
                    <div className="text-xs font-normal text-slate-500">
                      {totals.all ? ((totals[b.key] / totals.all) * 100).toFixed(1).replace('.', ',') : '0'}%
                    </div>
                  </td>
                ))}
                <td className="px-3 py-2 text-right tabular-nums font-bold text-slate-900 border-l border-slate-200">{money(totals.all)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
