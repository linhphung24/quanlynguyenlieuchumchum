'use client';

import React, { useState } from 'react';
import { ProductImage, SIcon, ShopProduct, TITLE, btnGo, btnLine, thumb, vnd } from './shopCommon';
import { splitShelf } from '@/lib/shop/shelves';

/** Kệ bánh: ảnh đứng trên mép kệ, thẻ giá gắn dưới mép. Món chưa có ảnh nằm trong danh sách gọn bên dưới. */

/** Mọi thao tác thêm / bớt món mà kệ cần, do ShopApp cung cấp */
export interface ShelfActions {
  qtyOf: (p: ShopProduct) => number;
  limitOf: (p: ShopProduct) => number;
  setQty: (p: ShopProduct, qty: number) => void;
  open: (p: ShopProduct) => void;
  /** Chữ cho món đặt trước, vd "Đặt trước, mai lấy" */
  preorderText: string;
}

const COLLAPSED_PHOTO = 8;
const COLLAPSED_PLAIN = 6;

export function StockLine({ p, qty = 0, preorderText }: { p: ShopProduct; qty?: number; preorderText: string }) {
  // Đặt nhiều hơn số còn thì cả món chuyển thành đặt trước
  if (p.available > 0 && qty <= p.available) return <p className="text-sm font-semibold text-shop-leafd">Còn {p.available}</p>;
  if (p.preorder) return <p className="text-sm font-semibold leading-tight text-shop-mut [text-wrap:balance]">{preorderText}</p>;
  return <p className="text-sm font-semibold text-shop-mut">Đã hết</p>;
}

export function Stepper({ name, qty, limit, onQty, className = '' }: { name: string; qty: number; limit: number; onQty: (q: number) => void; className?: string }) {
  const btn = 'grid h-11 w-11 place-items-center disabled:opacity-35';
  return (
    <div className={`flex shrink-0 items-center justify-between rounded-md bg-shop-choc text-white ${className}`}>
      <button type="button" className={btn} onClick={() => onQty(qty - 1)} aria-label={`Bớt ${name}`}>
        <SIcon name="minus" size={18} />
      </button>
      <span className="min-w-[1.75rem] text-center text-lg font-bold tabular-nums" aria-live="polite">
        {qty}
      </span>
      <button type="button" className={btn} onClick={() => onQty(qty + 1)} disabled={qty >= limit} aria-label={`Thêm ${name}`}>
        <SIcon name="plus" size={18} />
      </button>
    </div>
  );
}

