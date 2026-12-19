'use client';

import React, { useEffect, useState } from 'react';
import { ceilMoney } from '@/lib/utils';

/** Dùng chung cho trang khách (/shop): kiểu dữ liệu, định dạng, icon SVG đơn sắc. */

export interface ShopInfo {
  enabled: boolean;
  name: string;
  tagline: string;
  notice: string;
  phone: string;
  address: string;
  openTime: string;
  closeTime: string;
  leadMinutes: number;
  maxDays: number;
  allowDelivery: boolean;
  shippingFee: number;
  maxQtyPerItem: number;
  /** Danh mục hiện ở khu Bánh gato (chia tab theo giá) */
  cakeCategory?: string;
  /** cod = thanh toán khi nhận · both = khách chọn · transfer = bắt buộc chuyển khoản QR */
  payMode?: 'cod' | 'both' | 'transfer';
  /** Phút giữ đơn chờ chuyển khoản (0 = không tự huỷ) */
  payTimeoutMinutes?: number;
}

/** Trạng thái thanh toán đơn web (server: lib/shop/payment.ts → buildWebPayment) */
export interface WebPayment {
  method: 'cod' | 'transfer';
  paid: boolean;
  paidAt: string | null;
  paidAmount: number;
  due: number;
  deadline: string | null;
  cancelled: boolean;
  transfer?: { content: string; qrUrl: string; bankName: string; accountNumber: string; accountHolder: string };
}

export interface ShopProduct {
  id: number;
  name: string;
  category: string;
  unit: string;
  price: number;
  imageUrl: string | null;
  description: string;
  available: number;
  /** Bánh bán sẵn chụp từng chiếc: khách chọn đúng chiếc theo ảnh (không đặt theo số lượng) */
  units?: { id: number; photoUrl: string }[];
}

/**
 * Tiền tố đường dẫn của shop: '/shop' trên tên miền chính, '' trên tên miền riêng (shop.chumchumbakery.com,
 * middleware viết lại / → /shop). Render tĩnh dùng '/shop', sau khi tải trang đổi theo URL thật
 * (link '/shop/...' trên tên miền shop vẫn được middleware chuyển hướng nên không gãy).
 */
export function useShopBase() {
  const [base, setBase] = useState('/shop');
  useEffect(() => {
    const p = window.location.pathname;
    if (p !== '/shop' && !p.startsWith('/shop/')) setBase('');
  }, []);
  return base;
}

/** Font tiêu đề (Playfair Display, nạp ở app/shop/layout.tsx) */
export const SERIF = 'font-[family-name:var(--font-shop-serif)]';

export const vnd = (n: number) => ceilMoney(Number(n) || 0).toLocaleString('vi-VN') + 'đ';

