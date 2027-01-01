'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { foldText } from '@/lib/searchText';
import LegalFooter from './LegalFooter';
import ShopHeader from './ShopHeader';
import { ContactLink } from './ContactPages';
import { useShopContact } from './LegalContext';
import { CakeShelf, CategoryShelf, ProductTile, ShelfActions } from './Shelf';
import { ProductSheet, UnitSheet } from './ProductSheet';
import { CartView, CheckoutForm, CheckoutView, DoneView, Drawer, EMPTY_FORM, Line, Placed, dayName, isPreorderLine } from './CartDrawer';
import {
  CART_KEY,
  Cart,
  RecentOrder,
  SIcon,
  ShopInfo,
  ShopProduct,
  TITLE,
  UNITS_KEY,
  btnGo,
  btnLine,
  btnLineGold,
  pushRecentOrder,
  readCart,
  readRecentOrders,
  useShopBase,
  vnd,
} from './shopCommon';
import { groupShelves, isOrderable, pickHero } from '@/lib/shop/shelves';
import { preorderEarliest, preorderLabel, stockSlots, vnDayDiff, vnDayMonth } from '@/lib/shop/preorder';

/**
 * Cửa hàng online cho khách (/shop), giao diện "Kệ bánh": mở đầu bằng món đặt được ngay → mỗi danh mục 1 kệ → giỏ → đặt.
 * Chỉ hiện món đặt được (còn trong tủ, hoặc nhận đặt trước). Số còn = kho thành phẩm − hàng đang giữ cho đơn khác,
 * tự cập nhật mỗi 45 giây và khi quay lại tab. Máy chủ kiểm tra lại giá + tồn lúc đặt.
 */

const REFRESH_MS = 45_000;
const HERO_COUNT = 3;
type Step = 'cart' | 'info' | 'done';

const shelfId = (i: number) => `ke-${i}`;

