'use client';

import React, { useRef, useState } from 'react';
import { Badge, BadgeTone, fieldCls, labelCls } from '@/components/shared/ui';

export interface Buyer {
  fullName?: string;
  legalName?: string;
  taxCode?: string;
  address?: string;
  email?: string;
  phone?: string;
}

export interface EInvoice {
  Id: number;
  SourceType: 'pos' | 'chat' | 'manual';
  SourceId: number | null;
  SourceCode: string | null;
  RefID: string;
  Status: 'pending' | 'publishing' | 'published' | 'error' | 'replaced';
  ReplacesId: number | null;
  ReplacedById: number | null;
  ReplaceNote: string | null;
  SignType: number | null;
  InvSeries: string | null;
  InvTemplateNo: string | null;
  InvNo: string | null;
  InvDate: string | null;
  TransactionID: string | null;
  BuyerFullName: string | null;
  BuyerLegalName: string | null;
  BuyerTaxCode: string | null;
  BuyerAddress: string | null;
  BuyerEmail: string | null;
  BuyerPhone: string | null;
  VatRate: number;
  AmountWithoutVat: number;
  VatAmount: number;
  TotalAmount: number;
  Lines: string;
  ErrorCode: string | null;
  ErrorMessage: string | null;
  Attempts: number;
  IsSandbox: boolean;
  CreatedBy: string;
  CreatedAt: string;
  PublishedAt: string | null;
}

export const STATUS_META: Record<EInvoice['Status'], { label: string; tone: BadgeTone }> = {
  pending: { label: 'Chờ phát hành', tone: 'amber' },
  publishing: { label: 'Đang phát hành', tone: 'amber' },
  published: { label: 'Đã phát hành', tone: 'green' },
  error: { label: 'Lỗi', tone: 'red' },
  replaced: { label: 'Đã bị thay thế', tone: 'neutral' },
};

export const SOURCE_LABEL: Record<EInvoice['SourceType'], string> = { pos: 'POS', chat: 'Đơn chat', manual: 'Lập tay' };

export function StatusBadge({ inv }: { inv: Pick<EInvoice, 'Status' | 'ErrorMessage'> }) {
  const m = STATUS_META[inv.Status] || STATUS_META.pending;
  return (
    <Badge tone={m.tone} title={inv.Status === 'error' ? inv.ErrorMessage || '' : undefined}>
      {m.label}
    </Badge>
  );
}

/** Số hóa đơn dạng "1C26MAA · 00000123" */
export const invNumber = (inv: Pick<EInvoice, 'InvSeries' | 'InvNo'>) => (inv.InvNo ? `${inv.InvSeries || ''} · ${inv.InvNo}` : '—');

export const buyerOf = (inv: EInvoice): Buyer => ({
  fullName: inv.BuyerFullName || '',
  legalName: inv.BuyerLegalName || '',
  taxCode: inv.BuyerTaxCode || '',
  address: inv.BuyerAddress || '',
  email: inv.BuyerEmail || '',
  phone: inv.BuyerPhone || '',
});

/** Gọi API JSON (cookie phiên tự gửi). Lỗi → throw Error(message của server). */
export async function einvoiceApi<T = any>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  });
  let data: any = {};
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) throw new Error(data.error || `Lỗi ${res.status}`);
  return data as T;
}

/** Mở link PDF hóa đơn đã phát hành (link MISA có hạn → lấy mới mỗi lần bấm) */
export async function openInvoicePdf(id: number) {
  const w = window.open('', '_blank');
  try {
    const { url } = await einvoiceApi<{ url: string }>(`/api/einvoices/${id}`, { method: 'POST', body: { action: 'view' } });
    if (w) w.location.href = url;
    else window.location.href = url;
  } catch (e) {
    w?.close();
    throw e;
  }
}

export function BuyerFields({ value, onChange, companyRequired }: { value: Buyer; onChange: (b: Buyer) => void; companyRequired?: boolean }) {
  const set = (k: keyof Buyer) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  const company = companyRequired || !!value.taxCode;
  const [lookup, setLookup] = useState<{ busy: boolean; msg: string; ok: boolean }>({ busy: false, msg: '', ok: false });
  // Giá trị mới nhất (người dùng có thể gõ tiếp trong lúc đang tra cứu)
  const latest = useRef(value);
  latest.current = value;

  /** Tra MST → tự điền tên + địa chỉ công ty (dữ liệu Cục Thuế qua /api/einvoices/lookup-mst) */
  const findCompany = async () => {
    const mst = (value.taxCode || '').replace(/\s+/g, '');
    if (!/^\d{10}(-\d{3})?$|^\d{12}$/.test(mst)) {
      setLookup({ busy: false, ok: false, msg: 'MST gồm 10 số, 10 số-3 số hoặc 12 số' });
      return;
    }
    setLookup({ busy: true, ok: false, msg: 'Đang tìm...' });
    try {
      const res = await fetch(`/api/einvoices/lookup-mst?mst=${encodeURIComponent(mst)}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Không tra cứu được, vui lòng nhập tay');
      onChange({ ...latest.current, taxCode: mst, legalName: d.name, address: d.address || latest.current.address || '' });
      setLookup({ busy: false, ok: true, msg: 'Đã điền tên và địa chỉ — kiểm tra lại trước khi xuất' });
    } catch (e) {
      setLookup({ busy: false, ok: false, msg: (e as Error).message });
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label className={labelCls}>Mã số thuế{companyRequired ? ' *' : ''}</label>
        <div className="flex gap-1.5">
          <input
            className={fieldCls}
            value={value.taxCode || ''}
            onChange={(e) => {
              setLookup({ busy: false, ok: false, msg: '' });
              set('taxCode')(e);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault(); // không gửi form / đóng hộp thoại
                findCompany();
              }
            }}
            placeholder="Nhập MST rồi Enter"
            inputMode="numeric"
            autoComplete="off"
          />
          <button
            type="button"
            onClick={findCompany}
            disabled={lookup.busy || !(value.taxCode || '').trim()}
            className="h-8 shrink-0 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            {lookup.busy ? 'Đang tìm' : 'Tìm'}
          </button>
        </div>
        {lookup.msg && <p className={`text-[10px] mt-1 ${lookup.ok ? 'text-emerald-700' : lookup.busy ? 'text-slate-500' : 'text-rose-600'}`}>{lookup.msg}</p>}
      </div>
      <div>
        <label className={labelCls}>Tên đơn vị (công ty){company ? ' *' : ''}</label>
        <input className={fieldCls} value={value.legalName || ''} onChange={set('legalName')} placeholder="Công ty TNHH ..." />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>Địa chỉ đơn vị{company ? ' *' : ''}</label>
        <input className={fieldCls} value={value.address || ''} onChange={set('address')} />
      </div>
      <div>
        <label className={labelCls}>Họ tên người mua</label>
        <input className={fieldCls} value={value.fullName || ''} onChange={set('fullName')} />
      </div>
      <div>
        <label className={labelCls}>Số điện thoại</label>
        <input className={fieldCls} value={value.phone || ''} onChange={set('phone')} inputMode="tel" />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>Email nhận hóa đơn</label>
        <input className={fieldCls} value={value.email || ''} onChange={set('email')} placeholder="MISA gửi hóa đơn vào email này sau khi phát hành" type="email" />
      </div>
    </div>
  );
}
