'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Field,
  FieldError,
  ProductImage,
  SIcon,
  ShopInfo,
  ShopProduct,
  TITLE,
  TransferPanel,
  WebPayment,
  btnGo,
  btnIcon,
  btnLine,
  choiceCls,
  labelCls,
  shopInputCls,
  useDialog,
  useShopBase,
  vnd,
} from './shopCommon';
import ConsentBox from './ConsentBox';
import { ContactLink, ContactTopic } from './ContactPages';
import { Stepper } from './Shelf';
import { fmtHm, vnDayStart, vnMinuteOfDay } from '@/lib/shop/cakeTiming';
import { OrderPlan, planOrder, preorderEarliest, preorderSlots, stockSlots, vnDayDiff, vnDayMonth } from '@/lib/shop/preorder';

/** Giỏ hàng → thông tin nhận hàng → đặt xong. Máy chủ tính lại giá, tồn và loại đơn khi nhận (lib/shop/orders.ts). */

export interface Line {
  p: ShopProduct;
  qty: number;
  /** Có = 1 chiếc bánh cụ thể (chọn theo ảnh) */
  unit?: { id: number; photoUrl: string };
}

export interface Placed {
  code: string;
  total: number;
  phone: string;
  preorder: boolean;
  payment?: WebPayment | null;
}

/** Thông tin khách điền, giữ ở ShopApp để quay lại giỏ không mất */
export interface CheckoutForm {
  name: string;
  phone: string;
  method: 'pickup' | 'delivery';
  address: string;
  cakeMessage: string;
  note: string;
}
export const EMPTY_FORM: CheckoutForm = { name: '', phone: '', method: 'pickup', address: '', cakeMessage: '', note: '' };

/** Loại đơn của các dòng hàng; dayDiff = số ngày tới ngày nhận khách đang chọn */
export function planOf(lines: Line[], shop: ShopInfo, dayDiff: number | null): OrderPlan {
  return planOrder({
    lines: lines.filter((l) => !l.unit).map((l) => ({ id: l.p.id, qty: l.qty, available: l.p.available, preorder: !!l.p.preorder })),
    unitCount: lines.filter((l) => l.unit).length,
    dayDiff,
    stockMaxDays: shop.preorder.enabled ? shop.maxDays : Infinity,
  });
}

/** Dòng phải đặt trước vì vượt số còn trong tủ */
export const isPreorderLine = (l: Line) => !l.unit && l.qty > l.p.available;

const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
export function dayName(at: number, now: number): string {
  const diff = vnDayDiff(at, now);
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Ngày mai';
  return WEEKDAY[new Date(vnDayStart(at) + 7 * 3600_000).getUTCDay()];
}

const topicOf = (lines: Line[], shop: ShopInfo): ContactTopic => (lines.some((l) => shop.cakeCategory && l.p.category === shop.cakeCategory) ? 'cake' : 'snack');

export function Drawer({ label, children, onClose }: { label: string; children: React.ReactNode; onClose: () => void }) {
  const box = useDialog<HTMLElement>(onClose);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-shop-choc/60" onClick={onClose}>
      <aside
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col bg-white !outline-none md:max-w-[30rem]"
      >
        {children}
      </aside>
    </div>
  );
}

export function DrawerHeader({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose?: () => void }) {
  return (
    <div className="flex h-16 shrink-0 items-center gap-2 border-b-[6px] border-shop-choc px-5">
      {onBack && (
        <button type="button" onClick={onBack} className={`${btnIcon} -ml-3`} aria-label="Quay lại giỏ hàng">
          <SIcon name="arrowLeft" size={22} />
        </button>
      )}
      <h2 className={`${TITLE} flex-1 text-[28px]`}>{title}</h2>
      {onClose && (
        <button type="button" onClick={onClose} className={`${btnIcon} -mr-3`} aria-label="Đóng">
          <SIcon name="x" size={22} />
        </button>
      )}
    </div>
  );
}

const footCls = 'shrink-0 space-y-3 border-t-2 border-shop-choc p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]';

