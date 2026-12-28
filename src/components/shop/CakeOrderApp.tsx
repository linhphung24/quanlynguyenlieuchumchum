'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SERIF, SIcon, pushRecentOrder, useShopBase, vnd } from './shopCommon';
import { AuthPanel, ShopAccountInfo, ShopTopBar, VerifyPhonePanel, shopInputCls, useShopAccount } from './shopAccount';
import LegalFooter from './LegalFooter';
import ConsentBox from './ConsentBox';
import { CONSENT_REQUIRED } from '@/lib/site/consent';
import DateInput from '@/components/shared/DateInput';
import { CakeTimingRules, cakePickupSlots, earliestCakePickup, fmtHm, vnDayStart, vnMinuteOfDay } from '@/lib/shop/cakeTiming';

/**
 * Đặt bánh theo mẫu (/dat-banh): danh mục → mẫu → size (giá) → vị → ngày giờ nhận → đặt.
 * Bắt buộc đăng nhập tài khoản khách (SĐT + mật khẩu). Giá lấy theo size phía server.
 */

interface CakeShop {
  enabled: boolean;
  name: string;
  notice: string;
  phone: string;
  address: string;
  openTime: string;
  closeTime: string;
  allowDelivery: boolean;
  shippingFee: number;
  leadDays: number;
  maxDays: number;
  timing: CakeTimingRules;
  contactUrl: string;
}
interface Size {
  id: string;
  label: string;
  note: string;
  price: number;
}
interface Design {
  id: number;
  categoryId: number | null;
  code: string;
  name: string;
  description: string;
  images: string[];
  sizes: Size[];
  flavors: string[];
  leadDays: number;
  allowMessage: boolean;
  featured: boolean;
  fromPrice: number;
}
interface Category {
  id: number;
  name: string;
  description: string;
}
interface Placed {
  code: string;
  total: number;
  phone: string;
}

