'use client';

import React, { createContext, useContext } from 'react';

export interface FooterLegal {
  legal: {
    companyName: string;
    address: string;
    taxCode: string;
    phone: string;
    email: string;
    bizRegDate: string;
    bizRegPlace: string;
    representative: string;
    bctNoticeUrl: string;
    bctLogoUrl: string;
  };
  policies: { slug: string; title: string }[];
}

/** Thông tin pháp lý do server nạp sẵn (app/shop/layout.tsx) → chân trang có ngay trong HTML, không chờ JavaScript. */
const Ctx = createContext<FooterLegal | null>(null);
export const useServerLegal = () => useContext(Ctx);

export function LegalProvider({ value, children }: { value: FooterLegal | null; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
