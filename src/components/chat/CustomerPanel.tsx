'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { CHANNEL_META, Channel, ORDER_STATUS_META, RANK_META, SEGMENT_META, fmtDateTime, useChatApi, vnd } from './chatClient';
import DateInput from '@/components/shared/DateInput';
import PhoneOrdersSection from './PhoneOrdersSection';
import { btnPrimary, btnSecondary, Icon, Spinner } from '@/components/shared/ui';

const inputCls =
  'w-full min-h-9 px-3 py-2 rounded-lg border border-[#ddd0c1] bg-white text-base md:text-[13px] text-[#1a0f07] placeholder-[#7a6656] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20';

interface Props {
  contactId: number | null;
  contactName: string | null;
  contactPhone: string | null;
  customerId: number | null;
  onLinked: () => void;
  onCreateOrder: (c: { id: number; name: string; phone: string; address: string; points: number } | null) => void;
  refreshKey?: number;
  /** Trang CRM: hiện mọi kênh liên hệ kèm nút mở hội thoại */
  onOpenThread?: (threadId: number) => void;
  /** Hộp thư: hội thoại đang mở → hiện đơn khách đặt khớp SĐT */
  threadId?: number | null;
  /** Hộp thư: gửi hóa đơn + QR của 1 đơn vào hội thoại đang mở */
  onSendInvoice?: (orderId: number) => void;
}

