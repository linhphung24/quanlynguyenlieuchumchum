'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Batch } from '@/types';
import { useApp } from '@/contexts/AppContext';

import { pageCls, toolbarCls, inputCls, btnPrimary, btnIcon, theadCls, thCls, KpiGrid, Kpi, Badge, SearchInput, Icon, fmtMoney, fmtQty } from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';
export default function BatchesPage() {
  const { toast } = useApp();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [rebuilding, setRebuilding] = useState(false);

  const loadBatches = useCallback(async () => {
    try {
      const res = await fetch(`/api/batches?search=${encodeURIComponent(search)}&status=${statusFilter}`);
      const data = await res.json();
      if (data.batches) {
        setBatches(data.batches);
      }
    } catch (err) {
      console.error(err);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const handleRebuild = async () => {
    const ok = confirm(
      'Hành động này sẽ xóa và tính toán lại toàn bộ số dư lô hàng FIFO từ Khai báo tồn đầu và các Hóa đơn. Bạn có chắc chắn muốn tiếp tục?'
    );
    if (!ok) return;

    setRebuilding(true);
    try {
      const res = await fetch('/api/batches/rebuild', { method: 'POST' });
      if (res.ok) {
        toast('Đã tính toán lại toàn bộ lô FIFO thành công!', 'success');
        loadBatches();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi rebuild');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setRebuilding(false);
    }
  };

  const totalValue = batches.reduce((sum, b) => sum + Number(b.RemainingQty || 0) * Number(b.Price || 0), 0);
  const activeCount = batches.filter((b) => b.RemainingQty > 0.001).length;
  const today = new Date();
  const daysLeft = (exp: string) => Math.ceil((new Date(exp).getTime() - today.getTime()) / 86400000);
  const nearCount = batches.filter((b) => b.RemainingQty > 0.001 && b.ExpDate && daysLeft(b.ExpDate) <= 30).length;
  const dmy = (s?: string | null) => (s ? fmtDate(String(s).slice(0, 10)) : '—');

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button disabled={rebuilding} onClick={handleRebuild} className={btnPrimary} title="Xoá và tính lại toàn bộ lô từ tồn đầu kỳ + chứng từ">
            {rebuilding ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Đang tính lại...
              </>
            ) : (
              <>
                <Icon name="refresh" />
                Tính lại lô FIFO
              </>
            )}
          </button>
          <button onClick={loadBatches} title="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
          <span className="text-[11px] text-slate-400 ml-1">Lô nhập trước được xuất trước</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
            <option value="active">Còn hàng</option>
            <option value="empty">Đã hết</option>
            <option value="all">Tất cả lô</option>
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã SP, tên SP, số HĐ..." />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Số lô đang xem" value={batches.length} hint={statusFilter === 'active' ? 'Lô còn hàng' : statusFilter === 'empty' ? 'Lô đã xuất hết' : 'Tất cả lô'} />
        <Kpi label="Lô còn hàng" value={activeCount} hint="Số còn lại > 0" />
        <Kpi
          label="Hết hạn / sắp hết (≤ 30 ngày)"
          value={nearCount}
          hint="Trong các lô còn hàng"
          tone={nearCount > 0 ? 'text-[#c8773a]' : 'text-slate-400'}
        />
        <Kpi label="Giá trị tồn theo lô" value={`${fmtMoney(totalValue)} ₫`} hint="Σ còn lại × đơn giá lô" tone="text-[#c8773a]" />
      </KpiGrid>

      <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} w-10 text-center`}>#</th>
              <th className={`${thCls} w-24`}>Mã SP</th>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-32`}>Số HĐ nhập</th>
              <th className={`${thCls} w-24`}>Ngày nhập</th>
              <th className={`${thCls} w-24 text-right`}>SL ban đầu</th>
              <th className={`${thCls} w-24 text-right`}>Còn lại</th>
              <th className={`${thCls} w-14 text-center`}>ĐVT</th>
              <th className={`${thCls} w-28 text-right`}>Đơn giá</th>
              <th className={`${thCls} w-32 text-right`}>Giá trị tồn</th>
              <th className={`${thCls} w-28 text-center`}>Hạn dùng</th>
              <th className={`${thCls} w-24 text-center`}>Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {batches.length === 0 ? (
              <tr>
                <td colSpan={12} className="p-8 text-center text-slate-400">
                  Không tìm thấy lô hàng nào phù hợp.
                </td>
              </tr>
            ) : (
              batches.map((b, idx) => {
                const isOutOfStock = b.RemainingQty <= 0.001;
                const value = b.RemainingQty * b.Price;
                const left = b.ExpDate ? daysLeft(b.ExpDate) : null;
                return (
                  <tr key={b.Id} className={`hover:bg-slate-50 ${isOutOfStock ? 'text-slate-400' : ''}`}>
                    <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{b.ProductCode || '—'}</td>
                    <td className={`px-3 py-2 font-medium ${isOutOfStock ? 'text-slate-400' : 'text-slate-800'}`}>{b.ProductName}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">{b.InvoiceCode}</td>
                    <td className="px-3 py-2 text-slate-600">{dmy(b.InvoiceDate)}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">{fmtQty(b.Quantity)}</td>
                    <td className={`px-3 py-2 text-right font-mono font-semibold ${isOutOfStock ? 'text-slate-400' : 'text-slate-900'}`}>
                      {fmtQty(b.RemainingQty)}
                    </td>
                    <td className="px-3 py-2 text-center text-slate-600">{b.Unit}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">{fmtMoney(b.Price)}</td>
                    <td className={`px-3 py-2 text-right font-mono ${isOutOfStock ? 'text-slate-400' : 'text-slate-900'}`}>{fmtMoney(value)}</td>
                    <td className="px-3 py-2 text-center">
                      {left === null ? (
                        <span className="text-slate-300">—</span>
                      ) : left <= 0 ? (
                        <span className="text-rose-700 font-medium">Hết hạn</span>
                      ) : left <= 30 ? (
                        <span className="text-[#c8773a] font-medium" title={dmy(b.ExpDate)}>
                          Còn {left} ngày
                        </span>
                      ) : (
                        <span className="text-slate-500">{dmy(b.ExpDate)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <Badge tone={isOutOfStock ? 'neutral' : 'green'}>{isOutOfStock ? 'Đã hết' : 'Còn hàng'}</Badge>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {batches.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
              <tr>
                <td colSpan={9} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                  Cộng {batches.length} lô
                </td>
                <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{fmtMoney(totalValue)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
