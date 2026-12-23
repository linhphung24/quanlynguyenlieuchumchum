'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Batch } from '@/types';
import { useApp } from '@/contexts/AppContext';

import { pageCls, toolbarCls, tableWrapCls, tfootCls, inputCls, btnIcon, theadCls, thCls, tdCls, KpiGrid, Kpi, Badge, Spinner, SearchInput, Icon, fmtMoney, fmtQty } from '@/components/shared/ui';
import { ItemName, ToolMenu } from '@/components/shared/controls';
import { fmtDate } from '@/lib/utils';

export default function BatchesPage() {
  const { toast } = useApp();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [rebuilding, setRebuilding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [nearOnly, setNearOnly] = useState(false);
  const loadSeq = useRef(0);

  const loadBatches = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/batches?search=${encodeURIComponent(search)}&status=${statusFilter}`);
      const data = await res.json();
      if (seq !== loadSeq.current) return; // đã đổi bộ lọc
      if (data.batches) {
        setBatches(data.batches);
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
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

  const today = new Date();
  const daysLeft = (exp: string) => Math.ceil((new Date(exp).getTime() - today.getTime()) / 86400000);
  const isNear = (b: Batch) => b.RemainingQty > 0.001 && !!b.ExpDate && daysLeft(b.ExpDate) <= 30;
  const nearCount = batches.filter(isNear).length;
  const shown = nearOnly ? batches.filter(isNear) : batches;
  const totalValue = shown.reduce((sum, b) => sum + Number(b.RemainingQty || 0) * Number(b.Price || 0), 0);
  const dmy = (s?: string | null) => (s ? fmtDate(String(s).slice(0, 10)) : '');

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls} aria-label="Tình trạng lô">
            <option value="active">Lô còn hàng</option>
            <option value="empty">Lô đã xuất hết</option>
            <option value="all">Tất cả lô</option>
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Mã, tên hàng, số phiếu" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rebuilding && <Spinner label="Đang tính lại..." />}
          <button onClick={loadBatches} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
          <ToolMenu
            items={[
              {
                icon: 'layers',
                label: 'Tính lại toàn bộ lô',
                hint: 'Xoá và tính lại từ tồn đầu kỳ cùng các phiếu đã duyệt',
                disabled: rebuilding,
                onClick: handleRebuild,
              },
            ]}
          />
        </div>
      </div>

      <KpiGrid cols={3}>
        <Kpi label="Giá trị còn lại" value={`${fmtMoney(totalValue)} ₫`} hint="Số còn lại nhân đơn giá từng lô" />
        <Kpi label={statusFilter === 'active' ? 'Lô còn hàng' : statusFilter === 'empty' ? 'Lô đã xuất hết' : 'Tất cả lô'} value={fmtQty(shown.length)} />
        <Kpi
          label="Hết hạn hoặc còn dưới 30 ngày"
          value={nearCount}
          hint={nearOnly ? 'Đang lọc, bấm để bỏ lọc' : nearCount ? 'Bấm để xem các lô này' : 'Trong các lô đang xem'}
          variant={nearCount > 0 ? 'warn' : 'plain'}
          active={nearOnly}
          onClick={() => setNearOnly((v) => !v)}
        />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[56rem]">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-44`}>Nhập từ phiếu</th>
              <th className={`${thCls} w-28 text-right`}>Ban đầu</th>
              <th className={`${thCls} w-32 text-right`}>Còn lại</th>
              <th className={`${thCls} w-28 text-right`}>Đơn giá</th>
              <th className={`${thCls} w-32 text-right`}>Giá trị</th>
              <th className={`${thCls} w-36`}>Hạn dùng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">
                  {loading ? <Spinner /> : 'Không có lô nào khớp bộ lọc.'}
                </td>
              </tr>
            ) : (
              shown.map((b) => {
                const empty = b.RemainingQty <= 0.001;
                const left = b.ExpDate ? daysLeft(b.ExpDate) : null;
                return (
                  <tr key={b.Id} className="hover:bg-slate-50">
                    <td className={tdCls}>
                      <ItemName name={b.ProductName} code={b.ProductCode} muted={empty} />
                    </td>
                    <td className={`${tdCls} tabular-nums whitespace-nowrap`}>
                      {b.InvoiceCode}
                      <span className="block text-xs text-slate-500">{dmy(b.InvoiceDate)}</span>
                    </td>
                    <td className={`${tdCls} text-right tabular-nums text-slate-500`}>{fmtQty(b.Quantity)}</td>
                    <td className={`${tdCls} text-right tabular-nums whitespace-nowrap`}>
                      {empty ? (
                        <Badge>Đã hết</Badge>
                      ) : (
                        <>
                          <b>{fmtQty(b.RemainingQty)}</b> {b.Unit}
                        </>
                      )}
                    </td>
                    <td className={`${tdCls} text-right tabular-nums text-slate-600`}>{fmtMoney(b.Price)}</td>
                    <td className={`${tdCls} text-right tabular-nums ${empty ? 'text-slate-500' : ''}`}>{fmtMoney(b.RemainingQty * b.Price)}</td>
                    <td className={`${tdCls} tabular-nums`}>
                      {left === null ? (
                        <span className="text-slate-500">Chưa ghi</span>
                      ) : (
                        <>
                          {dmy(b.ExpDate)}
                          {!empty && left <= 30 && (
                            <span className="block mt-0.5">
                              <Badge tone={left <= 0 ? 'red' : 'amber'}>{left <= 0 ? 'Hết hạn' : `Còn ${left} ngày`}</Badge>
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {shown.length > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={5} className={`${tdCls} font-semibold`}>{fmtQty(shown.length)} lô</td>
                <td className={`${tdCls} text-right tabular-nums font-bold`}>{fmtMoney(totalValue)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
