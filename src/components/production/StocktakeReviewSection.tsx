'use client';

import React, { useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, btnPrimary, btnSecondary, fieldCls, textareaCls } from '@/components/shared/ui';
import {
  STOCKTAKE_ACTION_LABELS,
  STOCKTAKE_STATE_LABELS,
  actionsFor,
  stocktakeDiffs,
  type StocktakeAction,
  type StocktakeReviewLine,
} from '@/lib/production/stocktakeRules';
import type { ViolationDraft } from './ViolationsSection';
import { fmtShort, type Task } from './taskTypes';

const fmtQ = (n: number) => Math.abs(n).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/** Kiểm kê lệch: quản lý chọn cách xử lý từng món rồi xác nhận 1 lần → kho thành phẩm đổi theo. */
export default function StocktakeReviewSection({
  task,
  canResolve,
  onApplied,
  onViolation,
}: {
  task: Task;
  canResolve: boolean;
  onApplied: (t: Task) => void;
  onViolation: (d: ViolationDraft) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [pick, setPick] = useState<Record<string, StocktakeAction | ''>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const state = task.StocktakeState;
  if (!state || state === 'counting') return null;
  const review = task.StocktakeReview;
  const diffs = stocktakeDiffs(task.Items);
  if (state === 'matched') return <p className="mt-2 font-semibold text-emerald-700">Khớp hết, không cần xử lý.</p>;

  const last = task.StepLog[task.StepLog.length - 1];
  const keyOf = (d: { menuItemId: number | null; name: string }) => String(d.menuItemId ?? d.name);
  const missing = diffs.filter((d) => !pick[keyOf(d)]).length;

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ task: Task; warning: string | null }>(`/api/production/tasks/${task.Id}`, {
        method: 'PATCH',
        body: {
          action: 'resolve_stocktake',
          lines: diffs.map((d) => ({ menuItemId: d.menuItemId, name: d.name, action: pick[keyOf(d)] })),
          note: note.trim(),
        },
      });
      onApplied(r.task);
      toast(r.warning ? `Đã xử lý. ${r.warning}` : 'Đã xử lý kiểm kê lệch', r.warning ? 'info' : 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const lost = (review?.lines || []).filter((l: StocktakeReviewLine) => l.delta < 0 && l.action !== 'miscount');
  return (
    <div className={`mt-3 rounded-lg border p-3 ${review ? 'border-[#e6dccf] bg-[#faf6f1]' : 'border-rose-200 bg-rose-50'}`}>
      <div className="flex items-center justify-between gap-2">
        <b>{diffs.length} món lệch</b>
        <Badge tone={review ? 'green' : 'red'}>{STOCKTAKE_STATE_LABELS[state]}</Badge>
      </div>
      {last?.note && (
        <p className="mt-1">
          {last.by} ghi lý do: {last.note}
        </p>
      )}
      <ul className="mt-2 space-y-2">
        {(review?.lines || diffs).map((d) => (
          <li key={keyOf(d)} className="grid sm:grid-cols-[1fr_13rem] gap-1.5 sm:items-center">
            <span>
              {d.name}: {fmtQ(d.qty)} → {fmtQ(d.counted)}{' '}
              <b className={d.delta < 0 ? 'text-rose-700' : 'text-[#6b3a10]'}>
                ({d.delta < 0 ? 'thiếu' : 'thừa'} {fmtQ(d.delta)})
              </b>
            </span>
            {review ? (
              <span className="sm:text-right font-semibold">{STOCKTAKE_ACTION_LABELS[(d as StocktakeReviewLine).action]}</span>
            ) : canResolve ? (
              <select
                className={fieldCls}
                aria-label={`Cách xử lý ${d.name}`}
                value={pick[keyOf(d)] || ''}
                disabled={busy}
                onChange={(e) => setPick((p) => ({ ...p, [keyOf(d)]: e.target.value as StocktakeAction }))}
              >
                <option value="">Chọn cách xử lý</option>
                {actionsFor(d.delta).map((a) => (
                  <option key={a} value={a}>
                    {STOCKTAKE_ACTION_LABELS[a]}
                  </option>
                ))}
              </select>
            ) : null}
          </li>
        ))}
      </ul>
      {review ? (
        <>
          <p className="mt-2 text-[#5b4a3b]">
            {review.by} · {fmtShort(review.at)}: {review.note}
          </p>
          {canResolve && lost.length > 0 && (
            <button
              className={`${btnSecondary} mt-2`}
              onClick={() =>
                onViolation({
                  content: `${task.Title}: thiếu ${lost.map((l) => `${fmtQ(l.delta)} ${l.name}`).join(', ')}`,
                  amount: lost.reduce((s, l) => s + -l.delta * (l.price || 0), 0),
                })
              }
            >
              <Icon name="plus" size={14} /> Ghi vi phạm cho số hàng thiếu
            </button>
          )}
        </>
      ) : canResolve ? (
        <div className="mt-3 space-y-2">
          <textarea className={textareaCls} rows={2} placeholder="Ý kiến của quản lý (bắt buộc)" value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="text-[#5b4a3b]">Hỏng, vỡ ghi vào sổ huỷ hàng. Mất hoặc nhập thiếu sẽ điều chỉnh tồn kho. Đếm sai thì kho giữ nguyên. Xác nhận xong không hoàn tác được.</p>
          <button className={btnPrimary} disabled={busy || missing > 0 || !note.trim()} onClick={submit}>
            <Icon name="check" /> {busy ? 'Đang lưu...' : missing ? `Còn ${missing} món chưa chọn` : 'Xác nhận xử lý'}
          </button>
        </div>
      ) : (
        <p className="mt-2 text-[#5b4a3b]">Quản lý sẽ xem và xử lý. Kho chưa thay đổi.</p>
      )}
    </div>
  );
}
