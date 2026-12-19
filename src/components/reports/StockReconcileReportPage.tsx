'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import { toLocalDateStr, ceilMoney } from '@/lib/utils';
import * as XLSX from 'xlsx';
import RemapProductModal from './RemapProductModal';

import { pageCls, toolbarCls, inputCls, btnPrimary, btnSecondary, btnIcon, thCls, KpiGrid, Kpi, Badge, BadgeTone, Spinner, SearchInput, Icon } from '@/components/shared/ui';
type Issue = 'qty_mismatch' | 'price_outlier' | 'orphan_batch' | 'negative' | 'product_stale';

interface Row {
  ProductId: number | null;
  Code: string;
  Name: string;
  Unit: string;
  CostPrice: number;
  BatchQty: number;
  BatchValue: number;
  LedgerQty: number;
  LedgerValue: number;
  ProductQty: number;
  ProductValue: number;
  WorstBatchPrice: number | null;
  WorstBatchInvoice: string | null;
  Issues: Issue[];
  OrphanQty?: number;
  OrphanValue?: number;
  Suggestions?: { Id: number; Code: string; Name: string; Unit: string; Score: number }[];
}

const ISSUE_META: Record<Issue, { label: string; hint: string; tone: BadgeTone }> = {
  price_outlier: {
    label: 'Đơn giá lô bất thường',
    hint: 'Đơn giá lô gấp ≥ 3 lần (hoặc kém ≥ 3 lần) giá vốn — thường do nhập giá bao/thùng nhưng số lượng tính theo kg/hộp. Sửa đơn giá trên phiếu nhập.',
    tone: 'red',
  },
  orphan_batch: {
    label: 'Hàng ngoài danh mục',
    hint: 'Tồn đầu kỳ / chứng từ có tên hàng không gắn với mã sản phẩm nào — có thể do gõ sai hoặc khai trùng. Tồn và lô tính theo mã nên số này KHÔNG được tính cho đến khi gán lại sản phẩm.',
    tone: 'amber',
  },
  negative: {
    label: 'Tồn âm',
    hint: 'Tồn theo phiếu hoặc theo danh mục bị âm — xuất nhiều hơn nhập. Kiểm tra phiếu xuất hoặc khai báo tồn đầu kỳ.',
    tone: 'red',
  },
  qty_mismatch: {
    label: 'Lô lệch phiếu',
    hint: 'Số còn lại trên các lô FIFO khác tồn tính từ phiếu Nhập - Xuất. Chạy lại "Tính lại lô FIFO" ở trang Lô hàng hoặc kiểm tra phiếu xuất chưa trừ lô.',
    tone: 'amber',
  },
  product_stale: {
    label: 'Danh mục SP lệch NXT',
    hint: 'Tồn hiển thị ở trang Danh mục SP khác tồn cuối tháng trên báo cáo NXT — thường do khai báo tồn đầu kỳ ở tháng sau tháng hiện tại, hoặc phiếu có ngày trong tương lai.',
    tone: 'neutral',
  },
};

const ISSUE_ORDER: Issue[] = ['price_outlier', 'orphan_batch', 'negative', 'qty_mismatch', 'product_stale'];

const hasRealIssue = (r: Row) => r.Issues.length > 0;

const qty = (n: number) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const money = (n: number) => ceilMoney(n).toLocaleString('vi-VN');

