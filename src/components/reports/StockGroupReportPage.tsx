'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';

import { pageCls, toolbarCls, inputCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ceilMoney } from '@/lib/utils';
interface Row {
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  Supplier: string;
  DonGia: number;
  TonDau: number;
  Nhap: number;
  Xuat: number;
  TonCuoi: number;
  TienCuoi: number;
}

type GroupBy = 'Category' | 'Unit' | 'Supplier';

const GROUP_LABELS: Record<GroupBy, string> = {
  Category: 'Danh mục',
  Unit: 'Đơn vị tính',
  Supplier: 'Nhà cung cấp',
};

const qty = (n: number) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
const money = (n: number) => ceilMoney(n).toLocaleString('vi-VN');

export default function StockGroupReportPage() {
  const { toast } = useApp();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [groupBy, setGroupBy] = useState<GroupBy>('Category');
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [hideZero, setHideZero] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/inventory?type=group&year=${year}&month=${month}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được báo cáo');
      setRows(data.rows || []);
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (!hideZero || Math.abs(r.TonCuoi) >= 0.001) &&
        (!q || r.Name.toLowerCase().includes(q) || (r.Code || '').toLowerCase().includes(q))
    );
    const map = new Map<string, Row[]>();
    for (const r of filtered) {
      const key = (r[groupBy] || '').trim() || '(Chưa phân loại)';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries())
      .map(([name, items]) => ({
        name,
        items,
        tonCuoi: items.reduce((s, r) => s + r.TonCuoi, 0),
        tienCuoi: items.reduce((s, r) => s + r.TienCuoi, 0),
        // Cộng số lượng chỉ có nghĩa khi cùng ĐVT
        sameUnit: new Set(items.map((r) => r.Unit)).size === 1,
      }))
      .sort((a, b) => b.tienCuoi - a.tienCuoi);
  }, [rows, search, hideZero, groupBy]);

  const grandTotal = useMemo(() => groups.reduce((s, g) => s + g.tienCuoi, 0), [groups]);
  const itemCount = useMemo(() => groups.reduce((s, g) => s + g.items.length, 0), [groups]);

  const toggle = (name: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });

  const exportExcel = () => {
    const data: Record<string, string | number>[] = [];
    for (const g of groups) {
      data.push({ [GROUP_LABELS[groupBy]]: g.name, 'Số mặt hàng': g.items.length, 'Giá trị tồn (₫)': Math.round(g.tienCuoi) });
      for (const r of g.items) {
        data.push({
          [GROUP_LABELS[groupBy]]: '',
          'Mã hàng': r.Code,
          'Tên hàng': r.Name,
          ĐVT: r.Unit,
          'Tồn đầu': r.TonDau,
          Nhập: r.Nhap,
          Xuất: r.Xuat,
          'Tồn cuối': r.TonCuoi,
          'Đơn giá (₫)': r.DonGia,
          'Giá trị tồn (₫)': Math.round(r.TienCuoi),
          'Tỷ trọng (%)': grandTotal ? Number(((r.TienCuoi / grandTotal) * 100).toFixed(2)) : 0,
        });
      }
    }
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `TonKho_${month}_${year}`);
    XLSX.writeFile(wb, `TongHop_TonKho_theo_${groupBy}_${month}_${year}.xlsx`);
  };

  const yearOptions = Array.from({ length: now.getFullYear() - 2024 + 2 }, (_, i) => 2024 + i);
  const topGroup = groups[0];

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={exportExcel} disabled={groups.length === 0} className={btnPrimary}>
            <Icon name="download" />
            Xuất Excel
          </button>
          <button onClick={load} title="Nạp lại" className={btnIcon}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Đến hết</span>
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
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={inputCls}>
            {(Object.keys(GROUP_LABELS) as GroupBy[]).map((k) => (
              <option key={k} value={k}>
                Nhóm theo {GROUP_LABELS[k].toLowerCase()}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-slate-600 cursor-pointer">
            <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} className="accent-[#c8773a]" />
            Ẩn tồn = 0
          </label>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã hoặc tên hàng..." className="w-52" />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Giá trị tồn cuối kỳ" value={`${money(grandTotal)} ₫`} hint={`Đến hết tháng ${month}/${year}`} tone="text-[#c8773a]" />
        <Kpi label="Số nhóm" value={groups.length} hint={`Theo ${GROUP_LABELS[groupBy].toLowerCase()}`} />
        <Kpi label="Số mặt hàng" value={itemCount} hint={hideZero ? 'Đã ẩn hàng tồn = 0' : 'Gồm cả hàng tồn = 0'} />
        <Kpi
          label="Nhóm lớn nhất"
          value={<span className="text-sm">{topGroup ? topGroup.name : '—'}</span>}
          hint={topGroup && grandTotal ? `${((topGroup.tienCuoi / grandTotal) * 100).toFixed(1)}% giá trị tồn` : undefined}
        />
      </KpiGrid>

      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse min-w-[1000px]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} w-24`}>Mã hàng</th>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-14 text-center`}>ĐVT</th>
              <th className={`${thCls} w-24 text-right`}>Tồn đầu</th>
              <th className={`${thCls} w-24 text-right`}>Nhập</th>
              <th className={`${thCls} w-24 text-right`}>Xuất</th>
              <th className={`${thCls} w-24 text-right`}>Tồn cuối</th>
              <th className={`${thCls} w-28 text-right`}>Đơn giá</th>
              <th className={`${thCls} w-32 text-right`}>Giá trị tồn</th>
              <th className={`${thCls} w-20 text-right`}>Tỷ trọng</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={10} className="p-8 text-center">
                  <Spinner label="Đang tổng hợp..." />
                </td>
              </tr>
            ) : groups.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-8 text-center text-slate-400">
                  Không có dữ liệu tồn kho tháng {month}/{year}.
                </td>
              </tr>
            ) : (
              groups.map((g) => (
                <React.Fragment key={g.name}>
                  <tr onClick={() => toggle(g.name)} className="bg-slate-50 hover:bg-slate-100 cursor-pointer border-y border-slate-200 font-semibold text-slate-800">
                    <td colSpan={6} className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-slate-400">
                          <Icon name={collapsed.has(g.name) ? 'chevronRight' : 'chevronDown'} size={12} />
                        </span>
                        {g.name}
                        <span className="font-normal text-slate-400">· {g.items.length} mặt hàng</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{g.sameUnit ? `${qty(g.tonCuoi)} ${g.items[0].Unit}` : '—'}</td>
                    <td />
                    <td className="px-3 py-2 text-right font-mono">{money(g.tienCuoi)}</td>
                    <td className="px-3 py-2 text-right font-normal text-slate-500">
                      {grandTotal ? ((g.tienCuoi / grandTotal) * 100).toFixed(1) : '0'}%
                    </td>
                  </tr>
                  {!collapsed.has(g.name) &&
                    g.items.map((r) => (
                      <tr key={r.Name} className="hover:bg-slate-50 border-b border-slate-100">
                        <td className="px-3 py-2 font-mono text-slate-500">{r.Code || '—'}</td>
                        <td className="px-3 py-2 font-medium text-slate-800">{r.Name}</td>
                        <td className="px-3 py-2 text-center text-slate-600">{r.Unit}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">{qty(r.TonDau)}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">{r.Nhap ? qty(r.Nhap) : <span className="text-slate-300">—</span>}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">{r.Xuat ? qty(r.Xuat) : <span className="text-slate-300">—</span>}</td>
                        <td className={`px-3 py-2 text-right font-mono font-semibold ${r.TonCuoi < 0 ? 'text-rose-700 bg-rose-50/60' : 'text-slate-900'}`}>
                          {qty(r.TonCuoi)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-500">{money(r.DonGia)}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">{money(r.TienCuoi)}</td>
                        <td className="px-3 py-2 text-right text-slate-500">{grandTotal ? ((r.TienCuoi / grandTotal) * 100).toFixed(1) : '0'}%</td>
                      </tr>
                    ))}
                </React.Fragment>
              ))
            )}
          </tbody>
          {!loading && groups.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
              <tr>
                <td colSpan={8} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                  Cộng {groups.length} nhóm · {itemCount} mặt hàng
                </td>
                <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{money(grandTotal)}</td>
                <td className="px-3 py-2 text-right text-slate-500">100%</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
