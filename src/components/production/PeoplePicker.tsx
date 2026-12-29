'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useChatApi } from '@/components/chat/chatClient';
import { normalizeProductName } from '@/lib/productMatch';
import { Icon, btnSecondary, fieldCls } from '@/components/shared/ui';
import type { WorkerGroup } from './taskTypes';

export interface PeopleData {
  /** Nhận việc được (vai trò có quyền Sửa Công việc) */
  workers: string[];
  /** Mọi tài khoản xem được Công việc (gồm nhân viên quầy) */
  people: string[];
  groups: WorkerGroup[];
  onShift: string[];
  state: 'loading' | 'ready' | 'error';
}
const EMPTY: PeopleData = { state: 'loading', workers: [], people: [], groups: [], onShift: [] };

export function usePeople(): PeopleData {
  const api = useChatApi();
  const [d, setD] = useState<PeopleData>(EMPTY);
  useEffect(() => {
    let live = true;
    api<any>('/api/production/workers')
      .then((r) => {
        if (!live) return;
        const workers = (r.workers || []).map((w: any) => w.name);
        setD({ workers, people: r.people || workers, groups: r.groups || [], onShift: r.onShift || [], state: 'ready' });
      })
      .catch(() => live && setD({ ...EMPTY, state: 'error' }));
    return () => {
      live = false;
    };
  }, [api]);
  return d;
}

/** Chọn nhiều người: thẻ tên + danh sách tìm được, lọc theo tổ, người đang trong ca lên đầu. */
export default function PeoplePicker({
  value,
  options,
  data,
  onChange,
  disabled,
  addLabel = 'Thêm người',
}: {
  value: string[];
  options: string[];
  data: PeopleData;
  onChange: (names: string[]) => void;
  disabled?: boolean;
  addLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const list = useMemo(() => {
    const on = new Set(data.onShift);
    const members = groupId ? new Set(data.groups.find((g) => g.id === groupId)?.members || []) : null;
    const nq = normalizeProductName(q);
    return options
      .filter((n) => (!members || members.has(n)) && (!nq || normalizeProductName(n).includes(nq)))
      .sort((a, b) => Number(on.has(b)) - Number(on.has(a)));
  }, [options, data, groupId, q]);
  const toggle = (n: string) => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n]);
  return (
    <div ref={box}>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((n) => (
          <span key={n} className="inline-flex items-center gap-1 h-8 pl-2.5 pr-1 rounded-lg bg-[#f4efe8] text-[13px]">
            {n}
            <button type="button" disabled={disabled} className="h-6 w-6 rounded flex items-center justify-center text-[#7a6656] hover:bg-white" onClick={() => toggle(n)} aria-label={`Bỏ ${n}`}>
              <Icon name="x" size={12} />
            </button>
          </span>
        ))}
        <button type="button" className={btnSecondary} disabled={disabled} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <Icon name="plus" size={14} /> {addLabel}
        </button>
      </div>
      {open && (
        <div className="mt-1.5 border border-[#ddd0c1] rounded-lg bg-white">
          <div className="flex gap-1.5 p-2 border-b border-[#e6dccf]">
            <input autoFocus className={fieldCls} placeholder="Tìm tên" value={q} onChange={(e) => setQ(e.target.value)} />
            {data.groups.length > 0 && (
              <select className={fieldCls} value={groupId} onChange={(e) => setGroupId(Number(e.target.value))} aria-label="Lọc theo tổ">
                <option value={0}>Mọi tổ</option>
                {data.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="max-h-48 overflow-y-auto custom-scrollbar py-1">
            {list.map((n) => (
              <label key={n} className="flex items-center gap-2 px-3 py-1.5 hover:bg-[#f7f2ec] cursor-pointer">
                <input type="checkbox" checked={value.includes(n)} disabled={disabled} onChange={() => toggle(n)} />
                <span className="flex-1">{n}</span>
                {data.onShift.includes(n) && <span className="text-xs text-emerald-700">Đang trong ca</span>}
              </label>
            ))}
            {!list.length && <p className="px-3 py-2 text-[#7a6656]">{data.state === 'loading' ? 'Đang tải danh sách...' : data.state === 'error' ? 'Không tải được danh sách nhân sự' : 'Không có ai phù hợp'}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
