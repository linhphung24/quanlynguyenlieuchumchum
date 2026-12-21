'use client';

// Ô chọn nhà cung cấp có ô tìm (gõ không dấu cũng được) — dùng làm bộ lọc ở các màn kế toán
// và để chọn NCC khi gắn chứng từ. Danh sách NCC đang dùng tải 1 lần / phiên trang (cache module).

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { normalizeProductName } from '@/lib/productMatch';
import { Icon } from '@/components/shared/ui';

export interface SupplierOption {
  Id: number;
  Name: string;
  Phone?: string;
}

let cache: SupplierOption[] | null = null;
let pending: Promise<SupplierOption[]> | null = null;

/** Danh sách NCC đang dùng (cache). `force` = tải lại (vd sau khi thêm NCC). */
export function loadSuppliers(force = false): Promise<SupplierOption[]> {
  if (cache && !force) return Promise.resolve(cache);
  if (pending && !force) return pending;
  pending = fetch('/api/suppliers')
    .then((r) => r.json())
    .then((d) => {
      cache = (d.suppliers || [])
        .filter((s: any) => s.IsActive !== false)
        .map((s: any) => ({ Id: Number(s.Id), Name: String(s.Name || '').trim(), Phone: s.Phone || '' }))
        .sort((a: SupplierOption, b: SupplierOption) => a.Name.localeCompare(b.Name, 'vi'));
      return cache!;
    })
    .catch(() => cache || [])
    .finally(() => {
      pending = null;
    });
  return pending;
}

