'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon, IconName, btnIcon, btnSecondary, inputCls } from '@/components/shared/ui';
import { monthLabel, shiftMonth, thisMonth } from '@/components/hr/hrTypes';

/** Đóng khi bấm ra ngoài hoặc Esc. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeRef.current();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return ref;
}

/** Điện thoại: đẩy khung thả xuống (rộng 18rem) sang trái vừa đủ để không tràn mép phải. */
function useMenuShift(open: boolean, ref: React.RefObject<HTMLDivElement>) {
  const [left, setLeft] = useState<number>();
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const width = Math.min(288, window.innerWidth - 32);
    setLeft(window.innerWidth < 768 ? Math.min(0, window.innerWidth - 16 - width - ref.current.getBoundingClientRect().left) : undefined);
  }, [open, ref]);
  return left === undefined ? undefined : { left };
}

/** Nút lùi / tới quanh nhãn kỳ (tháng, tuần). */
export function StepNav({ children, onPrev, onNext, prevLabel, nextLabel }: { children: React.ReactNode; onPrev: () => void; onNext: () => void; prevLabel: string; nextLabel: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <button className={btnIcon} onClick={onPrev} title={prevLabel} aria-label={prevLabel}>
        <span className="rotate-180">
          <Icon name="chevronRight" />
        </span>
      </button>
      {children}
      <button className={btnIcon} onClick={onNext} title={nextLabel} aria-label={nextLabel}>
        <Icon name="chevronRight" />
      </button>
    </div>
  );
}

/** Chọn tháng luôn hiện "Tháng 12/2026" (ô month gốc của trình duyệt hiện theo ngôn ngữ máy). */
export function MonthNav({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  const months = useMemo(() => {
    const now = thisMonth();
    const list = Array.from({ length: 40 }, (_, i) => shiftMonth(now, 3 - i));
    return list.includes(value) ? list : [value, ...list].sort().reverse();
  }, [value]);
  return (
    <StepNav onPrev={() => onChange(shiftMonth(value, -1))} onNext={() => onChange(shiftMonth(value, 1))} prevLabel="Tháng trước" nextLabel="Tháng sau">
      <select className={`${inputCls} font-bold`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Chọn tháng">
        {months.map((m) => (
          <option key={m} value={m}>
            Tháng {monthLabel(m)}
          </option>
        ))}
      </select>
    </StepNav>
  );
}

/** Nhóm nút chọn 1 trong vài kiểu. */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, React.ReactNode][]; label: string }) {
  return (
    <div className="flex h-9 max-w-full overflow-x-auto [scrollbar-width:none] p-1 rounded-lg bg-white border border-[#ddd0c1]" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          aria-pressed={value === k}
          className={`shrink-0 whitespace-nowrap px-3 rounded-md text-[13px] font-semibold ${value === k ? 'bg-[#1a0f07] text-white' : 'text-[#5b4a3b] hover:bg-[#f4efe8]'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Tab gạch chân. */
export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, React.ReactNode][] }) {
  return (
    <div className="flex items-center gap-1 max-w-full overflow-x-auto [scrollbar-width:none]" role="tablist">
      {options.map(([k, text]) => (
        <button
          key={k}
          role="tab"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={`h-9 px-3 whitespace-nowrap border-b-2 text-[13px] font-semibold ${value === k ? 'border-[#1a0f07] text-[#1a0f07]' : 'border-transparent text-[#7a6656] hover:text-[#1a0f07]'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export interface ToolItem {
  icon: IconName;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  hidden?: boolean;
}

/** Các thao tác ít dùng gom vào 1 nút. */
export function ToolMenu({ items, label = 'Công cụ' }: { items: ToolItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const shift = useMenuShift(open, ref);
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  return (
    <div ref={ref} className="relative">
      <button className={btnSecondary} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        {label} <Icon name="chevronDown" />
      </button>
      {open && (
        <div role="menu" style={shift} className="absolute left-0 md:left-auto md:right-0 top-full mt-1 z-40 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-[#e6dccf] shadow-lg py-1">
          {shown.map((i) => (
            <button
              key={i.label}
              role="menuitem"
              disabled={i.disabled}
              onClick={() => {
                setOpen(false);
                i.onClick();
              }}
              className="w-full text-left px-4 py-2.5 flex gap-3 hover:bg-[#f4efe8] disabled:opacity-40"
            >
              <span className="mt-0.5 text-[#7a6656]">
                <Icon name={i.icon} size={15} />
              </span>
              <span>
                <span className="block text-[13px] font-semibold text-[#1a0f07]">{i.label}</span>
                {i.hint && <span className="block text-xs text-[#7a6656] mt-0.5">{i.hint}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Các ô lọc phụ gom vào 1 nút, có đếm số điều kiện đang bật. */
export function FilterMenu({ count, onClear, children }: { count: number; onClear: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const shift = useMenuShift(open, ref);
  return (
    <div ref={ref} className="relative">
      <button className={`${btnSecondary} ${count ? '!bg-[#ffe7c7] !border-[#e5b87f]' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="filter" /> Bộ lọc{count ? ` (${count})` : ''}
      </button>
      {open && (
        <div style={shift} className="absolute left-0 md:left-auto md:right-0 top-full mt-1 z-40 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-[#e6dccf] shadow-lg p-4 space-y-3">
          {children}
          <button className={`${btnSecondary} w-full`} onClick={onClear} disabled={!count}>
            Bỏ hết bộ lọc
          </button>
        </div>
      )}
    </div>
  );
}

/** Ô tên hàng: tên dòng trên, mã · danh mục dòng dưới (thay cho cột mã riêng làm hẹp cột tên). */
export function ItemName({ name, code, sub, muted, onClick, title }: { name: React.ReactNode; code?: string | null; sub?: React.ReactNode; muted?: boolean; onClick?: () => void; title?: string }) {
  const cls = `block text-left font-semibold ${muted ? 'text-slate-500' : 'text-[#1a0f07]'}`;
  return (
    <div className="min-w-[11rem]">
      {onClick ? (
        <button type="button" onClick={onClick} title={title} className={`${cls} hover:underline`}>
          {name}
        </button>
      ) : (
        <span className={cls}>{name}</span>
      )}
      {(code || sub) && (
        <span className="block text-xs text-slate-500">
          {code}
          {code && sub ? ' · ' : ''}
          {sub}
        </span>
      )}
    </div>
  );
}

/** Phân trang dưới bảng. */
export function Pager({ page, totalPages, pageSize, onPage, onPageSize, children }: { page: number; totalPages: number; pageSize: number; onPage: (p: number) => void; onPageSize: (n: number) => void; children: React.ReactNode }) {
  return (
    <div className="shrink-0 bg-white border-t border-[#e6dccf] px-4 md:px-5 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-slate-600">
      <span>{children}</span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          Dòng mỗi trang
          <select className={inputCls} value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {[25, 50, 100, 200].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value={99999}>Tất cả</option>
          </select>
        </label>
        <div className="flex items-center gap-1.5">
          <button className={btnIcon} disabled={page <= 1} onClick={() => onPage(page - 1)} title="Trang trước" aria-label="Trang trước">
            <span className="rotate-180">
              <Icon name="chevronRight" />
            </span>
          </button>
          <span className="px-1 tabular-nums whitespace-nowrap">
            Trang {page} / {totalPages}
          </span>
          <button className={btnIcon} disabled={page >= totalPages} onClick={() => onPage(page + 1)} title="Trang sau" aria-label="Trang sau">
            <Icon name="chevronRight" />
          </button>
        </div>
      </div>
    </div>
  );
}
