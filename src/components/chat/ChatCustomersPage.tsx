'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { CHANNEL_META, Channel, OPEN_THREAD_KEY, RANK_META, SEGMENT_META, fmtDateTime, initialsOf, useChatApi, vnd } from './chatClient';
import CustomerPanel from './CustomerPanel';
import ChatOrderModal, { OrderPrefill } from './ChatOrderModal';

const SEGMENT_HINT: Record<string, string> = {
  vip: 'Hạng VIP / Kim cương',
  loyal: '≥ 3 đơn hoàn thành',
  new: 'Mới mua 1–2 đơn',
  at_risk: '> 60 ngày chưa quay lại',
  lead: 'Chưa mua — từ chat',
};

export default function ChatCustomersPage() {
  const { toast, setActivePage } = useApp();
  const api = useChatApi();
  const [items, setItems] = useState<any[]>([]);
  const [segmentCounts, setSegmentCounts] = useState<Record<string, number>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [segment, setSegment] = useState('');
  const [rank, setRank] = useState('');
  const [tag, setTag] = useState('');
  const [channel, setChannel] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [orderPrefill, setOrderPrefill] = useState<OrderPrefill | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ search: search.trim(), segment, rank, tag, channel });
      const d = await api<any>(`/api/chat/customers?${qs}`);
      setItems(d.items);
      setSegmentCounts(d.segmentCounts || {});
      setTags(d.tags || []);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, search, segment, rank, tag, channel, toast]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const totalAll = Object.values(segmentCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="h-full flex bg-slate-50">
      <div className="flex-1 flex flex-col min-w-0">
        {/* Thẻ phân loại */}
        <div className="p-4 grid grid-cols-2 md:grid-cols-6 gap-2">
          <button
            onClick={() => setSegment('')}
            className={`text-left rounded-xl border p-3 bg-white ${segment === '' ? 'border-teal-500 ring-2 ring-teal-500/20' : 'border-slate-200'}`}
          >
            <div className="text-lg font-bold text-slate-800">{totalAll}</div>
            <div className="text-[11px] text-slate-500">Tất cả khách</div>
          </button>
          {Object.entries(SEGMENT_META).map(([k, m]) => (
            <button
              key={k}
              onClick={() => setSegment(segment === k ? '' : k)}
              title={SEGMENT_HINT[k]}
              className={`text-left rounded-xl border p-3 bg-white ${segment === k ? 'border-teal-500 ring-2 ring-teal-500/20' : 'border-slate-200'}`}
            >
              <div className="text-lg font-bold text-slate-800">{segmentCounts[k] || 0}</div>
              <div className="text-[11px]">
                <span className={`px-1.5 py-0.5 rounded border ${m.cls}`}>{m.label}</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-1">{SEGMENT_HINT[k]}</div>
            </button>
          ))}
        </div>

        {/* Bộ lọc */}
        <div className="px-4 pb-3 flex flex-wrap gap-2">
          <input
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs w-60 bg-white"
            placeholder="🔍 Tên, SĐT, mã KH…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" value={rank} onChange={(e) => setRank(e.target.value)}>
            <option value="">Mọi hạng</option>
            {Object.entries(RANK_META).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>
          <select className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Mọi kênh</option>
            {(Object.keys(CHANNEL_META) as Channel[]).map((c) => (
              <option key={c} value={c}>
                {CHANNEL_META[c].short}
              </option>
            ))}
          </select>
          <select className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Mọi thẻ</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </div>

        {/* Bảng */}
        <div className="flex-1 overflow-auto px-2 md:px-4 pb-4">
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase">
                <tr>
                  <th className="text-left px-3 py-2">Khách hàng</th>
                  <th className="text-left px-3 py-2">Phân loại</th>
                  <th className="text-right px-3 py-2">Điểm</th>
                  <th className="text-right px-3 py-2 hidden md:table-cell">Đã chi</th>
                  <th className="text-right px-3 py-2 hidden md:table-cell">Số đơn</th>
                  <th className="text-left px-3 py-2 hidden lg:table-cell">Mua gần nhất</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-slate-400">
                      Đang tải…
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-slate-400">
                      Không có khách hàng phù hợp.
                    </td>
                  </tr>
                ) : (
                  items.map((c) => {
                    const r = RANK_META[c.Rank] || RANK_META.regular;
                    const sg = SEGMENT_META[c.Segment];
                    return (
                      <tr
                        key={c.Id}
                        onClick={() => setSelected(c.Id)}
                        className={`border-t border-slate-100 cursor-pointer ${selected === c.Id ? 'bg-teal-50' : 'hover:bg-slate-50'}`}
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            {c.AvatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={c.AvatarUrl} alt="" className="w-8 h-8 rounded-full object-cover" />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-[10px] font-bold">{initialsOf(c.Name)}</div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 truncate">{c.Name}</div>
                              <div className="text-[10px] text-slate-500 flex items-center gap-1">
                                {c.CustomerCode} · {c.Phone}
                                {(c.Channels || []).map((ch: Channel) => (
                                  <span key={ch} title={CHANNEL_META[ch]?.short}>
                                    {CHANNEL_META[ch]?.icon}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded border ${r.cls}`}>{r.label}</span>
                            {sg && <span className={`text-[10px] px-1.5 py-0.5 rounded border ${sg.cls}`}>{sg.label}</span>}
                            {(c.Tags || '')
                              .split(',')
                              .filter(Boolean)
                              .slice(0, 3)
                              .map((t: string) => (
                                <span key={t} className="text-[10px] px-1.5 py-0.5 rounded border border-slate-200 text-slate-500">
                                  #{t}
                                </span>
                              ))}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-amber-700">{c.Points}</td>
                        <td className="px-3 py-2 text-right hidden md:table-cell">{vnd(c.TotalSpent)}</td>
                        <td className="px-3 py-2 text-right hidden md:table-cell">{c.OrderCount}</td>
                        <td className="px-3 py-2 hidden lg:table-cell text-slate-500">{c.LastOrderAt ? fmtDateTime(c.LastOrderAt) : '—'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {selected && (
        <aside className="w-full max-w-sm border-l border-slate-200 bg-white overflow-y-auto fixed inset-y-0 right-0 z-40 shadow-xl lg:static lg:shadow-none">
          <div className="flex justify-end p-2">
            <button onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-700 px-2 text-lg">
              ×
            </button>
          </div>
          <CustomerPanel
            contactId={null}
            contactName={null}
            contactPhone={null}
            customerId={selected}
            refreshKey={refreshKey}
            onLinked={() => load()}
            onCreateOrder={(c) =>
              c &&
              setOrderPrefill({ customerId: c.id, customerName: c.name, phone: c.phone, address: c.address, customerPoints: c.points })
            }
            onOpenThread={(threadId) => {
              try {
                sessionStorage.setItem(OPEN_THREAD_KEY, String(threadId));
              } catch {}
              setActivePage('chat-inbox');
            }}
          />
        </aside>
      )}

      {orderPrefill && (
        <ChatOrderModal
          prefill={orderPrefill}
          onClose={() => setOrderPrefill(null)}
          onCreated={(r) => {
            setOrderPrefill(null);
            if (r.trelloError) toast(`Đã tạo đơn ${r.code} nhưng lỗi Trello: ${r.trelloError}`, 'error');
            else toast(`Đã tạo đơn ${r.code}`, 'success');
            setRefreshKey((k) => k + 1);
            load();
          }}
        />
      )}
    </div>
  );
}
