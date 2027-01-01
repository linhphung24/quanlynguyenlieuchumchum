'use client';

import React, { useEffect, useState } from 'react';
import { CART_KEY, SIcon, UNITS_KEY, btnGo, readCart, useShopBase } from './shopCommon';
import { ShopLogo } from './ShopLogo';
import type { ShopAccountInfo } from './shopAccount';

export type ShopSection = 'shelf' | 'cakes' | 'track' | 'account';

/**
 * Đầu trang chung của mọi trang khách. Trang chính truyền `cart` (số món + mở giỏ tại chỗ);
 * trang khác đọc số món đã lưu trên máy và dẫn về trang chính kèm ?gio=1 để mở giỏ.
 */
export default function ShopHeader({
  active,
  account,
  cart,
}: {
  active?: ShopSection;
  account?: ShopAccountInfo | null;
  cart?: { count: number; onOpen: () => void };
}) {
  const base = useShopBase();
  const [open, setOpen] = useState(false);
  const [stored, setStored] = useState(0);
  useEffect(() => {
    if (cart) return;
    const qty = Object.values(readCart(CART_KEY)).reduce((s, q) => s + q, 0);
    setStored(qty + Object.keys(readCart(UNITS_KEY)).length);
  }, [cart]);

  const count = cart ? cart.count : stored;
  const cartLabel = count ? `Giỏ hàng: ${count} món` : 'Giỏ hàng';
  const links: { key: ShopSection; href: string; label: string }[] = [
    { key: 'shelf', href: base || '/', label: 'Bánh có sẵn' },
    { key: 'cakes', href: `${base}/dat-banh`, label: 'Bánh sinh nhật' },
    { key: 'track', href: `${base}/don-hang`, label: 'Tra cứu đơn' },
    { key: 'account', href: `${base}/tai-khoan`, label: account ? account.fullName.split(' ').slice(-1)[0] : 'Tài khoản' },
  ];

  return (
    <header className="relative z-30 bg-shop-choc text-white md:sticky md:top-0">
      <div className="mx-auto flex h-[62px] max-w-[1240px] items-center gap-3 px-4 sm:px-6 md:h-[72px] md:gap-7">
        <a href={base || '/'} aria-label="Chum Chum Bakery, về trang chính">
          <ShopLogo className="h-[52px] md:h-[60px]" />
        </a>
        <nav aria-label="Trang" className="ml-auto hidden gap-7 font-semibold md:flex">
          {links.map((l) => (
            <a
              key={l.key}
              href={l.href}
              aria-current={active === l.key ? 'page' : undefined}
              className={`flex h-11 max-w-[11rem] items-center truncate border-b-[3px] ${active === l.key ? 'border-shop-gold' : 'border-transparent hover:border-white/50'}`}
            >
              {l.label}
            </a>
          ))}
        </nav>
        {cart ? (
          <button type="button" onClick={cart.onOpen} className={`${btnGo} ml-auto !min-h-[44px] !px-4 md:ml-0`}>
            {cartLabel}
          </button>
        ) : (
          <a href={`${base || '/'}?gio=1`} className={`${btnGo} ml-auto !min-h-[44px] !px-4 md:ml-0`}>
            {cartLabel}
          </a>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="shop-menu"
          aria-label={open ? 'Đóng menu' : 'Mở menu'}
          className="-mr-2 grid h-11 w-11 shrink-0 place-items-center md:hidden"
        >
          <SIcon name={open ? 'x' : 'menu'} size={26} />
        </button>
      </div>
      {open && (
        <nav id="shop-menu" aria-label="Trang" className="border-t border-white/20 px-4 pb-3 md:hidden">
          {links.map((l) => (
            <a
              key={l.key}
              href={l.href}
              aria-current={active === l.key ? 'page' : undefined}
              className={`flex min-h-[48px] items-center border-b border-white/15 text-lg font-semibold last:border-0 ${active === l.key ? 'text-shop-gold' : ''}`}
            >
              {l.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