export function AddButton({ p, onClick }: { p: ShopProduct; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Thêm ${p.name} vào giỏ`} className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-md bg-shop-leaf text-shop-choc hover:bg-[#7fd05f]">
      <SIcon name="plus" size={22} />
    </button>
  );
}

/** Khung 1 ô kệ: ảnh, mép kệ chạy hết bề ngang, thẻ giá. `gold` = mép kệ trên nền nâu */
function Slot({ image, gold, tall, children }: { image: React.ReactNode; gold?: boolean; tall?: boolean; children: React.ReactNode }) {
  return (
    <article className="flex min-w-0 flex-col">
      <div className={`mx-[5px] overflow-hidden ${tall ? 'aspect-square md:aspect-[4/5]' : 'aspect-square'}`}>{image}</div>
      <div className={`h-3 ${gold ? 'bg-shop-gold' : 'bg-shop-choc'}`} />
      <div className="mx-1.5 flex flex-1 flex-col justify-between gap-2 bg-shop-tag p-2.5 text-shop-choc md:mx-3.5 md:px-3.5 md:pb-3.5 md:pt-3">{children}</div>
    </article>
  );
}

export function ProductTile({ p, actions: a, gold, eager }: { p: ShopProduct; actions: ShelfActions; gold?: boolean; eager?: boolean }) {
  const qty = a.qtyOf(p);
  return (
    <Slot
      gold={gold}
      tall={gold}
      image={
        <button type="button" onClick={() => a.open(p)} className="block h-full w-full" aria-label={`Xem ${p.name}`} tabIndex={-1}>
          <ProductImage p={p} eager={eager} />
        </button>
      }
    >
      <h3 className="text-base font-semibold leading-snug md:text-[17px]">
        <button type="button" onClick={() => a.open(p)} className="line-clamp-3 text-left hover:underline">
          {p.name}
        </button>
      </h3>
      <div className={`flex justify-between gap-2 ${qty ? 'flex-col sm:flex-row sm:items-end' : 'items-end'}`}>
        <div className="min-w-0">
          <p className={`${TITLE} text-2xl tabular-nums md:text-[28px]`}>{vnd(p.price)}</p>
          <StockLine p={p} qty={qty} preorderText={a.preorderText} />
        </div>
        {qty ? <Stepper name={p.name} qty={qty} limit={a.limitOf(p)} onQty={(q) => a.setQty(p, q)} /> : <AddButton p={p} onClick={() => a.setQty(p, 1)} />}
      </div>
    </Slot>
  );
}

/** Ô trống cuối hàng: chỉ có mép kệ, để kệ luôn chạy hết bề ngang dù thiếu món */
function EmptySlots({ count }: { count: number }) {
  const need = (cols: number) => (cols - (count % cols)) % cols;
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          aria-hidden
          className={`${i < need(2) ? 'block' : 'hidden'} ${i < need(3) ? 'md:block' : 'md:hidden'} ${i < need(4) ? 'lg:block' : 'lg:hidden'}`}
        >
          <div className="mx-[5px] aspect-square" />
          <div className="h-3 bg-shop-choc" />
        </div>
      ))}
    </>
  );
}

export function Rack({ count, children }: { count: number; children: React.ReactNode }) {
  return (
    <div className="mx-auto grid max-w-[1240px] grid-cols-2 gap-y-6 px-2 sm:px-6 md:grid-cols-3 md:gap-y-8 lg:grid-cols-4">
      {children}
      <EmptySlots count={count} />
    </div>
  );
}

function PlainList({ items, actions: a }: { items: ShopProduct[]; actions: ShelfActions }) {
  return (
    <ul className="grid gap-x-12 lg:grid-cols-2">
      {items.map((p) => {
        const qty = a.qtyOf(p);
        return (
          <li key={p.id} className="flex min-h-[64px] items-center gap-3 border-b border-shop-line py-2">
            <div className="min-w-0 flex-1">
              <button type="button" onClick={() => a.open(p)} className="-my-2 block w-full py-2.5 text-left font-semibold leading-snug hover:underline">
                {p.name}
              </button>
              <StockLine p={p} qty={qty} preorderText={a.preorderText} />
            </div>
            <b className="shrink-0 tabular-nums">{vnd(p.price)}</b>
            {qty ? <Stepper name={p.name} qty={qty} limit={a.limitOf(p)} onQty={(q) => a.setQty(p, q)} /> : <AddButton p={p} onClick={() => a.setQty(p, 1)} />}
          </li>
        );
      })}
    </ul>
  );
}

export function CategoryShelf({ id, title, items, actions, expanded: always }: { id: string; title: string; items: ShopProduct[]; actions: ShelfActions; expanded?: boolean }) {
  const [more, setMore] = useState(false);
  const { photo, plain } = splitShelf(items);
  const all = always || more;
  const shownPhoto = all ? photo : photo.slice(0, COLLAPSED_PHOTO);
  const shownPlain = all ? plain : plain.slice(0, COLLAPSED_PLAIN);
  const hidden = items.length - shownPhoto.length - shownPlain.length;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-16 pt-9 md:scroll-mt-[132px] md:pt-12">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <h2 id={`${id}-title`} className={`${TITLE} mb-3 text-[34px] md:mb-4 md:text-[44px]`}>
          {title}
        </h2>
      </div>
      {shownPhoto.length > 0 && (
        <Rack count={shownPhoto.length}>
          {shownPhoto.map((p) => (
            <ProductTile key={p.id} p={p} actions={actions} />
          ))}
        </Rack>
      )}
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        {shownPlain.length > 0 && (
          <div className={shownPhoto.length ? 'pt-7' : ''}>
            {shownPhoto.length > 0 && <h3 className="mb-1 text-lg font-bold">{title}, món khác</h3>}
            <PlainList items={shownPlain} actions={actions} />
          </div>
        )}
        {hidden > 0 && (
          <button type="button" onClick={() => setMore(true)} className={`${btnLine} mt-6`}>
            Xem cả {items.length} món
          </button>
        )}
      </div>
    </section>
  );
}

// ───────────── Kệ bánh gato: mỗi ảnh là 1 chiếc thật đang bày ─────────────

const tierLabel = (price: number) => (price % 1000 === 0 ? `${(price / 1000).toLocaleString('vi-VN')}k` : vnd(price));

export function CakeShelf({
  items,
  actions,
  isPicked,
  onToggleUnit,
  onOpenUnit,
}: {
  items: ShopProduct[];
  actions: ShelfActions;
  isPicked: (unitId: number) => boolean;
  onToggleUnit: (p: ShopProduct, unitId: number) => void;
  onOpenUnit: (p: ShopProduct, unitId: number) => void;
}) {
  const [tier, setTier] = useState(0);
  const prices = Array.from(new Set(items.map((p) => p.price))).sort((a, b) => a - b);
  const active = prices.includes(tier) ? tier : 0;
  const list = items.filter((p) => !active || p.price === active).sort((a, b) => a.price - b.price);
  const units = list.flatMap((p) => (p.units || []).map((unit) => ({ p, unit })));
  const byQty = list.filter((p) => !p.units?.length);
  return (
    <section id="banh-gato" aria-labelledby="banh-gato-title" className="scroll-mt-16 pt-9 md:scroll-mt-[132px] md:pt-12">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
        <h2 id="banh-gato-title" className={`${TITLE} text-[34px] md:text-[44px]`}>
          Bánh gato
        </h2>
        {units.length > 0 && <p className="mt-1 text-shop-mut">Ảnh chụp từng chiếc đang có tại tiệm. Bạn nhận đúng chiếc đã chọn.</p>}
        <div className="mb-4 mt-3 flex flex-wrap gap-2">
          {prices.length > 1 &&
            [0, ...prices].map((price) => (
              <button
                key={price}
                type="button"
                aria-pressed={active === price}
                onClick={() => setTier(price)}
                className={`h-11 rounded-md border-2 px-4 font-semibold ${active === price ? 'border-shop-choc bg-shop-choc text-white' : 'border-shop-line hover:border-shop-choc'}`}
              >
                {price ? `Bánh ${tierLabel(price)}` : 'Tất cả'}
              </button>
            ))}
        </div>
      </div>
      <Rack count={units.length + byQty.length}>
        {units.map(({ p, unit }) => {
          const on = isPicked(unit.id);
          return (
            <Slot
              key={`u${unit.id}`}
              image={
                <button type="button" onClick={() => onOpenUnit(p, unit.id)} className="block h-full w-full" aria-label={`Xem ảnh lớn ${p.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumb(unit.photoUrl, 480)} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              }
            >
              <div>
                <h3 className="line-clamp-2 font-semibold leading-snug">{p.name}</h3>
                <p className={`${TITLE} mt-1 text-2xl tabular-nums md:text-[28px]`}>{vnd(p.price)}</p>
              </div>
              <button type="button" aria-pressed={on} onClick={() => onToggleUnit(p, unit.id)} className={on ? `${btnLine} !px-2` : `${btnGo} !px-2`}>
                {on ? 'Bỏ chọn' : 'Chọn chiếc này'}
              </button>
            </Slot>
          );
        })}
        {byQty.map((p) => (
          <ProductTile key={p.id} p={p} actions={actions} />
        ))}
      </Rack>
    </section>
  );
}
