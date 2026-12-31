'use client';

import React from 'react';
import { useShopContact } from './LegalContext';

/** 2 page Facebook tư vấn: cake = bánh sinh nhật, gato, bánh theo mẫu · snack = trà, chè, ăn vặt và các món còn lại. */
export type ContactTopic = 'cake' | 'snack';

const PAGE_NAME: Record<ContactTopic, string> = { cake: 'Chum Chum', snack: 'Lê La Trà Bánh' };

/** Link nhắn page trong câu chữ hoặc dạng nút. Page để trống ở Cài đặt → dùng page còn lại, trống cả 2 → chỉ hiện chữ. */
export function ContactLink({ topic, className, children }: { topic: ContactTopic; className?: string; children?: React.ReactNode }) {
  const c = useShopContact();
  const own = topic === 'cake' ? c.cakeUrl : c.snackUrl;
  const url = own || c.cakeUrl || c.snackUrl;
  const used: ContactTopic = own ? topic : c.cakeUrl ? 'cake' : 'snack';
  const label = children ?? `Nhắn page ${PAGE_NAME[used]}`;
  if (!url) return className ? null : <>{label}</>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className ?? 'font-semibold underline underline-offset-4'}>
      {label}
    </a>
  );
}
