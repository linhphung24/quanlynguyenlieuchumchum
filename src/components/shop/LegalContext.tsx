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
  /** 2 page Facebook tư vấn (Cài đặt nhận đơn) */
  contact?: ShopContact;
}

export interface ShopContact {
  cakeUrl: string;
  snackUrl: string;
}
const NO_CONTACT: ShopContact = { cakeUrl: '', snackUrl: '' };

/** Thông tin pháp lý do server nạp sẵn (app/shop/layout.tsx) → chân trang có ngay trong HTML, không chờ JavaScript. */
const Ctx = createContext<FooterLegal | null>(null);
export const useServerLegal = () => useContext(Ctx);

export const useShopContact = () => useContext(Ctx)?.contact ?? NO_CONTACT;

export function LegalProvider({ value, children }: { value: FooterLegal | null; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
