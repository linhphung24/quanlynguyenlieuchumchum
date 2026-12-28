'use client';

import React, { useMemo, useState } from 'react';
import { fmtDate, toLocalDateStr } from '@/lib/utils';
import { inputCls } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';

export type PeriodKey = 'today' | 'yesterday' | 'last7' | 'this_month' | 'last_month' | 'this_year' | 'custom';

const LABELS: Record<PeriodKey, string> = {
  today: 'Hôm nay',
  yesterday: 'Hôm qua',
  last7: '7 ngày qua',
  this_month: 'Tháng này',
  last_month: 'Tháng trước',
  this_year: 'Năm nay',
  custom: 'Chọn ngày...',
};

function rangeOf(key: Exclude<PeriodKey, 'custom'>): { from: string; to: string } {
  const now = new Date();
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const day = (yy: number, mm: number, dd: number) => toLocalDateStr(new Date(yy, mm, dd));
  switch (key) {
    case 'today':
      return { from: day(y, m, d), to: day(y, m, d) };
    case 'yesterday':
      return { from: day(y, m, d - 1), to: day(y, m, d - 1) };
    case 'last7':
      return { from: day(y, m, d - 6), to: day(y, m, d) };
    case 'this_month':
      return { from: day(y, m, 1), to: day(y, m + 1, 0) };
    case 'last_month':
      return { from: day(y, m - 1, 1), to: day(y, m, 0) };
    case 'this_year':
      return { from: day(y, 0, 1), to: day(y, 11, 31) };
  }
}

export interface PeriodState {
  key: PeriodKey;
  from: string;
  to: string;
  /** "01/12/2026 – 31/12/2026" */
  label: string;
  setKey: (k: PeriodKey) => void;
  setFrom: (d: string) => void;
  setTo: (d: string) => void;
}

/** Kỳ xem dùng chung: chọn nhanh hoặc tự chọn từ ngày / đến ngày (ngày theo giờ máy, không lệch múi giờ). */
export function usePeriod(initial: Exclude<PeriodKey, 'custom'> = 'this_month'): PeriodState {
  const [state, setState] = useState(() => ({ key: initial as PeriodKey, ...rangeOf(initial) }));
  return useMemo(
    () => ({
      ...state,
      label: state.from === state.to ? fmtDate(state.from) : `${fmtDate(state.from)} – ${fmtDate(state.to)}`,
      setKey: (key) => setState((s) => (key === 'custom' ? { ...s, key } : { key, ...rangeOf(key) })),
      // Ô ngày đang gõ dở trả về rỗng → giữ ngày cũ
      setFrom: (from) => from && setState((s) => ({ ...s, key: 'custom', from })),
      setTo: (to) => to && setState((s) => ({ ...s, key: 'custom', to })),
    }),
    [state]
  );
}

export function PeriodPicker({
  period: p,
  options = ['today', 'this_month', 'last_month', 'this_year', 'custom'],
}: {
  period: PeriodState;
  options?: PeriodKey[];
}) {
  return (
    <>
      <select value={p.key} onChange={(e) => p.setKey(e.target.value as PeriodKey)} className={inputCls} aria-label="Kỳ xem">
        {options.map((k) => (
          <option key={k} value={k}>
            {LABELS[k]}
          </option>
        ))}
      </select>
      {p.key === 'custom' && (
        <div className="flex items-center gap-1.5 text-[13px] text-slate-600">
          <DateInput value={p.from} onChange={(e) => p.setFrom(e.target.value)} className={`${inputCls} w-36`} />
          đến
          <DateInput value={p.to} onChange={(e) => p.setTo(e.target.value)} className={`${inputCls} w-36`} />
        </div>
      )}
    </>
  );
}
