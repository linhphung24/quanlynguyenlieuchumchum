'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ceilMoney } from '@/lib/utils';
import ConsentBox from '@/components/shop/ConsentBox';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';

/**
 * Trang khách quét QR trên phiếu thanh toán → xuất hóa đơn công ty (trong 3 giờ sau thanh toán).
 * Nhập MST là tự điền tên + địa chỉ công ty; SĐT + email bắt buộc; MISA gửi hóa đơn vào email.
 * Thông tin công ty nhớ trên máy khách (localStorage) cho lần sau.
 */

interface Info {
  state: 'open' | 'done' | 'expired' | 'unpaid' | 'disabled' | 'processing';
  orderCode: string;
  paidAt: string | null;
  minutesLeft: number;
  total: number;
  items: { name: string; qty: number }[];
  shopName: string;
  company?: { legalName: string; taxCode: string; email: string; invNo: string | null };
}

interface Form {
  taxCode: string;
  legalName: string;
  address: string;
  fullName: string;
  phone: string;
  email: string;
}

const SAVED_KEY = 'chumchum_einvoice_buyer';
const EMPTY: Form = { taxCode: '', legalName: '', address: '', fullName: '', phone: '', email: '' };
const MST_RE = /^\d{10}(-\d{3})?$|^\d{12}$/;
const EMAIL_RE = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;
const money = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')} đ`;

const inputCls =
  'w-full h-12 rounded-xl border border-[#e7dccd] bg-white px-4 text-base text-[#1a0f07] placeholder-[#b3a597] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/15 disabled:bg-[#f6f0e7]';

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-[#5c4a3a] mb-1.5">
        {label}
        {required && <span className="text-[#c8773a]"> *</span>}
      </span>
      {children}
      {hint && <span className="block text-xs text-[#8a7a6b] mt-1">{hint}</span>}
    </label>
  );
}

function Shell({ children, shopName }: { children: React.ReactNode; shopName?: string }) {
  return (
    <main className="mx-auto max-w-md px-4 pt-6 pb-10">
      <header className="mb-5">
        <p className="text-sm text-[#5b4a3b]">{shopName || 'Chum Chum Bakery'}</p>
        <h1 className="text-2xl font-semibold mt-1" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
          Xuất hóa đơn công ty
        </h1>
      </header>
      {children}
    </main>
  );
}

function Notice({ title, children, tone = 'neutral' }: { title: string; children?: React.ReactNode; tone?: 'neutral' | 'ok' | 'warn' }) {
  const cls = tone === 'ok' ? 'border-emerald-200 bg-emerald-50' : tone === 'warn' ? 'border-[#ecd5bb] bg-[#fdf6ec]' : 'border-[#e7dccd] bg-white';
  return (
    <div className={`rounded-2xl border p-5 ${cls}`}>
      <p className="font-semibold text-[15px]">{title}</p>
      {children && <div className="text-sm text-[#5c4a3a] mt-1.5 space-y-1">{children}</div>}
    </div>
  );
}

