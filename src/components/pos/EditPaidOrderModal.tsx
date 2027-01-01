'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { calcLine, normalizePercent } from '@/lib/pos/orderLines';
import { Icon, fmtMoney } from '@/components/shared/ui';
import { tBtnPrimary, tBtnSecondary, tChip, tIconBtn, tInput } from './posUi';

const METHODS: { id: 'cash' | 'qr_transfer' | 'card'; label: string }[] = [
  { id: 'cash', label: 'Tiền mặt' },
  { id: 'qr_transfer', label: 'Chuyển khoản' },
  { id: 'card', label: 'Thẻ' },
];
const METHOD_LABEL: Record<string, string> = { cash: 'Tiền mặt', qr_transfer: 'Chuyển khoản', card: 'Thẻ' };
const REASONS = ['Nhầm hình thức thanh toán', 'Chọn nhầm món', 'Nhầm số lượng', 'Nhầm chiết khấu', 'Khách đổi món'];
const PCT_CHIPS = [0, 5, 10, 15, 20, 30, 50, 100];

interface EditLine {
  key: string;
  menuItemId: number | null;
  name: string;
  unit: string;
  price: number;
  qty: number;
  pct: string; // ô nhập %
  legacyDiscount: number; // dòng cũ chỉ có CK tiền
  note: string;
}
interface MenuItem {
  Id: number;
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  Price: number;
}

let keySeq = 0;
const nextKey = () => `k${++keySeq}`;