export default function ShopApp() {
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [items, setItems] = useState<ShopProduct[]>([]);
  const [heroCodes, setHeroCodes] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');
  const [cart, setCart] = useState<Cart>({});
  /** Chiếc bánh đã chọn theo ảnh: unitId → id món */
  const [unitCart, setUnitCart] = useState<Cart>({});
  const [cartReady, setCartReady] = useState(false);
  const [search, setSearch] = useState('');
  const [unitView, setUnitView] = useState<{ productId: number; unitId: number } | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [step, setStep] = useState<Step>('cart');
  /** Đặt cả giỏ, hay chỉ phần có sẵn / phần đặt trước */
  const [part, setPart] = useState<'all' | 'stock' | 'preorder'>('all');
  const [form, setForm] = useState<CheckoutForm>(EMPTY_FORM);
  const [notice, setNotice] = useState('');
  const [placed, setPlaced] = useState<(Placed & { cake: boolean }) | null>(null);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const lastLoad = useRef(0);
  const base = useShopBase();

  const load = useCallback(async () => {
    lastLoad.current = Date.now();
    setNow(Date.now());
    try {
      const res = await fetch('/api/shop/catalog', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Không tải được danh sách bánh');
      setShop(data.shop);
      setItems(data.items || []);
      setHeroCodes(data.heroCodes || []);
      setLoadError('');
    } catch (e) {
      const m = (e as Error).message;
      setLoadError(m === 'Failed to fetch' ? 'Mất kết nối mạng' : m);
    }
  }, []);

  useEffect(() => {
    setCart(readCart(CART_KEY));
    setUnitCart(readCart(UNITS_KEY));
    setCartReady(true);
    setRecent(readRecentOrders());
    try {
      // Nhớ thông tin khách từ lần đặt trước (chỉ trên máy này)
      const v = JSON.parse(localStorage.getItem('cc_shop_customer') || '{}');
      setForm((f) => ({ ...f, name: v.name || '', phone: v.phone || '', address: v.address || '' }));
    } catch {}
    if (new URLSearchParams(window.location.search).get('gio')) setDrawer(true);
    load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, REFRESH_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > 10_000) load();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  useEffect(() => {
    if (cartReady) localStorage.setItem(CART_KEY, JSON.stringify(cart));
  }, [cart, cartReady]);
  useEffect(() => {
    if (cartReady) localStorage.setItem(UNITS_KEY, JSON.stringify(unitCart));
  }, [unitCart, cartReady]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // Link từ trang giới thiệu: ?mon=<id> → mở sẵn chi tiết món (1 lần, sau khi tải xong danh mục)
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || !items.length) return;
    deepLinked.current = true;
    const id = Number(new URLSearchParams(window.location.search).get('mon'));
    if (byId.has(id)) setDetailId(id);
  }, [items, byId]);

  const limitOf = useCallback(
    (p: ShopProduct) => {
      const max = shop?.maxQtyPerItem ?? 99;
      return p.preorder ? max : Math.min(p.available, max);
    },
    [shop]
  );

  // Tồn thay đổi (khách khác vừa đặt / tiệm vừa bán) → chỉnh giỏ và báo khách. Món nhận đặt trước thì giữ nguyên số lượng.
  useEffect(() => {
    if (!cartReady || !shop || !shop.enabled) return;
    const changes: string[] = [];
    const next: Cart = {};
    for (const [k, q] of Object.entries(cart)) {
      const p = byId.get(Number(k));
      if (!p) {
        changes.push('1 món không còn bán');
        continue;
      }
      if (p.units?.length) {
        changes.push(`${p.name}: hãy chọn chiếc bánh theo ảnh`);
        continue;
      }
      const lim = limitOf(p);
      if (lim <= 0) changes.push(`${p.name} vừa hết hàng`);
      else if (q > lim) changes.push(`${p.name} chỉ còn ${lim}`);
      if (lim > 0) next[Number(k)] = Math.min(q, lim);
    }
    const nextUnits: Cart = {};
    for (const [u, id] of Object.entries(unitCart)) {
      const p = byId.get(Number(id));
      if (p?.units?.some((x) => x.id === Number(u))) nextUnits[Number(u)] = Number(id);
      else changes.push(`1 chiếc ${p?.name || 'bánh'} vừa có người đặt`);
    }
    if (changes.length) {
      setCart(next);
      setUnitCart(nextUnits);
      setNotice(`Giỏ hàng đã cập nhật: ${changes.join(', ')}.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, shop, cartReady]);

  const toggleUnit = (p: ShopProduct, unitId: number) =>
    setUnitCart((c) => {
      const n = { ...c };
      if (n[unitId]) delete n[unitId];
      else n[unitId] = p.id;
      return n;
    });
  const isPicked = (unitId: number) => !!unitCart[unitId];
  const setQty = (p: ShopProduct, qty: number) => {
    const q = Math.max(0, Math.min(Math.floor(qty), limitOf(p)));
    setCart((c) => {
      const n = { ...c };
      if (q > 0) n[p.id] = q;
      else delete n[p.id];
      return n;
    });
  };

  const lines = useMemo((): Line[] => {
    const out: Line[] = [];
    for (const [u, id] of Object.entries(unitCart)) {
      const p = byId.get(Number(id));
      const unit = p?.units?.find((x) => x.id === Number(u));
      if (p && unit) out.push({ p, qty: 1, unit });
    }
    for (const [k, qty] of Object.entries(cart)) {
      const p = byId.get(Number(k));
      if (p) out.push({ p, qty });
    }
    return out;
  }, [cart, unitCart, byId]);
  const orderLines = useMemo(() => (part === 'all' ? lines : lines.filter((l) => isPreorderLine(l) === (part === 'preorder'))), [lines, part]);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price, 0);

  // ── Món hiện trên trang: hết giờ nhận hôm nay thì bánh trong tủ chỉ còn đặt được nếu nhận đặt trước ──
  const today = shop ? stockSlots(now, shop) : [];
  const stockOpen = today.length > 0;
  const sellable = useMemo(
    () => items.map((i) => (stockOpen || !i.available ? i : { ...i, available: 0, units: undefined })).filter(isOrderable),
    [items, stockOpen]
  );
  const { cakes, shelves } = useMemo(() => groupShelves(sellable, shop?.cakeCategory || ''), [sellable, shop?.cakeCategory]);
  const inStock = sellable.some((i) => i.available > 0);
  const forToday = inStock && vnDayDiff(today[0].day, now) === 0;
  const hero = useMemo(() => {
    const ids = heroCodes.map((c) => sellable.find((i) => i.code === c)?.id ?? 0);
    return pickHero(sellable, ids, HERO_COUNT, forToday);
  }, [sellable, heroCodes, forToday]);
  const q = foldText(search.trim());
  const found = useMemo(() => (q ? sellable.filter((i) => foldText(i.name).includes(q)) : []), [q, sellable]);

  const openCart = () => {
    setStep('cart');
    setPart('all');
    setDrawer(true);
  };
  const closeDrawer = () => {
    setDrawer(false);
    setNotice('');
  };

  if (!shop) {
    return (
      <>
        <ShopHeader active="shelf" cart={{ count, onOpen: openCart }} />
        <div className="mx-auto min-h-[60dvh] max-w-[1240px] px-4 py-16 sm:px-6">
          {loadError ? (
            <>
              <p className="text-lg">{loadError}</p>
              <button type="button" onClick={load} className={`${btnLine} mt-4`}>
                Tải lại
              </button>
            </>
          ) : (
            <p className="text-lg" role="status">
              Đang tải bánh hôm nay...
            </p>
          )}
        </div>
        <LegalFooter />
      </>
    );
  }

  const actions: ShelfActions = {
    qtyOf: (p) => cart[p.id] || 0,
    limitOf,
    setQty,
    open: (p) => setDetailId(p.id),
    preorderText: preorderLabel(now, shop.preorder),
  };
  const sections = [
    ...(cakes.length ? [{ id: 'banh-gato', label: 'Bánh gato' }] : []),
    ...shelves.map((s, i) => ({ id: shelfId(i), label: s.category })),
  ];
  const birthday = <BirthdayBlock base={base} hasDesigns={shop.hasCakeDesigns} />;
  const detail = detailId != null ? sellable.find((i) => i.id === detailId) || byId.get(detailId) : undefined;
  const unitProduct = unitView ? byId.get(unitView.productId) : undefined;
  const unit = unitProduct?.units?.find((u) => u.id === unitView?.unitId);

  return (
    <div className={count > 0 ? 'pb-20 md:pb-0' : ''}>
      <ShopHeader active="shelf" cart={{ count, onOpen: openCart }} />

      <Hero shop={shop} now={now} state={!shop.enabled ? 'closed' : hero.length || sellable.length ? (forToday ? 'today' : 'later') : items.some((i) => i.available > 0) ? 'afterHours' : 'empty'} stockDay={inStock ? today[0].slots[0] : null} firstShelf={sections[0]?.id}>
        {hero.map((p) => (
          <ProductTile key={p.id} p={p} actions={actions} gold eager />
        ))}
      </Hero>

      {(shop.notice || recent.length > 0 || loadError) && (
        <div className="mx-auto max-w-[1240px] space-y-3 px-4 pt-6 sm:px-6">
          {shop.notice && <p className="border-l-[6px] border-shop-choc bg-shop-tag px-4 py-3">{shop.notice}</p>}
          {recent.length > 0 && (
            <p>
              Đơn gần đây của bạn:{' '}
              {recent.slice(0, 3).map((o, i) => (
                <React.Fragment key={o.code}>
                  {i > 0 && ', '}
                  <a className="font-semibold underline underline-offset-4" href={`${base}/don-hang?code=${encodeURIComponent(o.code)}&phone=${encodeURIComponent(o.phone)}`}>
                    {o.code}
                  </a>
                </React.Fragment>
              ))}
            </p>
          )}
          {loadError && (
            <p className="text-shop-mut">
              Chưa cập nhật được số bánh mới nhất.{' '}
              <button type="button" className="font-semibold underline underline-offset-4" onClick={load}>
                Tải lại
              </button>
            </p>
          )}
        </div>
      )}

      {shop.enabled && sections.length > 0 && (
        <>
          <CategoryBar sections={sections} search={search} onSearch={setSearch} />
          {q ? (
            found.length ? (
              <CategoryShelf id="ket-qua" title={`${found.length} món khớp "${search.trim()}"`} items={found} actions={actions} expanded />
            ) : (
              <div className="mx-auto max-w-[1240px] px-4 py-14 sm:px-6">
                <p className="text-lg">Không có món nào tên &quot;{search.trim()}&quot; đặt được lúc này.</p>
                <button type="button" onClick={() => setSearch('')} className={`${btnLine} mt-4`}>
                  Xem tất cả bánh
                </button>
              </div>
            )
          ) : (
            <>
              {cakes.length > 0 && (
                <CakeShelf items={cakes} actions={actions} isPicked={isPicked} onToggleUnit={toggleUnit} onOpenUnit={(p, unitId) => setUnitView({ productId: p.id, unitId })} />
              )}
              {cakes.length > 0 && birthday}
              {shelves.map((s, i) => (
                <React.Fragment key={s.category}>
                  <CategoryShelf id={shelfId(i)} title={s.category} items={s.items} actions={actions} />
                  {i === 0 && !cakes.length && birthday}
                </React.Fragment>
              ))}
            </>
          )}
        </>
      )}
      {(!shop.enabled || !sections.length) && birthday}

      <AskFirst />

      <LegalFooter
        note={
          shop.payMode === 'transfer' ? 'Thanh toán chuyển khoản QR' : shop.payMode === 'both' ? 'Chuyển khoản QR hoặc thanh toán khi nhận' : 'Thanh toán khi nhận hàng'
        }
      />

      {count > 0 && !drawer && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 bg-shop-choc px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-white md:hidden">
          <p className="leading-tight">
            {count} món
            <br />
            <b className="text-lg tabular-nums">{vnd(subtotal)}</b>
          </p>
          <button type="button" onClick={openCart} className={btnGo}>
            Xem giỏ và đặt
          </button>
        </div>
      )}

      {unitProduct && unit && unitView && (
        <UnitSheet p={unitProduct} unit={unit} selected={isPicked(unit.id)} onToggle={() => toggleUnit(unitProduct, unit.id)} onClose={() => setUnitView(null)} />
      )}
      {detail && (
        <ProductSheet
          key={detail.id}
          p={detail}
          qty={cart[detail.id] || 0}
          limit={limitOf(detail)}
          preorderText={actions.preorderText}
          isPicked={isPicked}
          onToggleUnit={(u) => toggleUnit(detail, u)}
          onSetQty={(n) => setQty(detail, n)}
          onClose={() => setDetailId(null)}
        />
      )}

      {drawer && (
        <Drawer label={step === 'cart' ? 'Giỏ hàng' : step === 'info' ? 'Thông tin nhận hàng' : 'Đã đặt hàng'} onClose={closeDrawer}>
          {step === 'cart' && (
            <CartView
              shop={shop}
              lines={lines}
              now={now}
              notice={notice}
              preorderText={actions.preorderText}
              limitOf={limitOf}
              onQty={setQty}
              onRemoveUnit={(u) => setUnitCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => Number(k) !== u)))}
              onClose={closeDrawer}
              onNext={(x) => {
                setNotice('');
                setPart(x);
                setStep('info');
              }}
            />
          )}
          {step === 'info' && (
            <CheckoutView
              shop={shop}
              lines={orderLines}
              form={form}
              onForm={setForm}
              onBack={openCart}
              onRejected={(msg) => {
                openCart();
                load().then(() => setNotice(msg));
              }}
              onPlaced={(r) => {
                pushRecentOrder({ code: r.code, phone: r.phone, total: r.total, at: new Date().toISOString() });
                setRecent(readRecentOrders());
                setPlaced({ ...r, cake: orderLines.some((l) => !!shop.cakeCategory && l.p.category === shop.cakeCategory) });
                // Chỉ bỏ khỏi giỏ phần vừa đặt; phần còn lại chờ đơn sau
                const units = new Set(orderLines.filter((l) => l.unit).map((l) => l.unit!.id));
                const ids = new Set(orderLines.filter((l) => !l.unit).map((l) => l.p.id));
                setUnitCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !units.has(Number(k)))));
                setCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !ids.has(Number(k)))));
                setForm((f) => ({ ...f, note: '', cakeMessage: '' }));
                setStep('done');
                load();
              }}
            />
          )}
          {step === 'done' && placed && <DoneView placed={placed} topic={placed.cake ? 'cake' : 'snack'} left={count} onMore={openCart} onClose={closeDrawer} />}
        </Drawer>
      )}
    </div>
  );
}

// ───────────── Mở đầu ─────────────

type HeroState = 'today' | 'later' | 'afterHours' | 'empty' | 'closed';

function Hero({
  shop,
  now,
  state,
  stockDay,
  firstShelf,
  children,
}: {
  shop: ShopInfo;
  now: number;
  state: HeroState;
  /** Mốc nhận sớm nhất của bánh có sẵn (khi hôm nay đã hết giờ) */
  stockDay: number | null;
  firstShelf?: string;
  children: React.ReactNode;
}) {
  const how = shop.allowDelivery ? 'Lấy tại tiệm hoặc giao tận nơi' : 'Lấy tại tiệm';
  const from = stockDay ?? preorderEarliest(now, shop.preorder);
  // Tiệm chưa mở cửa thì nói giờ mở, đang mở thì nói thời gian chuẩn bị
  const waitsOpening = stockDay != null && stockDay - now > (shop.leadMinutes + 45) * 60_000;
  const fromDay = vnDayDiff(from, now) === 1 ? 'ngày mai' : `${dayName(from, now).toLowerCase()} ${vnDayMonth(from)}`;
  const lead = shop.leadMinutes >= 60 ? `${Math.round(shop.leadMinutes / 6) / 10} giờ`.replace('.', ',') : `${shop.leadMinutes} phút`;
  const text: Record<HeroState, { title: string; body: string }> = {
    today: { title: 'Chọn bánh cho hôm nay', body: `${waitsOpening ? `Nhận từ ${shop.openTime}. ` : shop.leadMinutes ? `Nhận sau khoảng ${lead}. ` : ''}${how}, ${shop.openTime} đến ${shop.closeTime}.` },
    later: {
      title: `Đặt bánh cho ${fromDay}`,
      body: `${stockDay ? `Nhận từ ${shop.openTime}` : `Tiệm làm theo đơn, nhận từ ${shop.preorder.from}`} ${fromDay}. ${how}.`,
    },
    afterHours: { title: 'Hôm nay đã hết giờ nhận bánh', body: `Tiệm nhận đơn lại từ ${shop.openTime} sáng mai.` },
    empty: { title: 'Tủ bánh đang trống', body: 'Bánh mới lên kệ là hiện ở đây ngay. Cần đặt cho hôm khác, nhắn page để tiệm làm.' },
    closed: { title: 'Tiệm đang nghỉ nhận đơn online', body: 'Nhắn page để hỏi bánh và đặt cho hôm khác.' },
  };
  const selling = state === 'today' || state === 'later';
  const hasTiles = selling && React.Children.count(children) > 0;
  return (
    <section className="bg-shop-choc text-white">
      <div className={`mx-auto grid max-w-[1240px] gap-5 px-4 pt-6 sm:px-6 md:pt-8 ${hasTiles ? 'items-end lg:grid-cols-[4fr_8fr] lg:gap-9' : 'pb-10 md:pb-14'}`}>
        <div className={hasTiles ? 'lg:pb-36' : ''}>
          <h1 className={`${TITLE} text-[50px] text-shop-gold lg:text-[76px]`}>{text[state].title}</h1>
          <p className="mt-2.5 text-base md:mt-4 md:text-lg lg:max-w-[20em]">{text[state].body}</p>
          {selling && firstShelf ? (
            <a href={`#${firstShelf}`} className={`${btnGo} mt-6 hidden lg:inline-flex`}>
              Xem tủ bánh
            </a>
          ) : (
            !selling && (
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <ContactLink topic="cake" className={btnLineGold} />
                <ContactLink topic="snack" className={btnLineGold} />
              </div>
            )
          )}
        </div>
        {hasTiles && <div className="-mx-2 grid grid-cols-2 pb-6 sm:mx-0 md:grid-cols-3 md:pb-9 [&>:nth-child(3)]:hidden md:[&>:nth-child(3)]:flex">{children}</div>}
      </div>
    </section>
  );
}

// ───────────── Thanh danh mục + tìm bánh ─────────────

function CategoryBar({ sections, search, onSearch }: { sections: { id: string; label: string }[]; search: string; onSearch: (v: string) => void }) {
  const [active, setActive] = useState('');
  const [searching, setSearching] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const key = sections.map((s) => s.id).join();

  // Gạch chân danh mục đang xem
  useEffect(() => {
    const onScroll = () => {
      let cur = '';
      for (const id of key.split(',')) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < 180) cur = id;
      }
      setActive(cur);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [key]);
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>(`[href="#${active}"]`);
    if (el && nav.current) nav.current.scrollTo({ left: el.offsetLeft - 24, behavior: 'auto' });
  }, [active]);
  useEffect(() => {
    if (searching) input.current?.focus();
  }, [searching]);

  return (
    <div className="sticky top-0 z-20 mt-6 border-b-2 border-shop-choc bg-white md:top-[72px]">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-4 px-4 sm:px-6">
        <nav
          ref={nav}
          aria-label="Danh mục bánh"
          className={`${searching ? 'hidden md:flex' : 'flex'} relative h-full flex-1 gap-6 overflow-x-auto font-semibold [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
        >
          {sections.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              onClick={() => onSearch('')}
              aria-current={active === s.id ? 'true' : undefined}
              className={`flex shrink-0 items-center border-b-[5px] pt-[5px] ${active === s.id && !search ? 'border-shop-choc' : 'border-transparent hover:border-shop-line'}`}
            >
              {s.label}
            </a>
          ))}
        </nav>
        <label className={`${searching ? 'flex flex-1' : 'hidden md:flex'} h-11 items-center gap-2 rounded-md border-2 border-shop-line px-3 focus-within:border-shop-choc md:w-60 md:flex-none`}>
          <SIcon name="search" size={18} />
          <input
            ref={input}
            type="search"
            aria-label="Tìm bánh"
            placeholder="Tìm bánh"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            className="w-full min-w-0 bg-transparent text-base placeholder-[#8f7564] !outline-none [&::-webkit-search-cancel-button]:hidden"
          />
        </label>
        <button
          type="button"
          onClick={() => {
            if (searching || search) onSearch('');
            setSearching((v) => !v);
          }}
          aria-label={searching ? 'Đóng ô tìm bánh' : 'Tìm bánh'}
          className="-mr-2 grid h-11 w-11 shrink-0 place-items-center md:hidden"
        >
          <SIcon name={searching ? 'x' : 'search'} size={22} />
        </button>
      </div>
    </div>
  );
}

// ───────────── Bánh sinh nhật + 2 page tư vấn ─────────────

function BirthdayBlock({ base, hasDesigns }: { base: string; hasDesigns: boolean }) {
  return (
    <section aria-labelledby="banh-sinh-nhat" className="mt-12 overflow-hidden bg-shop-choc text-white md:mt-16">
      <div className="mx-auto grid max-w-[1240px] items-center gap-2 px-4 py-9 sm:px-6 md:min-h-[380px] md:grid-cols-[7fr_5fr] md:py-0">
        <div>
          <h2 id="banh-sinh-nhat" className={`${TITLE} max-w-[9em] text-[46px] text-shop-gold lg:text-[68px]`}>
            Bánh sinh nhật làm theo ý bạn
          </h2>
          <p className="mt-3 max-w-[32em] md:mt-4 md:text-lg">
            {hasDesigns ? 'Chọn mẫu, size, vị và chữ viết trên bánh. Tiệm bắt đầu làm khi nhận đơn.' : 'Gửi ảnh mẫu bạn thích, tiệm báo size, giá và giờ nhận bánh.'}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            {hasDesigns && (
              <a href={`${base}/dat-banh`} className={btnGo}>
                Chọn mẫu và đặt
              </a>
            )}
            <ContactLink topic="cake" className={btnLineGold} />
          </div>
        </div>
        <CakeCut className="order-first w-40 md:order-none md:-my-8 md:w-full md:max-w-[440px] md:justify-self-end" />
      </div>
    </section>
  );
}

/** Vòng bánh cắt 1 miếng, vẽ theo hình trên logo tiệm */
function CakeCut({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden>
      <g fill="none">
        <path d="M330.5 135 A146 146 0 1 1 254 64" stroke="#e9cf9f" strokeWidth="66" />
        <path d="M341 118 A162 162 0 1 1 262 47" stroke="#351500" strokeWidth="5" />
      </g>
      <g transform="translate(22 -14)">
        <path d="M262 178 L276 34 L376 122 Z" fill="#6cc04a" stroke="#e9cf9f" strokeWidth="14" strokeLinejoin="round" />
        <circle cx="296" cy="88" r="9" fill="#351500" />
        <circle cx="324" cy="108" r="9" fill="#351500" />
        <circle cx="290" cy="122" r="9" fill="#351500" />
      </g>
    </svg>
  );
}

function AskFirst() {
  const c = useShopContact();
  if (!c.cakeUrl && !c.snackUrl) return null;
  const rows = [
    { topic: 'cake' as const, url: c.cakeUrl, title: 'Bánh sinh nhật', body: 'Tư vấn mẫu, size, chữ trên bánh.' },
    { topic: 'snack' as const, url: c.snackUrl, title: 'Bánh ăn vặt, trà, chè', body: 'Món thủ công làm mỗi ngày.' },
  ].filter((r) => r.url);
  return (
    <section aria-labelledby="hoi-truoc" className="mx-auto max-w-[1240px] px-4 pt-12 sm:px-6 md:pt-16">
      <h2 id="hoi-truoc" className={`${TITLE} text-[32px] md:text-[40px]`}>
        Cần hỏi trước khi đặt?
      </h2>
      <div className="mt-5 grid gap-7 md:grid-cols-2 md:gap-10">
        {rows.map((r) => (
          <div key={r.topic} className="flex flex-col justify-between gap-4 border-t-[3px] border-shop-choc pt-4 lg:flex-row lg:items-center">
            <p>
              <b>{r.title}</b>
              <br />
              {r.body}
            </p>
            <ContactLink topic={r.topic} className={btnLine} />
          </div>
        ))}
      </div>
    </section>
  );
}
