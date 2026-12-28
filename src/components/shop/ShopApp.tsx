'use client';

import LegalFooter from './LegalFooter';
import ConsentBox from './ConsentBox';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';
import { ShopLogo } from './ShopLogo';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ProductImage,
  SERIF,
  SIcon,
  ShopInfo,
  ShopProduct,
  pushRecentOrder,
  useShopBase,
  readRecentOrders,
  RecentOrder,
  TransferPanel,
  WebPayment,
  vnd,
} from './shopCommon';

/**
 * Cửa hàng online cho khách (/shop) — tối giản: danh mục → giỏ → thông tin nhận hàng → xác nhận.
 * Số lượng đặt được = kho thành phẩm − hàng đang giữ cho đơn khác; tự cập nhật mỗi 45 giây và khi quay lại tab.
 * Server kiểm tra lại giá + tồn lúc đặt (giá client gửi bị bỏ qua).
 */

const CART_KEY = 'cc_shop_cart';
const UNITS_KEY = 'cc_shop_units';
const REFRESH_MS = 45_000;
type Cart = Record<number, number>;
/** Chiếc bánh bán sẵn đã chọn: unitId → id món */
type UnitCart = Record<number, number>;
interface Line {
  p: ShopProduct;
  qty: number;
  /** Có = 1 chiếc bánh cụ thể (chọn theo ảnh) */
  unit?: { id: number; photoUrl: string };
}
type Step = 'cart' | 'info' | 'done';

interface Placed {
  code: string;
  total: number;
  phone: string;
  payment?: WebPayment | null;
}

function readCart(key = CART_KEY): Cart {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    const out: Cart = {};
    for (const [k, q] of Object.entries(v || {})) if (Number(k) > 0 && Number(q) > 0) out[Number(k)] = Math.floor(Number(q));
    return out;
  } catch {
    return {};
  }
}

/** Bỏ dấu tiếng Việt để tìm kiếm */
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd');

/** 220000 → "220k" */
const tierLabel = (price: number) => (price % 1000 === 0 ? `${price / 1000}k` : vnd(price));

interface CakeTier {
  price: number;
  /** Chiếc bánh chụp ảnh (FgUnits) của mọi món cùng giá */
  units: { p: ShopProduct; unit: { id: number; photoUrl: string } }[];
  /** Món cùng giá chưa có ảnh từng chiếc → đặt theo số lượng */
  products: ShopProduct[];
  count: number;
}

