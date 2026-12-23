'use client';

import { useEffect, useRef } from 'react';

/** Menu điện thoại: tự đóng khi chọn mục, bấm ra ngoài hoặc nhấn Esc. */
export default function SiteMenu({ items }: { items: { href: string; label: string }[] }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (focus: boolean) => {
      const el = ref.current;
      if (!el?.open) return;
      el.open = false;
      if (focus) el.querySelector('summary')?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <details ref={ref} className="relative md:hidden">
      <summary className="flex h-11 cursor-pointer list-none items-center px-3 text-base text-[#fbf3e8] [&::-webkit-details-marker]:hidden">Menu</summary>
      <div className="absolute right-0 top-full mt-2 w-52 rounded-xl bg-white p-2 text-[#1a0f07] shadow-lg">
        {items.map((n) => (
          <a
            key={n.href}
            href={n.href}
            onClick={() => {
              if (ref.current) ref.current.open = false;
            }}
            className="flex h-11 items-center rounded-lg px-3 text-base hover:bg-[#fbf3e8]"
          >
            {n.label}
          </a>
        ))}
      </div>
    </details>
  );
}
