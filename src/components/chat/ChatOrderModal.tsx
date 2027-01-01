'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { useChatApi, vnd } from './chatClient';
import DateInput from '@/components/shared/DateInput';
import { btnIcon, btnPrimary, btnSecondary, Icon } from '@/components/shared/ui';
import { buildOrderMessage, DEFAULT_ACCESSORIES, lineDiscount } from '@/lib/chat/orderText';

interface MenuItem {
  Id: number;
  Name: string;
  Price: number;
  Unit?: string;
  Category?: string;
  ImageUrl?: string | null;
}

interface Line {
  menuItemId: number | null;
  name: string;
  qty: number;
  price: number;
  note: string;
  /** Giảm giá riêng món: theo % hoặc số tiền */
  discMode: 'pct' | 'vnd';
  discValue: number;
}

const newLine = (p: Omit<Line, 'discMode' | 'discValue'>): Line => ({ ...p, discMode: 'pct', discValue: 0 });
/** Tiền giảm của dòng */
const lineDisc = (l: Line) => lineDiscount(l.qty, l.price, l.discMode === 'vnd' ? l.discValue : 0, l.discMode === 'pct' ? l.discValue : 0);
const QUICK_PCT = [5, 10, 15, 20, 50, 100];

export interface OrderPrefill {
  threadId?: number | null;
  customerId?: number | null;
  customerName?: string;
  phone?: string;
  address?: string;
  customerPoints?: number;
}

const inputCls =
  'w-full min-h-9 px-3 py-2 rounded-lg border border-[#ddd0c1] bg-white text-base md:text-[13px] text-[#1a0f07] placeholder-[#7a6656] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20';