export default function CustomerPanel({ contactId, contactName, contactPhone, customerId, onLinked, onCreateOrder, refreshKey, onOpenThread, threadId, onSendInvoice }: Props) {
  const { toast } = useApp();
  const api = useChatApi();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'create' | 'link'>('create');
  const [form, setForm] = useState({ name: '', phone: '', address: '', birthday: '', tags: '', notes: '' });
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!customerId) {
      setData(null);
      return;
    }
    setLoading(true);
    try {
      setData(await api(`/api/chat/customers/${customerId}`));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, customerId, toast]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    setForm({ name: contactName || '', phone: contactPhone || '', address: '', birthday: '', tags: '', notes: '' });
    setEditing(false);
    setSearch('');
    setResults([]);
  }, [contactId, contactName, contactPhone]);

  useEffect(() => {
    if (mode !== 'link' || search.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      api<{ items: any[] }>(`/api/chat/customers?search=${encodeURIComponent(search.trim())}&limit=10`)
        .then((d) => setResults(d.items))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [api, search, mode]);

  const link = async (body: Record<string, unknown>) => {
    if (!contactId) return;
    setSaving(true);
    try {
      const r = await api<any>(`/api/chat/contacts/${contactId}`, { method: 'POST', body });
      toast(r.existed ? 'SĐT đã có hồ sơ — đã liên kết với khách cũ' : body.action === 'link' && !body.customerId ? 'Đã gỡ liên kết' : 'Đã lưu hồ sơ khách', 'success');
      onLinked();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!customerId) return;
    setSaving(true);
    try {
      await api(`/api/chat/customers/${customerId}`, { method: 'PUT', body: form });
      toast('Đã cập nhật khách hàng', 'success');
      setEditing(false);
      load();
      onLinked();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!contactId && !customerId) return <div className="p-6 text-[13px] text-slate-500 text-center">Chọn một hội thoại</div>;

  // Chưa liên kết khách hàng
  if (!customerId) {
    return (
      <div className="p-4 space-y-3">
        <h3 className="text-base font-extrabold text-[#1a0f07]">Lưu hồ sơ khách</h3>
        <p className="text-[13px] text-[#5b4a3b]">Khách này chưa có hồ sơ. Lưu lại để xem lịch sử mua và tích điểm.</p>
        <div className="flex rounded-lg border border-slate-200 overflow-hidden text-[13px] font-semibold">
          <button onClick={() => setMode('create')} className={`flex-1 h-9 ${mode === 'create' ? 'bg-[#1a0f07] text-white' : 'bg-white text-slate-600'}`}>
            Tạo mới
          </button>
          <button onClick={() => setMode('link')} className={`flex-1 h-9 ${mode === 'link' ? 'bg-[#1a0f07] text-white' : 'bg-white text-slate-600'}`}>
            Gắn khách có sẵn
          </button>
        </div>
        {mode === 'create' ? (
          <div className="space-y-2">
            <input className={inputCls} placeholder="Họ tên *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className={inputCls} placeholder="Số điện thoại *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <input className={inputCls} placeholder="Địa chỉ" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            <label className="block text-xs text-slate-500">
              Ngày sinh
              <DateInput className={inputCls + ' mt-1'} value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} />
            </label>
            <input className={inputCls} placeholder="Thẻ phân loại (cách nhau dấu phẩy)" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
            <button
              disabled={saving}
              onClick={() => link({ action: 'create-customer', ...form })}
              className={`${btnPrimary} w-full`}
            >
              Lưu hồ sơ khách
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <input className={inputCls} placeholder="Tìm theo tên / SĐT / mã KH" value={search} onChange={(e) => setSearch(e.target.value)} />
            {results.map((c) => (
              <button
                key={c.Id}
                disabled={saving}
                onClick={() => link({ action: 'link', customerId: c.Id })}
                className="w-full text-left px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-teal-50 text-[13px]"
              >
                <div className="font-semibold text-slate-700">{c.Name}</div>
                <div className="text-xs text-slate-500">
                  {c.CustomerCode} · {c.Phone} · {c.Points} điểm
                </div>
              </button>
            ))}
          </div>
        )}
        <button onClick={() => onCreateOrder(null)} className={`${btnSecondary} w-full`}>
          Tạo đơn không tích điểm
        </button>
        {threadId ? <PhoneOrdersSection threadId={threadId} refreshKey={refreshKey} onSendInvoice={onSendInvoice} /> : null}
      </div>
    );
  }

  if (loading && !data) return <div className="p-6 text-[13px]"><Spinner label="Đang tải hồ sơ" /></div>;
  if (!data) return null;
  const c = data.customer;
  const rank = RANK_META[c.Rank] || RANK_META.regular;
  const seg = SEGMENT_META[c.Segment];
  const tags: string[] = (c.Tags || '').split(',').filter(Boolean);

  return (
    <div className="p-4 space-y-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-base font-extrabold text-[#1a0f07]">{c.Name}</div>
            <div className="text-xs text-slate-500">
              {c.CustomerCode} · {c.Phone}
            </div>
          </div>
          <button
            onClick={() => {
              setForm({
                name: c.Name || '',
                phone: c.Phone || '',
                address: c.Address || '',
                birthday: c.Birthday ? String(c.Birthday).slice(0, 10) : '',
                tags: c.Tags || '',
                notes: c.Notes || '',
              });
              setEditing((v) => !v);
            }}
            className="h-9 px-3 -mr-2 -mt-1 rounded-lg text-[13px] font-bold text-[#1a0f07] hover:bg-[#f4efe8] shrink-0"
          >
            {editing ? 'Đóng' : 'Sửa'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1 mt-2">
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${rank.cls}`}>{rank.label}</span>
          {seg && seg.label !== rank.label && <span className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${seg.cls}`}>{seg.label}</span>}
          {tags.map((t) => (
            <span key={t} className="text-xs px-1.5 py-0.5 rounded border bg-white border-slate-200 text-slate-600">
              #{t}
            </span>
          ))}
        </div>
      </div>

      {editing ? (
        <div className="space-y-2">
          <input className={inputCls} placeholder="Họ tên" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={inputCls} placeholder="SĐT" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input className={inputCls} placeholder="Địa chỉ" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <DateInput className={inputCls} value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} />
          <input className={inputCls} placeholder="Thẻ (vd: sinh-nhat, cong-ty, an-kieng)" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
          <textarea className={inputCls} rows={3} placeholder="Ghi chú (sở thích, dị ứng…)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <div className="flex gap-2">
            <button disabled={saving} onClick={saveEdit} className={`${btnPrimary} flex-1`}>
              Lưu
            </button>
            {contactId && (
              <button disabled={saving} onClick={() => link({ action: 'link', customerId: null })} className={btnSecondary}>
                Gỡ liên kết
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <dl className="flex justify-between gap-3 border-y border-[#e6dccf] py-3">
            {(
              [
                ['Điểm', Number(c.Points) || 0],
                ['Số đơn', Number(c.OrderCount) || 0],
                ['Đã chi', vnd(c.TotalSpent)],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-[#7a6656]">{label}</dt>
                <dd className="text-base font-extrabold text-[#1a0f07] tabular-nums whitespace-nowrap">{value}</dd>
              </div>
            ))}
          </dl>
          {(c.Address || c.Birthday || c.Notes) && (
            <div className="text-[13px] text-[#43342a] space-y-1.5">
              {c.Address && (
                <div className="flex gap-2">
                  <span className="shrink-0 mt-0.5 text-[#7a6656]"><Icon name="pin" size={15} /></span>
                  {c.Address}
                </div>
              )}
              {c.Birthday && (
                <div className="flex gap-2">
                  <span className="shrink-0 mt-0.5 text-[#7a6656]"><Icon name="cake" size={15} /></span>
                  Sinh nhật {new Date(c.Birthday).toLocaleDateString('vi-VN')}
                </div>
              )}
              {c.Notes && <div className="whitespace-pre-wrap bg-[#ffe7c7] text-[#4d2a0c] rounded-lg px-3 py-2">{c.Notes}</div>}
            </div>
          )}
        </>
      )}

      <button
        onClick={() => onCreateOrder({ id: c.Id, name: c.Name, phone: c.Phone, address: c.Address || '', points: Number(c.Points) || 0 })}
        className={`${btnPrimary} w-full`}
      >
        Tạo đơn cho khách này
      </button>

      {onOpenThread && (
        <div>
          <div className="text-sm font-extrabold text-[#1a0f07] mb-1.5">Kênh chat đã liên kết</div>
          {data.contacts?.length ? (
            <div className="space-y-1">
              {data.contacts.map((ct: any) => (
                <div key={ct.Id} className="flex items-center justify-between gap-2 text-xs">
                  <span className={`px-1.5 py-0.5 rounded border truncate ${CHANNEL_META[ct.Channel as Channel]?.chip}`}>
                    {CHANNEL_META[ct.Channel as Channel]?.short}: {ct.DisplayName}
                  </span>
                  <button
                    onClick={async () => {
                      try {
                        const r = ct.ThreadId
                          ? { threadId: ct.ThreadId }
                          : await api<{ threadId: number }>(`/api/chat/contacts/${ct.Id}`, { method: 'POST', body: { action: 'open-thread' } });
                        onOpenThread(r.threadId);
                      } catch (e) {
                        toast((e as Error).message, 'error');
                      }
                    }}
                    className="text-teal-700 hover:underline shrink-0"
                  >
                    Mở chat
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500">Chưa liên kết kênh chat nào.</div>
          )}
        </div>
      )}

      {!onOpenThread && data.contacts?.length > 1 && (
        <div>
          <div className="text-sm font-extrabold text-[#1a0f07] mb-1.5">Kênh liên hệ</div>
          <div className="flex flex-wrap gap-1">
            {data.contacts.map((ct: any) => (
              <span key={ct.Id} className={`text-xs px-1.5 py-0.5 rounded border ${CHANNEL_META[ct.Channel as Channel]?.chip}`}>
                {CHANNEL_META[ct.Channel as Channel]?.short}: {ct.DisplayName}
              </span>
            ))}
          </div>
        </div>
      )}

      {threadId ? (
        <PhoneOrdersSection threadId={threadId} refreshKey={refreshKey} onSendInvoice={onSendInvoice} />
      ) : (
      <div>
        <div className="text-sm font-extrabold text-[#1a0f07] mb-1.5">Lịch sử đặt hàng</div>
        {data.orders.length === 0 ? (
          <div className="text-xs text-slate-500">Chưa có đơn nào.</div>
        ) : (
          <div className="space-y-1.5">
            {data.orders.slice(0, 12).map((o: any) => {
              const st = o.Source === 'chat' ? ORDER_STATUS_META[o.Status] : { label: o.Status === 'paid' ? 'Đã thanh toán' : o.Status, cls: 'bg-slate-50 text-slate-600 border-slate-200' };
              return (
                <div key={o.Source + o.Id} className="border border-slate-100 rounded-lg px-2.5 py-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-700">
                      {o.OrderCode}
                      <span className="font-normal text-[#7a6656]"> {o.Source === 'pos' ? 'tại quầy' : 'qua chat'}</span>
                    </span>
                    <span className="font-semibold">{vnd(o.Total)}</span>
                  </div>
                  <div className="flex justify-between gap-2 mt-0.5 text-slate-500">
                    <span>{fmtDateTime(o.At)}</span>
                    <span className={`px-1 rounded border ${st?.cls || ''}`}>{st?.label}</span>
                  </div>
                  {o.TrelloUrl && (
                    <a href={o.TrelloUrl} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">
                      Mở thẻ Trello
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {data.pointLogs?.length > 0 && (
        <div>
          <div className="text-sm font-extrabold text-[#1a0f07] mb-1.5">Biến động điểm</div>
          <div className="space-y-1">
            {data.pointLogs.slice(0, 8).map((p: any, i: number) => (
              <div key={i} className="flex justify-between text-xs text-slate-600">
                <span className="truncate pr-2">{p.Reason}</span>
                <span className={p.PointDelta >= 0 ? 'text-emerald-600' : 'text-red-600'}>
                  {p.PointDelta >= 0 ? '+' : ''}
                  {p.PointDelta}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
