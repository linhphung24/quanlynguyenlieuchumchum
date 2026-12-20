'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi, vnd } from './chatClient';
import { buildOrderMessage, DEFAULT_ACCESSORIES } from '@/lib/chat/orderText';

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
}

export interface OrderPrefill {
  threadId?: number | null;
  customerId?: number | null;
  customerName?: string;
  phone?: string;
  address?: string;
  customerPoints?: number;
}

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-400';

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
  const [discount, setDiscount] = useState(0);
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
      if (o.items.length) setLines(o.items.map((i) => ({ menuItemId: i.menuItemId, name: i.name, qty: i.qty, price: i.price, note: i.note })));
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
    const q = search.trim().toLowerCase();
    if (!q) return menu.slice(0, 30);
    return menu.filter((m) => m.Name.toLowerCase().includes(q) || (m.Category || '').toLowerCase().includes(q)).slice(0, 30);
  }, [menu, search]);

  const addItem = (m: MenuItem | null) => {
    if (m) {
      setLines((ls) => {
        const i = ls.findIndex((l) => l.menuItemId === m.Id);
        if (i >= 0) return ls.map((l, idx) => (idx === i ? { ...l, qty: l.qty + 1 } : l));
        return [...ls, { menuItemId: m.Id, name: m.Name, qty: 1, price: Number(m.Price) || 0, note: '' }];
      });
    } else {
      setLines((ls) => [...ls, { menuItemId: null, name: search.trim() || 'Bánh theo yêu cầu', qty: 1, price: 0, note: '' }]);
    }
    setSearch('');
  };

  const updLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const maxPoints = Math.min(prefill.customerPoints || 0, Math.floor(Math.max(0, subtotal + shippingFee - discount) / 1000));
  const pts = Math.min(pointsUsed, maxPoints);
  const total = Math.max(0, subtotal + shippingFee - discount - pts * 1000);

  const preview = useMemo(
    () =>
      buildOrderMessage({
        customerName,
        phone,
        deliveryAt: deliveryAt ? new Date(deliveryAt) : null,
        deliveryMethod: method,
        address,
        items: lines,
        cakeMessage,
        shippingFee: method === 'delivery' ? shippingFee : 0,
        discount,
        pointsDiscount: pts * 1000,
        total,
        deposit,
        accessories,
      }),
    [customerName, phone, deliveryAt, method, address, lines, cakeMessage, shippingFee, discount, pts, total, deposit, accessories]
  );

  const submit = async () => {
    if (!customerName.trim()) return toast('Nhập tên khách hàng', 'error');
    if (!lines.length) return toast('Thêm ít nhất 1 sản phẩm', 'error');
    if (lines.some((l) => !l.name.trim() || l.qty <= 0)) return toast('Kiểm tra tên và số lượng sản phẩm', 'error');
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
          items: lines,
          shippingFee: method === 'delivery' ? shippingFee : 0,
          discount,
          pointsUsed: pts,
          deposit,
          note,
          cakeMessage,
          accessories,
          sendConfirmation,
          workflowId,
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
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-2 md:p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between bg-teal-50/60">
          <div>
            <h3 className="text-sm font-bold text-slate-800">🧾 Tạo đơn hàng</h3>
            <p className="text-[11px] text-slate-500">Đơn sẽ lên ngay bảng Công việc bếp (app Chum Chum Bếp) khi lưu.</p>
          </div>
          <div className="flex items-center gap-2">
            {aiOrder && prefill.threadId && (
              <button
                onClick={aiFill}
                disabled={aiBusy}
                title="AI đọc hội thoại và điền sẵn sản phẩm, giờ nhận, địa chỉ, chữ trên bánh"
                className="text-xs px-3 py-1.5 rounded-lg border border-teal-300 bg-white text-teal-700 font-semibold hover:bg-teal-50 disabled:opacity-50"
              >
                {aiBusy ? 'AI đang đọc hội thoại…' : 'AI điền từ hội thoại'}
              </button>
            )}
            <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-lg leading-none px-2">
              ×
            </button>
          </div>
        </div>
        {aiNote && (
          <div className="px-5 py-2 text-[11px] bg-amber-50 text-amber-800 border-b border-amber-100 flex justify-between gap-2">
            <span>{aiNote}</span>
            <button onClick={() => setAiNote(null)} className="text-amber-600 hover:text-amber-900">
              ×
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto grid md:grid-cols-5 gap-0">
          {/* Sản phẩm */}
          <div className="md:col-span-3 p-4 border-b md:border-b-0 md:border-r border-slate-100 space-y-3">
            <div className="relative">
              <input
                className={inputCls}
                placeholder="🔍 Tìm bánh / đồ uống trong menu… (Enter để thêm món ngoài menu)"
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
                      className="w-full text-left px-3 py-2 text-xs hover:bg-teal-50 flex justify-between gap-2"
                    >
                      <span className="truncate">
                        {m.Name} <span className="text-slate-400">· {m.Category}</span>
                      </span>
                      <span className="text-slate-600 shrink-0">{vnd(m.Price)}</span>
                    </button>
                  ))}
                  <button onClick={() => addItem(null)} className="w-full text-left px-3 py-2 text-xs text-teal-700 hover:bg-teal-50 border-t border-slate-100">
                    + Thêm “{search.trim()}” (ngoài menu, tự nhập giá)
                  </button>
                </div>
              )}
            </div>

            {lines.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-10 border border-dashed border-slate-200 rounded-xl">
                Chưa có sản phẩm. Tìm trong menu ở trên.
              </div>
            ) : (
              <div className="space-y-2">
                {lines.map((l, i) => (
                  <div key={i} className="border border-slate-200 rounded-xl p-2.5 space-y-2">
                    <div className="flex gap-2 items-center">
                      <input className={inputCls + ' flex-1'} value={l.name} onChange={(e) => updLine(i, { name: e.target.value })} />
                      <button onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} className="text-red-500 hover:bg-red-50 rounded px-2 py-1 text-xs">
                        ✕
                      </button>
                    </div>
                    <div className="flex gap-2 items-center">
                      <div className="flex items-center border border-slate-200 rounded-lg">
                        <button onClick={() => updLine(i, { qty: Math.max(1, l.qty - 1) })} className="px-2 py-1.5 text-xs">
                          −
                        </button>
                        <input
                          type="number"
                          min={1}
                          className="w-12 text-center text-xs py-1.5 outline-none"
                          value={l.qty}
                          onChange={(e) => updLine(i, { qty: Math.max(0, Number(e.target.value) || 0) })}
                        />
                        <button onClick={() => updLine(i, { qty: l.qty + 1 })} className="px-2 py-1.5 text-xs">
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
                      <span className="text-xs font-semibold text-slate-700 ml-auto">{vnd(l.qty * l.price)}</span>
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
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs">
              {(['pickup', 'delivery'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMethod(m)}
                  className={`flex-1 py-2 ${method === m ? 'bg-teal-600 text-white font-semibold' : 'bg-white text-slate-600'}`}
                >
                  {m === 'pickup' ? '🏪 Đến lấy' : '🚚 Giao hàng'}
                </button>
              ))}
            </div>
            {method === 'delivery' && (
              <input className={inputCls} placeholder="Địa chỉ giao hàng" value={address} onChange={(e) => setAddress(e.target.value)} />
            )}
            <label className="block text-[11px] text-slate-500">
              Ngày giờ nhận
              <input type="datetime-local" className={inputCls + ' mt-1'} value={deliveryAt} onChange={(e) => setDeliveryAt(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500">
              {method === 'delivery' && (
                <label>
                  Phí ship
                  <input type="number" min={0} step={1000} className={inputCls + ' mt-1'} value={shippingFee} onChange={(e) => setShippingFee(Math.max(0, Number(e.target.value) || 0))} />
                </label>
              )}
              <label>
                Giảm giá
                <input type="number" min={0} step={1000} className={inputCls + ' mt-1'} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} />
              </label>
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
            <label className="block text-[11px] text-slate-500">
              Nội dung (chữ viết / in trên bánh)
              <textarea
                className={inputCls + ' mt-1'}
                rows={2}
                placeholder="VD: Tập thể 9A1 Chúc mừng Cô ngày nhà giáo Việt Nam"
                value={cakeMessage}
                onChange={(e) => setCakeMessage(e.target.value)}
              />
            </label>
            <label className="block text-[11px] text-slate-500">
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
            <label className="block text-[11px] text-slate-500">
              Quy trình làm bánh *
              <select
                className={inputCls + ' mt-1'}
                value={workflowId}
                onChange={(e) => setWorkflowId(e.target.value ? Number(e.target.value) : '')}
              >
                {!workflows.length && <option value="">— Chưa có quy trình Bánh đặt —</option>}
                {workflows.map((w) => (
                  <option key={w.Id} value={w.Id}>
                    {w.Name}
                    {w.IsDefault ? ' (mặc định)' : ''}
                  </option>
                ))}
              </select>
              {workflowId !== '' && (
                <span className="block mt-1 text-slate-400">{workflows.find((w) => w.Id === workflowId)?.Steps.map((s) => s.label).join(' → ')}</span>
              )}
            </label>

            <div className="bg-white border border-slate-200 rounded-xl p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Tạm tính</span>
                <span>{vnd(subtotal)}</span>
              </div>
              {method === 'delivery' && shippingFee > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Phí ship</span>
                  <span>{vnd(shippingFee)}</span>
                </div>
              )}
              {discount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Giảm giá</span>
                  <span>-{vnd(discount)}</span>
                </div>
              )}
              {pts > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Đổi {pts} điểm</span>
                  <span>-{vnd(pts * 1000)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-100">
                <span>Tổng</span>
                <span className="text-teal-700">{vnd(total)}</span>
              </div>
              {deposit > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Còn thu</span>
                  <span>{vnd(Math.max(0, total - deposit))}</span>
                </div>
              )}
              {!prefill.customerId && (
                <p className="text-[10px] text-amber-700 pt-1">Hội thoại chưa liên kết khách hàng nên đơn này không được tích điểm.</p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl text-xs">
              <button type="button" onClick={() => setShowPreview((v) => !v)} className="w-full flex justify-between px-3 py-2 text-slate-600">
                <span className="font-semibold">Xem trước nội dung đơn</span>
                <span>{showPreview ? '▲' : '▼'}</span>
              </button>
              {showPreview && (
                <pre className="px-3 pb-3 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-700 max-h-72 overflow-y-auto">{preview}</pre>
              )}
            </div>

            {prefill.threadId && (
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={sendConfirmation} onChange={(e) => setSendConfirmation(e.target.checked)} />
                Gửi tin nhắn xác nhận đơn cho khách
              </label>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 text-xs">
            Huỷ
          </button>
          <button
            disabled={saving}
            onClick={submit}
            className="px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            {saving ? 'Đang tạo…' : `Tạo đơn · ${vnd(total)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
