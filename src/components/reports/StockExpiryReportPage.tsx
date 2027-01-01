'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import * as XLSX from 'xlsx';
import { toLocalDateStr } from '@/lib/utils';

import { pageCls, toolbarCls, inputCls, tdCls, tfootCls, tableWrapCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Badge, BadgeTone, Spinner, SearchInput, Icon } from '@/components/shared/ui';
import { ItemName } from '@/components/shared/controls';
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
    const q = foldText(search.trim());
    return rows.filter(
      (r) =>
        (status === 'all' || r.Status === status) &&
        (!q ||
          foldText(r.ProductName).includes(q) ||
          foldText(r.ProductCode).includes(q) ||
          foldText(r.InvoiceCode).includes(q))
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
    XLSX.writeFile(wb, `TonKho_theo_HSD_${toLocalDateStr(new Date())}.xlsx`);
  };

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
          <SearchInput value={search} onChange={setSearch} placeholder="Mã, tên hàng, số phiếu" />
        </div>
      </div>

      <KpiGrid>
        {(Object.keys(STATUS_META) as Status[]).map((k) => (
          <Kpi
            key={k}
            label={`${STATUS_META[k].label}${k === 'near' ? ` (trong ${nearDays} ngày)` : ''}`}
            value={
              <>
                {stats[k].count} <span className="text-xs font-normal text-slate-500">lô</span>
              </>
            }
            hint={`${money(stats[k].value)} ₫${status === k ? ' · đang lọc' : ''}`}
            tone={stats[k].count > 0 ? STATUS_META[k].kpiTone : 'text-slate-500'}
            active={status === k}
            onClick={() => setStatus(status === k ? 'all' : k)}
          />
        ))}
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[50rem]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} md:pl-5`}>Tên hàng</th>
              <th className={`${thCls} w-44`}>Nhập từ phiếu</th>
              <th className={`${thCls} w-32`}>Hạn dùng</th>
              <th className={`${thCls} w-36`}>Tình trạng</th>
              <th className={`${thCls} w-32 text-right`}>Còn lại</th>
              <th className={`${thCls} md:pr-5 w-32 text-right`}>Giá trị</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center">
                  <Spinner />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500">
                  Không có lô hàng còn tồn phù hợp.
                </td>
              </tr>
            ) : (
              filtered.map((r, i) => (
                <tr key={r.BatchId} className="hover:bg-slate-50">
                  <td className={`${tdCls} md:pl-5`}>
                    <ItemName name={r.ProductName} code={r.ProductCode} />
                  </td>
                  <td className={`${tdCls} tabular-nums whitespace-nowrap`}>
                    {r.InvoiceCode}
                    <span className="block text-xs text-slate-500">{dmy(r.InvoiceDate)}</span>
                  </td>
                  <td className={`${tdCls} tabular-nums`}>
                    {r.ExpDate ? dmy(r.ExpDate) : ''}
                    {r.MfgDate && <span className="block text-xs text-slate-500">NSX {dmy(r.MfgDate)}</span>}
                  </td>
                  <td className={tdCls}>
                    <Badge tone={STATUS_META[r.Status].tone}>
                      {r.DaysLeft === null || r.Status === 'none'
                        ? STATUS_META[r.Status].label
                        : r.DaysLeft < 0
                          ? `Quá hạn ${-r.DaysLeft} ngày`
                          : `Còn ${r.DaysLeft} ngày`}
                    </Badge>
                  </td>
                  <td className={`${tdCls} text-right tabular-nums whitespace-nowrap`}>
                    <b>{qty(r.RemainingQty)}</b> {r.Unit}
                  </td>
                  <td className={`${tdCls} md:pr-5 text-right tabular-nums`}>{money(r.Value)}</td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && filtered.length > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={5} className="px-3 py-2.5 text-[13px] font-semibold">
                  {filtered.length} lô, hạn gần nhất ở trên
                </td>
                <td className="px-3 md:pr-5 py-2.5 text-right tabular-nums font-bold">{money(totalValue)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
