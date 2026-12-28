'use client';

import React from 'react';
import { CONSENT_PARTS, type ConsentKind } from '@/lib/shop/consent';

/** Ô đồng ý bắt buộc trên form khách (KHÔNG tích sẵn). Câu chữ ở lib/shop/consent.ts — server lưu đúng câu này. */
export default function ConsentBox({ kind, base, checked, onChange }: { kind: ConsentKind; base: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-[#5c4a3a]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#1a0f07]" />
      <span>
        {CONSENT_PARTS[kind].map((p, i) =>
          typeof p === 'string' ? (
            <React.Fragment key={i}>{p}</React.Fragment>
          ) : (
            <a key={i} href={`${base}/chinh-sach/${p.slug}`} target="_blank" rel="noopener noreferrer" className="text-[#1a0f07] underline underline-offset-2">
              {p.text}
            </a>
          )
        )}
      </span>
    </label>
  );
}
