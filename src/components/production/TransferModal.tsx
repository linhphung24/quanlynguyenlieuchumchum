'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { normalizeProductName } from '@/lib/productMatch';
import { Icon, Modal, btnPrimary, btnSecondary, fieldCls, fmtQty, labelCls, rowIconBtnDanger, textareaCls } from '@/components/shared/ui';
import { Task, toLocalInput } from './taskTypes';

interface MenuItem {
  id: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  stock?: number;
}
interface Line {
  m: MenuItem;
  qty: string;
}
interface StoreOpt {
  Id: number;
  Name: string;
  Kind: 'store' | 'production';
}

/**
 * Lập phiếu chuyển hàng thành phẩm giữa 2 kho (xưởng → cửa hàng). KHÔNG giấy tờ: phiếu là 1 việc trên app —
 * kho đi soạn + chụp ảnh xuất hàng, cửa hàng đến đếm số thực nhận + chụp ảnh. Lịch sử in được khi cần.
 */
export default function TransferModal({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Task | null) => void }) {
  const { toast, storeId } = useApp();
  const api = useChatApi();
  const [allStores, setAllStores] = useState<StoreOpt[]>([]);
  const [fromId, setFromId] = useState<number>(0);
  const [toId, setToId] = useState<number>(0);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Kho nhận có thể là cửa hàng mình không được phân quyền (xưởng chuyển ra) → lấy danh sách mọi cửa hàng đang dùng
  useEffect(() => {
    Promise.all([
      api<{ stores: (StoreOpt & { IsActive: boolean })[] }>('/api/stores?manage=1').catch(() => null),
      api<{ stores: StoreOpt[] }>('/api/stores'),
    ])
      .then(([all, mine]) => {
        const list = (all?.stores.filter((s) => s.IsActive) as StoreOpt[] | undefined) || mine.stores;
        setAllStores(list);
        const prod = list.find((s) => s.Kind === 'production');
        const from = mine.stores.find((s) => s.Id === storeId) || prod || mine.stores[0];
        setFromId(from?.Id || 0);
        setToId(list.find((s) => s.Kind === 'store' && s.Id !== from?.Id)?.Id || 0);
      })
      .catch((e) => toast('Không tải được danh sách cửa hàng: ' + (e as Error).message, 'error'));
  }, [api, toast, storeId]);

  useEffect(() => {
    if (!fromId) return;
    api<{ items: MenuItem[] }>(`/api/production/menu-items?stockOf=${fromId}`)
      .then((d) => {
        setItems(d.items);
        // Cập nhật tồn của các dòng đã chọn theo kho đi mới
        const byId = new Map(d.items.map((i) => [i.id, i]));
        setLines((ls) => ls.map((l) => ({ ...l, m: byId.get(l.m.id) || l.m })));
      })
      .catch((e) => toast('Không tải được Menu bán: ' + (e as Error).message, 'error'));
  }, [api, toast, fromId]);

  const results = useMemo(() => {
    const q = normalizeProductName(search);
    if (!q) return [];
    const picked = new Set(lines.map((l) => l.m.id));
    return items.filter((m) => !picked.has(m.id) && normalizeProductName(`${m.code} ${m.name}`).includes(q)).slice(0, 12);
  }, [items, search, lines]);

  const add = (m: MenuItem) => {
    setLines((l) => [...l, { m, qty: '' }]);
    setSearch('');
  };

  // Thêm nhanh mọi món đang còn tồn ở kho đi
  const addAllInStock = () => {
    const picked = new Set(lines.map((l) => l.m.id));
    const more = items.filter((m) => !picked.has(m.id) && (m.stock ?? 0) > 0).map((m) => ({ m, qty: '' }));
    if (!more.length) return toast('Kho đi không còn món nào có tồn', 'info');
    setLines((l) => [...l, ...more]);
  };

  const submit = async () => {
    if (!fromId || !toId) return toast('Chọn kho đi và kho đến', 'error');
    if (fromId === toId) return toast('Kho đi và kho đến phải khác nhau', 'error');
    const payload = lines
      .map((l) => ({ menuItemId: l.m.id, name: l.m.name, unit: l.m.unit, qty: Number(l.qty.replace(',', '.')) || 0 }))
      .filter((i) => i.qty > 0);
    if (!payload.length) return toast('Nhập số lượng ít nhất 1 món', 'error');
    const over = lines.filter((l) => (Number(l.qty.replace(',', '.')) || 0) > (l.m.stock ?? 0));
    if (over.length && !window.confirm(`${over.length} món chuyển nhiều hơn tồn kho đi (${over.map((l) => l.m.name).join(', ')}). Vẫn tạo phiếu?`)) return;
    setSaving(true);
    try {
      const d = await api<{ task: Task | null }>('/api/production/tasks', {
        method: 'POST',
        body: {
          kind: 'transfer',
          fromStoreId: fromId,
          storeId: toId,
          items: payload,
          detail: note.trim(),
          dueAt: due ? new Date(due).toISOString() : null,
        },
      });
      toast(`Đã tạo phiếu chuyển hàng ${d.task?.Code || ''}`, 'success');
      onCreated(d.task);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const fromName = allStores.find((s) => s.Id === fromId)?.Name || '';
  return (
    <Modal
      title="Chuyển hàng giữa các kho"
      subtitle="Không cần phiếu giấy — kho đi chụp ảnh xuất hàng, cửa hàng nhận đếm số + chụp ảnh trên điện thoại"
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} disabled={saving || !lines.length} onClick={submit}>
            <Icon name="truck" /> {saving ? 'Đang tạo...' : `Tạo phiếu chuyển (${lines.length})`}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Kho đi</label>
            <select className={fieldCls} value={fromId} onChange={(e) => setFromId(Number(e.target.value))}>
              {allStores.map((s) => (
                <option key={s.Id} value={s.Id}>
                  {s.Name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Kho đến (cửa hàng nhận)</label>
            <select className={fieldCls} value={toId} onChange={(e) => setToId(Number(e.target.value))}>
              <option value={0}>— Chọn cửa hàng —</option>
              {allStores
                .filter((s) => s.Kind === 'store' && s.Id !== fromId)
                .map((s) => (
                  <option key={s.Id} value={s.Id}>
                    {s.Name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div className="relative">
          <div className="flex items-end justify-between gap-2 mb-1">
            <label className={labelCls + ' !mb-0'}>Thêm món</label>
            <button type="button" className="text-xs text-[#c8773a] hover:underline" onClick={addAllInStock}>
              Thêm mọi món còn tồn ở {fromName}
            </button>
          </div>
          <input className={fieldCls} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Gõ mã hoặc tên món..." autoFocus />
          {results.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-slate-200 rounded shadow-lg max-h-64 overflow-y-auto">
              {results.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => add(m)}
                  className="w-full text-left px-3 py-2 hover:bg-[#fdf6ec] flex justify-between gap-3 text-xs"
                >
                  <span>
                    <span className="font-mono text-slate-400 mr-1">{m.code}</span>
                    {m.name}
                    {m.category && <span className="text-slate-400"> · {m.category}</span>}
                  </span>
                  <span className={`font-mono ${(m.stock ?? 0) <= 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                    tồn {fmtQty(m.stock ?? 0)} {m.unit}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="border border-slate-200 rounded divide-y divide-slate-100 max-h-[40vh] overflow-y-auto">
          {lines.map((l, i) => {
            const q = Number(l.qty.replace(',', '.')) || 0;
            const stock = l.m.stock ?? 0;
            return (
              <div key={l.m.id} className="px-3 py-2 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="truncate">{l.m.name}</div>
                  <div className={`text-[11px] ${q > stock ? 'text-rose-600' : 'text-slate-400'}`}>
                    Tồn ở {fromName}: {fmtQty(stock)} {l.m.unit}
                    {q > stock ? ' — chuyển nhiều hơn tồn' : ''}
                  </div>
                </div>
                <button type="button" className="text-[11px] text-slate-500 hover:text-slate-800" onClick={() => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: String(Math.max(0, stock)) } : x)))}>
                  Hết
                </button>
                <input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  className={`${fieldCls} !w-24 text-right font-mono`}
                  value={l.qty}
                  onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
                  placeholder="SL"
                />
                <span className="w-12 text-xs text-slate-500">{l.m.unit}</span>
                <button className={rowIconBtnDanger} title="Bỏ" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  <Icon name="trash" />
                </button>
              </div>
            );
          })}
          {!lines.length && <div className="px-3 py-6 text-center text-xs text-slate-400">Chưa chọn món nào</div>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Giao trước (tuỳ chọn)</label>
            <input type="datetime-local" className={fieldCls} value={due} min={toLocalInput(new Date())} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Ghi chú</label>
            <textarea className={textareaCls} rows={1} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: chuyến sáng" />
          </div>
        </div>
      </div>
    </Modal>
  );
}
