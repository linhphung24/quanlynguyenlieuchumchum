'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Modal, SearchInput, Spinner, inputCls, theadCls, thCls } from '@/components/shared/ui';
import { KIND_LABELS, TASK_KINDS, Task, fmtDue, fmtItem, kindTone } from './taskTypes';

const DAY_OPTIONS = [3, 7, 30, 90];

/**
 * Việc đã xong bước CUỐI quy trình (lịch sử). App điện thoại chỉ giữ 3 ngày — xem lâu hơn ở đây (tối đa 90 ngày).
 */
export default function FinishedTasksModal({ onClose, onOpen }: { onClose: () => void; onOpen: (id: number) => void }) {
  const api = useChatApi();
  const [days, setDays] = useState(7);
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const qs = new URLSearchParams({ status: 'finished', days: String(days) });
    if (kind) qs.set('kind', kind);
    api<{ tasks: Task[] }>(`/api/production/tasks?${qs}`)
      .then((d) => {
        if (!alive) return;
        setTasks(d.tasks);
        setError('');
      })
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, days, kind]);

  const rows = useMemo(() => {
    const q = foldText(search.trim());
    if (!q) return tasks;
    return tasks.filter((t) =>
      [t.Code, t.Title, t.CustomerName, t.Phone, t.Address, t.OrderCode, ...t.Items.map((i) => i.name)]
        .filter(Boolean)
        .some((s) => foldText(String(s)).includes(q))
    );
  }, [tasks, search]);

  return (
    <Modal title="Việc đã hoàn thành" subtitle="Đã xong bước cuối của quy trình. Việc mới xong ở trên cùng" onClose={onClose} width="max-w-5xl">
      <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center gap-2">
        <select className={inputCls} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {DAY_OPTIONS.map((d) => (
            <option key={d} value={d}>
              {d} ngày gần nhất
            </option>
          ))}
        </select>
        <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tất cả loại việc</option>
          {TASK_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
        <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã, khách, SĐT, địa chỉ, món..." />
        <span className="ml-auto text-xs text-slate-500">{rows.length} việc</span>
      </div>
      {loading ? (
        <div className="py-12 flex justify-center">
          <Spinner />
        </div>
      ) : error ? (
        <div className="p-5 text-sm text-rose-600">{error}</div>
      ) : !rows.length ? (
        <div className="p-10 text-center text-sm text-slate-400">Không có việc hoàn thành trong {days} ngày</div>
      ) : (
        <table className="w-full text-xs">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}>Hoàn thành</th>
              <th className={thCls}>Mã</th>
              <th className={thCls}>Việc / khách</th>
              <th className={thCls}>Hàng</th>
              <th className={thCls}>Bước cuối</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const last = t.StepLog.length ? t.StepLog[t.StepLog.length - 1] : null;
              return (
                <tr key={t.Id} className="border-b border-slate-100 hover:bg-[#fdf6ec] cursor-pointer" onClick={() => onOpen(t.Id)}>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDue(t.FinishedAt ?? null)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div className="font-medium text-slate-700">{t.OrderCode || t.Code}</div>
                    <Badge tone={kindTone(t.Kind)}>{KIND_LABELS[t.Kind] || t.Kind}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-800">{t.Title}</div>
                    {t.DeliveryMethod === 'delivery' && t.Address && <div className="text-slate-500">Giao: {t.Address}</div>}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{t.Items.map(fmtItem).join(' · ')}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                    {last ? `${last.label} · ${last.by}` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