export default function StockReconcileReportPage() {
  const { toast, setActivePage, user } = useApp();
  const canRemap = ['admin', 'manager', 'ketoan', 'accountant'].includes((user?.Role || '').toLowerCase());
  const [remapRow, setRemapRow] = useState<Row | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Issue | 'any' | 'all'>('any');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports/inventory?type=reconcile');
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

  const totals = useMemo(
    () =>
      rows.reduce(
        (t, r) => ({ batch: t.batch + r.BatchValue, ledger: t.ledger + r.LedgerValue, product: t.product + r.ProductValue }),
        { batch: 0, ledger: 0, product: 0 }
      ),
    [rows]
  );

  const counts = useMemo(() => {
    const c: Record<Issue | 'any', number> = { any: 0, qty_mismatch: 0, price_outlier: 0, orphan_batch: 0, negative: 0, product_stale: 0 };
    for (const r of rows) {
      if (hasRealIssue(r)) c.any++;
      for (const i of r.Issues) c[i]++;
    }
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === 'all' || (filter === 'any' ? hasRealIssue(r) : r.Issues.includes(filter))) &&
        (!q || r.Name.toLowerCase().includes(q) || (r.Code || '').toLowerCase().includes(q))
    );
  }, [rows, filter, search]);

  const exportExcel = () => {
    const data = filtered.map((r, i) => ({
      STT: i + 1,
      'Mã hàng': r.Code,
      'Tên hàng': r.Name,
      ĐVT: r.Unit,
      'Giá vốn DM (₫)': r.CostPrice,
      'SL theo lô': r.BatchQty,
      'Tiền theo lô (₫)': Math.round(r.BatchValue),
      'SL theo phiếu NXT': r.LedgerQty,
      'Tiền theo phiếu (₫)': Math.round(r.LedgerValue),
      'SL danh mục': r.ProductQty,
      'Tiền danh mục (₫)': Math.round(r.ProductValue),
      'Đơn giá lô bất thường (₫)': r.WorstBatchPrice ?? '',
      'Chứng từ lô': r.WorstBatchInvoice ?? '',
      'Vấn đề': r.Issues.map((x) => ISSUE_META[x].label).join('; '),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DoiChieuTonKho');
    XLSX.writeFile(wb, `DoiChieu_TonKho_${toLocalDateStr(new Date())}.xlsx`);
  };

  const cell = (q: number, v: number, highlight: boolean) => (
    <>
      <td className={`px-3 py-2 text-right font-mono border-l border-slate-100 ${q < 0 ? 'text-rose-700 font-semibold' : 'text-slate-800'} ${highlight ? 'bg-[#fdf6ec]' : ''}`}>
        {qty(q)}
      </td>
      <td className={`px-3 py-2 text-right font-mono text-slate-700 ${highlight ? 'bg-[#fdf6ec]' : ''}`}>{money(v)}</td>
    </>
  );
  const diff = totals.batch - totals.ledger;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={exportExcel} disabled={filtered.length === 0} className={btnPrimary}>
            <Icon name="download" />
            Xuất Excel
          </button>
          <button onClick={() => setActivePage('report-stock-group')} className={btnSecondary}>
            <Icon name="book" />
            Tồn theo nhóm
          </button>
          <button onClick={load} title="Nạp lại" className={btnIcon}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className={inputCls}>
            <option value="any">Có vấn đề ({counts.any})</option>
            {ISSUE_ORDER.map((k) => (
              <option key={k} value={k}>
                {ISSUE_META[k].label} ({counts[k]})
              </option>
            ))}
            <option value="all">Tất cả ({rows.length})</option>
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã hoặc tên hàng..." className="w-52" />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Theo lô FIFO" value={`${money(totals.batch)} ₫`} hint="Σ còn lại × đơn giá lô · số trên Tổng quan" />
        <Kpi label="Theo phiếu Nhập - Xuất" value={`${money(totals.ledger)} ₫`} hint="Tồn cuối tháng × giá vốn · số trên NXT" />
        <Kpi label="Theo danh mục SP" value={`${money(totals.product)} ₫`} hint="Tồn ở trang Danh mục × giá vốn" />
        <Kpi
          label="Lô − phiếu"
          value={`${money(diff)} ₫`}
          hint={counts.any > 0 ? `${counts.any} mặt hàng có vấn đề` : 'Không phát hiện chênh lệch'}
          tone={Math.abs(diff) >= 1 ? 'text-rose-700' : 'text-slate-400'}
          active={filter === 'any'}
          onClick={() => setFilter(filter === 'any' ? 'all' : 'any')}
        />
      </KpiGrid>

      {filter in ISSUE_META && (
        <div className="px-4 py-2 bg-white border-b border-slate-200 text-xs text-slate-600 flex items-start gap-2">
          <span className="text-[#c8773a] mt-0.5">
            <Icon name="info" />
          </span>
          {ISSUE_META[filter as Issue].hint}
        </div>
      )}

      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse min-w-[1300px]">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 z-10 text-[11px] uppercase tracking-wide">
            <tr>
              <th rowSpan={2} className={`${thCls} w-24 border-b border-slate-200`}>Mã hàng</th>
              <th rowSpan={2} className={`${thCls} border-b border-slate-200`}>Tên hàng</th>
              <th rowSpan={2} className={`${thCls} w-14 text-center border-b border-slate-200`}>ĐVT</th>
              <th rowSpan={2} className={`${thCls} w-24 text-right border-b border-slate-200`}>Giá vốn</th>
              <th colSpan={2} className={groupTh}>Theo lô FIFO</th>
              <th colSpan={2} className={groupTh}>Theo phiếu NXT</th>
              <th colSpan={2} className={groupTh}>Theo danh mục</th>
              <th rowSpan={2} className={`${thCls} w-36 border-l border-b border-slate-200`}>Lô giá bất thường</th>
              <th rowSpan={2} className={`${thCls} w-44 border-b border-slate-200`}>Vấn đề</th>
            </tr>
            <tr className="text-[10px]">
              {[0, 1, 2].map((k) => (
                <React.Fragment key={k}>
                  <th className="px-3 pb-1.5 pt-0.5 w-20 text-right font-medium border-l border-b border-slate-200">SL</th>
                  <th className="px-3 pb-1.5 pt-0.5 w-28 text-right font-medium border-b border-slate-200">Tiền</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={12} className="p-8 text-center">
                  <Spinner label="Đang đối chiếu 3 nguồn số liệu..." />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={12} className="p-8 text-center text-slate-400">
                  {filter === 'any' ? 'Không phát hiện chênh lệch nào.' : 'Không có mặt hàng phù hợp.'}
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const mismatch = r.Issues.includes('qty_mismatch');
                const stale = r.Issues.includes('product_stale');
                return (
                  <tr key={r.ProductId ?? `n:${r.Name}`} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-500">{r.Code || '—'}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">
                      {r.Name}
                      {r.OrphanQty !== undefined && (
                        <div className="text-[10px] font-normal text-[#a35f2c]">
                          Chưa gán mã: {qty(r.OrphanQty)} {r.Unit} · {money(r.OrphanValue ?? 0)} ₫
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center text-slate-600">{r.Unit}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">{r.CostPrice ? money(r.CostPrice) : '—'}</td>
                    {cell(r.BatchQty, r.BatchValue, mismatch)}
                    {cell(r.LedgerQty, r.LedgerValue, mismatch)}
                    {cell(r.ProductQty, r.ProductValue, stale)}
                    <td className="px-3 py-2 border-l border-slate-100">
                      {r.WorstBatchPrice !== null && (
                        <>
                          <div className="font-mono font-semibold text-rose-700">{money(r.WorstBatchPrice)} ₫</div>
                          <div className="text-[10px] font-mono text-slate-500">{r.WorstBatchInvoice}</div>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {r.Issues.map((x) => (
                          <Badge key={x} tone={ISSUE_META[x].tone} title={ISSUE_META[x].hint}>
                            {ISSUE_META[x].label}
                          </Badge>
                        ))}
                      </div>
                      {canRemap && r.Issues.includes('orphan_batch') && (
                        <button
                          onClick={() => setRemapRow(r)}
                          className="mt-1 h-6 px-2 rounded border border-slate-300 bg-white text-slate-600 hover:border-[#c8773a] hover:text-[#c8773a] text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <Icon name="link" size={12} />
                          Gán lại sản phẩm
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {remapRow && (
        <RemapProductModal
          orphanName={remapRow.Name}
          orphanQty={remapRow.OrphanQty ?? remapRow.BatchQty}
          orphanUnit={remapRow.Unit}
          orphanValue={remapRow.OrphanValue ?? remapRow.BatchValue}
          suggestions={remapRow.Suggestions || []}
          onClose={() => setRemapRow(null)}
          onDone={() => {
            setRemapRow(null);
            load();
          }}
        />
      )}
    </div>
  );
}

const groupTh = 'px-3 pt-2 pb-1 text-center font-medium text-slate-600 border-l border-slate-200';