const VN_OFFSET = 7 * 3600_000;
const vnDateStr = (t: number) => new Date(t + VN_OFFSET).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fmtDay = (ymd: string) => {
  const d = new Date(ymd + 'T00:00:00Z');
  return `${['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][d.getUTCDay()]}, ${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
const kPrice = (n: number) => (n % 1000 === 0 ? `${(n / 1000).toLocaleString('vi-VN')}k` : vnd(n));

function useEscape(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [fn]);
}

export default function CakeOrderApp() {
  const { account, ready, setAccount } = useShopAccount();
  const [shop, setShop] = useState<CakeShop | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [designs, setDesigns] = useState<Design[]>([]);
  const [hasUncat, setHasUncat] = useState(false);
  const [error, setError] = useState('');
  const [cat, setCat] = useState<number | 'all' | 'other'>('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Design | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await fetch('/api/shop/cakes', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không tải được mẫu bánh');
      setShop(d.shop);
      setCats(d.categories || []);
      setDesigns(d.designs || []);
      setHasUncat(!!d.hasUncategorized);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // Mở sẵn mẫu theo ?mau=ID (link chia sẻ) / danh mục theo ?dm=ID
  useEffect(() => {
    if (!designs.length) return;
    const q = new URLSearchParams(window.location.search);
    const m = Number(q.get('mau'));
    const dm = Number(q.get('dm'));
    if (m) setOpen(designs.find((d) => d.id === m) || null);
    if (dm && cats.some((c) => c.id === dm)) setCat(dm);
  }, [designs, cats]);

  const visible = useMemo(() => {
    const plain = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
    const q = plain(search.trim());
    return designs.filter((d) => {
      if (cat === 'other' && d.categoryId != null) return false;
      if (typeof cat === 'number' && d.categoryId !== cat) return false;
      return !q || plain(`${d.code} ${d.name} ${d.description}`).includes(q);
    });
  }, [designs, cat, search]);

  const catInfo = typeof cat === 'number' ? cats.find((c) => c.id === cat) : null;

  if (!shop) {
    return (
      <>
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 px-6 text-center">
        {error ? (
          <>
            <p className="text-sm text-[#8a7a6b]">{error}</p>
            <button onClick={load} className="h-10 px-5 rounded-full border border-[#1a0f07] text-sm font-medium">
              Thử lại
            </button>
          </>
        ) : (
          <p className="text-sm text-[#8a7a6b]">Đang tải mẫu bánh...</p>
        )}
      </div>
      <LegalFooter />
      </>
    );
  }

  return (
    <div className="pb-16">
      <ShopTopBar shopName={shop.name} account={account} active="cakes" />

      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-6">
        <h1 className={`${SERIF} text-3xl sm:text-5xl font-semibold leading-[1.08] tracking-tight max-w-3xl`}>Chọn mẫu bạn thích, tiệm làm riêng cho bạn</h1>
        <p className="mt-4 text-sm text-[#5c4a3a] max-w-2xl leading-relaxed">
          Bánh làm mới theo đơn. Cần chuẩn bị ít nhất {shop.timing.leadHoursSmall} tiếng với bánh từ {kPrice(shop.timing.priceThreshold)} trở xuống,{' '}
          {shop.timing.leadHoursLarge} tiếng với bánh trên {kPrice(shop.timing.priceThreshold)}; nhận bánh {shop.timing.from} – {shop.timing.to}
          {shop.allowDelivery ? ', đến lấy tại tiệm hoặc giao tận nơi' : ' tại tiệm'}. Cần đăng nhập bằng số điện thoại để đặt và xem lại lịch sử đơn.
        </p>
        {shop.notice && <div className="mt-6 max-w-3xl rounded-2xl bg-[#f3ebdf] px-5 py-3 text-sm text-[#5c4a3a]">{shop.notice}</div>}
        {!shop.enabled && (
          <div className="mt-6 max-w-3xl rounded-2xl border border-[#ece4d8] bg-white px-5 py-4 text-sm">
            Tiệm đang tạm ngừng nhận đặt bánh online.{shop.phone ? ` Vui lòng gọi ${shop.phone} để đặt bánh.` : ''}
          </div>
        )}
      </section>

      {shop.enabled && (
        <>
          <div className="sticky top-16 z-20 bg-[#fbf8f3]/90 backdrop-blur border-b border-[#ece4d8]/60">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row gap-3 sm:items-center">
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4 sm:mx-0 sm:px-0 flex-1">
                {[{ k: 'all' as const, label: 'Tất cả' }, ...cats.map((c) => ({ k: c.id, label: c.name })), ...(hasUncat ? [{ k: 'other' as const, label: 'Khác' }] : [])].map((c) => (
                  <button
                    key={String(c.k)}
                    onClick={() => setCat(c.k)}
                    className={`shrink-0 h-9 px-4 rounded-full text-sm border transition-colors ${
                      cat === c.k ? 'bg-[#1a0f07] border-[#1a0f07] text-white' : 'bg-white border-[#ece4d8] text-[#5c4a3a] hover:border-[#c8a27c]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <div className="relative sm:w-64">
                <SIcon name="search" size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7a6a5b]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm mẫu bánh"
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-white border border-[#ece4d8] text-[16px] sm:text-sm focus:outline-none focus:border-[#c8773a]"
                />
              </div>
            </div>
          </div>

          <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
            {catInfo?.description && <p className="mb-5 text-sm text-[#5c4a3a]">{catInfo.description}</p>}
            {visible.length === 0 ? (
              <p className="py-20 text-center text-sm text-[#8a7a6b]">{designs.length ? 'Không có mẫu phù hợp.' : 'Tiệm đang cập nhật mẫu bánh, bạn quay lại sau nhé.'}</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-8 sm:gap-x-6">
                {visible.map((d) => (
                  <button key={d.id} onClick={() => setOpen(d)} className="text-left group">
                    <div className="aspect-[4/5] rounded-2xl overflow-hidden bg-[#f3ebdf] relative">
                      {d.images[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.images[0]} alt={d.name} loading="lazy" className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-500" />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-[#c8a27c]">
                          <SIcon name="cake" size={48} />
                        </span>
                      )}
                      {d.featured && <span className="absolute left-3 top-3 text-xs px-2.5 py-1 rounded-full bg-white/90 text-[#9a5a2a] font-medium">Nổi bật</span>}
                    </div>
                    <p className="mt-3 text-sm font-medium leading-snug">{d.name}</p>
                    <p className="mt-0.5 text-sm text-[#5c4a3a] tabular-nums">
                      {d.sizes.length > 1 ? 'Từ ' : ''}
                      {vnd(d.fromPrice)}
                      {d.code && <span className="text-xs text-[#7a6a5b]"> · {d.code}</span>}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </main>
        </>
      )}

      <LegalFooter />

      {open && ready && (
        <DesignDrawer
          shop={shop}
          design={open}
          account={account}
          onAccount={setAccount}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function DesignDrawer({
  shop,
  design,
  account,
  onAccount,
  onClose,
}: {
  shop: CakeShop;
  design: Design;
  account: ShopAccountInfo | null;
  onAccount: (a: ShopAccountInfo) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'detail' | 'auth' | 'form' | 'done'>('detail');
  const [img, setImg] = useState(0);
  const [sizeId, setSizeId] = useState(design.sizes.length === 1 ? design.sizes[0].id : '');
  const [flavor, setFlavor] = useState(design.flavors.length === 1 ? design.flavors[0] : '');
  const [qty, setQty] = useState(1);
  const [detailErr, setDetailErr] = useState('');
  const [placed, setPlaced] = useState<Placed | null>(null);
  const size = design.sizes.find((s) => s.id === sizeId) || null;
  useEscape(onClose);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const next = () => {
    setDetailErr('');
    if (!size) return setDetailErr('Chọn size bánh');
    if (design.flavors.length && !flavor) return setDetailErr('Chọn vị bánh');
    setStep(account?.verified ? 'form' : 'auth');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal>
      <button className="absolute inset-0 bg-[#1a0f07]/40" aria-label="Đóng" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg h-full bg-[#fbf8f3] flex flex-col shadow-2xl">
        <div className="h-14 px-3 flex items-center justify-between border-b border-[#ece4d8] shrink-0">
          {step === 'form' || step === 'auth' ? (
            <button onClick={() => setStep('detail')} className="h-10 w-10 flex items-center justify-center rounded-full hover:bg-[#f3ebdf]" aria-label="Quay lại">
              <SIcon name="arrowLeft" size={18} />
            </button>
          ) : (
            <span className="w-10" />
          )}
          <span className="text-sm font-semibold">{step === 'auth' ? (account && !account.verified ? 'Xác minh số điện thoại' : 'Đăng nhập để đặt bánh') : step === 'form' ? 'Thông tin nhận bánh' : step === 'done' ? 'Đã đặt bánh' : design.code || 'Mẫu bánh'}</span>
          <button onClick={onClose} className="h-10 w-10 flex items-center justify-center rounded-full hover:bg-[#f3ebdf]" aria-label="Đóng">
            <SIcon name="x" size={18} />
          </button>
        </div>

        {step === 'detail' && (
          <>
            <div className="flex-1 overflow-y-auto">
              <div className="aspect-square bg-[#f3ebdf] relative">
                {design.images[img] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={design.images[img]} alt={design.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center text-[#c8a27c]">
                    <SIcon name="cake" size={64} />
                  </span>
                )}
              </div>
              {design.images.length > 1 && (
                <div className="flex gap-2 px-5 pt-3 overflow-x-auto [scrollbar-width:none]">
                  {design.images.map((u, i) => (
                    <button key={u} onClick={() => setImg(i)} className={`h-14 w-14 shrink-0 rounded-lg overflow-hidden border-2 ${i === img ? 'border-[#c8773a]' : 'border-transparent'}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={u} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              <div className="px-5 py-5 space-y-6">
                <div>
                  <h2 className={`${SERIF} text-2xl font-semibold leading-tight`}>{design.name}</h2>
                  {design.description && <p className="mt-2 text-sm text-[#5c4a3a] leading-relaxed whitespace-pre-line">{design.description}</p>}
                  <p className="mt-2 text-xs text-[#8a7a6b]">
                    {design.leadDays > 0
                      ? `Đặt trước ít nhất ${design.leadDays} ngày`
                      : `Chuẩn bị ít nhất ${shop.timing.leadHoursSmall} tiếng với bánh tới ${kPrice(shop.timing.priceThreshold)}, ${shop.timing.leadHoursLarge} tiếng với bánh đắt hơn. Nhận từ ${shop.timing.from} đến ${shop.timing.to}`}
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#1a0f07] mb-3">Size</p>
                  <div className="grid grid-cols-2 gap-2">
                    {design.sizes.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => setSizeId(s.id)}
                        className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${sizeId === s.id ? 'border-[#1a0f07] bg-white' : 'border-[#ece4d8] bg-white/60 hover:border-[#c8a27c]'}`}
                      >
                        <span className="flex justify-between gap-2 text-sm">
                          <span className="font-medium">{s.label}</span>
                          <span className="tabular-nums">{kPrice(s.price)}</span>
                        </span>
                        {s.note && <span className="block text-xs text-[#8a7a6b] mt-0.5">{s.note}</span>}
                      </button>
                    ))}
                  </div>
                </div>
                {design.flavors.length > 0 && (
                  <div>
                    <p className="text-sm font-semibold text-[#1a0f07] mb-3">Vị bánh</p>
                    <div className="flex flex-wrap gap-2">
                      {design.flavors.map((f) => (
                        <button
                          key={f}
                          onClick={() => setFlavor(f)}
                          className={`h-10 px-4 rounded-full border text-sm transition-colors ${flavor === f ? 'border-[#1a0f07] bg-[#1a0f07] text-white' : 'border-[#ece4d8] bg-white hover:border-[#c8a27c]'}`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-[#1a0f07]">Số lượng</p>
                  <div className="flex items-center rounded-full border border-[#ece4d8] bg-white">
                    <button onClick={() => setQty(Math.max(1, qty - 1))} className="h-10 w-10 flex items-center justify-center disabled:opacity-30" disabled={qty <= 1} aria-label="Bớt">
                      <SIcon name="minus" size={16} />
                    </button>
                    <span className="w-8 text-center text-sm font-semibold tabular-nums">{qty}</span>
                    <button onClick={() => setQty(Math.min(10, qty + 1))} className="h-10 w-10 flex items-center justify-center disabled:opacity-30" disabled={qty >= 10} aria-label="Thêm">
                      <SIcon name="plus" size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div className="border-t border-[#ece4d8] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-2 shrink-0">
              {detailErr && <p className="text-sm text-[#b4483a]">{detailErr}</p>}
              <button onClick={next} className="w-full h-12 rounded-full bg-[#1a0f07] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#3d2a1c]">
                {size ? `Đặt bánh · ${vnd(size.price * qty)}` : 'Chọn size để đặt'} <SIcon name="arrowRight" size={16} />
              </button>
            </div>
          </>
        )}

        {step === 'auth' && (
          <div className="flex-1 overflow-y-auto px-5 py-6">
            {account && !account.verified ? (
              <VerifyPhonePanel
                account={account}
                intro="Xác minh số điện thoại để tiệm liên hệ đúng người khi xác nhận đơn."
                onDone={(a) => {
                  onAccount(a);
                  setStep('form');
                }}
              />
            ) : (
            <AuthPanel
              intro="Đặt bánh theo mẫu cần tài khoản để tiệm liên hệ xác nhận và lưu lịch sử đơn của bạn. Chưa có tài khoản? Tạo nhanh bằng số điện thoại."
              initialMode="register"
              onDone={(a) => {
                onAccount(a);
                setStep('form');
              }}
            />
            )}
          </div>
        )}

        {step === 'form' && account && size && (
          <OrderForm
            shop={shop}
            design={design}
            size={size}
            flavor={flavor}
            qty={qty}
            account={account}
            onLoginRequired={() => setStep('auth')}
            onPlaced={(p) => {
              setPlaced(p);
              setStep('done');
            }}
          />
        )}

        {step === 'done' && placed && <Done placed={placed} shop={shop} onClose={onClose} />}
      </div>
    </div>
  );
}

function OrderForm({
  shop,
  design,
  size,
  flavor,
  qty,
  account,
  onLoginRequired,
  onPlaced,
}: {
  shop: CakeShop;
  design: Design;
  size: Size;
  flavor: string;
  qty: number;
  account: ShopAccountInfo;
  onLoginRequired: () => void;
  onPlaced: (p: Placed) => void;
}) {
  const [name, setName] = useState(account.fullName);
  const [phone, setPhone] = useState(account.phone);
  const base = useShopBase();
  const [agree, setAgree] = useState(false);
  const [method, setMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [address, setAddress] = useState(account.address);
  // Giờ sớm nhất tính lại mỗi phút (khách để trang mở lâu)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const earliest = useMemo(() => earliestCakePickup(now, size.price, shop.timing, design.leadDays), [now, size.price, shop.timing, design.leadDays]);
  const today = vnDateStr(now);
  const minDate = vnDateStr(earliest.at);
  const maxDate = addDays(today, Math.max(shop.maxDays, design.leadDays));
  const [date, setDate] = useState(minDate);
  const [slot, setSlot] = useState('');
  useEffect(() => {
    if (date < minDate) setDate(minDate);
  }, [date, minDate]);
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const slots = useMemo(() => {
    if (!date) return [];
    const day = vnDayStart(Date.parse(date + 'T12:00:00Z'));
    return cakePickupSlots(day, earliest.at, shop.timing).map((x) => ({ iso: new Date(x.at).toISOString(), label: x.label }));
  }, [date, earliest.at, shop.timing]);
  useEffect(() => {
    if (!slots.some((s) => s.iso === slot)) setSlot('');
  }, [slots, slot]);

  const ship = method === 'delivery' ? shop.shippingFee : 0;
  const total = size.price * qty + ship;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) return setError('Vui lòng nhập tên người nhận');
    if (!/^(\+?84|0)\d{9}$/.test(phone.replace(/[\s.-]/g, ''))) return setError('Số điện thoại người nhận chưa đúng');
    if (method === 'delivery' && address.trim().length < 6) return setError('Vui lòng nhập địa chỉ giao hàng');
    if (!date || date < minDate || date > maxDate) return setError(`Chọn ngày nhận từ ${fmtDay(minDate)} đến ${fmtDay(maxDate)}`);
    if (!slot) return setError('Vui lòng chọn giờ nhận bánh');
    if (!agree) return setError(CONSENT_REQUIRED);
    setSending(true);
    try {
      const fd = new FormData();
      fd.append(
        'data',
        JSON.stringify({
          designId: design.id,
          sizeId: size.id,
          flavor,
          qty,
          receiverName: name,
          receiverPhone: phone,
          deliveryMethod: method,
          address,
          deliveryAt: slot,
          cakeMessage: message,
          note,
          agree,
        })
      );
      photos.forEach((f) => fd.append('photos', f));
      const r = await fetch('/api/shop/cakes/order', { method: 'POST', body: fd });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || d?.code === 'verify_required') return onLoginRequired();
      if (!r.ok) throw new Error(d.error || 'Chưa đặt được bánh, vui lòng thử lại');
      pushRecentOrder({ code: d.code, phone: d.phone, total: d.total, at: new Date().toISOString() });
      onPlaced({ code: d.code, total: d.total, phone: d.phone });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const label = 'text-sm font-semibold text-[#1a0f07] mb-3';
  return (
    <form onSubmit={submit} className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        <div className="flex gap-3 rounded-2xl bg-white border border-[#ece4d8] p-3">
          <div className="h-16 w-16 rounded-xl overflow-hidden bg-[#f3ebdf] shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {design.images[0] && <img src={design.images[0]} alt="" className="h-full w-full object-cover" />}
          </div>
          <div className="text-sm min-w-0">
            <p className="font-medium leading-snug">{design.name}</p>
            <p className="text-[#5c4a3a]">
              {qty} × {size.label}
              {flavor ? ` · ${flavor}` : ''}
            </p>
            <p className="tabular-nums">{vnd(size.price * qty)}</p>
          </div>
        </div>

        <div>
          <p className={label}>Người nhận</p>
          <div className="space-y-3">
            <input className={shopInputCls} placeholder="Họ và tên" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            <input className={shopInputCls} placeholder="Số điện thoại" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={15} />
          </div>
        </div>

        <div>
          <p className={label}>Hình thức nhận</p>
          <div className="grid grid-cols-2 gap-2">
            {(['pickup', 'delivery'] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={m === 'delivery' && !shop.allowDelivery}
                onClick={() => setMethod(m)}
                className={`h-14 rounded-xl border px-3 flex items-center gap-2 text-sm transition-colors disabled:opacity-40 ${
                  method === m ? 'border-[#1a0f07] bg-white font-medium' : 'border-[#ece4d8] bg-white/60 text-[#5c4a3a]'
                }`}
              >
                <SIcon name={m === 'pickup' ? 'store' : 'truck'} size={18} className={method === m ? 'text-[#c8773a]' : ''} />
                {m === 'pickup' ? 'Đến lấy tại tiệm' : 'Giao tận nơi'}
              </button>
            ))}
          </div>
          {method === 'pickup' && shop.address && <p className="mt-2 text-xs text-[#8a7a6b]">Nhận tại: {shop.address}</p>}
          {method === 'delivery' && (
            <>
              <textarea
                className={shopInputCls + ' h-auto py-3 mt-3 resize-none'}
                rows={2}
                placeholder="Địa chỉ giao hàng"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={300}
              />
              <p className="mt-2 text-xs text-[#8a7a6b]">{shop.shippingFee ? `Phí giao hàng ${vnd(shop.shippingFee)}` : 'Phí giao hàng tiệm sẽ báo khi xác nhận đơn'}</p>
            </>
          )}
        </div>

        <div>
          <p className={label}>{method === 'delivery' ? 'Ngày giờ giao' : 'Ngày giờ đến lấy'}</p>
          <DateInput className={shopInputCls} value={date} min={minDate} max={maxDate} onChange={(e) => setDate(e.target.value)} />
          {date && (
            <p className="mt-2 text-xs text-[#8a7a6b]">
              {fmtDay(date)} · sớm nhất {fmtHm(vnMinuteOfDay(earliest.at))} {fmtDay(minDate)} · bánh này cần chuẩn bị {earliest.leadHours} tiếng
            </p>
          )}
          {earliest.afterHours && (
            <div className="mt-3 rounded-xl border border-[#e8c9a5] bg-[#fdf3e6] px-4 py-3 text-sm text-[#5c4a3a] leading-relaxed">
              Đặt lúc này không kịp nhận bánh trong hôm nay (tiệm nhận bánh {shop.timing.from} – {shop.timing.to}, bánh này cần chuẩn bị {earliest.leadHours}{' '}
              tiếng).{' '}
              {shop.contactUrl ? (
                <a href={shop.contactUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#c8773a] underline">
                  Cần gấp, vui lòng nhắn tin qua Fanpage
                </a>
              ) : (
                <b>Cần gấp, vui lòng nhắn tin qua Fanpage của tiệm{shop.phone ? ` hoặc gọi ${shop.phone}` : ''}</b>
              )}
              , hoặc nhận bánh sớm nhất lúc <b>{fmtHm(vnMinuteOfDay(earliest.at))}</b> {fmtDay(minDate)}.
            </div>
          )}
          <div className="mt-3 grid grid-cols-4 gap-2">
            {slots.map((s) => (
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
        </div>

        {design.allowMessage && (
          <div>
            <p className={label}>Chữ viết trên bánh</p>
            <input className={shopInputCls} placeholder="Vd: Happy Birthday Mẹ (để trống nếu không viết)" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} />
          </div>
        )}

        <div>
          <p className={label}>Yêu cầu thêm & ảnh tham khảo</p>
          <textarea
            className={shopInputCls + ' h-auto py-3 resize-none'}
            rows={3}
            placeholder="Màu sắc, trang trí, đổi chi tiết so với mẫu... (không bắt buộc)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {previews.map((u, i) => (
              <div key={u} className="relative h-20 w-20 rounded-xl overflow-hidden bg-[#f3ebdf]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                  className="absolute right-1 top-1 h-6 w-6 rounded-full bg-black/55 text-white flex items-center justify-center"
                  aria-label="Bỏ ảnh"
                >
                  <SIcon name="x" size={13} />
                </button>
              </div>
            ))}
            {photos.length < 3 && (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="h-20 w-20 rounded-xl border border-dashed border-[#c8a27c] text-[#8a7a6b] flex flex-col items-center justify-center gap-1 text-xs hover:bg-white"
              >
                <SIcon name="image" size={20} /> Thêm ảnh
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files || []).filter((f) => f.size <= 8 * 1024 * 1024);
                if (list.length < (e.target.files?.length || 0)) setError('Mỗi ảnh tối đa 8 MB');
                setPhotos((p) => [...p, ...list].slice(0, 3));
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#ece4d8] p-4 space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-[#5c4a3a]">
              {qty} × {size.label}
            </span>
            <span className="tabular-nums">{vnd(size.price * qty)}</span>
          </div>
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
          <p className="text-xs text-[#8a7a6b]">Tiệm sẽ gọi xác nhận đơn và hướng dẫn đặt cọc (nếu có). Thanh toán khi nhận bánh.</p>
        </div>
      </div>
      <div className="border-t border-[#ece4d8] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 shrink-0">
        <ConsentBox kind="order" base={base} checked={agree} onChange={setAgree} />
        {error && <p className="text-sm text-[#b4483a]">{error}</p>}
        <button type="submit" disabled={sending} className="w-full h-12 rounded-full bg-[#1a0f07] text-white text-sm font-semibold hover:bg-[#3a2616] disabled:opacity-50">
          {sending ? 'Đang gửi đơn...' : `Đặt bánh · ${vnd(total)}`}
        </button>
      </div>
    </form>
  );
}

function Done({ placed, shop, onClose }: { placed: Placed; shop: CakeShop; onClose: () => void }) {
  const base = useShopBase();
  return (
    <div className="flex-1 overflow-y-auto px-6 py-12 text-center">
      <div className="mx-auto h-16 w-16 rounded-full bg-[#1a0f07] text-white flex items-center justify-center">
        <SIcon name="check" size={28} />
      </div>
      <h3 className={`${SERIF} mt-6 text-3xl font-semibold`}>Cảm ơn bạn!</h3>
      <p className="mt-3 text-sm text-[#5c4a3a] leading-relaxed">Tiệm đã nhận đơn và sẽ liên hệ số {placed.phone} để xác nhận mẫu, ngày nhận và đặt cọc.</p>
      <div className="mt-8 rounded-2xl bg-white border border-[#ece4d8] p-5">
        <p className="text-sm text-[#5c4a3a]">Mã đơn</p>
        <p className="mt-1 text-2xl font-semibold tracking-wide tabular-nums">{placed.code}</p>
        <p className="mt-2 text-sm text-[#5c4a3a]">Tổng cộng {vnd(placed.total)}</p>
      </div>
      <a href={`${base}/tai-khoan`} className="mt-6 inline-flex h-12 px-6 items-center gap-2 rounded-full border border-[#1a0f07] text-sm font-medium hover:bg-white">
        Xem đơn của tôi <SIcon name="arrowRight" size={16} />
      </a>
      <button onClick={onClose} className="mt-3 block mx-auto text-sm text-[#8a7a6b] underline underline-offset-4">
        Xem thêm mẫu bánh
      </button>
      {shop.phone && (
        <p className="mt-6 text-xs text-[#8a7a6b]">
          Cần đổi đơn? Gọi{' '}
          <a className="underline" href={`tel:${shop.phone.replace(/\s/g, '')}`}>
            {shop.phone}
          </a>
        </p>
      )}
    </div>
  );
}