export default function InvoiceRequestPage({ params }: { params: { token: string } }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [lookup, setLookup] = useState<{ state: 'idle' | 'loading' | 'found' | 'notfound' | 'error'; msg?: string }>({ state: 'idle' });
  const [agree, setAgree] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ status: string; invNo: string | null; email: string; sandbox: boolean; draftSent?: boolean } | null>(null);
  const lookedUp = useRef('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/hoa-don/${encodeURIComponent(params.token)}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Không mở được đơn hàng');
      setInfo(d);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [params.token]);

  useEffect(() => {
    load();
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        setForm({ ...EMPTY, ...saved });
        if (saved.taxCode && saved.legalName) {
          lookedUp.current = saved.taxCode;
          setLookup({ state: 'found' });
        }
      }
    } catch {}
  }, [load]);

  const doLookup = useCallback(async (mst: string) => {
    lookedUp.current = mst;
    setLookup({ state: 'loading' });
    try {
      const res = await fetch(`/api/hoa-don/lookup?mst=${encodeURIComponent(mst)}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (lookedUp.current !== mst) return; // đã gõ MST khác
      if (res.status === 404) return setLookup({ state: 'notfound', msg: d.error });
      if (!res.ok) return setLookup({ state: 'error', msg: d.error });
      setForm((f) => ({ ...f, legalName: d.name, address: d.address || f.address }));
      setLookup({ state: 'found' });
    } catch {
      if (lookedUp.current === mst) setLookup({ state: 'error', msg: 'Không tra cứu được, vui lòng nhập tay' });
    }
  }, []);

  // Gõ đủ MST → tự tra cứu
  useEffect(() => {
    const mst = form.taxCode.replace(/\s+/g, '');
    if (!MST_RE.test(mst) || mst === lookedUp.current) return;
    const t = setTimeout(() => doLookup(mst), 350);
    return () => clearTimeout(t);
  }, [form.taxCode, doLookup]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value;
    setError('');
    if (k === 'taxCode') {
      const mst = v.replace(/\s+/g, '');
      if (mst !== lookedUp.current) {
        lookedUp.current = '';
        setLookup({ state: 'idle' });
        setForm((f) => ({ ...f, taxCode: v, legalName: '', address: '' }));
        return;
      }
    }
    setForm((f) => ({ ...f, [k]: v }));
  };

  const mst = form.taxCode.replace(/\s+/g, '');
  const showCompany = lookup.state === 'found' || lookup.state === 'notfound' || lookup.state === 'error' || !!form.legalName;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!MST_RE.test(mst)) return setError('Mã số thuế gồm 10 số, 10 số-3 số hoặc 12 số');
    if (!form.legalName.trim() || !form.address.trim()) return setError('Nhập tên và địa chỉ công ty');
    if (!/^[0-9+().\s-]{8,20}$/.test(form.phone.trim())) return setError('Nhập số điện thoại hợp lệ');
    if (!EMAIL_RE.test(form.email.trim())) return setError('Nhập email hợp lệ để nhận hóa đơn');
    if (!agree) return setError(CONSENT_REQUIRED);
    setSubmitting(true);
    setError('');
    try {
      const body = { ...form, taxCode: mst, email: form.email.trim(), phone: form.phone.trim() };
      const res = await fetch(`/api/hoa-don/${encodeURIComponent(params.token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, agree }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Không xuất được hóa đơn');
      try {
        localStorage.setItem(SAVED_KEY, JSON.stringify(body));
      } catch {}
      setResult(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadError) {
    return (
      <Shell>
        <Notice title="Không mở được yêu cầu xuất hóa đơn" tone="warn">
          <p>{loadError}. Vui lòng quét lại mã QR trên phiếu thanh toán hoặc liên hệ quầy.</p>
        </Notice>
      </Shell>
    );
  }
  if (!info) {
    return (
      <Shell>
        <div className="flex items-center justify-center gap-2 py-16 text-[#8a7a6b]">
          <span className="w-5 h-5 border-2 border-[#e7dccd] border-t-[#c8773a] rounded-full animate-spin" />
          Đang tải...
        </div>
      </Shell>
    );
  }

  const orderCard = (
    <div className="rounded-2xl border border-[#e7dccd] bg-white p-4 mb-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-[#8a7a6b]">Đơn {info.orderCode}</span>
        <span className="text-lg font-semibold">{money(info.total)}</span>
      </div>
      <p className="text-sm text-[#5c4a3a] mt-1 line-clamp-2">{info.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</p>
      {info.state === 'open' && (
        <p className="text-xs text-[#a35f2c] mt-2">
          Còn {Math.floor(info.minutesLeft / 60) > 0 ? `${Math.floor(info.minutesLeft / 60)} giờ ` : ''}
          {info.minutesLeft % 60} phút để xuất hóa đơn
        </p>
      )}
    </div>
  );

  if (result) {
    const published = result.status === 'published';
    return (
      <Shell shopName={info.shopName}>
        {orderCard}
        <Notice title={published ? 'Đã xuất hóa đơn' : 'Đã nhận yêu cầu xuất hóa đơn'} tone={published ? 'ok' : 'warn'}>
          {published ? (
            <>
              {result.invNo && <p>Số hóa đơn: {result.invNo}</p>}
              <p>Hóa đơn điện tử được gửi tới email {result.email}. Vui lòng kiểm tra cả hộp thư Spam / Quảng cáo.</p>
              {result.sandbox && <p className="text-[#a35f2c]">Môi trường thử nghiệm: hệ thống hóa đơn không gửi email thật.</p>}
            </>
          ) : (
            <>
              {result.draftSent ? (
                <p>Tiệm đã gửi bản nháp hóa đơn qua Zalo cho bạn. Bạn xem giúp thông tin đã đúng chưa, sai chỗ nào nhắn lại tiệm qua Zalo nhé.</p>
              ) : (
                <p>Tiệm đã nhận thông tin công ty, sẽ kiểm tra rồi liên hệ bạn nếu cần.</p>
              )}
              <p>
                Sau khi tiệm phát hành, hóa đơn chính thức được gửi tới email {result.email} (thường trong ngày). Nhớ xem cả hộp thư Spam / Quảng cáo.
              </p>
            </>
          )}
        </Notice>
      </Shell>
    );
  }

  if (info.state !== 'open') {
    const msg: Record<Exclude<Info['state'], 'open'>, { title: string; body: React.ReactNode; tone: 'ok' | 'warn' }> = {
      done: {
        title: 'Đơn hàng đã xuất hóa đơn công ty',
        tone: 'ok',
        body: info.company && (
          <>
            <p>{info.company.legalName}</p>
            <p>MST {info.company.taxCode}{info.company.invNo ? ` · Hóa đơn số ${info.company.invNo}` : ''}</p>
            {info.company.email && <p>Đã gửi tới email {info.company.email}</p>}
            <p className="pt-1">Cần đổi thông tin, vui lòng liên hệ cửa hàng.</p>
          </>
        ),
      },
      processing: {
        title: 'Đã nhận yêu cầu xuất hóa đơn',
        tone: 'warn',
        body: (
          <>
            {info.company?.legalName && <p>{info.company.legalName}</p>}
            {info.company?.taxCode && <p>MST {info.company.taxCode}</p>}
            <p>Cửa hàng đang kiểm tra và sẽ gửi hóa đơn tới email {info.company?.email} (thường trong ngày). Cần đổi thông tin, vui lòng liên hệ cửa hàng.</p>
          </>
        ),
      },
      expired: { title: 'Đã quá thời hạn xuất hóa đơn qua mã QR', tone: 'warn', body: <p>Mã QR chỉ dùng trong 3 giờ sau khi thanh toán. Vui lòng liên hệ cửa hàng để được hỗ trợ.</p> },
      unpaid: { title: 'Đơn hàng chưa thanh toán', tone: 'warn', body: <p>Vui lòng thanh toán tại quầy trước khi xuất hóa đơn.</p> },
      disabled: { title: 'Chưa xuất được hóa đơn qua mã QR', tone: 'warn', body: <p>Vui lòng liên hệ quầy để được xuất hóa đơn.</p> },
    };
    const m = msg[info.state];
    return (
      <Shell shopName={info.shopName}>
        {orderCard}
        <Notice title={m.title} tone={m.tone}>
          {m.body}
        </Notice>
      </Shell>
    );
  }

  return (
    <Shell shopName={info.shopName}>
      {orderCard}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          label="Mã số thuế công ty"
          required
          hint={
            lookup.state === 'loading'
              ? 'Đang tra cứu...'
              : lookup.state === 'found'
              ? 'Đã tự điền tên và địa chỉ. Kiểm tra lại giúp tiệm'
              : lookup.state === 'notfound'
              ? 'Không tìm thấy MST, vui lòng kiểm tra lại hoặc nhập tay tên và địa chỉ'
              : lookup.state === 'error'
              ? lookup.msg || 'Không tra cứu được, vui lòng nhập tay'
              : 'Nhập MST là tự điền tên và địa chỉ công ty'
          }
        >
          <div className="relative">
            <input
              className={inputCls}
              value={form.taxCode}
              onChange={set('taxCode')}
              inputMode="numeric"
              autoComplete="off"
              placeholder="vd 0101243150"
              maxLength={14}
              autoFocus={!form.taxCode}
            />
            {lookup.state === 'loading' && (
              <span className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-[#e7dccd] border-t-[#c8773a] rounded-full animate-spin" />
            )}
          </div>
        </Field>

        {showCompany && (
          <>
            <Field label="Tên công ty" required>
              <input className={inputCls} value={form.legalName} onChange={set('legalName')} autoComplete="organization" />
            </Field>
            <Field label="Địa chỉ công ty" required>
              <textarea
                className={`${inputCls} h-auto min-h-[72px] py-3 leading-snug resize-none`}
                rows={2}
                value={form.address}
                onChange={set('address')}
                autoComplete="street-address"
              />
            </Field>
          </>
        )}

        <Field label="Email nhận hóa đơn" required>
          <input className={inputCls} value={form.email} onChange={set('email')} type="email" inputMode="email" autoComplete="email" placeholder="ketoan@congty.vn" />
        </Field>
        <Field label="Số điện thoại" required>
          <input className={inputCls} value={form.phone} onChange={set('phone')} type="tel" inputMode="tel" autoComplete="tel" placeholder="09xx xxx xxx" />
        </Field>
        <Field label="Họ tên người mua" hint="Không bắt buộc">
          <input className={inputCls} value={form.fullName} onChange={set('fullName')} autoComplete="name" />
        </Field>

        <ConsentBox kind="invoice" base="/shop" checked={agree} onChange={setAgree} />

        {error && <p className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">{error}</p>}

        <button
          type="submit"
          disabled={submitting || lookup.state === 'loading'}
          className="w-full py-3.5 rounded-xl bg-[#1a0f07] hover:bg-[#3a2616] text-white text-base font-semibold transition-colors disabled:opacity-50"
        >
          {submitting ? 'Đang xuất hóa đơn...' : 'Xuất hóa đơn'}
        </button>
        <p className="text-xs text-center text-[#8a7a6b]">Hóa đơn điện tử sẽ được gửi vào email sau khi xuất. Hóa đơn đã xuất không sửa được.</p>
      </form>
    </Shell>
  );
}