/** Sửa đơn POS đã thanh toán: đổi hình thức thanh toán, đổi / thêm / bớt món, chiết khấu % từng món. Bắt buộc lý do. */
export default function EditPaidOrderModal({ orderId, onClose, onSaved }: { orderId: number; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const [data, setData] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const [method, setMethod] = useState<'cash' | 'qr_transfer' | 'card'>('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [lines, setLines] = useState<EditLine[]>([]);
  const [itemsTouched, setItemsTouched] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState(false);
  const [pctFor, setPctFor] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/pos/orders/${orderId}/edit`);
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Lỗi tải đơn');
        setData(d);
        setMethod((d.order.PaymentMethod || 'cash') as any);
        setCashReceived(d.order.PaymentMethod === 'cash' ? String(Math.round(Number(d.order.CashReceived) || 0)) : '');
        setLines(
          (d.order.Details || []).map((x: any) => ({
            key: nextKey(),
            menuItemId: x.MenuItemId ?? null,
            name: x.ProductName,
            unit: x.Unit,
            price: Number(x.Price) || 0,
            qty: Number(x.Quantity) || 1,
            pct: x.DiscountPercent === null || x.DiscountPercent === undefined ? '' : String(Number(x.DiscountPercent)),
            legacyDiscount: x.DiscountPercent === null || x.DiscountPercent === undefined ? Number(x.Discount) || 0 : 0,
            note: x.Note || '',
          }))
        );
      } catch (e) {
        setLoadError((e as Error).message);
      }
    })();
  }, [orderId]);

  const order = data?.order;
  const einvoice = data?.einvoice;
  const closedShift = order?.ShiftId && order?.ShiftStatus === 'closed';
  const canEdit = data?.rights?.edit && (!closedShift || data?.rights?.editClosedShift);

  const lineCalc = (l: EditLine) =>
    calcLine(l.pct !== '' ? { Quantity: l.qty, Price: l.price, DiscountPercent: Number(l.pct) } : { Quantity: l.qty, Price: l.price, Discount: l.legacyDiscount });
  const subtotal = lines.reduce((a, l) => a + lineCalc(l).subtotal, 0);
  const lineDiscount = lines.reduce((a, l) => a + lineCalc(l).discount, 0);
  const orderDiscount = Number(order?.DiscountAmount) || 0;
  const finalAmount = Math.max(0, subtotal - orderDiscount + (Number(order?.VatAmount) || 0));
  const oldFinal = Number(order?.FinalAmount) || 0;
  const change = method === 'cash' ? (Number(cashReceived) || 0) - finalAmount : 0;

  const updateLine = (key: string, patch: Partial<EditLine>) => {
    setItemsTouched(true);
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };
  const removeLine = (key: string) => {
    setItemsTouched(true);
    setLines((ls) => ls.filter((l) => l.key !== key));
  };
  const addItem = (m: MenuItem) => {
    setItemsTouched(true);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.menuItemId === m.Id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { key: nextKey(), menuItemId: m.Id, name: m.Name, unit: m.Unit, price: Number(m.Price) || 0, qty: 1, pct: '', legacyDiscount: 0, note: '' }];
    });
  };

  const submit = async () => {
    if (!lines.length) return toast('Đơn phải còn ít nhất 1 món', 'error');
    if (lines.some((l) => !l.menuItemId)) return toast('Có món không thuộc Menu bán. Xoá dòng đó rồi chọn lại món', 'error');
    if (reason.trim().length < 3) return toast('Ghi lý do sửa đơn', 'error');
    if (method === 'cash' && cashReceived !== '' && Number(cashReceived) < finalAmount) return toast('Tiền khách đưa nhỏ hơn tổng đơn', 'error');
    setSaving(true);
    try {
      const res = await fetch(`/api/pos/orders/${orderId}/edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason,
          paymentMethod: method,
          cashReceived: method === 'cash' && cashReceived !== '' ? Number(cashReceived) : null,
          items: itemsTouched
            ? lines.map((l) => ({
                menuItemId: l.menuItemId,
                productName: l.name,
                quantity: l.qty,
                // dòng cũ CK tiền mà không sửa % → quy ra % gần đúng để giữ số tiền
                discountPercent: l.pct !== '' ? Number(l.pct) : l.legacyDiscount > 0 && l.qty * l.price > 0 ? (l.legacyDiscount / (l.qty * l.price)) * 100 : null,
                note: l.note || null,
              }))
            : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Lỗi sửa đơn');
      toast(`Đã sửa đơn ${order.OrderCode}: ${d.summary}`, 'success');
      if (d.warnings?.length) toast(d.warnings.join(' · '), 'error');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4" onClick={(e) => e.stopPropagation()}>
      <div className="bg-white w-full sm:max-w-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[100dvh] sm:max-h-[94vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 truncate">Sửa đơn đã thanh toán {order ? `#${order.OrderCode}` : ''}</h2>
            {order && (
              <p className="text-xs text-slate-500 truncate">
                {order.TableName || 'Mang về'} · {order.PaidAt ? new Date(order.PaidAt).toLocaleString('vi-VN') : ''} · {METHOD_LABEL[order.PaymentMethod] || order.PaymentMethod}{' '}
                {fmtMoney(oldFinal)}đ{order.ShiftCode ? ` · Ca ${order.ShiftCode}${closedShift ? ' (đã chốt)' : ''}` : ' · Ngoài ca'}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-600`} title="Đóng">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-5">
          {loadError ? (
            <p className="text-sm text-rose-700">{loadError}</p>
          ) : !order ? (
            <p className="text-sm text-slate-400">Đang tải đơn...</p>
          ) : (
            <>
              {!canEdit && (
                <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
                  Chỉ Quản lý, Kế toán hoặc Thủ kho được sửa đơn đã thanh toán.
                </p>
              )}
              {closedShift && canEdit && (
                <p className="text-sm text-[#a35f2c] bg-[#fdf6ec] border border-[#ecd3b8] rounded-xl px-4 py-3">
                  Đơn thuộc ca {order.ShiftCode} đã chốt. Sửa xong, doanh thu và chênh lệch két / chuyển khoản của ca đó được tính lại.
                </p>
              )}
              {einvoice && (
                <p className="text-sm text-[#a35f2c] bg-[#fdf6ec] border border-[#ecd3b8] rounded-xl px-4 py-3">
                  Đơn đã có hóa đơn điện tử{einvoice.InvNo ? ` số ${einvoice.InvNo}` : ''} nên chỉ đổi được hình thức thanh toán. Đổi món / số tiền cần lập hóa đơn thay thế.
                </p>
              )}

              {/* Hình thức thanh toán */}
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-800">Hình thức thanh toán</h3>
                <div className="grid grid-cols-3 gap-2">
                  {METHODS.map((m) => (
                    <button key={m.id} type="button" className={tChip(method === m.id)} onClick={() => setMethod(m.id)} disabled={!canEdit}>
                      {m.label}
                    </button>
                  ))}
                </div>
                {method === 'cash' && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="text-sm text-slate-600">Khách đưa</label>
                    <input
                      className={`${tInput} w-40 tabular-nums text-right`}
                      type="number"
                      inputMode="numeric"
                      value={cashReceived}
                      placeholder={String(finalAmount)}
                      onChange={(e) => setCashReceived(e.target.value)}
                      disabled={!canEdit}
                    />
                    <span className="text-sm text-slate-600">
                      Thối lại: <b className="tabular-nums">{fmtMoney(Math.max(0, cashReceived === '' ? 0 : change))}đ</b>
                    </span>
                  </div>
                )}
                {method !== order.PaymentMethod && (
                  <p className="text-xs text-slate-500">
                    {METHOD_LABEL[order.PaymentMethod]} → {METHOD_LABEL[method]}: tiền của đơn sẽ chuyển sang cột {METHOD_LABEL[method].toLowerCase()} của ca.
                  </p>
                )}
              </section>

              {/* Món */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">Món ({lines.length})</h3>
                  <button type="button" className={tBtnSecondary} onClick={() => setPicker(true)} disabled={!canEdit || !!einvoice}>
                    + Thêm / đổi món
                  </button>
                </div>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {lines.map((l) => {
                    const c = lineCalc(l);
                    return (
                      <div key={l.key} className="p-3 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                          <div className="flex-1 min-w-[140px]">
                            <p className="text-sm font-semibold text-slate-800 leading-tight">{l.name}</p>
                            <p className="text-xs text-slate-500">
                              {fmtMoney(l.price)}đ/{l.unit}
                              {!l.menuItemId && <span className="text-rose-600"> · không thuộc Menu bán</span>}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-700`}
                              onClick={() => (l.qty <= 1 ? removeLine(l.key) : updateLine(l.key, { qty: l.qty - 1 }))}
                              disabled={!canEdit || !!einvoice}
                            >
                              −
                            </button>
                            <span className="w-9 text-center tabular-nums text-base font-bold">{l.qty}</span>
                            <button
                              type="button"
                              className={`${tIconBtn} bg-[#fdf6ec] hover:bg-[#f7e6d2] text-[#a35f2c]`}
                              onClick={() => updateLine(l.key, { qty: l.qty + 1 })}
                              disabled={!canEdit || !!einvoice}
                            >
                              +
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-slate-500">CK</span>
                            <input
                              className={`${tInput} w-16 text-center tabular-nums px-1`}
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={100}
                              value={l.pct}
                              placeholder={l.legacyDiscount ? `${fmtMoney(l.legacyDiscount)}` : '0'}
                              onFocus={() => setPctFor(l.key)}
                              onChange={(e) => updateLine(l.key, { pct: e.target.value === '' ? '' : String(normalizePercent(e.target.value) || 0), legacyDiscount: 0 })}
                              disabled={!canEdit || !!einvoice}
                            />
                            <span className="text-xs text-slate-500">%</span>
                          </div>
                          <div className="w-24 text-right">
                            <p className="tabular-nums text-sm font-bold text-slate-900">{fmtMoney(c.subtotal)}</p>
                            {c.discount > 0 && <p className="tabular-nums text-xs text-rose-600">−{fmtMoney(c.discount)}</p>}
                          </div>
                          <button
                            type="button"
                            className={`${tIconBtn} text-slate-400 hover:text-rose-600 hover:bg-rose-50`}
                            onClick={() => removeLine(l.key)}
                            title="Bỏ món"
                            disabled={!canEdit || !!einvoice}
                          >
                            <Icon name="x" size={18} />
                          </button>
                        </div>
                        {pctFor === l.key && canEdit && !einvoice && (
                          <div className="flex flex-wrap gap-2">
                            {PCT_CHIPS.map((p) => (
                              <button
                                key={p}
                                type="button"
                                className={tChip(Number(l.pct || 0) === p)}
                                onClick={() => {
                                  updateLine(l.key, { pct: p ? String(p) : '', legacyDiscount: 0 });
                                  setPctFor(null);
                                }}
                              >
                                {p}%
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!lines.length && <p className="p-4 text-sm text-slate-400 text-center">Chưa có món. Bấm “Thêm / đổi món”</p>}
                </div>
              </section>

              {/* Tổng */}
              <section className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm">
                <Row label="Tiền món (sau chiết khấu món)" value={fmtMoney(subtotal)} hint={lineDiscount ? `đã trừ CK món ${fmtMoney(lineDiscount)}` : undefined} />
                {orderDiscount > 0 && <Row label="Giảm giá đơn (điểm / giảm giá cũ)" value={`−${fmtMoney(orderDiscount)}`} />}
                <Row label="Tổng mới" value={`${fmtMoney(finalAmount)}đ`} strong />
                {Math.round(finalAmount) !== Math.round(oldFinal) && (
                  <Row
                    label={`So với trước (${fmtMoney(oldFinal)}đ)`}
                    value={`${finalAmount > oldFinal ? '+' : '−'}${fmtMoney(Math.abs(finalAmount - oldFinal))}đ`}
                    tone={finalAmount > oldFinal ? 'text-emerald-700' : 'text-rose-700'}
                    hint={finalAmount > oldFinal ? 'thu thêm của khách' : 'trả lại khách'}
                  />
                )}
              </section>

              {/* Lý do */}
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-800">
                  Lý do sửa <span className="text-rose-600">*</span>
                </h3>
                <div className="flex flex-wrap gap-2">
                  {REASONS.map((r) => (
                    <button key={r} type="button" className={tChip(reason === r)} onClick={() => setReason(r)} disabled={!canEdit}>
                      {r}
                    </button>
                  ))}
                </div>
                <input className={`${tInput} w-full`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ghi rõ lý do..." maxLength={500} disabled={!canEdit} />
              </section>

              {data.edits?.length > 0 && (
                <section className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-slate-800">Lịch sử sửa ({data.edits.length})</h3>
                  {data.edits.map((e: any) => (
                    <div key={e.Id} className="text-xs text-slate-600 border-l-2 border-slate-200 pl-3">
                      <p>
                        <b>{e.EditedBy}</b> · {new Date(e.EditedAt).toLocaleString('vi-VN')}, {e.Reason}
                      </p>
                      <p className="text-slate-500">{e.Summary}</p>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 grid grid-cols-2 gap-3">
          <button type="button" className={tBtnSecondary} onClick={onClose} disabled={saving}>
            Đóng
          </button>
          <button type="button" className={tBtnPrimary} onClick={submit} disabled={saving || !order || !canEdit}>
            {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
        </div>
      </div>

      {picker && <MenuPicker onPick={addItem} onClose={() => setPicker(false)} />}
    </div>
  );
}

function Row({ label, value, hint, strong, tone }: { label: string; value: string; hint?: string; strong?: boolean; tone?: string }) {
  return (
    <div className="px-4 py-2 flex items-center justify-between gap-3">
      <span className={strong ? 'font-semibold text-slate-900' : 'text-slate-600'}>
        {label}
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
      <span className={`tabular-nums ${strong ? 'text-lg font-bold text-slate-900' : 'font-semibold'} ${tone || ''}`}>{value}</span>
    </div>
  );
}

/** Chọn món từ Menu bán (lưới nút to cho cảm ứng). */
function MenuPicker({ onPick, onClose }: { onPick: (m: MenuItem) => void; onClose: () => void }) {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [added, setAdded] = useState<Record<number, number>>({});

  useEffect(() => {
    fetch('/api/pos/menu?onlyActive=true')
      .then((r) => r.json())
      .then((d) => setItems(d.items || []))
      .catch(() => setItems([]));
  }, []);
  const cats = useMemo(() => Array.from(new Set(items.map((i) => i.Category).filter(Boolean))), [items]);
  const shown = useMemo(() => {
    const s = foldText(q.trim());
    return items.filter((i) => (!cat || i.Category === cat) && (!s || foldText(`${i.Code} ${i.Name}`).includes(s)));
  }, [items, q, cat]);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4">
      <div className="bg-white w-full sm:max-w-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[100dvh] sm:max-h-[90vh] overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-3">
          <input className={`${tInput} flex-1`} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm món..." />
          <button type="button" className={tBtnPrimary} onClick={onClose}>
            Xong
          </button>
        </div>
        <div className="px-5 py-2 border-b border-slate-100 flex gap-2 overflow-x-auto no-scrollbar">
          <button type="button" className={tChip(!cat)} onClick={() => setCat('')}>
            Tất cả
          </button>
          {cats.map((c) => (
            <button key={c} type="button" className={`${tChip(cat === c)} whitespace-nowrap`} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {shown.map((m) => (
            <button
              key={m.Id}
              type="button"
              onClick={() => {
                onPick(m);
                setAdded((a) => ({ ...a, [m.Id]: (a[m.Id] || 0) + 1 }));
              }}
              className="relative min-h-20 text-left p-3 rounded-xl border border-slate-200 bg-white hover:border-[#c8773a] active:bg-[#fdf6ec] touch-manipulation"
            >
              {added[m.Id] ? (
                <span className="absolute -top-2 -right-2 h-7 min-w-7 px-1 rounded-full bg-[#1a0f07] text-white text-sm font-bold flex items-center justify-center">
                  +{added[m.Id]}
                </span>
              ) : null}
              <p className="text-sm font-semibold text-slate-800 leading-tight line-clamp-2">{m.Name}</p>
              <p className="text-sm tabular-nums text-[#a35f2c] mt-1">{fmtMoney(m.Price)}đ</p>
            </button>
          ))}
          {!shown.length && <p className="col-span-full text-center text-sm text-slate-400 py-10">Không có món</p>}
        </div>
      </div>
    </div>
  );
}
