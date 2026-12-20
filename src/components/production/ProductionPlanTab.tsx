'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Spinner, btnPrimary, btnSecondary, theadCls, thCls } from '@/components/shared/ui';

interface PlanRow {
  menuItemId: number;
  name: string;
  category: string;
  unit: string;
  sameWeekdayAvg: number | null;
  sameWeekdayDays: number;
  recentAvg: number;
  wasteRate: number;
  onHand: number;
  usable: number;
  forecast: number;
  suggest: number;
  soldDays: number;
}

interface Plan {
  targetDate: string;
  rows: PlanRow[];
  insight: string | null;
  insightError?: string;
}

const dmy = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const n1 = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/** Gợi ý số bánh bán sẵn nên làm (Kho thành phẩm → tab "Gợi ý sản xuất"). Số tính bằng thống kê; AI chỉ ghi chú. */
export default function ProductionPlanTab() {
  const { toast, hasPermission, user } = useApp();
  const api = useChatApi();
  const [target, setTarget] = useState<'today' | 'tomorrow'>('tomorrow');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [onlySuggest, setOnlySuggest] = useState(true);
  const [creating, setCreating] = useState(false);
  const canCreate = user?.Role === 'admin' || hasPermission('Menu_ProductionTasks', 'create');

  const load = useCallback(
    async (withAi: boolean) => {
      setLoading(true);
      try {
        const d = await api<Plan>(`/api/finished-goods/plan?target=${target}&ai=${withAi ? 1 : 0}`);
        setPlan(d);
        setQty(Object.fromEntries(d.rows.map((r) => [r.menuItemId, r.suggest ? String(r.suggest) : ''])));
      } catch (e) {
        toast((e as Error).message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [api, target, toast]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const rows = useMemo(() => (plan?.rows || []).filter((r) => !onlySuggest || r.suggest > 0 || Number(qty[r.menuItemId]) > 0), [plan, onlySuggest, qty]);
  const picked = (plan?.rows || []).filter((r) => Number(qty[r.menuItemId]) > 0);

  const createTasks = async () => {
    if (!plan || !picked.length) return;
    if (!window.confirm(`Lên ${picked.length} việc bánh bán sẵn cho ngày ${dmy(plan.targetDate)}?`)) return;
    setCreating(true);
    try {
      const due =
        target === 'today' ? new Date(Date.now() + 2 * 3600 * 1000) : new Date(`${plan.targetDate}T07:00:00+07:00`);
      await api('/api/production/tasks', {
        method: 'POST',
        body: {
          kind: 'ready',
          dueAt: due.toISOString(),
          items: picked.map((r) => ({ menuItemId: r.menuItemId, name: r.name, qty: Number(qty[r.menuItemId]), unit: r.unit || undefined })),
        },
      });
      toast(`Đã lên ${picked.length} việc bánh bán sẵn`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex-1 overflow-auto px-4 md:px-5 pb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs">
          {(['today', 'tomorrow'] as const).map((t) => (
            <button key={t} onClick={() => setTarget(t)} className={`px-3 h-9 ${target === t ? 'bg-[#1a0f07] text-white font-semibold' : 'bg-white text-slate-600'}`}>
              {t === 'today' ? 'Hôm nay' : 'Ngày mai'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={onlySuggest} onChange={(e) => setOnlySuggest(e.target.checked)} /> Chỉ món nên làm
        </label>
        <button className={btnSecondary} onClick={() => load(true)} disabled={loading}>
          <Icon name="chat" /> AI giải thích
        </button>
        <button className={btnSecondary} onClick={() => load(false)} disabled={loading}>
          <Icon name="refresh" /> Tính lại
        </button>
        {canCreate && (
          <button className={btnPrimary} onClick={createTasks} disabled={creating || !picked.length}>
            <Icon name="plus" /> {creating ? 'Đang lên việc…' : `Lên việc (${picked.length} món)`}
          </button>
        )}
      </div>

      <p className="text-[12px] text-slate-500">
        Dự báo = 60% trung bình các ngày cùng thứ (4 tuần) + 40% trung bình 7 ngày gần nhất, giảm bớt nếu hủy nhiều. Nên làm = dự báo − số còn dùng được
        trong ngày đó{target === 'tomorrow' ? ' (đã trừ phần ước bán nốt hôm nay)' : ''}. Chỉ tính món đã từng nhập kho thành phẩm; ngày hết hàng sớm bị
        tính thấp hơn nhu cầu thật — sửa số trước khi lên việc.
      </p>

      {plan?.insight && <div className="rounded-xl bg-white px-4 py-3 text-[13px] whitespace-pre-wrap text-slate-800">{plan.insight}</div>}
      {plan?.insightError && <div className="rounded-xl bg-[#ffe7c7] text-[#6b3a10] px-4 py-2 text-[12px]">AI chưa ghi chú được: {plan.insightError}</div>}

      <div className="bg-white rounded-2xl overflow-x-auto">
        {loading && !plan ? (
          <div className="p-8 flex justify-center">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className={theadCls}>
              <tr>
                <th className={thCls + ' text-left'}>Món</th>
                <th className={thCls + ' text-right'}>TB cùng thứ</th>
                <th className={thCls + ' text-right'}>TB 7 ngày</th>
                <th className={thCls + ' text-right'}>Hủy 14 ngày</th>
                <th className={thCls + ' text-right'}>Tồn</th>
                <th className={thCls + ' text-right'}>Còn dùng được</th>
                <th className={thCls + ' text-right'}>Dự báo bán</th>
                <th className={thCls + ' text-right'}>Nên làm</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.menuItemId} className="border-b border-slate-100">
                  <td className="px-3 py-2">
                    <div className="font-semibold">{r.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.category}
                      {r.soldDays < 5 && <span className="text-amber-700"> · ít dữ liệu ({r.soldDays} ngày có bán)</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.sameWeekdayAvg === null ? '—' : n1(r.sameWeekdayAvg)}
                    <span className="text-[10px] text-slate-400"> ({r.sameWeekdayDays})</span>
                  </td>
                  <td className="px-3 py-2 text-right">{n1(r.recentAvg)}</td>
                  <td className={`px-3 py-2 text-right ${r.wasteRate >= 0.2 ? 'text-rose-700 font-semibold' : ''}`}>{Math.round(r.wasteRate * 100)}%</td>
                  <td className="px-3 py-2 text-right">{n1(r.onHand)}</td>
                  <td className="px-3 py-2 text-right">{n1(r.usable)}</td>
                  <td className="px-3 py-2 text-right">{n1(r.forecast)}</td>
                  <td className="px-3 py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      className="w-20 h-8 px-2 rounded-md border border-slate-300 text-right font-semibold"
                      value={qty[r.menuItemId] ?? ''}
                      onChange={(e) => setQty((q) => ({ ...q, [r.menuItemId]: e.target.value }))}
                    />
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                    {plan?.rows.length ? 'Không có món nào cần làm thêm — bỏ tick "Chỉ món nên làm" để xem tất cả' : 'Chưa có món nào theo dõi tồn kho thành phẩm'}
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