export const fmtVnDateTime = (iso: string | Date | null) => {
  if (!iso) return '';
  return new Date(iso).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const PATHS: Record<string, string[]> = {
  bag: ['M6 7h12l-1 13H7L6 7z', 'M9 7a3 3 0 0 1 6 0'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
  check: ['M5 12l5 5L20 7'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  pin: ['M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'],
  phone: ['M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z'],
  arrowLeft: ['M19 12H5', 'M11 18l-6-6 6-6'],
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  receipt: ['M6 3h12v18l-3-2-3 2-3-2-3 2V3z', 'M9 8h6', 'M9 12h6'],
  store: ['M4 10l1.5-6h13L20 10', 'M4 10h16v10H4z', 'M9 20v-5h6v5'],
  truck: ['M3 6h11v10H3z', 'M14 10h4l3 3v3h-7', 'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  refresh: ['M20 11a8 8 0 0 0-14.9-3', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.9 3', 'M20 20v-4h-4'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
  cake: ['M4 21h16', 'M5 21v-7h14v7', 'M5 16c2 1.5 4 1.5 7 0s5-1.5 7 0', 'M7 14v-3h10v3', 'M12 11V8', 'M12 6.5c-.8-.8-.8-1.7 0-2.5.8.8.8 1.7 0 2.5z'],
  image: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 2-2 5 5', 'M15.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z'],
  logout: ['M15 4h4v16h-4', 'M10 8l-4 4 4 4', 'M6 12h11'],
  chevronRight: ['M9 6l6 6-6 6'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  qr: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2v2h-2z', 'M18 14h2', 'M14 18h2v2', 'M18 18h2v2h-2'],
  cash: ['M3 7h18v10H3z', 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M6 10v4', 'M18 10v4'],
};

export function SIcon({ name, size = 18, className = '' }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {(PATHS[name] || []).map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/** Ảnh sản phẩm; chưa có ảnh → ô màu kem với chữ cái đầu */
export function ProductImage({ p, className = '' }: { p: Pick<ShopProduct, 'name' | 'imageUrl'>; className?: string }) {
  if (p.imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.imageUrl} alt={p.name} loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  }
  return (
    <div className={`h-full w-full flex items-center justify-center bg-[#f3ebdf] ${className}`}>
      <span className={`${SERIF} text-5xl text-[#c8a27c] select-none`}>{p.name.trim().charAt(0).toUpperCase()}</span>
    </div>
  );
}

/** Lưu đơn đã đặt trên máy để khách mở lại nhanh */
export const RECENT_ORDERS_KEY = 'cc_shop_orders';
export interface RecentOrder {
  code: string;
  phone: string;
  total: number;
  at: string;
}
export function readRecentOrders(): RecentOrder[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_ORDERS_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function pushRecentOrder(o: RecentOrder) {
  try {
    const list = [o, ...readRecentOrders().filter((x) => x.code !== o.code)].slice(0, 10);
    localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(list));
  } catch {}
}

// ───────────── Thanh toán chuyển khoản (VietQR) — dùng ở màn đặt xong + trang tra cứu đơn ─────────────

const POLL_MS = 4000;

/**
 * Hiện mã QR + thông tin chuyển khoản, hỏi server mỗi 4 giây; tiền về (SMS ngân hàng → server) thì tự đổi sang "Đã thanh toán".
 * Trả về null nếu đơn không chọn chuyển khoản.
 */
export function TransferPanel({
  code,
  phone,
  initial,
  onChange,
}: {
  code: string;
  phone: string;
  initial: WebPayment | null | undefined;
  onChange?: (p: WebPayment) => void;
}) {
  const [pay, setPay] = useState<WebPayment | null>(initial || null);
  const [cancelled, setCancelled] = useState(!!initial?.cancelled);
  const [copied, setCopied] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const waiting = !!pay && pay.method === 'transfer' && !pay.paid && !cancelled;

  useEffect(() => {
    if (!waiting) return;
    let stop = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(`/api/shop/orders/pay-status?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`, {
          cache: 'no-store',
        });
        if (!res.ok || stop) return;
        const d = await res.json();
        if (d.payment) {
          setPay(d.payment);
          onChange?.(d.payment);
        }
        if (d.status === 'cancelled') setCancelled(true);
      } catch {}
    };
    const t = setInterval(tick, POLL_MS);
    const c = setInterval(() => setNow(Date.now()), 1000);
    const onVis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop = true;
      clearInterval(t);
      clearInterval(c);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, code, phone]);

  if (!pay || pay.method !== 'transfer') return null;

  const copy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(label);
        setTimeout(() => setCopied(''), 1500);
      },
      () => {}
    );
  };

  if (pay.paid) {
    return (
      <div className="rounded-2xl border border-[#cfe3d0] bg-[#f1f8f1] p-5 text-center">
        <div className="mx-auto h-12 w-12 rounded-full bg-[#2f7a3b] text-white flex items-center justify-center">
          <SIcon name="check" size={24} />
        </div>
        <p className="mt-3 font-semibold text-[#2f5d34]">Đã nhận thanh toán</p>
        <p className="mt-1 text-sm text-[#4b6b4f]">
          Tiệm đã nhận {vnd(pay.paidAmount)} chuyển khoản{pay.paidAt ? ` lúc ${fmtVnDateTime(pay.paidAt)}` : ''}.
        </p>
      </div>
    );
  }

  if (cancelled) {
    return (
      <div className="rounded-2xl border border-[#ecd4cf] bg-[#fbf1ef] p-5 text-center text-sm text-[#8a3a2e]">
        Đơn đã huỷ{pay.deadline ? ' do quá hạn chuyển khoản' : ''}. Nếu bạn đã chuyển tiền, vui lòng gọi tiệm để được hỗ trợ.
      </div>
    );
  }

  const left = pay.deadline ? Math.max(0, new Date(pay.deadline).getTime() - now) : null;
  const mm = left != null ? Math.floor(left / 60000) : 0;
  const ss = left != null ? Math.floor((left % 60000) / 1000) : 0;
  const t = pay.transfer;

  return (
    <div className="rounded-2xl bg-white border border-[#ece4d8] p-5 text-left">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">Quét mã để chuyển khoản</p>
        {left != null && (
          <span className={`text-xs tabular-nums ${left < 5 * 60000 ? 'text-[#b4483a]' : 'text-[#8a7a6b]'}`}>
            Giữ đơn {String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}
          </span>
        )}
      </div>
      {pay.paidAmount > 0 && (
        <p className="mt-2 text-sm text-[#8a5a1a]">
          Đã nhận {vnd(pay.paidAmount)} — vui lòng chuyển thêm {vnd(pay.due)} với cùng nội dung.
        </p>
      )}
      {t ? (
        <>
          <div className="mt-4 mx-auto w-full max-w-[260px] aspect-square rounded-xl border border-[#ece4d8] bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={t.qrUrl} alt="Mã QR chuyển khoản" className="w-full h-full object-contain" />
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            {[
              ['Ngân hàng', t.bankName, ''],
              ['Số tài khoản', t.accountNumber, 'stk'],
              ['Chủ tài khoản', t.accountHolder, ''],
              ['Số tiền', vnd(pay.due), 'amount'],
              ['Nội dung', t.content, 'content'],
            ].map(([label, value, key]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="text-[#8a7a6b]">{label}</dt>
                <dd className="flex items-center gap-2 font-medium text-right">
                  <span className={key === 'content' ? 'tracking-wide text-[#c8773a]' : ''}>{value}</span>
                  {key && (
                    <button
                      type="button"
                      onClick={() => copy(key, key === 'amount' ? String(Math.round(pay.due)) : value)}
                      className="h-7 w-7 rounded-full border border-[#ece4d8] flex items-center justify-center text-[#5c4a3a] hover:border-[#c8a27c]"
                      aria-label={`Sao chép ${label}`}
                    >
                      <SIcon name={copied === key ? 'check' : 'copy'} size={13} />
                    </button>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-[#8a7a6b] leading-relaxed">
            Giữ nguyên <b>nội dung</b> và <b>số tiền</b> để đơn tự xác nhận. Trang này tự cập nhật khi tiệm nhận được tiền (thường dưới 1 phút).
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm text-[#8a7a6b]">Tiệm sẽ gửi thông tin chuyển khoản cho bạn.</p>
      )}
      <div className="mt-4 flex items-center gap-2 text-sm text-[#5c4a3a]">
        <span className="h-4 w-4 rounded-full border-2 border-[#c8773a] border-t-transparent animate-spin" />
        Đang chờ thanh toán...
      </div>
    </div>
  );
}
