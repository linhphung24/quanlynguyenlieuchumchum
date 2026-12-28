'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { CHANNEL_META, Channel, OPEN_THREAD_KEY, RANK_META, SEGMENT_META, fmtDateTime, initialsOf, useChatApi, vnd } from './chatClient';
import CustomerPanel from './CustomerPanel';
import ChatOrderModal, { OrderPrefill } from './ChatOrderModal';
import { btnIcon, Icon, Kpi, KpiGrid, SearchInput, selectedRowCls, Spinner, theadCls, thCls } from '@/components/shared/ui';

const SEGMENT_HINT: Record<string, string> = {
  vip: 'Hạng VIP / Kim cương',
  loyal: 'Từ 3 đơn hoàn thành',
  new: 'Mới mua 1 đến 2 đơn',
  at_risk: 'Hơn 60 ngày chưa quay lại',
  lead: 'Đã nhắn, chưa mua',
};

const selectCls = 'h-9 px-2.5 rounded-lg border border-[#ddd0c1] bg-white text-[13px] text-[#1a0f07] focus:outline-none focus:border-[#c8773a]';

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
        {/* Bộ lọc */}
        <div className="px-3 md:px-4 py-3 bg-white border-b border-[#e6dccf] flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Tên, SĐT, mã KH…" className="w-60" />
          <select className={selectCls} value={rank} onChange={(e) => setRank(e.target.value)}>
            <option value="">Mọi hạng</option>
            {Object.entries(RANK_META).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>
          <select className={selectCls} value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">Mọi kênh</option>
            {(Object.keys(CHANNEL_META) as Channel[]).map((c) => (
              <option key={c} value={c}>
                {CHANNEL_META[c].short}
              </option>
            ))}
          </select>
          <select className={selectCls} value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Mọi thẻ</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </div>

        {/* Bảng */}
        <div className="flex-1 overflow-auto pb-4">
          <div className="pt-3">
          <KpiGrid cols={6}>
            <Kpi label="Tất cả khách" value={totalAll} active={segment === ''} onClick={() => setSegment('')} />
            {Object.entries(SEGMENT_META).map(([k, m]) => (
              <Kpi
                key={k}
                label={m.label}
                value={segmentCounts[k] || 0}
                hint={SEGMENT_HINT[k]}
                variant={k === 'at_risk' && segmentCounts[k] ? 'warn' : 'plain'}
                active={segment === k}
                onClick={() => setSegment(segment === k ? '' : k)}
              />
            ))}
          </KpiGrid>
          </div>
          <div className="mx-3 md:mx-4 bg-white rounded-2xl overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} text-left`}>Khách hàng</th>
                  <th className={`${thCls} text-left`}>Phân loại</th>
                  <th className={`${thCls} text-right`}>Điểm</th>
                  <th className={`${thCls} text-right hidden md:table-cell`}>Đã chi</th>
                  <th className={`${thCls} text-right hidden md:table-cell`}>Số đơn</th>
                  <th className={`${thCls} text-left hidden lg:table-cell`}>Mua gần nhất</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-slate-500">
                      <Spinner label="Đang tải khách hàng" />
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-slate-500">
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
                        className={`border-t border-slate-100 cursor-pointer ${selected === c.Id ? selectedRowCls : 'hover:bg-[#faf6f1]'}`}
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            {c.AvatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={c.AvatarUrl} alt="" className="w-8 h-8 rounded-full object-cover" />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-xs font-bold">{initialsOf(c.Name)}</div>
                            )}
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[#1a0f07] truncate">{c.Name}</div>
                              <div className="text-xs text-slate-500 whitespace-nowrap">
                                {c.CustomerCode} · {c.Phone}
                                {(c.Channels || []).length > 0 && ` · ${(c.Channels as Channel[]).map((ch) => CHANNEL_META[ch]?.short).filter(Boolean).join(', ')}`}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <span className={`text-xs px-1.5 py-0.5 rounded border ${r.cls}`}>{r.label}</span>
                            {sg && sg.label !== r.label && <span className={`text-xs px-1.5 py-0.5 rounded border ${sg.cls}`}>{sg.label}</span>}
                            {(c.Tags || '')
                              .split(',')
                              .filter(Boolean)
                              .slice(0, 3)
                              .map((t: string) => (
                                <span key={t} className="text-xs px-1.5 py-0.5 rounded border border-slate-200 text-slate-500">
                                  #{t}
                                </span>
                              ))}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-bold">{c.Points}</td>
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
        <aside className="w-full max-w-sm border-l border-slate-200 bg-white overflow-y-auto fixed inset-y-0 right-0 z-40 shadow-xl xl:static xl:shadow-none xl:w-96">
          <div className="sticky top-0 z-10 bg-white flex items-center justify-between pl-4 pr-2 py-2 border-b border-[#e6dccf]">
            <span className="text-base font-extrabold text-[#1a0f07]">Hồ sơ khách</span>
            <button onClick={() => setSelected(null)} className={btnIcon} aria-label="Đóng hồ sơ">
              <Icon name="x" />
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