// ───────────── Giờ nhận hàng: tính theo giờ VN bất kể múi giờ máy khách ─────────────
const VN_OFFSET = 7 * 3600_000;
interface DayOption {
  key: string; // YYYY-MM-DD (giờ VN)
  label: string;
  sub: string;
  slots: { iso: string; label: string }[];
}
function buildDays(shop: ShopInfo, now: number): DayOption[] {
  const [oh, om] = shop.openTime.split(':').map(Number);
  const [ch, cm] = shop.closeTime.split(':').map(Number);
  const earliest = now + shop.leadMinutes * 60_000;
  const vnToday = new Date(now + VN_OFFSET);
  const days: DayOption[] = [];
  for (let d = 0; d <= shop.maxDays; d++) {
    const base = Date.UTC(vnToday.getUTCFullYear(), vnToday.getUTCMonth(), vnToday.getUTCDate() + d);
    const slots: DayOption['slots'] = [];
    for (let m = oh * 60 + om; m <= ch * 60 + cm; m += 30) {
      const t = base + m * 60_000 - VN_OFFSET;
      if (t < earliest) continue;
      slots.push({ iso: new Date(t).toISOString(), label: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` });
    }
    if (!slots.length) continue;
    const dt = new Date(base);
    const dm = `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][dt.getUTCDay()];
    days.push({ key: new Date(base).toISOString().slice(0, 10), label: d === 0 ? 'Hôm nay' : d === 1 ? 'Ngày mai' : wd, sub: dm, slots });
  }
  return days;
}

export default function ShopApp() {
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [items, setItems] = useState<ShopProduct[]>([]);
  const [loadError, setLoadError] = useState('');
  const [cart, setCart] = useState<Cart>({});
  const [unitCart, setUnitCart] = useState<UnitCart>({});
  const [cartReady, setCartReady] = useState(false);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  /** Mặc định chỉ hiện món còn hàng; bỏ tick để xem cả món đang hết */
  const [inStockOnly, setInStockOnly] = useState(true);
  /** Tab mức giá của khu bánh gato (0 = tất cả) */
  const [tier, setTier] = useState(0);
  const [unitView, setUnitView] = useState<{ productId: number; unitId: number } | null>(null);
  const [detail, setDetail] = useState<ShopProduct | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [step, setStep] = useState<Step>('cart');
  const [notice, setNotice] = useState('');
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [recent, setRecent] = useState<RecentOrder[]>([]);
  const lastLoad = useRef(0);
  const base = useShopBase();

  const load = useCallback(async () => {
    lastLoad.current = Date.now();
    try {
      const res = await fetch('/api/shop/catalog', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Không tải được sản phẩm');
      setShop(data.shop);
      setItems(data.items || []);
      setLoadError('');
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    setCart(readCart());
    setUnitCart(readCart(UNITS_KEY));
    setCartReady(true);
    setRecent(readRecentOrders());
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
    const p = byId.get(Number(new URLSearchParams(window.location.search).get('mon')));
    if (p) setDetail(p);
  }, [items, byId]);
  const limitOf = useCallback((p: ShopProduct) => Math.min(p.available, shop?.maxQtyPerItem ?? 99), [shop]);

  // Tồn thay đổi (khách khác vừa đặt / tiệm vừa bán) → giảm giỏ về số còn lại và báo khách
  useEffect(() => {
    if (!cartReady || !shop) return;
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
    const nextUnits: UnitCart = {};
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
  const unitsOf = (p: ShopProduct) => Object.entries(unitCart).filter(([, id]) => id === p.id).length;

  const setQty = (p: ShopProduct, qty: number) => {
    const q = Math.max(0, Math.min(Math.floor(qty), limitOf(p)));
    setCart((c) => {
      const n = { ...c };
      if (q > 0) n[p.id] = q;
      else delete n[p.id];
      return n;
    });
  };

  // Khu "Bánh gato" (danh mục cấu hình ở Quản trị → Cửa hàng online) chia tab theo mức giá; còn lại là bánh bán sẵn
  const cakeCat = shop?.cakeCategory || '';
  const isCake = useCallback((p: ShopProduct) => !!cakeCat && p.category === cakeCat, [cakeCat]);
  const q = useMemo(() => fold(search.trim()), [search]);
  const shown = useCallback((p: ShopProduct) => (!inStockOnly || p.available > 0) && (!q || fold(p.name).includes(q)), [inStockOnly, q]);

  const tiers = useMemo((): CakeTier[] => {
    const m = new Map<number, CakeTier>();
    for (const p of items) {
      if (!isCake(p) || !shown(p)) continue;
      const t = m.get(p.price) || { price: p.price, units: [], products: [], count: 0 };
      if (p.units?.length) for (const u of p.units) t.units.push({ p, unit: u });
      else t.products.push(p);
      t.count += p.units?.length || Math.max(0, p.available);
      m.set(p.price, t);
    }
    return Array.from(m.values()).sort((a, b) => a.price - b.price);
  }, [items, isCake, shown]);
  const activeTier = tiers.some((t) => t.price === tier) ? tier : 0;
  const hasCakeItems = useMemo(() => items.some(isCake), [items, isCake]);

  const retail = useMemo(() => items.filter((i) => !isCake(i) && shown(i)), [items, isCake, shown]);
  const categories = useMemo(() => Array.from(new Set(retail.map((i) => i.category))), [retail]);
  const activeCategory = category && categories.includes(category) ? category : '';
  const visible = useMemo(() => {
    const list = activeCategory ? retail.filter((i) => i.category === activeCategory) : retail;
    // Còn hàng lên trước, giữ thứ tự Menu bán
    return [...list.filter((i) => i.available > 0), ...list.filter((i) => i.available <= 0)];
  }, [retail, activeCategory]);

  const lines = useMemo((): Line[] => {
    const qtyLines = Object.entries(cart)
      .map(([k, q]) => ({ p: byId.get(Number(k)), qty: q }))
      .filter((l): l is Line => !!l.p);
    const unitLines: Line[] = [];
    for (const [u, id] of Object.entries(unitCart)) {
      const p = byId.get(Number(id));
      const unit = p?.units?.find((x) => x.id === Number(u));
      if (p && unit) unitLines.push({ p, qty: 1, unit });
    }
    return [...unitLines, ...qtyLines];
  }, [cart, unitCart, byId]);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price, 0);

  const openCart = () => {
    setStep('cart');
    setDrawer(true);
  };

  if (!shop && !loadError) {
    return (
      <>
        <div className="min-h-[100dvh] flex items-center justify-center text-sm text-[#8a7a6b]">
          <span className="h-4 w-4 mr-2 rounded-full border-2 border-[#c8773a] border-t-transparent animate-spin" /> Đang tải...
        </div>
        {/* Có sẵn trong HTML gốc: thông tin doanh nghiệp + link chính sách */}
        <LegalFooter />
      </>
    );
  }

  if (!shop) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-[#8a7a6b]">{loadError}</p>
        <button onClick={load} className="h-10 px-5 rounded-full border border-[#1a0f07] text-sm font-medium">
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <div className="pb-28 md:pb-12">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#fbf8f3]/85 backdrop-blur border-b border-[#ece4d8]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href={base || '/'} aria-label={shop.name} className="block">
            <ShopLogo name={shop.name} />
          </a>
          <div className="flex items-center gap-1 sm:gap-2">
            <a href={`${base}/dat-banh`} className="flex h-10 px-3 sm:px-4 items-center gap-2 rounded-full text-sm text-[#5c4a3a] hover:bg-[#f3ebdf]" aria-label="Đặt bánh theo mẫu">
              <SIcon name="cake" size={17} /> <span className="hidden md:inline">Đặt bánh theo mẫu</span>
            </a>
            <a href={`${base}/tai-khoan`} className="h-10 px-3 sm:px-4 flex items-center gap-2 rounded-full text-sm text-[#5c4a3a] hover:bg-[#f3ebdf]" aria-label="Tài khoản">
              <SIcon name="user" size={17} /> <span className="hidden md:inline">Tài khoản</span>
            </a>
            <a href={`${base}/don-hang`} className="hidden sm:flex h-10 px-4 items-center gap-2 rounded-full text-sm text-[#5c4a3a] hover:bg-[#f3ebdf]">
              <SIcon name="receipt" size={17} /> Tra cứu đơn
            </a>
            <a href={`${base}/don-hang`} className="sm:hidden h-10 w-10 flex items-center justify-center rounded-full hover:bg-[#f3ebdf]" aria-label="Tra cứu đơn">
              <SIcon name="receipt" size={19} />
            </a>
            <button onClick={openCart} className="relative h-10 pl-3 pr-4 flex items-center gap-2 rounded-full bg-[#1a0f07] text-white text-sm font-medium hover:bg-[#3d2a1c] transition-colors">
              <SIcon name="bag" size={18} />
              <span className="hidden sm:inline">Giỏ hàng</span>
              <span className="min-w-[1.25rem] h-5 px-1.5 rounded-full bg-white text-[#1a0f07] font-semibold text-xs leading-5 text-center tabular-nums">{count}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-6">
        <h1 className={`${SERIF} text-3xl sm:text-5xl font-semibold leading-[1.08] tracking-tight max-w-3xl`}>{(shop.tagline || shop.name).replace(/\s+[—–]\s+/g, ', ')}</h1>
        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#5c4a3a]">
          <span className="flex items-center gap-2">
            <SIcon name="clock" size={16} className="text-[#c8773a]" /> Nhận hàng {shop.openTime} – {shop.closeTime}
          </span>
          {shop.address && (
            <span className="flex items-center gap-2">
              <SIcon name="pin" size={16} className="text-[#c8773a]" /> {shop.address}
            </span>
          )}
          {shop.phone && (
            <a href={`tel:${shop.phone.replace(/\s/g, '')}`} className="flex items-center gap-2 hover:text-[#1a0f07]">
              <SIcon name="phone" size={16} className="text-[#c8773a]" /> {shop.phone}
            </a>
          )}
        </div>
        {shop.notice && <div className="mt-6 max-w-3xl rounded-2xl bg-[#f3ebdf] px-5 py-3 text-sm text-[#5c4a3a]">{shop.notice}</div>}
        {!shop.enabled && (
          <div className="mt-6 max-w-3xl rounded-2xl border border-[#ece4d8] bg-white px-5 py-4 text-sm">
            Tiệm đang tạm ngừng nhận đơn online.{shop.phone ? ` Vui lòng gọi ${shop.phone} để đặt bánh.` : ''}
          </div>
        )}
        {recent.length > 0 && (
          <div className="mt-6 text-sm text-[#5c4a3a]">
            Đơn gần đây của bạn:{' '}
            {recent.slice(0, 3).map((o, i) => (
              <React.Fragment key={o.code}>
                {i > 0 && ', '}
                <a className="underline underline-offset-4 hover:text-[#c8773a]" href={`${base}/don-hang?code=${encodeURIComponent(o.code)}&phone=${encodeURIComponent(o.phone)}`}>
                  {o.code}
                </a>
              </React.Fragment>
            ))}
          </div>
        )}
      </section>

      {shop.enabled && (
        <>
          {/* Thanh lọc: chuyển khu + tìm kiếm + chỉ hiện còn hàng */}
          <div className="sticky top-16 z-20 bg-[#fbf8f3]/90 backdrop-blur border-b border-[#ece4d8]/60">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              {cakeCat && (
                <nav className="flex gap-1 text-sm -ml-3">
                  <a href="#banh-gato" className="h-9 px-3 flex items-center rounded-full hover:bg-[#f3ebdf] font-medium">
                    Bánh gato
                  </a>
                  <a href="#banh-ban-san" className="h-9 px-3 flex items-center rounded-full hover:bg-[#f3ebdf] font-medium">
                    Bánh bán sẵn
                  </a>
                </nav>
              )}
              <label className="relative flex-1 min-w-[10rem] sm:max-w-xs sm:ml-auto">
                <SIcon name="search" size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7a6a5b]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm bánh..."
                  className="w-full h-9 pl-10 pr-3 rounded-full bg-white border border-[#ece4d8] text-sm placeholder-[#a8988a] focus:outline-none focus:border-[#c8773a]"
                />
              </label>
              <label className="h-9 flex items-center gap-2 text-sm text-[#5c4a3a] cursor-pointer select-none">
                <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} className="h-4 w-4 accent-[#c8773a]" />
                Chỉ hiện còn hàng
              </label>
            </div>
          </div>

          {loadError && (
            <p className="max-w-6xl mx-auto px-4 sm:px-6 mt-4 text-xs text-[#7a6a5b]">
              Không cập nhật được số lượng mới nhất.{' '}
              <button className="underline" onClick={load}>
                Thử lại
              </button>
            </p>
          )}

          {/* Khu bánh gato: tab theo mức giá, ảnh chụp thật từng chiếc */}
          {cakeCat && (
            <section id="banh-gato" className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 scroll-mt-32">
              <h2 className={`${SERIF} text-3xl sm:text-4xl font-semibold tracking-tight`}>Bánh gato</h2>
              <p className="mt-1 text-sm text-[#5c4a3a]">Ảnh chụp thật từng chiếc đang có tại tiệm. Chọn đúng chiếc bạn thích.</p>
              {tiers.length === 0 ? (
                <div className="mt-5 rounded-2xl border border-dashed border-[#d9cbb8] bg-white/60 px-5 py-8 text-center text-sm text-[#5c4a3a]">
                  {q ? 'Không có bánh gato phù hợp.' : 'Hiện chưa có bánh gato bày sẵn. Tiệm cập nhật ảnh ngay khi bánh ra lò.'}
                  {shop.phone && (
                    <span className="block mt-1">
                      Đặt bánh theo mẫu / theo size: gọi{' '}
                      <a className="underline underline-offset-4" href={`tel:${shop.phone.replace(/\s/g, '')}`}>
                        {shop.phone}
                      </a>
                    </span>
                  )}
                  {inStockOnly && hasCakeItems && !q && (
                    <button onClick={() => setInStockOnly(false)} className="block mx-auto mt-3 text-[#c8773a] underline underline-offset-4">
                      Xem cả mẫu đang hết
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="mt-5 flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4 sm:mx-0 sm:px-0">
                    {[0, ...tiers.map((t) => t.price)].map((price) => {
                      const n = price ? tiers.find((x) => x.price === price)?.count || 0 : tiers.reduce((s, x) => s + x.count, 0);
                      const on = activeTier === price;
                      return (
                        <button
                          key={price}
                          onClick={() => setTier(price)}
                          className={`shrink-0 h-10 px-4 rounded-full text-sm font-medium transition-colors ${
                            on ? 'bg-[#1a0f07] text-white' : 'bg-white border border-[#ece4d8] text-[#5c4a3a] hover:border-[#c8a27c]'
                          }`}
                        >
                          {price ? `Bánh ${tierLabel(price)}` : 'Tất cả'}
                          <span className={`ml-1.5 text-xs tabular-nums ${on ? 'text-white/70' : 'text-[#7a6a5b]'}`}>{n}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-6 space-y-10">
                    {tiers
                      .filter((t) => !activeTier || t.price === activeTier)
                      .map((t) => (
                        <div key={t.price}>
                          {!activeTier && (
                            <h3 className="mb-4 flex items-baseline gap-3">
                              <span className={`${SERIF} text-2xl font-semibold`}>Bánh {tierLabel(t.price)}</span>
                              <span className="text-sm text-[#8a7a6b] tabular-nums">
                                {vnd(t.price)} · {t.count} chiếc
                              </span>
                            </h3>
                          )}
                          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-8">
                            {t.units.map(({ p, unit }, i) => (
                              <CakeUnitCard
                                key={unit.id}
                                p={p}
                                unit={unit}
                                index={i + 1}
                                selected={!!unitCart[unit.id]}
                                onToggle={() => toggleUnit(p, unit.id)}
                                onOpen={() => setUnitView({ productId: p.id, unitId: unit.id })}
                              />
                            ))}
                            {t.products.map((p) => (
                              <ProductCard key={p.id} p={p} qty={cart[p.id] || 0} limit={limitOf(p)} onOpen={() => setDetail(p)} onQty={(n) => setQty(p, n)} />
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                </>
              )}
            </section>
          )}

          {/* Bánh bán sẵn (các danh mục còn lại) */}
          <section id="banh-ban-san" className={`max-w-6xl mx-auto px-4 sm:px-6 scroll-mt-32 ${cakeCat ? 'pt-14' : 'pt-6'}`}>
            {cakeCat && (
              <div className="mb-5">
                <h2 className={`${SERIF} text-3xl sm:text-4xl font-semibold tracking-tight`}>Bánh bán sẵn</h2>
                <p className="mt-1 text-sm text-[#5c4a3a]">Số lượng cập nhật theo tủ bánh tại tiệm.</p>
              </div>
            )}
            {categories.length > 1 && (
              <div className="mb-6 flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4 sm:mx-0 sm:px-0">
                {['', ...categories].map((c) => (
                  <button
                    key={c || 'all'}
                    onClick={() => setCategory(c)}
                    className={`shrink-0 h-9 px-4 rounded-full text-sm transition-colors ${
                      activeCategory === c ? 'bg-[#1a0f07] text-white' : 'bg-white border border-[#ece4d8] text-[#5c4a3a] hover:border-[#c8a27c]'
                    }`}
                  >
                    {c || 'Tất cả'}
                  </button>
                ))}
              </div>
            )}
            {visible.length === 0 ? (
              <div className="py-14 text-center text-sm text-[#8a7a6b]">
                {q ? 'Không tìm thấy bánh phù hợp' : inStockOnly ? 'Hiện chưa có bánh bán sẵn còn hàng.' : 'Hiện chưa có sản phẩm nào'}
                {inStockOnly && !q && items.some((i) => !isCake(i)) && (
                  <button onClick={() => setInStockOnly(false)} className="block mx-auto mt-3 text-[#c8773a] underline underline-offset-4">
                    Xem toàn bộ menu
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-8 sm:gap-y-10">
                {visible.map((p) => (
                  <ProductCard
                    key={p.id}
                    p={p}
                    qty={p.units?.length ? unitsOf(p) : cart[p.id] || 0}
                    limit={limitOf(p)}
                    onOpen={() => setDetail(p)}
                    onQty={(n) => setQty(p, n)}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <LegalFooter
        note={
          <>
            {shop.payMode === 'transfer'
              ? 'Thanh toán chuyển khoản QR'
              : shop.payMode === 'both'
                ? 'Chuyển khoản QR hoặc thanh toán khi nhận'
                : 'Thanh toán khi nhận hàng'}{' '}
            · Số lượng cập nhật theo tủ bánh tại tiệm
          </>
        }
      />

      {/* Thanh giỏ hàng cố định (điện thoại) */}
      {count > 0 && !drawer && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button onClick={openCart} className="w-full h-14 px-5 rounded-full bg-[#1a0f07] text-white flex items-center justify-between shadow-lg shadow-black/10">
            <span className="flex items-center gap-2 text-sm">
              <SIcon name="bag" size={18} /> {count} món
            </span>
            <span className="text-sm font-semibold tabular-nums">{vnd(subtotal)}</span>
          </button>
        </div>
      )}

      {unitView &&
        (() => {
          const p = byId.get(unitView.productId);
          const unit = p?.units?.find((u) => u.id === unitView.unitId);
          if (!p || !unit) return null;
          return <UnitSheet p={p} unit={unit} selected={!!unitCart[unit.id]} onToggle={() => toggleUnit(p, unit.id)} onClose={() => setUnitView(null)} />;
        })()}

      {detail && (
        <ProductSheet
          p={byId.get(detail.id) || detail}
          qty={cart[detail.id] || 0}
          limit={limitOf(byId.get(detail.id) || detail)}
          selectedUnits={Object.keys(unitCart).map(Number)}
          onToggleUnit={(u) => toggleUnit(byId.get(detail.id) || detail, u)}
          onClose={() => setDetail(null)}
          onAdd={(q) => {
            setQty(byId.get(detail.id) || detail, q);
            setDetail(null);
          }}
        />
      )}

      {drawer && (
        <Drawer
          onClose={() => {
            setDrawer(false);
            if (step === 'done') setStep('cart');
          }}
        >
          {step === 'cart' && (
            <CartView
              lines={lines}
              subtotal={subtotal}
              notice={notice}
              onDismissNotice={() => setNotice('')}
              limitOf={limitOf}
              onQty={setQty}
              onRemoveUnit={(u) =>
                setUnitCart((c) => {
                  const n = { ...c };
                  delete n[u];
                  return n;
                })
              }
              onClose={() => setDrawer(false)}
              onNext={() => setStep('info')}
              enabled={shop.enabled}
            />
          )}
          {step === 'info' && (
            <CheckoutView
              shop={shop}
              lines={lines}
              subtotal={subtotal}
              onBack={() => setStep('cart')}
              onShortage={async (msg) => {
                setNotice(msg);
                await load();
                setStep('cart');
              }}
              onPlaced={(r) => {
                setPlaced(r);
                pushRecentOrder({ code: r.code, phone: r.phone, total: r.total, at: new Date().toISOString() });
                setRecent(readRecentOrders());
                setCart({});
                setUnitCart({});
                setStep('done');
                load();
              }}
            />
          )}
          {step === 'done' && placed && (
            <DoneView
              placed={placed}
              shop={shop}
              onClose={() => {
                setDrawer(false);
                setStep('cart');
              }}
            />
          )}
        </Drawer>
      )}
    </div>
  );
}

// ───────────────────────── Thẻ sản phẩm ─────────────────────────

function StockHint({ p }: { p: ShopProduct }) {
  if (p.available <= 0) return <span className="text-[#b4483a]">Hết hàng</span>;
  if (p.available <= 5) return <span className="text-[#c8773a]">Chỉ còn {p.available}</span>;
  return <span className="text-[#6f8f5e]">Còn hàng</span>;
}

function Stepper({ qty, limit, onQty, size = 'md' }: { qty: number; limit: number; onQty: (q: number) => void; size?: 'md' | 'lg' }) {
  const h = size === 'lg' ? 'h-12' : 'h-9';
  const w = size === 'lg' ? 'w-12' : 'w-9';
  return (
    <div className={`${h} inline-flex items-center rounded-full border border-[#1a0f07] bg-white`}>
      <button type="button" onClick={() => onQty(qty - 1)} className={`${h} ${w} flex items-center justify-center rounded-full hover:bg-[#f3ebdf]`} aria-label="Bớt">
        <SIcon name="minus" size={16} />
      </button>
      <span className="min-w-[1.75rem] text-center text-sm font-semibold tabular-nums">{qty}</span>
      <button
        type="button"
        onClick={() => onQty(qty + 1)}
        disabled={qty >= limit}
        className={`${h} ${w} flex items-center justify-center rounded-full hover:bg-[#f3ebdf] disabled:opacity-30 disabled:hover:bg-transparent`}
        aria-label="Thêm"
      >
        <SIcon name="plus" size={16} />
      </button>
    </div>
  );
}

function ProductCard({ p, qty, limit, onOpen, onQty }: { p: ShopProduct; qty: number; limit: number; onOpen: () => void; onQty: (q: number) => void }) {
  const soldOut = p.available <= 0;
  // Bánh bán sẵn theo từng chiếc: mở khung chi tiết để chọn chiếc theo ảnh
  const byUnit = !!p.units?.length;
  return (
    <article className="group">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <div className={`relative aspect-[4/5] rounded-2xl overflow-hidden bg-[#f3ebdf] ${soldOut ? 'grayscale opacity-60' : ''}`}>
          <ProductImage p={byUnit && !p.imageUrl ? { name: p.name, imageUrl: p.units![0].photoUrl } : p} className="transition-transform duration-500 group-hover:scale-[1.03]" />
          {soldOut && <span className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1 text-xs font-medium">Hết hàng</span>}
          {byUnit && (
            <span className="absolute left-3 bottom-3 rounded-full bg-white/90 px-3 py-1 text-xs font-medium">
              {p.units!.length} chiếc · chọn theo ảnh{qty ? ` · đã chọn ${qty}` : ''}
            </span>
          )}
        </div>
      </button>
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <button type="button" onClick={onOpen} className="text-left">
            <h3 className="text-[15px] font-medium leading-snug line-clamp-2">{p.name}</h3>
          </button>
          <p className="mt-1 text-sm font-semibold tabular-nums">
            {vnd(p.price)}
            {p.unit && <span className="font-normal text-[#7a6a5b]"> / {p.unit}</span>}
          </p>
          <p className="mt-0.5 text-xs">
            <StockHint p={p} />
          </p>
        </div>
        {!soldOut && (qty === 0 || byUnit) && (
          <button
            type="button"
            onClick={() => (byUnit ? onOpen() : onQty(1))}
            className="shrink-0 h-9 w-9 rounded-full bg-[#1a0f07] text-white flex items-center justify-center hover:bg-[#3d2a1c] transition-colors"
            aria-label={`Thêm ${p.name} vào giỏ`}
          >
            <SIcon name="plus" size={18} />
          </button>
        )}
      </div>
      {qty > 0 && !byUnit && (
        <div className="mt-2">
          <Stepper qty={qty} limit={limit} onQty={onQty} />
        </div>
      )}
    </article>
  );
}

// ───────────────────────── Bánh gato: từng chiếc theo ảnh ─────────────────────────

function CakeUnitCard({
  p,
  unit,
  index,
  selected,
  onToggle,
  onOpen,
}: {
  p: ShopProduct;
  unit: { id: number; photoUrl: string };
  index: number;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  return (
    <article className="group">
      <button
        type="button"
        onClick={onOpen}
        className={`relative block w-full aspect-[4/5] rounded-2xl overflow-hidden bg-[#f3ebdf] ring-2 ring-offset-2 ring-offset-[#fbf8f3] ${selected ? 'ring-[#c8773a]' : 'ring-transparent'}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={unit.photoUrl} alt={`${p.name}, chiếc ${index}`} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
        <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold tabular-nums">#{index}</span>
        {selected && (
          <span className="absolute right-3 top-3 h-7 w-7 rounded-full bg-[#1a0f07] text-white flex items-center justify-center">
            <SIcon name="check" size={16} />
          </span>
        )}
      </button>
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-medium leading-snug line-clamp-2">{p.name}</h3>
          <p className="mt-1 text-sm font-semibold tabular-nums">{vnd(p.price)}</p>
        </div>
        <button
          type="button"
          onClick={onToggle}
          className={`shrink-0 h-9 px-3.5 rounded-full text-sm font-medium text-white transition-colors ${
            selected ? 'bg-[#8a4f22] hover:bg-[#6b3a10]' : 'bg-[#1a0f07] hover:bg-[#3d2a1c]'
          }`}
          aria-pressed={selected}
        >
          {selected ? 'Đã chọn' : 'Chọn'}
        </button>
      </div>
    </article>
  );
}

function UnitSheet({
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
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-[#1a0f07]/40" onClick={onClose}>
      <div
        className="w-full md:max-w-3xl bg-[#fbf8f3] rounded-t-3xl md:rounded-3xl overflow-hidden max-h-[92dvh] flex flex-col md:flex-row shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={p.name}
      >
        <div className="relative md:w-3/5 bg-[#f3ebdf] shrink-0 flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={unit.photoUrl} alt={p.name} className="w-full max-h-[55dvh] md:max-h-[85dvh] object-contain" />
          <button onClick={onClose} className="absolute right-3 top-3 h-9 w-9 rounded-full bg-white/90 flex items-center justify-center" aria-label="Đóng">
            <SIcon name="x" size={18} />
          </button>
        </div>
        <div className="flex-1 p-6 md:p-8 flex flex-col overflow-y-auto">
          <p className="text-sm text-[#5c4a3a]">Bánh {tierLabel(p.price)}</p>
          <h2 className={`${SERIF} mt-2 text-2xl font-semibold leading-tight`}>{p.name}</h2>
          <p className="mt-3 text-lg font-semibold tabular-nums">{vnd(p.price)}</p>
          {p.description && <p className="mt-4 text-sm leading-relaxed text-[#5c4a3a] whitespace-pre-line">{p.description}</p>}
          <p className="mt-4 text-xs text-[#7a6a5b]">Ảnh chụp thật chiếc bánh này tại tiệm. Bạn nhận đúng chiếc đã chọn.</p>
          <div className="flex-1" />
          <button
            onClick={() => {
              onToggle();
              onClose();
            }}
            className={`mt-8 h-12 rounded-full text-sm font-semibold transition-colors ${
              selected ? 'border border-[#1a0f07] hover:bg-white' : 'bg-[#1a0f07] text-white hover:bg-[#3d2a1c]'
            }`}
          >
            {selected ? 'Bỏ chọn chiếc này' : `Chọn chiếc này · ${vnd(p.price)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Chi tiết sản phẩm ─────────────────────────

function ProductSheet({
  p,
  qty,
  limit,
  selectedUnits,
  onToggleUnit,
  onClose,
  onAdd,
}: {
  p: ShopProduct;
  qty: number;
  limit: number;
  selectedUnits: number[];
  onToggleUnit: (unitId: number) => void;
  onClose: () => void;
  onAdd: (q: number) => void;
}) {
  const [n, setN] = useState(Math.max(1, Math.min(qty || 1, Math.max(limit, 1))));
  const soldOut = limit <= 0;
  const units = p.units || [];
  const [focus, setFocus] = useState<number | null>(units[0]?.id ?? null);
  const focusUnit = units.find((u) => u.id === focus);
  const picked = units.filter((u) => selectedUnits.includes(u.id)).length;
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-[#1a0f07]/40" onClick={onClose}>
      <div
        className="w-full md:max-w-3xl bg-[#fbf8f3] rounded-t-3xl md:rounded-3xl overflow-hidden max-h-[92dvh] flex flex-col md:flex-row shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={p.name}
      >
        <div className="relative md:w-1/2 aspect-[4/3] md:aspect-auto bg-[#f3ebdf] shrink-0">
          <ProductImage p={focusUnit ? { name: p.name, imageUrl: focusUnit.photoUrl } : p} className={soldOut ? 'grayscale opacity-60' : ''} />
          <button onClick={onClose} className="absolute right-3 top-3 h-9 w-9 rounded-full bg-white/90 flex items-center justify-center" aria-label="Đóng">
            <SIcon name="x" size={18} />
          </button>
        </div>
        <div className="flex-1 p-6 md:p-8 flex flex-col overflow-y-auto">
          <p className="text-sm text-[#5c4a3a]">{p.category}</p>
          <h2 className={`${SERIF} mt-2 text-3xl font-semibold leading-tight`}>{p.name}</h2>
          <p className="mt-3 text-lg font-semibold tabular-nums">
            {vnd(p.price)}
            {p.unit && <span className="text-sm font-normal text-[#7a6a5b]"> / {p.unit}</span>}
          </p>
          <p className="mt-1 text-sm">
            <StockHint p={p} />
          </p>
          {p.description && <p className="mt-5 text-sm leading-relaxed text-[#5c4a3a] whitespace-pre-line">{p.description}</p>}
          {units.length > 0 && (
            <div className="mt-5">
              <p className="text-sm font-semibold text-[#1a0f07] mb-2">
                Chọn chiếc bánh bạn thích ({units.length} chiếc đang bày)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {units.map((u, i) => {
                  const on = selectedUnits.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setFocus(u.id);
                        onToggleUnit(u.id);
                      }}
                      onMouseEnter={() => setFocus(u.id)}
                      className={`relative aspect-square rounded-xl overflow-hidden border-2 ${on ? 'border-[#c8773a]' : 'border-transparent'}`}
                      aria-pressed={on}
                      aria-label={`Chiếc ${i + 1}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={u.photoUrl} alt={`${p.name}, chiếc ${i + 1}`} loading="lazy" className="h-full w-full object-cover" />
                      <span
                        className={`absolute right-1.5 top-1.5 h-6 w-6 rounded-full flex items-center justify-center text-xs font-semibold ${
                          on ? 'bg-[#1a0f07] text-white' : 'bg-white/90 text-[#1a0f07]'
                        }`}
                      >
                        {on ? <SIcon name="check" size={14} /> : i + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-[#7a6a5b]">Ảnh chụp thật từng chiếc tại tiệm. Bạn nhận đúng chiếc đã chọn.</p>
            </div>
          )}
          <div className="flex-1" />
          {units.length > 0 ? (
            <button onClick={onClose} className="mt-8 h-12 rounded-full bg-[#1a0f07] text-white text-sm font-semibold hover:bg-[#3d2a1c] transition-colors">
              {picked ? `Xong, ${picked} chiếc · ${vnd(picked * p.price)}` : 'Đóng'}
            </button>
          ) : soldOut ? (
            <p className="mt-8 text-sm text-[#8a7a6b]">Món này tạm hết, tiệm sẽ cập nhật khi có mẻ mới.</p>
          ) : (
            <div className="mt-8 flex items-center gap-3">
              <Stepper qty={n} limit={limit} onQty={(q) => setN(Math.max(1, Math.min(q, limit)))} size="lg" />
              <button onClick={() => onAdd(n)} className="flex-1 h-12 rounded-full bg-[#1a0f07] text-white text-sm font-semibold hover:bg-[#3d2a1c] transition-colors">
                {qty ? 'Cập nhật giỏ' : 'Thêm vào giỏ'} · {vnd(n * p.price)}
              </button>
            </div>
          )}
          {!soldOut && !units.length && limit < p.available && <p className="mt-2 text-xs text-[#7a6a5b]">Tối đa {limit} / đơn</p>}
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Ngăn kéo giỏ hàng / đặt hàng ─────────────────────────

function useEscape(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && ref.current();
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = prev;
    };
  }, []);
}

function Drawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#1a0f07]/40" onClick={onClose}>
      <aside
        className="w-full md:max-w-md h-full bg-[#fbf8f3] flex flex-col shadow-2xl animate-[shopSlide_.25s_ease-out]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <style>{`@keyframes shopSlide{from{transform:translateX(24px);opacity:.6}to{transform:none;opacity:1}}`}</style>
        {children}
      </aside>
    </div>
  );
}

function DrawerHeader({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose?: () => void }) {
  return (
    <div className="h-16 px-5 flex items-center gap-3 border-b border-[#ece4d8] shrink-0">
      {onBack && (
        <button onClick={onBack} className="h-9 w-9 -ml-2 rounded-full flex items-center justify-center hover:bg-[#f3ebdf]" aria-label="Quay lại">
          <SIcon name="arrowLeft" size={18} />
        </button>
      )}
      <h2 className={`${SERIF} text-xl font-semibold flex-1`}>{title}</h2>
      {onClose && (
        <button onClick={onClose} className="h-9 w-9 -mr-2 rounded-full flex items-center justify-center hover:bg-[#f3ebdf]" aria-label="Đóng">
          <SIcon name="x" size={18} />
        </button>
      )}
    </div>
  );
}

function CartView({
  lines,
  subtotal,
  notice,
  onDismissNotice,
  limitOf,
  onQty,
  onRemoveUnit,
  onClose,
  onNext,
  enabled,
}: {
  lines: Line[];
  subtotal: number;
  notice: string;
  onDismissNotice: () => void;
  limitOf: (p: ShopProduct) => number;
  onQty: (p: ShopProduct, q: number) => void;
  onRemoveUnit: (unitId: number) => void;
  onClose: () => void;
  onNext: () => void;
  enabled: boolean;
}) {
  return (
    <>
      <DrawerHeader title="Giỏ hàng" onClose={onClose} />
      <div className="flex-1 overflow-y-auto px-5">
        {notice && (
          <div className="mt-4 rounded-2xl bg-[#f3ebdf] px-4 py-3 text-sm text-[#5c4a3a] flex gap-3">
            <span className="flex-1">{notice}</span>
            <button onClick={onDismissNotice} aria-label="Ẩn" className="text-[#7a6a5b] hover:text-[#1a0f07]">
              <SIcon name="x" size={16} />
            </button>
          </div>
        )}
        {lines.length === 0 ? (
          <div className="py-20 text-center">
            <SIcon name="bag" size={36} className="mx-auto text-[#c8a27c]" />
            <p className="mt-4 text-sm text-[#8a7a6b]">Giỏ hàng đang trống</p>
            <button onClick={onClose} className="mt-6 h-10 px-5 rounded-full border border-[#1a0f07] text-sm font-medium">
              Xem bánh
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[#ece4d8]">
            {lines.map(({ p, qty, unit }) => (
              <li key={unit ? `u${unit.id}` : p.id} className="py-4 flex gap-4">
                <div className="h-20 w-16 rounded-xl overflow-hidden bg-[#f3ebdf] shrink-0">
                  <ProductImage p={unit ? { name: p.name, imageUrl: unit.photoUrl } : p} />
                </div>
                <div className="flex-1 min-w-0 flex flex-col">
                  <div className="flex justify-between gap-2">
                    <p className="text-sm font-medium leading-snug">{p.name}</p>
                    <button onClick={() => (unit ? onRemoveUnit(unit.id) : onQty(p, 0))} className="text-[#7a6a5b] hover:text-[#b4483a] h-6 w-6 -mr-1 flex items-center justify-center shrink-0" aria-label="Bỏ khỏi giỏ">
                      <SIcon name="x" size={15} />
                    </button>
                  </div>
                  <p className="text-xs text-[#8a7a6b] tabular-nums">{vnd(p.price)}</p>
                  <div className="mt-auto pt-2 flex items-center justify-between">
                    {unit ? (
                      <span className="text-xs text-[#8a7a6b]">1 chiếc đã chọn theo ảnh</span>
                    ) : (
                      <Stepper qty={qty} limit={limitOf(p)} onQty={(q) => onQty(p, q)} />
                    )}
                    <span className="text-sm font-semibold tabular-nums">{vnd(p.price * qty)}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {lines.length > 0 && (
        <div className="border-t border-[#ece4d8] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 shrink-0">
          <div className="flex justify-between text-sm">
            <span className="text-[#8a7a6b]">Tạm tính</span>
            <span className="font-semibold tabular-nums">{vnd(subtotal)}</span>
          </div>
          <button
            onClick={onNext}
            disabled={!enabled}
            className="w-full h-12 rounded-full bg-[#1a0f07] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#3d2a1c] disabled:opacity-40"
          >
            Tiếp tục đặt hàng <SIcon name="arrowRight" size={16} />
          </button>
        </div>
      )}
    </>
  );
}

const inputCls =
  'w-full h-12 px-4 rounded-xl bg-white border border-[#ece4d8] text-[16px] sm:text-sm placeholder-[#b5a79a] focus:outline-none focus:border-[#c8773a] transition-colors';

function CheckoutView({
  shop,
  lines,
  subtotal,
  onBack,
  onShortage,
  onPlaced,
}: {
  shop: ShopInfo;
  lines: Line[];
  subtotal: number;
  onBack: () => void;
  onShortage: (msg: string) => void;
  onPlaced: (r: Placed) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [cakeMessage, setCakeMessage] = useState('');
  const payMode = shop.payMode || 'cod';
  const [payMethod, setPayMethod] = useState<'cod' | 'transfer'>(payMode === 'cod' ? 'cod' : 'transfer');
  const base = useShopBase();
  const [agree, setAgree] = useState(false);
  const [hp, setHp] = useState(''); // ô ẩn chống bot
  const [dayKey, setDayKey] = useState('');
  const [slot, setSlot] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Nhớ thông tin khách cho lần sau (chỉ trên máy này)
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem('cc_shop_customer') || '{}');
      if (v.name) setName(v.name);
      if (v.phone) setPhone(v.phone);
      if (v.address) setAddress(v.address);
    } catch {}
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const days = useMemo(() => buildDays(shop, now), [shop, now]);
  const day = days.find((d) => d.key === dayKey) || days[0];
  useEffect(() => {
    if (day && !day.slots.some((s) => s.iso === slot)) setSlot('');
  }, [day, slot]);

  const ship = method === 'delivery' ? shop.shippingFee : 0;
  const total = subtotal + ship;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) return setError('Vui lòng nhập họ tên');
    if (!/^(\+?84|0)\d{9}$/.test(phone.replace(/[\s.-]/g, ''))) return setError('Số điện thoại chưa đúng');
    if (method === 'delivery' && address.trim().length < 6) return setError('Vui lòng nhập địa chỉ giao hàng');
    if (!slot) return setError('Vui lòng chọn giờ nhận hàng');
    if (!agree) return setError(CONSENT_REQUIRED);
    setSending(true);
    try {
      const res = await fetch('/api/shop/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: name,
          phone,
          deliveryMethod: method,
          address,
          deliveryAt: slot,
          note,
          cakeMessage,
          payMethod,
          website: hp,
          agree,
          items: lines.map((l) => (l.unit ? { id: l.p.id, unitId: l.unit.id } : { id: l.p.id, qty: l.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) return onShortage(data.error || 'Một số món vừa hết, giỏ hàng đã được cập nhật.');
      if (!res.ok) throw new Error(data.error || 'Chưa đặt được đơn, vui lòng thử lại');
      try {
        localStorage.setItem('cc_shop_customer', JSON.stringify({ name: name.trim(), phone: data.phone || phone, address: address.trim() }));
      } catch {}
      onPlaced({ code: data.code, total: data.total, phone: data.phone || phone, payment: data.payment || null });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col h-full min-h-0">
      <DrawerHeader title="Thông tin nhận hàng" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        <div className="space-y-3">
          <input className={inputCls} placeholder="Họ và tên" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          <input className={inputCls} placeholder="Số điện thoại" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={15} />
          <input className="hidden" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} name="website" aria-hidden />
        </div>

        <div>
          <p className="text-sm font-semibold text-[#1a0f07] mb-3">Hình thức nhận</p>
          <div className="grid grid-cols-2 gap-2">
            {(['pickup', 'delivery'] as const).map((m) => {
              const disabled = m === 'delivery' && !shop.allowDelivery;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={disabled}
                  onClick={() => setMethod(m)}
                  className={`h-14 rounded-xl border px-3 flex items-center gap-2 text-sm transition-colors disabled:opacity-40 ${
                    method === m ? 'border-[#1a0f07] bg-white font-medium' : 'border-[#ece4d8] bg-white/60 text-[#5c4a3a]'
                  }`}
                >
                  <SIcon name={m === 'pickup' ? 'store' : 'truck'} size={18} className={method === m ? 'text-[#c8773a]' : ''} />
                  {m === 'pickup' ? 'Đến lấy tại tiệm' : 'Giao tận nơi'}
                </button>
              );
            })}
          </div>
          {method === 'pickup' && shop.address && <p className="mt-2 text-xs text-[#8a7a6b]">Nhận tại: {shop.address}</p>}
          {method === 'delivery' && (
            <>
              <textarea
                className={inputCls + ' h-auto py-3 mt-3 resize-none'}
                rows={2}
                placeholder="Địa chỉ giao hàng"
                autoComplete="street-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={300}
              />
              <p className="mt-2 text-xs text-[#8a7a6b]">{shop.shippingFee ? `Phí giao hàng ${vnd(shop.shippingFee)}` : 'Phí giao hàng tiệm sẽ báo khi xác nhận đơn'}</p>
            </>
          )}
        </div>

        <div>
          <p className="text-sm font-semibold text-[#1a0f07] mb-3">{method === 'delivery' ? 'Giờ giao' : 'Giờ đến lấy'}</p>
          {days.length === 0 ? (
            <p className="text-sm text-[#8a7a6b]">Hiện chưa có giờ nhận phù hợp, vui lòng gọi tiệm.</p>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-5 px-5 pb-1">
                {days.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setDayKey(d.key)}
                    className={`shrink-0 w-[4.5rem] py-2 rounded-xl border text-center transition-colors ${
                      day?.key === d.key ? 'border-[#1a0f07] bg-[#1a0f07] text-white' : 'border-[#ece4d8] bg-white'
                    }`}
                  >
                    <span className="block text-xs">{d.label}</span>
                    <span className="block text-sm font-semibold tabular-nums">{d.sub}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {day?.slots.map((s) => (
                  <button
                    key={s.iso}
                    type="button"
                    onClick={() => setSlot(s.iso)}
                    className={`h-10 rounded-lg border text-sm tabular-nums transition-colors ${
                      slot === s.iso ? 'border-[#1a0f07] bg-[#1a0f07] text-white font-semibold' : 'border-[#ece4d8] bg-white hover:border-[#c8a27c]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div>
          <p className="text-sm font-semibold text-[#1a0f07] mb-3">Chữ viết trên bánh</p>
          <input
            className={inputCls}
            placeholder="Vd: Happy Birthday Mẹ (để trống nếu không viết)"
            value={cakeMessage}
            onChange={(e) => setCakeMessage(e.target.value)}
            maxLength={200}
          />
        </div>

        <textarea
          className={inputCls + ' h-auto py-3 resize-none'}
          rows={2}
          placeholder="Ghi chú cho tiệm (không bắt buộc)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
        />

        <div className="rounded-2xl bg-white border border-[#ece4d8] p-4 space-y-2 text-sm">
          {lines.map(({ p, qty, unit }) => (
            <div key={unit ? `u${unit.id}` : p.id} className="flex justify-between gap-3">
              <span className="text-[#5c4a3a]">
                {qty} × {p.name}
              </span>
              <span className="tabular-nums">{vnd(qty * p.price)}</span>
            </div>
          ))}
          {method === 'delivery' && (
            <div className="flex justify-between gap-3 text-[#5c4a3a]">
              <span>Phí giao hàng</span>
              <span className="tabular-nums">{shop.shippingFee ? vnd(shop.shippingFee) : 'Báo sau'}</span>
            </div>
          )}
          <div className="flex justify-between gap-3 pt-2 border-t border-[#ece4d8] font-semibold">
            <span>Tổng cộng</span>
            <span className="tabular-nums">{vnd(total)}</span>
          </div>
          {payMode === 'cod' && <p className="text-xs text-[#8a7a6b]">Thanh toán khi nhận hàng.</p>}
        </div>

        {payMode !== 'cod' && (
          <div>
            <p className="text-sm font-semibold text-[#1a0f07] mb-3">Thanh toán</p>
            <div className={`grid gap-2 ${payMode === 'both' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {(payMode === 'both' ? (['transfer', 'cod'] as const) : (['transfer'] as const)).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMethod(m)}
                  className={`h-14 rounded-xl border px-3 flex items-center gap-2 text-sm text-left transition-colors ${
                    payMethod === m ? 'border-[#1a0f07] bg-white font-medium' : 'border-[#ece4d8] bg-white/60 text-[#5c4a3a]'
                  }`}
                >
                  <SIcon name={m === 'transfer' ? 'qr' : 'cash'} size={18} className={payMethod === m ? 'text-[#c8773a]' : ''} />
                  {m === 'transfer' ? 'Chuyển khoản QR' : 'Trả khi nhận hàng'}
                </button>
              ))}
            </div>
            {payMethod === 'transfer' && (
              <p className="mt-2 text-xs text-[#8a7a6b]">
                Sau khi đặt, quét mã QR bằng app ngân hàng. Đơn tự xác nhận khi tiệm nhận được tiền
                {shop.payTimeoutMinutes ? ` (giữ đơn ${shop.payTimeoutMinutes} phút)` : ''}.
                {method === 'delivery' && !shop.shippingFee ? ' Phí giao hàng trả khi nhận.' : ''}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-[#ece4d8] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 shrink-0">
        <ConsentBox kind="order" base={base} checked={agree} onChange={setAgree} />
        {error && <p className="text-sm text-[#b4483a]">{error}</p>}
        <button type="submit" disabled={sending || !lines.length} className="w-full h-12 rounded-full bg-[#1a0f07] text-white text-sm font-semibold hover:bg-[#3a2616] disabled:opacity-50">
          {sending ? 'Đang gửi đơn...' : payMethod === 'transfer' ? `Đặt hàng & thanh toán · ${vnd(total)}` : `Đặt hàng · ${vnd(total)}`}
        </button>
      </div>
    </form>
  );
}

function DoneView({ placed, shop, onClose }: { placed: Placed; shop: ShopInfo; onClose: () => void }) {
  const base = useShopBase();
  const [pay, setPay] = useState<WebPayment | null>(placed.payment || null);
  const awaitingTransfer = !!pay && pay.method === 'transfer' && !pay.paid;
  const link = `${base}/don-hang?code=${encodeURIComponent(placed.code)}&phone=${encodeURIComponent(placed.phone)}`;
  return (
    <>
      <DrawerHeader title={awaitingTransfer ? 'Thanh toán' : 'Đã đặt hàng'} onClose={onClose} />
      <div className={`flex-1 overflow-y-auto px-6 text-center ${awaitingTransfer ? 'py-6' : 'py-12'}`}>
        {!awaitingTransfer && (
          <>
            <div className="mx-auto h-16 w-16 rounded-full bg-[#1a0f07] text-white flex items-center justify-center">
              <SIcon name="check" size={28} />
            </div>
            <h3 className={`${SERIF} mt-6 text-3xl font-semibold`}>Cảm ơn bạn!</h3>
            <p className="mt-3 text-sm text-[#5c4a3a] leading-relaxed">
              Tiệm đã nhận đơn và sẽ liên hệ số {placed.phone} để xác nhận. Bánh đã được giữ riêng cho bạn.
            </p>
          </>
        )}
        {pay?.method === 'transfer' && (
          <div className={awaitingTransfer ? '' : 'mt-8'}>
            <TransferPanel code={placed.code} phone={placed.phone} initial={pay} onChange={setPay} />
          </div>
        )}
        <div className="mt-8 rounded-2xl bg-white border border-[#ece4d8] p-5">
          <p className="text-sm text-[#5c4a3a]">Mã đơn</p>
          <p className="mt-1 text-2xl font-semibold tracking-wide tabular-nums">{placed.code}</p>
          <p className="mt-2 text-sm text-[#5c4a3a]">Tổng cộng {vnd(placed.total)}</p>
        </div>
        <a href={link} className="mt-6 inline-flex h-12 px-6 items-center gap-2 rounded-full border border-[#1a0f07] text-sm font-medium hover:bg-white">
          Theo dõi đơn hàng <SIcon name="arrowRight" size={16} />
        </a>
        {shop.phone && (
          <p className="mt-6 text-xs text-[#8a7a6b]">
            Cần đổi đơn? Gọi{' '}
            <a className="underline" href={`tel:${shop.phone.replace(/\s/g, '')}`}>
              {shop.phone}
            </a>
          </p>
        )}
      </div>
    </>
  );
}
