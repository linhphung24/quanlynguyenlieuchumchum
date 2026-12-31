'use client';

import React, { useState } from 'react';
import { ProductImage, SIcon, ShopProduct, TITLE, btnGo, btnLine, thumb, useDialog, vnd } from './shopCommon';
import { StockLine, Stepper } from './Shelf';

/** Khung xem kỹ 1 món (hoặc 1 chiếc gato theo ảnh), trượt từ dưới lên trên điện thoại. */
function Sheet({ label, image, onClose, children }: { label: string; image: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  const box = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-shop-choc/60 md:items-center md:p-6" onClick={onClose}>
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-y-auto bg-white !outline-none md:max-w-4xl md:flex-row md:overflow-hidden md:rounded-md"
      >
        <div className="shrink-0 border-b-[12px] border-shop-choc md:w-1/2 md:border-b-0 md:border-r-[12px]">{image}</div>
        <button type="button" onClick={onClose} aria-label="Đóng" className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-md bg-shop-choc text-white">
          <SIcon name="x" size={22} />
        </button>
        <div className="flex flex-1 flex-col p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:overflow-y-auto md:p-8 md:pt-16">{children}</div>
      </div>
    </div>
  );
}

export function UnitSheet({
  p,
  unit,
  selected,
  onToggle,
  onClose,
}: {
  p: ShopProduct;
  unit: { id: number; photoUrl: string };
  selected: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      label={p.name}
      onClose={onClose}
      image={
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb(unit.photoUrl, 960)} alt={p.name} className="max-h-[55dvh] w-full bg-shop-tag object-contain md:h-full md:max-h-[85dvh]" />
      }
    >
      <h2 className={`${TITLE} text-3xl md:text-4xl`}>{p.name}</h2>
      <p className={`${TITLE} mt-3 text-3xl tabular-nums`}>{vnd(p.price)}</p>
      {p.description && <p className="mt-4 whitespace-pre-line leading-relaxed">{p.description}</p>}
      <p className="mt-4 text-shop-mut">Ảnh chụp chiếc bánh này tại tiệm. Bạn nhận đúng chiếc đã chọn.</p>
      <button
        type="button"
        onClick={() => {
          onToggle();
          onClose();
        }}
        className={`${selected ? btnLine : btnGo} mt-6 md:mt-auto`}
      >
        {selected ? 'Bỏ chọn chiếc này' : 'Chọn chiếc này'}
      </button>
    </Sheet>
  );
}

export function ProductSheet({
  p,
  qty,
  limit,
  preorderText,
  isPicked,
  onToggleUnit,
  onSetQty,
  onClose,
}: {
  p: ShopProduct;
  qty: number;
  limit: number;
  preorderText: string;
  isPicked: (unitId: number) => boolean;
  onToggleUnit: (unitId: number) => void;
  onSetQty: (q: number) => void;
  onClose: () => void;
}) {
  const [n, setN] = useState(Math.max(1, qty));
  const units = p.units || [];
  const [focus, setFocus] = useState<number | null>(units[0]?.id ?? null);
  const focusUnit = units.find((u) => u.id === focus);
  const picked = units.filter((u) => isPicked(u.id)).length;
  return (
    <Sheet
      label={p.name}
      onClose={onClose}
      image={
        <div className="aspect-[4/3] w-full md:aspect-auto md:h-full md:min-h-[26rem]">
          <ProductImage p={focusUnit ? { name: p.name, imageUrl: focusUnit.photoUrl } : p} w={960} eager />
        </div>
      }
    >
      <h2 className={`${TITLE} text-3xl md:text-4xl`}>{p.name}</h2>
      <p className="mt-3 tabular-nums">
        <span className={`${TITLE} text-3xl`}>{vnd(p.price)}</span>
        {p.unit && <span className="text-shop-mut"> / {p.unit}</span>}
      </p>
      {!units.length && <StockLine p={p} qty={n} preorderText={preorderText} />}
      {p.description && <p className="mt-4 whitespace-pre-line leading-relaxed">{p.description}</p>}
      {units.length > 0 ? (
        <>
          <h3 className="mb-2 mt-5 font-bold">Chọn chiếc bạn thích</h3>
          <div className="grid grid-cols-3 gap-2">
            {units.map((u, i) => {
              const on = isPicked(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={`Chiếc ${i + 1}`}
                  onClick={() => {
                    setFocus(u.id);
                    onToggleUnit(u.id);
                  }}
                  className={`relative aspect-square overflow-hidden rounded-md border-4 ${on ? 'border-shop-leaf' : 'border-transparent'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumb(u.photoUrl, 480)} alt="" loading="lazy" className="h-full w-full object-cover" />
                  {on && (
                    <span className="absolute right-0 top-0 grid h-7 w-7 place-items-center bg-shop-leaf text-shop-choc">
                      <SIcon name="check" size={18} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={onClose} className={`${picked ? btnGo : btnLine} mt-6 md:mt-auto`}>
            {picked ? `Xong, đã chọn ${picked} chiếc` : 'Đóng'}
          </button>
        </>
      ) : limit > 0 ? (
        <div className="mt-6 md:mt-auto md:pt-6">
          <div className="flex gap-3">
            <Stepper name={p.name} qty={n} limit={limit} onQty={(q) => setN(Math.max(1, Math.min(q, limit)))} />
            <button
              type="button"
              onClick={() => {
                onSetQty(n);
                onClose();
              }}
              className={`${btnGo} flex-1`}
            >
              {qty ? 'Cập nhật giỏ' : 'Thêm vào giỏ'}: {vnd(n * p.price)}
            </button>
          </div>
          {n >= limit && <p className="mt-2 text-sm text-shop-mut">Mỗi đơn tối đa {limit}</p>}
        </div>
      ) : (
        <p className="mt-6">Món này đang hết.</p>
      )}
    </Sheet>
  );
}
