'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { toLocalDateStr } from '@/lib/utils';
import DateInput from '@/components/shared/DateInput';
import { Badge, Icon, Kpi, KpiGrid, Spinner, btnIcon, btnSecondary, fmtQty, inputCls, rowIconBtn, tdCls, thCls, theadCls } from '@/components/shared/ui';
import { printTransfer, printTransferList, type TransferPrintData } from './transferPrint';
import type { TransferDiscrepancy } from './taskTypes';

interface TransferRow extends TransferPrintData {
  Id: number;
  FromStoreId: number | null;
  ToStoreId: number;
  PhotoCount: number;
  Discrepancy: TransferDiscrepancy | null;
}

type Filter = '' | 'open' | 'done' | 'discrepancy';

const pad = (n: number) => String(n).padStart(2, '0');
const fmtDT = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

/**
 * Lịch sử chuyển hàng giữa các kho (Kho thành phẩm → tab "Chuyển hàng"). Thay sổ / phiếu xuất kho giấy:
 * mọi phiếu thao tác trên app, ở đây xem lại + in biên bản giao nhận từng phiếu hoặc bảng kê theo kỳ.
 */
export default function TransfersView() {
  const { toast, stores, storeId } = useApp();
  const api = useChatApi();
  const today = toLocalDateStr(new Date());
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [allStores, setAllStores] = useState(false);
  const [filter, setFilter] = useState<Filter>('');
  const [rows, setRows] = useState<TransferRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ from, to });
      if (allStores) q.set('store', 'all');
      const d = await api<{ transfers: TransferRow[] }>(`/api/production/transfers?${q}`);
      setRows(d.transfers);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, toast, from, to, allStores]);

  useEffect(() => {
    load();
  }, [load]);

  const live = rows.filter((r) => r.Status !== 'cancelled');
  const stats = useMemo(
    () => ({
      open: live.filter((r) => !r.ReceivedAt).length,
      done: live.filter((r) => !!r.ReceivedAt).length,
      disc: live.filter((r) => r.Discrepancy && !r.Discrepancy.resolved).length,
    }),
    [live]
  );
  const shown = live.filter((r) =>
    filter === 'open' ? !r.ReceivedAt : filter === 'done' ? !!r.ReceivedAt : filter === 'discrepancy' ? !!r.Discrepancy && !r.Discrepancy.resolved : true
  );
  const storeName = stores.find((s) => s.Id === storeId)?.Name || '';
  const period = `${from.split('-').reverse().join('/')} – ${to.split('-').reverse().join('/')}`;
  const blocked = () => toast('Trình duyệt chặn cửa sổ in — hãy cho phép pop-up', 'error');

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2">
        <DateInput value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} />
        <span className="text-slate-500">–</span>
        <DateInput value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
        <label className="flex items-center gap-1.5 text-xs text-slate-600 ml-2">
          <input type="checkbox" checked={allStores} onChange={(e) => setAllStores(e.target.checked)} className="accent-[#c8773a]" />
          Mọi kho {storeName && !allStores ? `(đang xem: ${storeName})` : ''}
        </label>
        <div className="flex-1" />
        <button className={btnIcon} onClick={load} title="Tải lại">
          <Icon name="refresh" />
        </button>
        <button
          className={btnSecondary}
          disabled={!shown.length}
          onClick={() => !printTransferList(shown, period, allStores ? 'Mọi kho' : storeName) && blocked()}
        >
          <Icon name="print" /> In bảng kê
        </button>
      </div>

      <KpiGrid cols={4}>
        <Kpi label="Phiếu chuyển trong kỳ" value={live.length} onClick={() => setFilter('')} active={filter === ''} />
        <Kpi label="Đang chuyển (chưa nhận)" value={stats.open} onClick={() => setFilter('open')} active={filter === 'open'} />
        <Kpi label="Đã nhận" value={stats.done} onClick={() => setFilter('done')} active={filter === 'done'} />
        <Kpi label="Báo lệch chờ xử lý" value={stats.disc} onClick={() => setFilter('discrepancy')} active={filter === 'discrepancy'} />
      </KpiGrid>

      <div className="flex-1 overflow-auto">
        {loading && !rows.length ? (
          <div className="p-10 flex justify-center">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Phiếu</th>
                <th className={`${thCls} text-left`}>Từ → Đến</th>
                <th className={`${thCls} text-left`}>Hàng</th>
                <th className={`${thCls} text-left`}>Xuất</th>
                <th className={`${thCls} text-left`}>Nhận</th>
                <th className={`${thCls} text-left`}>Tình trạng</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const sent = r.Items.reduce((a, i) => a + Number(i.qty), 0);
                const rec = r.ReceivedAt ? r.Items.reduce((a, i) => a + Number(i.receivedQty ?? 0), 0) : null;
                return (
                  <tr key={r.Id} className="border-b border-slate-100 align-top">
                    <td className={`${tdCls} tabular-nums text-xs`}>
                      {r.Code}
                      <div className="text-slate-500 font-sans">{fmtDT(r.CreatedAt)}</div>
                    </td>
                    <td className={`${tdCls} text-xs`}>
                      {r.FromStoreName} → <b>{r.ToStoreName}</b>
                    </td>
                    <td className={`${tdCls} text-xs`}>
                      {r.Items.map((i) => `${fmtQty(Number(i.qty))} ${i.name}`).join(', ')}
                      <div className="text-slate-500">
                        Gửi {fmtQty(sent)}
                        {rec != null ? ` · nhận ${fmtQty(rec)}` : ''}
                      </div>
                    </td>
                    <td className={`${tdCls} text-xs`}>{r.DispatchedAt ? `${r.DispatchedBy} · ${fmtDT(r.DispatchedAt)}` : <span className="text-slate-500">chưa xuất</span>}</td>
                    <td className={`${tdCls} text-xs`}>{r.ReceivedAt ? `${r.ReceivedBy} · ${fmtDT(r.ReceivedAt)}` : <span className="text-slate-500">chưa nhận</span>}</td>
                    <td className={tdCls}>
                      {r.Discrepancy ? (
                        <Badge tone={r.Discrepancy.resolved ? 'neutral' : 'red'}>{r.Discrepancy.resolved ? 'Lệch · đã xử lý' : 'Báo lệch'}</Badge>
                      ) : r.ReceivedAt ? (
                        <Badge tone="green">Đã nhận đủ</Badge>
                      ) : r.DispatchedAt ? (
                        <Badge tone="amber">Đang chuyển</Badge>
                      ) : (
                        <Badge>Chờ xuất</Badge>
                      )}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      <button className={rowIconBtn} title="In biên bản giao nhận" onClick={() => !printTransfer(r) && blocked()}>
                        <Icon name="print" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-xs text-slate-500">
                    Không có phiếu chuyển hàng nào. Tạo phiếu ở Công việc bếp → &quot;Chuyển hàng&quot; hoặc trên app điện thoại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