export function useSuppliers(): SupplierOption[] {
  const [list, setList] = useState<SupplierOption[]>(cache || []);
  useEffect(() => {
    let alive = true;
    loadSuppliers().then((l) => alive && setList(l));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

const norm = (s: string) => normalizeProductName(s);

export default function SupplierPicker({
  value,
  onChange,
  allLabel = 'Tất cả nhà cung cấp',
  allowAll = true,
  placeholder = 'Chọn nhà cung cấp',
  suggestions,
  className = 'w-56',
  disabled,
}: {
  value: number | null;
  onChange: (id: number | null, supplier: SupplierOption | null) => void;
  /** Nhãn của lựa chọn "không lọc" */
  allLabel?: string;
  /** Có lựa chọn "Tất cả" (bộ lọc) hay không (ô chọn bắt buộc) */
  allowAll?: boolean;
  placeholder?: string;
  /** NCC gợi ý, hiện đầu danh sách */
  suggestions?: SupplierOption[];
  className?: string;
  disabled?: boolean;
}) {
  const suppliers = useSuppliers();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => suppliers.find((s) => s.Id === value) || suggestions?.find((s) => s.Id === value) || null,
    [suppliers, suggestions, value]
  );

  // Danh sách hiển thị: [Tất cả] + gợi ý + còn lại, lọc theo từ khoá (bỏ dấu, khớp mọi từ)
  const items = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    const match = (s: SupplierOption) => {
      if (!words.length) return true;
      const n = norm(`${s.Name} ${s.Phone || ''}`);
      return words.every((w) => n.includes(w));
    };
    const sugIds = new Set((suggestions || []).map((s) => s.Id));
    const sug = (suggestions || []).filter(match).map((s) => ({ s, group: 'sug' as const }));
    const rest = suppliers.filter((s) => !sugIds.has(s.Id) && match(s)).map((s) => ({ s, group: 'all' as const }));
    const out: { s: SupplierOption | null; group: 'none' | 'sug' | 'all' }[] = [];
    if (allowAll && !words.length) out.push({ s: null, group: 'none' });
    return [...out, ...sug, ...rest];
  }, [q, suppliers, suggestions, allowAll]);

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 288);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    const below = window.innerHeight - r.bottom;
    const up = below < 320 && r.top > below;
    setPos({ left: Math.max(8, left), top: up ? r.top - 4 : r.bottom + 4, width, up });
  }, []);

  const openPop = () => {
    if (disabled) return;
    place();
    setQ('');
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const idx = items.findIndex((it) => (it.s?.Id ?? null) === value);
    setHi(idx >= 0 ? idx : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => setHi(0), [q]);

  // Đóng khi bấm ra ngoài / cuộn trang (trừ cuộn trong danh sách) / đổi cỡ cửa sổ
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (popRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [hi, open]);

  const choose = (s: SupplierOption | null) => {
    onChange(s ? s.Id : null, s);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHi((h) => Math.min(items.length - 1, h + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(0, h - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[hi];
      if (it) choose(it.s);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      btnRef.current?.focus();
    }
  };

  const label = selected ? selected.Name : allowAll ? allLabel : placeholder;
  const active = !!selected;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openPop())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
            e.preventDefault();
            openPop();
          }
        }}
        title={selected?.Name}
        className={`h-9 bg-white border rounded-lg pl-3 pr-2 text-[13px] flex items-center gap-2 text-left focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20 disabled:opacity-50 ${
          active ? 'border-[#c8773a] text-[#1a0f07] font-semibold' : 'border-[#ddd0c1] text-[#5b4a3b]'
        } ${className}`}
      >
        <span className="flex-1 truncate">{label}</span>
        {active && allowAll ? (
          <span
            role="button"
            tabIndex={-1}
            title="Bỏ lọc nhà cung cấp"
            onClick={(e) => {
              e.stopPropagation();
              choose(null);
            }}
            className="shrink-0 rounded p-0.5 text-[#7a6656] hover:text-[#1a0f07] hover:bg-[#f4efe8]"
          >
            <Icon name="x" size={12} />
          </span>
        ) : (
          <span className="shrink-0 text-[#7a6656]">
            <Icon name="chevronDown" size={14} />
          </span>
        )}
      </button>

      {open && pos && (
        <div
          ref={popRef}
          style={{
            position: 'fixed',
            left: pos.left,
            width: pos.width,
            ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
          }}
          className="z-[70] bg-white border border-[#ddd0c1] rounded-xl shadow-2xl overflow-hidden"
        >
          <div className="p-2 border-b border-[#efe6db] flex items-center gap-2">
            <span className="text-[#7a6656] pl-1">
              <Icon name="search" size={14} />
            </span>
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder="Gõ tên hoặc SĐT nhà cung cấp..."
              className="flex-1 h-8 text-[13px] text-[#1a0f07] placeholder-[#a8968a] focus:outline-none"
            />
          </div>
          <div ref={listRef} className="max-h-72 overflow-y-auto py-1">
            {items.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#7a6656]">
                {suppliers.length === 0 ? 'Đang tải danh sách...' : 'Không tìm thấy nhà cung cấp'}
              </div>
            ) : (
              items.map((it, idx) => {
                const prev = items[idx - 1];
                const header =
                  it.group !== 'none' && (!prev || prev.group !== it.group) && (suggestions?.length ?? 0) > 0
                    ? it.group === 'sug'
                      ? 'Gợi ý (tên gần giống)'
                      : 'Tất cả nhà cung cấp'
                    : null;
                const isSel = (it.s?.Id ?? null) === value;
                return (
                  <React.Fragment key={it.s ? `${it.group}-${it.s.Id}` : 'none'}>
                    {header && (
                      <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-[#7a6656]">
                        {header}
                      </div>
                    )}
                    <div
                      data-idx={idx}
                      onMouseEnter={() => setHi(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(it.s)}
                      className={`px-3 py-1.5 cursor-pointer flex items-center gap-2 text-[13px] ${
                        idx === hi ? 'bg-[#f4efe8]' : ''
                      } ${it.s ? 'text-[#1a0f07]' : 'text-[#5b4a3b] italic'}`}
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block truncate">{it.s ? it.s.Name : allLabel}</span>
                        {it.s?.Phone && <span className="block text-[11px] text-[#7a6656] truncate">{it.s.Phone}</span>}
                      </span>
                      {isSel && (
                        <span className="text-[#c8773a] shrink-0">
                          <Icon name="check" size={14} />
                        </span>
                      )}
                    </div>
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>
      )}
    </>
  );
}