export function CartView({
  shop,
  lines,
  now,
  notice,
  preorderText,
  limitOf,
  onQty,
  onRemoveUnit,
  onClose,
  onNext,
}: {
  shop: ShopInfo;
  lines: Line[];
  now: number;
  notice: string;
  preorderText: string;
  limitOf: (p: ShopProduct) => number;
  onQty: (p: ShopProduct, q: number) => void;
  onRemoveUnit: (unitId: number) => void;
  onClose: () => void;
  /** Đặt cả giỏ hoặc chỉ 1 phần (phần kia ở lại giỏ cho đơn sau) */
  onNext: (part: 'all' | 'stock' | 'preorder') => void;
}) {
  const plan = planOf(lines, shop, null);
  const pre = lines.filter(isPreorderLine);
  const stock = lines.filter((l) => !isPreorderLine(l));
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price, 0);
  const canStockToday = stock.length > 0 && stockSlots(now, shop).length > 0;
  const from = preorderEarliest(now, shop.preorder);
  const fromText = `${shop.preorder.from} ${dayName(from, now).toLowerCase()}, ${vnDayMonth(from)}`;
  return (
    <>
      <DrawerHeader title="Giỏ hàng" onClose={onClose} />
      <div className="flex-1 overflow-y-auto px-5">
        {notice && (
          <p role="status" className="mt-4 border-l-[6px] border-shop-choc bg-shop-tag px-4 py-3">
            {notice}
          </p>
        )}
        {lines.length === 0 ? (
          <div className="py-16">
            <p className="text-lg">Giỏ chưa có món nào.</p>
            <button type="button" onClick={onClose} className={`${btnGo} mt-5`}>
              Chọn bánh
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-shop-line">
            {lines.map(({ p, qty, unit }) => (
              <li key={unit ? `u${unit.id}` : p.id} className="flex gap-3 py-4">
                <div className="h-20 w-20 shrink-0 overflow-hidden border-b-[6px] border-shop-choc">
                  <ProductImage p={unit ? { name: p.name, imageUrl: unit.photoUrl } : p} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-2">
                    <p className="font-semibold leading-snug">{p.name}</p>
                    <button type="button" onClick={() => (unit ? onRemoveUnit(unit.id) : onQty(p, 0))} className={`${btnIcon} -mr-3 -mt-2.5`} aria-label={`Bỏ ${p.name} khỏi giỏ`}>
                      <SIcon name="x" size={18} />
                    </button>
                  </div>
                  {unit ? <p className="text-sm text-shop-mut">1 chiếc đã chọn theo ảnh</p> : isPreorderLine({ p, qty }) && <p className="text-sm font-semibold text-shop-mut">{preorderText}</p>}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {unit ? <span /> : <Stepper name={p.name} qty={qty} limit={limitOf(p)} onQty={(q) => onQty(p, q)} />}
                    <b className="tabular-nums">{vnd(p.price * qty)}</b>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {lines.length > 0 && (
        <div className={footCls}>
          {plan.kind === 'preorder' && (
            <p className="bg-shop-tag px-4 py-3">
              Cả đơn nhận từ <b>{fromText}</b>.{canStockToday && ' Muốn lấy món có sẵn hôm nay, hãy đặt đơn riêng.'}
            </p>
          )}
          {plan.kind === 'split' && (
            <p className="bg-shop-tag px-4 py-3">
              {plan.reason === 'units'
                ? 'Chiếc gato chọn theo ảnh lấy ngay tại tủ, còn món đặt trước tiệm làm cho hôm sau.'
                : `${lines.filter((l) => plan.ids.includes(l.p.id)).map((l) => l.p.name).join(', ')} chỉ có sẵn tại tủ, không nhận đặt trước.`}{' '}
              Hãy đặt thành 2 đơn, món còn lại vẫn ở trong giỏ.
            </p>
          )}
          <div className="flex items-baseline justify-between">
            <span>Tạm tính</span>
            <span className={`${TITLE} text-3xl tabular-nums`}>{vnd(subtotal)}</span>
          </div>
          {plan.kind === 'split' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" disabled={!shop.enabled} onClick={() => onNext('stock')} className={btnGo}>
                Đặt món có sẵn
              </button>
              <button type="button" disabled={!shop.enabled} onClick={() => onNext('preorder')} className={btnGo}>
                Đặt món đặt trước
              </button>
            </div>
          ) : (
            <>
              <button type="button" disabled={!shop.enabled || plan.kind === 'short'} onClick={() => onNext('all')} className={`${btnGo} w-full`}>
                Tiếp tục đặt hàng
              </button>
              {plan.kind === 'preorder' && canStockToday && pre.length > 0 && (
                <button type="button" disabled={!shop.enabled} onClick={() => onNext('stock')} className={`${btnLine} w-full`}>
                  Đặt riêng món có sẵn, lấy hôm nay
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

type Errors = Partial<Record<'name' | 'phone' | 'address' | 'slot' | 'agree' | 'form', string>>;

export function CheckoutView({
  shop,
  lines,
  form,
  onForm,
  onBack,
  onRejected,
  onPlaced,
}: {
  shop: ShopInfo;
  lines: Line[];
  form: CheckoutForm;
  onForm: (f: CheckoutForm) => void;
  onBack: () => void;
  /** Máy chủ báo giỏ không còn đúng (hết hàng, phải tách đơn) → về giỏ kèm lời nhắn */
  onRejected: (msg: string) => void;
  onPlaced: (r: Placed) => void;
}) {
  const base = useShopBase();
  const payMode = shop.payMode || 'cod';
  const [payMethod, setPayMethod] = useState<'cod' | 'transfer'>(payMode === 'cod' ? 'cod' : 'transfer');
  const [agree, setAgree] = useState(false);
  const [hp, setHp] = useState(''); // ô ẩn chống bot
  const [dayPick, setDayPick] = useState<number | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const set = (patch: Partial<CheckoutForm>) => onForm({ ...form, ...patch });
  const delivery = form.method === 'delivery';
  const topic = topicOf(lines, shop);
  const hasCake = topic === 'cake';
  const over = lines.some(isPreorderLine);
  // Hàng có sẵn mà món nào cũng nhận đặt trước → chọn được cả ngày xa hơn, bếp làm mới cho ngày đó
  const days = useMemo(() => {
    const pre = () => preorderSlots(now, shop.preorder);
    if (over) return pre();
    const near = stockSlots(now, shop);
    const farOk = shop.preorder.enabled && lines.every((l) => !l.unit && l.p.preorder);
    return farOk ? [...near, ...pre().filter((d) => vnDayDiff(d.day, now) > shop.maxDays)] : near;
  }, [now, shop, over, lines]);
  const day = days.find((d) => d.day === dayPick) || days[0];
  const slotOk = slot != null && !!day?.slots.includes(slot);
  const fresh = !!day && planOf(lines, shop, vnDayDiff(day.day, now)).kind === 'preorder';

  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price, 0);
  const total = subtotal + (delivery ? shop.shippingFee : 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err: Errors = {};
    if (form.name.trim().length < 2) err.name = 'Nhập họ và tên người nhận';
    if (!/^(\+?84|0)\d{9}$/.test(form.phone.replace(/[\s.-]/g, ''))) err.phone = 'Số điện thoại cần đủ 10 số, bắt đầu bằng 0';
    if (delivery && form.address.trim().length < 6) err.address = 'Nhập địa chỉ giao hàng';
    if (!slotOk) err.slot = delivery ? 'Chọn giờ giao' : 'Chọn giờ đến lấy';
    if (!agree) err.agree = 'Tích ô đồng ý trước khi đặt hàng';
    setErrors(err);
    const first = (['name', 'phone', 'address', 'slot', 'agree'] as const).find((k) => err[k]);
    if (first) {
      const el = document.getElementById(`co-${first}`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/shop/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: form.name,
          phone: form.phone,
          deliveryMethod: form.method,
          address: form.address,
          deliveryAt: new Date(slot as number).toISOString(),
          note: form.note,
          cakeMessage: hasCake ? form.cakeMessage : '',
          payMethod,
          website: hp,
          agree,
          items: lines.map((l) => (l.unit ? { id: l.p.id, unitId: l.unit.id } : { id: l.p.id, qty: l.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) return onRejected(data.error || 'Một số món vừa hết, giỏ hàng đã được cập nhật.');
      if (!res.ok) throw new Error(data.error || 'Chưa đặt được đơn, vui lòng thử lại');
      try {
        localStorage.setItem('cc_shop_customer', JSON.stringify({ name: form.name.trim(), phone: data.phone || form.phone, address: form.address.trim() }));
      } catch {}
      onPlaced({ code: data.code, total: data.total, phone: data.phone || form.phone, preorder: !!data.preorder, payment: data.payment || null });
    } catch (e2) {
      const m = (e2 as Error).message;
      setErrors({ form: m === 'Failed to fetch' ? 'Mất kết nối mạng, đơn chưa được gửi. Kiểm tra mạng rồi bấm đặt lại.' : m });
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex h-full min-h-0 flex-col">
      <DrawerHeader title="Thông tin nhận hàng" onBack={onBack} />
      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
        <Field label="Họ và tên" htmlFor="co-name" error={errors.name}>
          <input id="co-name" className={shopInputCls} aria-invalid={!!errors.name} autoComplete="name" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} />
        </Field>
        <Field label="Số điện thoại" htmlFor="co-phone" error={errors.phone}>
          <input
            id="co-phone"
            className={shopInputCls}
            aria-invalid={!!errors.phone}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={(e) => set({ phone: e.target.value })}
            maxLength={15}
          />
        </Field>
        <input className="hidden" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} name="website" aria-hidden />

        <div role="group" aria-labelledby="co-method">
          <p id="co-method" className={labelCls}>
            Hình thức nhận
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['pickup', 'delivery'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={form.method === m}
                disabled={m === 'delivery' && !shop.allowDelivery}
                onClick={() => set({ method: m })}
                className={`${choiceCls(form.method === m)} min-h-[52px] px-3 font-semibold disabled:opacity-40`}
              >
                {m === 'pickup' ? 'Đến lấy tại tiệm' : 'Giao tận nơi'}
              </button>
            ))}
          </div>
          {!delivery && shop.address && <p className="mt-1.5 text-sm text-shop-mut">Nhận tại {shop.address}</p>}
        </div>
        {delivery && (
          <Field
            label="Địa chỉ giao hàng"
            htmlFor="co-address"
            error={errors.address}
            hint={shop.shippingFee ? `Phí giao hàng ${vnd(shop.shippingFee)}` : 'Phí giao hàng tiệm báo khi xác nhận đơn'}
          >
            <textarea
              id="co-address"
              className={`${shopInputCls} h-auto resize-none py-3`}
              aria-invalid={!!errors.address}
              rows={2}
              autoComplete="street-address"
              value={form.address}
              onChange={(e) => set({ address: e.target.value })}
              maxLength={300}
            />
          </Field>
        )}

        <div id="co-slot" tabIndex={-1} role="group" aria-labelledby="co-slot-label" className="!outline-none">
          <p id="co-slot-label" className={labelCls}>
            {delivery ? 'Giờ giao' : 'Giờ đến lấy'}
          </p>
          {!day ? (
            <p>
              Hôm nay đã hết giờ nhận bánh, tiệm nhận đơn lại từ sáng mai. Cần gấp, <ContactLink topic={topic} />.
            </p>
          ) : (
            <>
              <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {days.map((d) => (
                  <button
                    key={d.day}
                    type="button"
                    aria-pressed={day.day === d.day}
                    onClick={() => setDayPick(d.day)}
                    className={`${choiceCls(day.day === d.day)} min-h-[56px] shrink-0 px-3 text-center leading-tight`}
                  >
                    <span className="block text-sm">{dayName(d.day, now)}</span>
                    <span className="block font-bold tabular-nums">{vnDayMonth(d.day)}</span>
                  </button>
                ))}
              </div>
              {fresh && <p className="mt-2 text-sm text-shop-mut">Đơn đặt trước, tiệm làm bánh cho ngày này.</p>}
              <div className="mt-3 grid grid-cols-4 gap-2">
                {day.slots.map((s) => (
                  <button key={s} type="button" aria-pressed={slotOk && slot === s} onClick={() => setSlot(s)} className={`${choiceCls(slotOk && slot === s)} h-11 font-semibold tabular-nums`}>
                    {fmtHm(vnMinuteOfDay(s))}
                  </button>
                ))}
              </div>
            </>
          )}
          {errors.slot && !slotOk && <FieldError>{errors.slot}</FieldError>}
        </div>

        {hasCake && (
          <Field label="Chữ viết trên bánh" htmlFor="co-msg" hint="Để trống nếu không cần viết">
            <input id="co-msg" className={shopInputCls} placeholder="Vd: Chúc mừng sinh nhật Mẹ" value={form.cakeMessage} onChange={(e) => set({ cakeMessage: e.target.value })} maxLength={200} />
          </Field>
        )}
        <Field label="Ghi chú cho tiệm (không bắt buộc)" htmlFor="co-note">
          <textarea id="co-note" className={`${shopInputCls} h-auto resize-none py-3`} rows={2} value={form.note} onChange={(e) => set({ note: e.target.value })} maxLength={500} />
        </Field>

        {payMode !== 'cod' && (
          <div role="group" aria-labelledby="co-pay">
            <p id="co-pay" className={labelCls}>
              Thanh toán
            </p>
            <div className={`grid gap-2 ${payMode === 'both' ? 'grid-cols-2' : ''}`}>
              {(payMode === 'both' ? (['transfer', 'cod'] as const) : (['transfer'] as const)).map((m) => (
                <button key={m} type="button" aria-pressed={payMethod === m} onClick={() => setPayMethod(m)} className={`${choiceCls(payMethod === m)} min-h-[52px] px-3 font-semibold`}>
                  {m === 'transfer' ? 'Chuyển khoản QR' : 'Trả khi nhận hàng'}
                </button>
              ))}
            </div>
            {payMethod === 'transfer' && (
              <p className="mt-1.5 text-sm text-shop-mut">
                Đặt xong, quét mã QR bằng app ngân hàng. Đơn tự xác nhận khi tiệm nhận được tiền
                {shop.payTimeoutMinutes ? `, giữ đơn ${shop.payTimeoutMinutes} phút` : ''}.{delivery && !shop.shippingFee ? ' Phí giao hàng trả khi nhận.' : ''}
              </p>
            )}
          </div>
        )}

        <div className="space-y-2 bg-shop-tag p-4">
          {lines.map(({ p, qty, unit }) => (
            <div key={unit ? `u${unit.id}` : p.id} className="flex justify-between gap-3">
              <span>
                {qty} × {p.name}
              </span>
              <span className="tabular-nums">{vnd(qty * p.price)}</span>
            </div>
          ))}
          {delivery && (
            <div className="flex justify-between gap-3">
              <span>Phí giao hàng</span>
              <span className="tabular-nums">{shop.shippingFee ? vnd(shop.shippingFee) : 'Báo sau'}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3 border-t-2 border-shop-choc pt-2">
            <b>Tổng cộng</b>
            <span className={`${TITLE} text-[28px] tabular-nums`}>{vnd(total)}</span>
          </div>
          {payMode === 'cod' && <p className="text-sm">Thanh toán khi nhận hàng.</p>}
        </div>
      </div>

      <div className={footCls}>
        <div id="co-agree" tabIndex={-1} className="!outline-none">
          <ConsentBox kind="order" base={base} checked={agree} onChange={setAgree} />
          {errors.agree && !agree && <FieldError>{errors.agree}</FieldError>}
        </div>
        {errors.form && <FieldError>{errors.form}</FieldError>}
        <button type="submit" disabled={sending || !lines.length || !day} className={`${btnGo} w-full`}>
          {sending ? 'Đang gửi đơn...' : payMethod === 'transfer' ? `Đặt hàng và thanh toán ${vnd(total)}` : `Đặt hàng, ${vnd(total)}`}
        </button>
      </div>
    </form>
  );
}

export function DoneView({ placed, topic, left, onMore, onClose }: { placed: Placed; topic: ContactTopic; left: number; onMore: () => void; onClose: () => void }) {
  const base = useShopBase();
  const [pay, setPay] = useState<WebPayment | null>(placed.payment || null);
  const waiting = !!pay && pay.method === 'transfer' && !pay.paid;
  const link = `${base}/don-hang?code=${encodeURIComponent(placed.code)}&phone=${encodeURIComponent(placed.phone)}`;
  return (
    <>
      <DrawerHeader title={waiting ? 'Thanh toán' : 'Đã đặt hàng'} onClose={onClose} />
      <div className="flex-1 overflow-y-auto px-5 py-6">
        <div className="border-b-[12px] border-shop-choc bg-shop-tag px-5 py-5">
          <p>Mã đơn</p>
          <p className={`${TITLE} mt-1 text-4xl tabular-nums`}>{placed.code}</p>
          <p className="mt-2">Tổng cộng {vnd(placed.total)}</p>
        </div>
        {pay?.method === 'transfer' && (
          <div className="mt-5">
            <TransferPanel code={placed.code} phone={placed.phone} initial={pay} onChange={setPay} />
          </div>
        )}
        <p className="mt-5 text-lg leading-relaxed">
          Tiệm đã nhận đơn và sẽ liên hệ số {placed.phone} để xác nhận. {placed.preorder ? 'Tiệm sẽ làm bánh cho ngày bạn chọn.' : 'Bánh đã được giữ riêng cho bạn.'}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {left > 0 && (
            <button type="button" onClick={onMore} className={btnGo}>
              Đặt tiếp {left} món còn trong giỏ
            </button>
          )}
          <a href={link} className={btnLine}>
            Theo dõi đơn hàng
          </a>
        </div>
        <p className="mt-6 text-shop-mut">
          Cần đổi đơn? <ContactLink topic={topic} />
        </p>
      </div>
    </>
  );
}
