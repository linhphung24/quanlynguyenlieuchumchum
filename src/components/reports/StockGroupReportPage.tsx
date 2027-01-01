'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';

import { pageCls, toolbarCls, inputCls, tdCls, tfootCls, tableWrapCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ItemName, MonthNav } from '@/components/shared/controls';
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
    const q = foldText(search.trim());
    const filtered = rows.filter(
      (r) =>
        (!hideZero || Math.abs(r.TonCuoi) >= 0.001) &&
        (!q || foldText(r.Name).includes(q) || foldText(r.Code).includes(q))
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

  const topGroup = groups[0];

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={exportExcel} disabled={groups.length === 0} className={btnPrimary}>
            <Icon name="download" />
            Xuất Excel
          </button>
          <button onClick={load} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[13px] text-slate-600">Đến hết</span>
          <MonthNav
            value={`${year}-${String(month).padStart(2, '0')}`}
            onChange={(m) => {
              const [y, mo] = m.split('-').map(Number);
              setYear(y);
              setMonth(mo);
            }}
          />
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={inputCls}>
            {(Object.keys(GROUP_LABELS) as GroupBy[]).map((k) => (
              <option key={k} value={k}>
                Nhóm theo {GROUP_LABELS[k].toLowerCase()}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} className="w-4 h-4 accent-[#1a0f07]" />
            Ẩn hàng hết tồn
          </label>
          <SearchInput value={search} onChange={setSearch} placeholder="Mã, tên hàng" className="w-52" />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Giá trị tồn cuối kỳ" value={`${money(grandTotal)} ₫`} hint={`Đến hết tháng ${month}/${year}`} variant="warn" />
        <Kpi label="Số nhóm" value={groups.length} hint={`Theo ${GROUP_LABELS[groupBy].toLowerCase()}`} />
        <Kpi label="Số mặt hàng" value={itemCount} hint={hideZero ? 'Không tính hàng hết tồn' : 'Gồm cả hàng hết tồn'} />
        <Kpi
          label="Nhóm lớn nhất"
          value={<span className="text-lg">{topGroup ? topGroup.name : '—'}</span>}
          hint={topGroup && grandTotal ? `${((topGroup.tienCuoi / grandTotal) * 100).toFixed(1).replace('.', ',')}% giá trị tồn` : undefined}
        />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[56rem]">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-14 text-center`}>ĐVT</th>
              <th className={`${thCls} w-24 text-right`}>Tồn đầu</th>
              <th className={`${thCls} w-24 text-right`}>Nhập</th>
              <th className={`${thCls} w-24 text-right`}>Xuất</th>
              <th className={`${thCls} w-24 text-right`}>Tồn cuối</th>
              <th className={`${thCls} w-28 text-right`}>Đơn giá</th>
              <th className={`${thCls} w-32 text-right`}>Giá trị tồn</th>
              <th className={`${thCls} w-24 whitespace-nowrap text-right`}>Tỷ trọng</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="p-8 text-center">
                  <Spinner label="Đang tổng hợp..." />
                </td>
              </tr>
            ) : groups.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  Không có dữ liệu tồn kho tháng {month}/{year}.
                </td>
              </tr>
            ) : (
              groups.map((g) => (
                <React.Fragment key={g.name}>
                  <tr onClick={() => toggle(g.name)} className="bg-slate-50 hover:bg-slate-100 cursor-pointer border-y border-slate-200 font-semibold text-slate-800">
                    <td colSpan={5} className="px-3 md:pl-5 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-slate-500">
                          <Icon name={collapsed.has(g.name) ? 'chevronRight' : 'chevronDown'} size={12} />
                        </span>
                        {g.name}
                        <span className="font-normal text-slate-500">· {g.items.length} mặt hàng</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{g.sameUnit ? `${qty(g.tonCuoi)} ${g.items[0].Unit}` : ''}</td>
                    <td />
                    <td className="px-3 py-2 text-right tabular-nums">{money(g.tienCuoi)}</td>
                    <td className="px-3 py-2 text-right font-normal text-slate-500">
                      {grandTotal ? ((g.tienCuoi / grandTotal) * 100).toFixed(1).replace('.', ',') : '0'}%
                    </td>
                  </tr>
                  {!collapsed.has(g.name) &&
                    g.items.map((r) => (
                      <tr key={r.Name} className="hover:bg-slate-50 border-b border-slate-100">
                        <td className="px-3 py-2">
                          <div className="pl-5">
                            <ItemName name={r.Name} code={r.Code} />
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center text-slate-600">{r.Unit}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{qty(r.TonDau)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.Nhap ? qty(r.Nhap) : ''}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.Xuat ? qty(r.Xuat) : ''}</td>
                        <td className={`px-3 py-2 text-right tabular-nums font-semibold ${r.TonCuoi < 0 ? 'text-rose-700 bg-rose-50/60' : 'text-slate-900'}`}>
                          {qty(r.TonCuoi)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-500">{money(r.DonGia)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">{money(r.TienCuoi)}</td>
                        <td className="px-3 py-2 text-right text-slate-500">{grandTotal ? ((r.TienCuoi / grandTotal) * 100).toFixed(1).replace('.', ',') : '0'}%</td>
                      </tr>
                    ))}
                </React.Fragment>
              ))
            )}
          </tbody>
          {!loading && groups.length > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={7} className="px-3 md:pl-5 py-2.5 text-[13px] font-semibold">
                  Cộng {groups.length} nhóm · {itemCount} mặt hàng
                </td>
                <td className="px-3 py-2 text-right tabular-nums font-bold text-slate-900">{money(grandTotal)}</td>
                <td className="px-3 py-2 text-right text-slate-500">100%</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