/** Giá trị mặc định cho ô datetime-local: 2 tiếng sau, làm tròn 30 phút */
function defaultDelivery() {
  const d = new Date(Date.now() + 2 * 3600 * 1000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface AiOrder {
  customerName: string | null;
  phone: string | null;
  address: string | null;
  deliveryMethod: 'pickup' | 'delivery' | null;
  deliveryAt: string | null;
  items: { menuItemId: number | null; name: string; qty: number; price: number; note: string }[];
  cakeMessage: string | null;
  deposit: number | null;
  note: string | null;
  missing: string[];
}

export default function ChatOrderModal({
  prefill,
  aiOrder = false,
  onClose,
  onCreated,
}: {
  prefill: OrderPrefill;
  /** Hiện nút "AI điền từ hội thoại" (cần prefill.threadId) */
  aiOrder?: boolean;
  onClose: () => void;
  onCreated: (r: { code: string; trelloUrl: string | null; trelloError: string | null }) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [customerName, setCustomerName] = useState(prefill.customerName || '');
  const [phone, setPhone] = useState(prefill.phone || '');
  const [address, setAddress] = useState(prefill.address || '');
  const [method, setMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryAt, setDeliveryAt] = useState(defaultDelivery());
  const [shippingFee, setShippingFee] = useState(0);
  const [isGift, setIsGift] = useState(false);
  const [giftRecipient, setGiftRecipient] = useState('');
  const [giftPhone, setGiftPhone] = useState('');
  const [giftNote, setGiftNote] = useState('');
  const [pointsUsed, setPointsUsed] = useState(0);
  const [deposit, setDeposit] = useState(0);
  const [note, setNote] = useState('');
  const [cakeMessage, setCakeMessage] = useState('');
  const [accessories, setAccessories] = useState(DEFAULT_ACCESSORIES);
  const [showPreview, setShowPreview] = useState(false);
  const [sendConfirmation, setSendConfirmation] = useState(!!prefill.threadId);
  const [saving, setSaving] = useState(false);
  // Quy trình sản xuất của việc bếp (bắt buộc) — chọn sẵn quy trình mặc định của "Bánh đặt"
  const [workflows, setWorkflows] = useState<{ Id: number; Name: string; IsDefault: boolean; Steps: { label: string }[] }[]>([]);
  const [workflowId, setWorkflowId] = useState<number | ''>('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  /** AI đọc hội thoại → điền sẵn form. Chỉ là nháp: nhân viên kiểm tra rồi mới bấm Tạo đơn. */
  const aiFill = async () => {
    if (!prefill.threadId || aiBusy) return;
    if (lines.length && !window.confirm('Thay danh sách sản phẩm đang có bằng kết quả AI đọc từ hội thoại?')) return;
    setAiBusy(true);
    try {
      const { order: o } = await api<{ order: AiOrder }>(`/api/chat/threads/${prefill.threadId}/ai`, {
        method: 'POST',
        body: { action: 'order' },
      });
      if (o.customerName) setCustomerName(o.customerName);
      if (o.phone && !phone.trim()) setPhone(o.phone);
      if (o.address) setAddress(o.address);
      if (o.deliveryMethod) setMethod(o.deliveryMethod);
      if (o.deliveryAt) setDeliveryAt(o.deliveryAt);
      if (o.items.length) setLines(o.items.map((i) => newLine({ menuItemId: i.menuItemId, name: i.name, qty: i.qty, price: i.price, note: i.note })));
      if (o.cakeMessage) setCakeMessage(o.cakeMessage);
      if (o.deposit) setDeposit(o.deposit);
      if (o.note) setNote((n) => (n.trim() ? n : o.note || ''));
      const outside = o.items.filter((i) => !i.menuItemId).length;
      const parts = [
        o.items.length ? `AI đã điền ${o.items.length} sản phẩm` : 'AI không tìm thấy sản phẩm nào trong hội thoại',
        outside ? `${outside} món ngoài menu — kiểm tra giá` : '',
        o.missing.length ? `Còn thiếu: ${o.missing.join(', ')}` : '',
      ].filter(Boolean);
      setAiNote(parts.join(' · ') + '. Kiểm tra lại trước khi tạo đơn.');
    } catch (e) {
      toast('AI: ' + (e as Error).message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  useEffect(() => {
    api<{ items: MenuItem[] }>('/api/pos/menu?onlyActive=true')
      .then((d) => setMenu(d.items || []))
      .catch(() => setMenu([]));
    api<{ workflows: { Id: number; Name: string; IsDefault: boolean; Steps: { label: string }[] }[] }>('/api/production/workflows?kind=order&active=1')
      .then((d) => {
        setWorkflows(d.workflows);
        const def = d.workflows.find((w) => w.IsDefault) || d.workflows[0];
        if (def) setWorkflowId(def.Id);
      })
      .catch(() => setWorkflows([]));
  }, [api]);

  const filtered = useMemo(() => {
    const q = foldText(search.trim());
    if (!q) return menu.slice(0, 30);
    return menu.filter((m) => foldText(m.Name).includes(q) || foldText(m.Category).includes(q)).slice(0, 30);
  }, [menu, search]);

  const addItem = (m: MenuItem | null) => {
    if (m) {
      setLines((ls) => {
        const i = ls.findIndex((l) => l.menuItemId === m.Id);
        if (i >= 0) return ls.map((l, idx) => (idx === i ? { ...l, qty: l.qty + 1 } : l));
        return [...ls, newLine({ menuItemId: m.Id, name: m.Name, qty: 1, price: Number(m.Price) || 0, note: '' })];
      });
    } else {
      setLines((ls) => [...ls, newLine({ menuItemId: null, name: search.trim() || 'Bánh theo yêu cầu', qty: 1, price: 0, note: '' })]);
    }
    setSearch('');
  };

  const updLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const gross = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const itemDiscount = lines.reduce((s, l) => s + lineDisc(l), 0);
  // Tạm tính = Σ thành tiền món SAU giảm giá từng món (server tính lại giống hệt)
  const subtotal = gross - itemDiscount;
  const ship = method === 'delivery' ? shippingFee : 0;
  const maxPoints = Math.min(prefill.customerPoints || 0, Math.floor(Math.max(0, subtotal + ship) / 1000));
  const pts = Math.min(pointsUsed, maxPoints);
  const total = Math.max(0, subtotal + ship - pts * 1000);
  const gift = method === 'delivery' && isGift;
  /** Dòng gửi server: giảm theo % hoặc số tiền */
  const itemsPayload = lines.map((l) => ({
    menuItemId: l.menuItemId,
    name: l.name,
    qty: l.qty,
    price: l.price,
    note: l.note,
    ...(l.discMode === 'pct' ? { discountPercent: l.discValue } : { discount: l.discValue }),
  }));

  const preview = useMemo(
    () =>
      buildOrderMessage({
        customerName,
        phone,
        deliveryAt: deliveryAt ? new Date(deliveryAt) : null,
        deliveryMethod: method,
        address,
        items: lines.map((l) => ({ ...l, discount: lineDisc(l), discountPercent: l.discMode === 'pct' ? l.discValue : 0 })),
        cakeMessage,
        shippingFee: ship,
        discount: 0,
        pointsDiscount: pts * 1000,
        total,
        deposit,
        accessories,
        giftRecipient: gift ? giftRecipient : '',
        giftPhone: gift ? giftPhone : '',
        giftNote: gift ? giftNote : '',
      }),
    [customerName, phone, deliveryAt, method, address, lines, cakeMessage, ship, pts, total, deposit, accessories, gift, giftRecipient, giftPhone, giftNote]
  );

  const submit = async () => {
    if (!customerName.trim()) return toast('Nhập tên khách hàng', 'error');
    if (!lines.length) return toast('Thêm ít nhất 1 sản phẩm', 'error');
    if (lines.some((l) => !l.name.trim() || l.qty <= 0)) return toast('Kiểm tra tên và số lượng sản phẩm', 'error');
    if (lines.some((l) => l.discMode === 'pct' && l.discValue > 100)) return toast('Giảm giá theo % tối đa 100', 'error');
    if (gift && (!giftRecipient.trim() || !giftPhone.trim())) return toast('Bánh tặng: nhập tên và SĐT người được tặng', 'error');
    if (gift && !address.trim()) return toast('Nhập địa chỉ giao bánh tặng', 'error');
    if (!workflowId) return toast('Chọn quy trình làm bánh (Quản trị → Quy trình sản xuất)', 'error');
    setSaving(true);
    try {
      const r = await api<any>('/api/chat/orders', {
        method: 'POST',
        body: {
          threadId: prefill.threadId || null,
          customerId: prefill.customerId || null,
          customerName,
          phone,
          address,
          deliveryMethod: method,
          deliveryAt: deliveryAt ? new Date(deliveryAt).toISOString() : null,
          items: itemsPayload,
          shippingFee: ship,
          pointsUsed: pts,
          deposit,
          note,
          cakeMessage,
          accessories,
          sendConfirmation,
          workflowId,
          isGift: gift,
          giftRecipient: gift ? giftRecipient : '',
          giftPhone: gift ? giftPhone : '',
          giftNote: gift ? giftNote : '',
        },
      });
      if (r.confirmationError) toast('Đã tạo đơn nhưng gửi tin xác nhận lỗi: ' + r.confirmationError, 'error');
      onCreated(r);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1a0f07]/50 flex items-center justify-center p-2 md:p-4">
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-label="Tạo đơn hàng"
      >
        <div className="px-5 py-3 border-b border-[#efe6db] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#1a0f07]">Tạo đơn hàng</h3>
            <p className="text-xs text-slate-500">Lưu xong đơn lên ngay bảng Công việc bếp.</p>
          </div>
          <div className="flex items-center gap-2">
            {aiOrder && prefill.threadId && (
              <button
                onClick={aiFill}
                disabled={aiBusy}
                title="AI đọc hội thoại và điền sẵn sản phẩm, giờ nhận, địa chỉ, chữ trên bánh"
                className={btnSecondary}
              >
                {aiBusy ? 'AI đang đọc' : <><span className="sm:hidden whitespace-nowrap">AI điền</span><span className="hidden sm:inline whitespace-nowrap">AI điền từ hội thoại</span></>}
              </button>
            )}
            <button onClick={onClose} aria-label="Đóng" className={btnIcon}>
              <Icon name="x" />
            </button>
          </div>
        </div>
        {aiNote && (
          <div className="px-5 py-2 text-xs bg-amber-50 text-amber-800 border-b border-amber-100 flex justify-between gap-2">
            <span>{aiNote}</span>
            <button onClick={() => setAiNote(null)} aria-label="Đóng ghi chú" className="shrink-0">
              <Icon name="x" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto grid md:grid-cols-5 gap-0">
          {/* Sản phẩm */}
          <div className="md:col-span-3 p-4 border-b md:border-b-0 md:border-r border-slate-100 space-y-3">
            <div className="relative">
              <input
                className={inputCls}
                autoFocus
                placeholder="Tìm món trong menu, hoặc gõ tên món ngoài menu rồi Enter"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filtered.length && search.trim()) addItem(filtered[0]);
                    else addItem(null);
                  }
                }}
              />
              {search && (
                <div className="absolute z-10 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                  {filtered.map((m) => (
                    <button
                      key={m.Id}
                      onClick={() => addItem(m)}
                      className="w-full text-left px-3 py-2 text-[13px] hover:bg-teal-50 flex justify-between gap-2"
                    >
                      <span className="truncate">
                        {m.Name} <span className="text-slate-500">· {m.Category}</span>
                      </span>
                      <span className="text-slate-600 shrink-0">{vnd(m.Price)}</span>
                    </button>
                  ))}
                  <button onClick={() => addItem(null)} className="w-full text-left px-3 py-2 text-[13px] text-teal-700 hover:bg-teal-50 border-t border-slate-100">
                    + Thêm “{search.trim()}” (ngoài menu, tự nhập giá)
                  </button>
                </div>
              )}
            </div>

            {lines.length === 0 ? (
              <div className="text-center text-[13px] text-slate-500 py-10 border border-dashed border-slate-200 rounded-xl">
                Chưa có món nào. Tìm món ở ô phía trên để thêm.
              </div>
            ) : (
              <div className="space-y-2">
                {lines.map((l, i) => (
                  <div key={i} className="border border-slate-200 rounded-xl p-2.5 space-y-2">
                    <div className="flex gap-2 items-center">
                      <input className={inputCls + ' flex-1'} value={l.name} onChange={(e) => updLine(i, { name: e.target.value })} />
                      <button onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} aria-label="Bỏ món này" title="Bỏ món này" className={btnIcon}>
                        <Icon name="trash" />
                      </button>
                    </div>
                    <div className="flex gap-2 items-center">
                      <div className="flex items-center border border-slate-200 rounded-lg">
                        <button onClick={() => updLine(i, { qty: Math.max(1, l.qty - 1) })} className="h-9 w-9 text-base font-bold">
                          −
                        </button>
                        <input
                          type="number"
                          min={1}
                          className="w-12 text-center text-sm font-bold py-1.5 outline-none"
                          value={l.qty}
                          onChange={(e) => updLine(i, { qty: Math.max(0, Number(e.target.value) || 0) })}
                        />
                        <button onClick={() => updLine(i, { qty: l.qty + 1 })} className="h-9 w-9 text-base font-bold">
                          +
                        </button>
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        className={inputCls + ' w-28'}
                        value={l.price}
                        onChange={(e) => updLine(i, { price: Math.max(0, Number(e.target.value) || 0) })}
                        title="Đơn giá"
                      />
                      <span className="text-[13px] font-semibold text-slate-700 ml-auto text-right">
                        {lineDisc(l) > 0 && <span className="block text-xs font-normal text-slate-500 line-through">{vnd(l.qty * l.price)}</span>}
                        {vnd(l.qty * l.price - lineDisc(l))}
                      </span>
                    </div>
                    <div className="flex gap-1.5 items-center flex-wrap text-xs text-slate-500">
                      <span>Giảm giá</span>
                      <input
                        type="number"
                        min={0}
                        max={l.discMode === 'pct' ? 100 : undefined}
                        step={l.discMode === 'pct' ? 1 : 1000}
                        className="w-20 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[13px] outline-none focus:border-teal-400"
                        value={l.discValue || ''}
                        placeholder="0"
                        onChange={(e) => updLine(i, { discValue: Math.max(0, Number(e.target.value) || 0) })}
                      />
                      <div className="flex rounded-lg border border-slate-200 overflow-hidden">
                        {(['pct', 'vnd'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updLine(i, { discMode: m, discValue: 0 })}
                            className={`h-8 px-2.5 ${l.discMode === m ? 'bg-[#1a0f07] text-white font-semibold' : 'bg-white text-slate-600'}`}
                          >
                            {m === 'pct' ? '%' : 'đ'}
                          </button>
                        ))}
                      </div>
                      {l.discMode === 'pct' &&
                        QUICK_PCT.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => updLine(i, { discValue: l.discValue === p ? 0 : p })}
                            className={`h-8 px-2 rounded-lg border ${l.discValue === p ? 'border-teal-500 bg-teal-50 text-teal-700 font-semibold' : 'border-slate-200 bg-white'}`}
                          >
                            {p}%
                          </button>
                        ))}
                      {lineDisc(l) > 0 && <span className="ml-auto text-rose-600 font-semibold">−{vnd(lineDisc(l))}</span>}
                    </div>
                    <input
                      className={inputCls}
                      placeholder="Mô tả: size, chiều cao, vị, thay chữ, in ảnh…"
                      value={l.note}
                      onChange={(e) => updLine(i, { note: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Thông tin khách & thanh toán */}
          <div className="md:col-span-2 p-4 space-y-3 bg-slate-50/60">
            <div className="grid grid-cols-2 gap-2">
              <input className={inputCls + ' col-span-2'} placeholder="Tên *" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
              <input className={inputCls + ' col-span-2'} placeholder="Sđt" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-[13px]">
              {(['pickup', 'delivery'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMethod(m)}
                  className={`flex-1 py-2 ${method === m ? 'bg-[#1a0f07] text-white font-semibold' : 'bg-white text-slate-600'}`}
                >
                  {m === 'pickup' ? 'Khách đến lấy' : 'Giao hàng'}
                </button>
              ))}
            </div>
            {method === 'delivery' && (
              <>
                <button
                  type="button"
                  onClick={() => setIsGift((v) => !v)}
                  className={`w-full py-2 rounded-lg border text-[13px] font-semibold ${
                    isGift ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-dashed border-slate-300 bg-white text-slate-600 hover:border-teal-400'
                  }`}
                >
                  {isGift ? 'Bánh tặng: giao cho người khác (bấm để bỏ)' : 'Đây là bánh tặng, giao cho người khác'}
                </button>
                {isGift && (
                  <div className="space-y-2 border border-teal-200 bg-white rounded-xl p-2.5">
                    <p className="text-xs text-slate-500">Người đặt (ở trên) là người tặng. Tài xế liên hệ người được tặng.</p>
                    <input className={inputCls} placeholder="Tên người được tặng *" value={giftRecipient} onChange={(e) => setGiftRecipient(e.target.value)} />
                    <input className={inputCls} placeholder="SĐT người được tặng *" value={giftPhone} onChange={(e) => setGiftPhone(e.target.value)} />
                    <textarea
                      className={inputCls}
                      rows={2}
                      placeholder="Lời nhắn khi giao: giao bất ngờ, không báo giá, kèm thiệp ghi…"
                      value={giftNote}
                      onChange={(e) => setGiftNote(e.target.value)}
                    />
                  </div>
                )}
                <input
                  className={inputCls}
                  placeholder={isGift ? 'Địa chỉ người được tặng *' : 'Địa chỉ giao hàng'}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </>
            )}
            <div className="text-xs text-slate-500">
              Ngày giờ nhận
              <div className="flex gap-2 mt-1">
                <div className="flex-1 min-w-0">
                  <DateInput
                    className={inputCls}
                    aria-label="Ngày nhận"
                    value={deliveryAt.slice(0, 10)}
                    onChange={(e) => setDeliveryAt(e.target.value ? `${e.target.value}T${deliveryAt.slice(11, 16) || '09:00'}` : '')}
                  />
                </div>
                <input
                  type="time"
                  aria-label="Giờ nhận"
                  disabled={!deliveryAt}
                  className={inputCls + ' !w-32'}
                  value={deliveryAt.slice(11, 16)}
                  onChange={(e) => e.target.value && setDeliveryAt(`${deliveryAt.slice(0, 10)}T${e.target.value}`)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
              {method === 'delivery' && (
                <label>
                  Phí ship
                  <input type="number" min={0} step={1000} className={inputCls + ' mt-1'} value={shippingFee} onChange={(e) => setShippingFee(Math.max(0, Number(e.target.value) || 0))} />
                </label>
              )}
              <label>
                Đã cọc
                <input type="number" min={0} step={1000} className={inputCls + ' mt-1'} value={deposit} onChange={(e) => setDeposit(Math.max(0, Number(e.target.value) || 0))} />
              </label>
              {prefill.customerId && (prefill.customerPoints || 0) > 0 && (
                <label className="col-span-2">
                  Dùng điểm (có {prefill.customerPoints} điểm, 1 điểm = 1.000đ)
                  <input
                    type="number"
                    min={0}
                    max={maxPoints}
                    className={inputCls + ' mt-1'}
                    value={pointsUsed}
                    onChange={(e) => setPointsUsed(Math.max(0, Math.min(maxPoints, Number(e.target.value) || 0)))}
                  />
                </label>
              )}
            </div>
            <label className="block text-xs text-slate-500">
              Nội dung (chữ viết / in trên bánh)
              <textarea
                className={inputCls + ' mt-1'}
                rows={2}
                placeholder="VD: Tập thể 9A1 Chúc mừng Cô ngày nhà giáo Việt Nam"
                value={cakeMessage}
                onChange={(e) => setCakeMessage(e.target.value)}
              />
            </label>
            <label className="block text-xs text-slate-500">
              <span className="flex justify-between">
                <span>Phụ kiện tặng kèm (mỗi dòng 1 món)</span>
                <span className="space-x-2">
                  {accessories !== DEFAULT_ACCESSORIES && (
                    <button type="button" className="text-teal-700 hover:underline" onClick={() => setAccessories(DEFAULT_ACCESSORIES)}>
                      Mẫu mặc định
                    </button>
                  )}
                  {accessories && (
                    <button type="button" className="text-slate-500 hover:underline" onClick={() => setAccessories('')}>
                      Không tặng
                    </button>
                  )}
                </span>
              </span>
              <textarea className={inputCls + ' mt-1'} rows={3} value={accessories} onChange={(e) => setAccessories(e.target.value)} />
            </label>
            <textarea className={inputCls} rows={2} placeholder="Ghi chú nội bộ (chỉ hiện cho bếp / nhân viên, không gửi khách)" value={note} onChange={(e) => setNote(e.target.value)} />
            <label className="block text-xs text-slate-500">
              Quy trình làm bánh *
              <select
                className={inputCls + ' mt-1'}
                value={workflowId}
                onChange={(e) => setWorkflowId(e.target.value ? Number(e.target.value) : '')}
              >
                {!workflows.length && <option value="">Chưa có quy trình Bánh đặt</option>}
                {workflows.map((w) => (
                  <option key={w.Id} value={w.Id}>
                    {w.Name}
                    {w.IsDefault ? ' (mặc định)' : ''}
                  </option>
                ))}
              </select>
              {workflowId !== '' && (
                <span className="block mt-1 text-slate-500">{workflows.find((w) => w.Id === workflowId)?.Steps.map((s) => s.label).join(', ')}</span>
              )}
            </label>

            <div className="bg-white border border-slate-200 rounded-xl p-3 text-[13px] space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Tiền hàng</span>
                <span>{vnd(gross)}</span>
              </div>
              {itemDiscount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Giảm giá từng món</span>
                  <span className="text-rose-600">-{vnd(itemDiscount)}</span>
                </div>
              )}
              {method === 'delivery' && shippingFee > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Phí ship</span>
                  <span>{vnd(shippingFee)}</span>
                </div>
              )}
              {pts > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Đổi {pts} điểm</span>
                  <span>-{vnd(pts * 1000)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline font-extrabold text-base pt-2 mt-1 border-t border-[#e6dccf]">
                <span>Tổng</span>
                <span className="text-xl text-[#1a0f07] tabular-nums">{vnd(total)}</span>
              </div>
              {deposit > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Còn thu</span>
                  <span>{vnd(Math.max(0, total - deposit))}</span>
                </div>
              )}
              {!prefill.customerId && (
                <p className="text-xs text-amber-700 pt-1">Hội thoại chưa liên kết khách hàng nên đơn này không được tích điểm.</p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl text-[13px]">
              <button type="button" onClick={() => setShowPreview((v) => !v)} className="w-full flex justify-between px-3 py-2 text-slate-600">
                <span className="font-semibold">Xem trước nội dung đơn</span>
                <Icon name={showPreview ? 'arrowUp' : 'chevronDown'} />
              </button>
              {showPreview && (
                <pre className="px-3 pb-3 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 max-h-72 overflow-y-auto">{preview}</pre>
              )}
            </div>

            {prefill.threadId && (
              <label className="flex items-center gap-2 text-[13px] text-slate-600">
                <input type="checkbox" checked={sendConfirmation} onChange={(e) => setSendConfirmation(e.target.checked)} />
                Gửi tin nhắn xác nhận đơn cho khách
              </label>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex justify-end gap-2">
          <button onClick={onClose} className={btnSecondary}>
            Huỷ
          </button>
          <button
            disabled={saving}
            onClick={submit}
            className={btnPrimary}
          >
            {saving ? 'Đang tạo…' : `Tạo đơn · ${vnd(total)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
