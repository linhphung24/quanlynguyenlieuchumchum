'use client';

// Ô gõ chữ có danh sách gợi ý — thay <input list> + <datalist> của trình duyệt, vì datalist phân biệt dấu
// (gõ "bot mi" không ra "Bột mì"). Vẫn gõ tự do được, danh sách chỉ để chọn nhanh.

import React, { useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { filterSuggestions, type SuggestOption } from '@/lib/searchText';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list'> & {
  value: string;
  onChange: (value: string) => void;
  options: (string | SuggestOption)[];
};

export default function SuggestInput({ value, onChange, options, onKeyDown, onBlur, onClick, ...rest }: Props) {
  const [open, setOpen] = useState(false);
  // Mới bấm vào ô đã chọn sẵn → hiện cả danh sách; gõ rồi mới lọc
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(-1);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const items = useMemo(() => {
    if (!open) return [];
    const all = options.map((o) => (typeof o === 'string' ? { value: o } : o));
    const chosen = !typed && all.some((o) => o.value === value);
    return filterSuggestions(all, chosen ? '' : value);
  }, [open, options, value, typed]);
  const shown = open && items.length > 0;

  const place = useCallback(() => {
    const r = inputRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(Math.max(r.width, 224), window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom;
    setPos(below < 260 && r.top > below ? { left, width, bottom: window.innerHeight - r.top + 4 } : { left, width, top: r.bottom + 4 });
  }, []);

  // Cuộn hộp thoại / bàn phím điện thoại bật lên → danh sách đi theo ô nhập
  useLayoutEffect(() => {
    if (!shown) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [shown, place]);

  // Gõ chữ có thể làm hộp thoại cao lên (hiện dòng cảnh báo) → tính lại chỗ đặt danh sách
  useLayoutEffect(() => {
    if (shown) place();
  }, [shown, value, place]);

  useEffect(() => {
    if (shown && hi >= 0) listRef.current?.querySelector(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [hi, shown]);

  const show = (byTyping: boolean) => {
    setTyped(byTyping);
    setHi(-1);
    setOpen(true);
  };

  const choose = (o: SuggestOption) => {
    onChange(o.value);
    setOpen(false);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) show(false);
      else if (items.length) setHi((h) => (e.key === 'ArrowDown' ? Math.min(items.length - 1, h + 1) : Math.max(0, h - 1)));
      return;
    }
    if (shown && e.key === 'Enter' && items[hi]) {
      e.preventDefault();
      choose(items[hi]);
      return;
    }
    if (shown && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    onKeyDown?.(e);
  };

  return (
    <>
      <input
        type="text"
        autoComplete="off"
        {...rest}
        ref={inputRef}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && hi >= 0 ? `${listId}-${hi}` : undefined}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          show(true);
        }}
        onClick={(e) => {
          if (!open) show(false);
          onClick?.(e);
        }}
        onKeyDown={handleKey}
        onBlur={(e) => {
          setOpen(false);
          onBlur?.(e);
        }}
      />
      {shown && pos && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          style={{ position: 'fixed', ...pos }}
          // Giữ con trỏ trong ô nhập khi bấm / cuộn danh sách
          onMouseDown={(e) => e.preventDefault()}
          className="!m-0 z-[70] max-h-60 overflow-y-auto py-1 bg-white border border-[#ddd0c1] rounded-xl shadow-2xl text-left"
        >
          {items.map((o, i) => (
            <div
              key={`${o.value}-${i}`}
              id={`${listId}-${i}`}
              data-idx={i}
              role="option"
              aria-selected={i === hi}
              onMouseEnter={() => setHi(i)}
              onClick={() => choose(o)}
              className={`px-3 py-1.5 cursor-pointer text-[13px] font-normal text-[#1a0f07] ${i === hi ? 'bg-[#f4efe8]' : ''}`}
            >
              {o.value}
              {o.hint && <span className="block text-xs text-[#7a6656]">{o.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
