'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';

import { pageCls, toolbarCls, inputCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Badge, BadgeTone, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ceilMoney } from '@/lib/utils';
type Status = 'expired' | 'near' | 'ok' | 'none';

interface Row {
  BatchId: number;
  ProductCode: string;
  ProductName: string;
  Category: string;
  InvoiceCode: string;
  InvoiceDate: string | null;
  MfgDate: string | null;
  ExpDate: string | null;
  DaysLeft: number | null;
  Status: Status;
  RemainingQty: number;
  Unit: string;
  Price: number;
  Value: number;
}

const STATUS_META: Record<Status, { label: string; tone: BadgeTone; kpiTone: string }> = {
  expired: { label: 'Đã hết hạn', tone: 'red', kpiTone: 'text-rose-700' },
  near: { label: 'Sắp hết hạn', tone: 'amber', kpiTone: 'text-[#c8773a]' },
  ok: { label: 'Còn hạn', tone: 'green', kpiTone: 'text-slate-900' },
  none: { label: 'Chưa có HSD', tone: 'neutral', kpiTone: 'text-slate-900' },
};

const qty = (n: number) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
const money = (n: number) => ceilMoney(n).toLocaleString('vi-VN');
const dmy = (s: string | null) => (s ? s.split('-').reverse().join('/') : '—');

export default function StockExpiryReportPage() {
  const { toast } = useApp();
  const [nearDays, setNearDays] = useState(30);
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/inventory?type=expiry&nearDays=${nearDays}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được báo cáo');
      setRows(data.rows || []);
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [nearDays, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const s: Record<Status, { count: number; value: number }> = {
      expired: { count: 0, value: 0 },
      near: { count: 0, value: 0 },
      ok: { count: 0, value: 0 },
      none: { count: 0, value: 0 },
    };
    for (const r of rows) {
      s[r.Status].count++;
      s[r.Status].value += r.Value;
    }
    return s;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (status === 'all' || r.Status === status) &&
        (!q ||
          r.ProductName.toLowerCase().includes(q) ||
          r.ProductCode.toLowerCase().includes(q) ||
          r.InvoiceCode.toLowerCase().includes(q))
    );
  }, [rows, status, search]);

  const totalValue = useMemo(() => filtered.reduce((s, r) => s + r.Value, 0), [filtered]);

  const exportExcel = () => {
    const data = filtered.map((r, i) => ({
      STT: i + 1,
      'Mã hàng': r.ProductCode,
      'Tên hàng': r.ProductName,
      'Danh mục': r.Category,
      'Số lô (chứng từ nhập)': r.InvoiceCode,
      'Ngày nhập': dmy(r.InvoiceDate),
      NSX: dmy(r.MfgDate),
      HSD: dmy(r.ExpDate),
      'Còn lại (ngày)': r.DaysLeft ?? '',
      'Tồn theo lô': r.RemainingQty,
      ĐVT: r.Unit,
      'Đơn giá (₫)': r.Price,
      'Giá trị (₫)': Math.round(r.Value),
      'Tình trạng': STATUS_META[r.Status].label,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TonKho_HSD');
    XLSX.writeFile(wb, `TonKho_theo_HSD_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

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
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Cảnh báo trước</span>
          <select value={nearDays} onChange={(e) => setNearDays(Number(e.target.value))} className={inputCls}>
            {[7, 15, 30, 60, 90].map((d) => (
              <option key={d} value={d}>
                {d} ngày
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as Status | 'all')} className={inputCls}>
            <option value="all">Tất cả tình trạng</option>
            {(Object.keys(STATUS_META) as Status[]).map((k) => (
              <option key={k} value={k}>
                {STATUS_META[k].label}
              </option>
            ))}
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã, tên hàng hoặc số lô..." />
        </div>
      </div>

      <KpiGrid>
        {(Object.keys(STATUS_META) as Status[]).map((k) => (
          <Kpi
            key={k}
            label={`${STATUS_META[k].label}${k === 'near' ? ` (≤ ${nearDays} ngày)` : ''}`}
            value={
              <>
                {stats[k].count} <span className="text-xs font-normal text-slate-500">lô</span>
              </>
            }
            hint={`${money(stats[k].value)} ₫${status === k ? ' · đang lọc' : ''}`}
            tone={stats[k].count > 0 ? STATUS_META[k].kpiTone : 'text-slate-400'}
            active={status === k}
            onClick={() => setStatus(status === k ? 'all' : k)}
          />
        ))}
      </KpiGrid>

      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse min-w-[1150px]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} w-10 text-center`}>#</th>
              <th className={`${thCls} w-24`}>Mã hàng</th>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-32`}>Số lô (CT nhập)</th>
              <th className={`${thCls} w-24 text-center`}>Ngày nhập</th>
              <th className={`${thCls} w-24 text-center`}>NSX</th>
              <th className={`${thCls} w-24 text-center`}>HSD</th>
              <th className={`${thCls} w-20 text-right`}>Còn (ngày)</th>
              <th className={`${thCls} w-24 text-right`}>Tồn lô</th>
              <th className={`${thCls} w-14 text-center`}>ĐVT</th>
              <th className={`${thCls} w-28 text-right`}>Giá trị</th>
              <th className={`${thCls} w-28 text-center`}>Tình trạng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={12} className="p-8 text-center">
                  <Spinner />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={12} className="p-8 text-center text-slate-400">
                  Không có lô hàng còn tồn phù hợp.
                </td>
              </tr>
            ) : (
              filtered.map((r, i) => (
                <tr key={r.BatchId} className="hover:bg-slate-50">
                  <td className="px-3 py-2 text-center text-slate-400">{i + 1}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{r.ProductCode || '—'}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{r.ProductName}</td>
                  <td className="px-3 py-2 font-mono text-slate-600">{r.InvoiceCode}</td>
                  <td className="px-3 py-2 text-center text-slate-600">{dmy(r.InvoiceDate)}</td>
                  <td className="px-3 py-2 text-center text-slate-500">{dmy(r.MfgDate)}</td>
                  <td className="px-3 py-2 text-center font-medium text-slate-800">{dmy(r.ExpDate)}</td>
                  <td
                    className={`px-3 py-2 text-right font-mono font-semibold ${
                      r.Status === 'expired' ? 'text-rose-700' : r.Status === 'near' ? 'text-[#c8773a]' : 'text-slate-600'
                    }`}
                  >
                    {r.DaysLeft === null ? '—' : r.DaysLeft}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-900">{qty(r.RemainingQty)}</td>
                  <td className="px-3 py-2 text-center text-slate-600">{r.Unit}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-900">{money(r.Value)}</td>
                  <td className="px-3 py-2 text-center">
                    <Badge tone={STATUS_META[r.Status].tone}>{STATUS_META[r.Status].label}</Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && filtered.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
              <tr>
                <td colSpan={10} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                  Cộng {filtered.length} lô · sắp theo HSD gần nhất (FEFO)
                </td>
                <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{money(totalValue)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
