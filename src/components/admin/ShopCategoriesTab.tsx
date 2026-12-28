'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, btnPrimary, btnSecondary, inputCls, rowIconBtn, tdCls, thCls, theadCls } from '@/components/shared/ui';

interface ItemLite {
  id: number;
  category: string;
  hidden: boolean;
  available: number;
  imageUrl: string | null;
}

/**
 * Danh mục cửa hàng online: sắp thứ tự (ShopSettings.categoryOrder), đổi tên (đổi cho mọi món, dùng chung POS),
 * thêm danh mục mới (rồi chuyển món sang ở tab Sản phẩm).
 */
export default function ShopCategoriesTab({
  items,
  order,
  canEdit,
  onChanged,
}: {
  items: ItemLite[];
  order: string[];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();

  const initial = useMemo(() => {
    const all = Array.from(new Set(items.map((i) => i.category)));
    return [...order, ...all.filter((c) => !order.includes(c)).sort()];
  }, [items, order]);

  const [list, setList] = useState<string[]>(initial);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [newName, setNewName] = useState('');

  useEffect(() => setList(initial), [initial]);

  const stats = useMemo(() => {
    const m = new Map<string, { total: number; online: number; inStock: number; noImage: number }>();
    for (const i of items) {
      const s = m.get(i.category) || { total: 0, online: 0, inStock: 0, noImage: 0 };
      s.total++;
      if (!i.hidden) {
        s.online++;
        if (i.available > 0) s.inStock++;
        if (!i.imageUrl) s.noImage++;
      }
      m.set(i.category, s);
    }
    return m;
  }, [items]);

  const dirty = JSON.stringify(list) !== JSON.stringify(initial);

  const move = (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    const n = [...list];
    [n[idx], n[j]] = [n[j], n[idx]];
    setList(n);
  };

  const saveOrder = async (next = list) => {
    setSaving(true);
    try {
      await api('/api/shop-admin/categories', { method: 'PUT', body: { order: next } });
      toast('Đã lưu thứ tự danh mục', 'success');
      onChanged();
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const rename = async (from: string) => {
    const to = editText.replace(/\s+/g, ' ').trim();
    if (!to || to === from) {
      setEditing(null);
      return;
    }
    const merge = list.includes(to);
    if (merge && !confirm(`Danh mục "${to}" đã có. Gộp toàn bộ món của "${from}" vào "${to}"?`)) return;
    setSaving(true);
    try {
      const r = await api<{ updated: number }>('/api/shop-admin/categories', { method: 'POST', body: { action: 'rename', from, to } });
      // Lưu luôn thứ tự đang thấy (kể cả chỗ vừa kéo chưa lưu) để danh mục giữ đúng vị trí
      await api('/api/shop-admin/categories', { method: 'PUT', body: { order: merge ? list.filter((c) => c !== from) : list.map((c) => (c === from ? to : c)) } });
      toast(merge ? `Đã gộp ${r.updated} món vào "${to}"` : `Đã đổi tên danh mục (${r.updated} món)`, 'success');
      setEditing(null);
      onChanged();
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const addCategory = async () => {
    const name = newName.replace(/\s+/g, ' ').trim();
    if (!name) return;
    if (list.includes(name)) {
      toast('Danh mục đã có', 'error');
      return;
    }
    const next = [...list, name];
    setList(next);
    setNewName('');
    await saveOrder(next);
  };

  const removeEmpty = async (name: string) => {
    const next = list.filter((c) => c !== name);
    setList(next);
    await saveOrder(next);
  };

  return (
    <div className="flex-1 overflow-auto custom-scrollbar">
      <div className="max-w-3xl mx-auto p-4 space-y-3">
        <p className="text-xs text-slate-500">
          Thứ tự ở đây là thứ tự các tab danh mục trên cửa hàng online. Đổi tên danh mục áp dụng cho mọi món trong danh mục (cả Menu bán / POS). Chuyển món sang danh mục khác ở tab
          Sản phẩm trên web (bấm vào tên danh mục dưới tên món).
        </p>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full min-w-[36rem] text-[13px]">
            <thead className={theadCls}>
              <tr>
                <th className={thCls + ' text-left w-10'}>#</th>
                <th className={thCls + ' text-left'}>Danh mục</th>
                <th className={thCls + ' text-right'} title="Món đang hiện trên web / tổng số món">Hiện trên web</th>
                <th className={thCls + ' text-right'}>Còn hàng</th>
                <th className={thCls + ' text-right'}>Chưa có ảnh</th>
                {canEdit && <th className={thCls + ' w-28'} />}
              </tr>
            </thead>
            <tbody>
              {list.map((c, idx) => {
                const s = stats.get(c) || { total: 0, online: 0, inStock: 0, noImage: 0 };
                return (
                  <tr key={c} className={`border-t border-slate-100 ${s.online === 0 ? 'text-slate-400' : ''}`}>
                    <td className={tdCls + ' tabular-nums text-slate-400'}>{idx + 1}</td>
                    <td className={tdCls}>
                      {editing === c ? (
                        <input
                          autoFocus
                          className={inputCls + ' h-7'}
                          value={editText}
                          disabled={saving}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') rename(c);
                            if (e.key === 'Escape') setEditing(null);
                          }}
                          onBlur={() => !saving && setEditing(null)}
                        />
                      ) : (
                        <span className={s.online ? 'font-medium text-slate-800' : ''}>{c}</span>
                      )}
                    </td>
                    <td className={tdCls + ' text-right tabular-nums'}>
                      {s.online}
                      <span className="text-slate-400">/{s.total}</span>
                    </td>
                    <td className={tdCls + ' text-right tabular-nums'}>{s.inStock || '—'}</td>
                    <td className={`${tdCls} text-right tabular-nums ${s.noImage ? 'text-amber-700' : ''}`}>{s.noImage || '—'}</td>
                    {canEdit && (
                      <td className={tdCls + ' text-right whitespace-nowrap'}>
                        <button className={rowIconBtn} disabled={saving || idx === 0} onClick={() => move(idx, -1)} title="Lên">
                          <span className="inline-block rotate-180">▾</span>
                        </button>
                        <button className={rowIconBtn} disabled={saving || idx === list.length - 1} onClick={() => move(idx, 1)} title="Xuống">
                          ▾
                        </button>
                        <button
                          className={rowIconBtn}
                          disabled={saving}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setEditing(c);
                            setEditText(c);
                          }}
                          title="Đổi tên"
                        >
                          <Icon name="edit" />
                        </button>
                        {s.total === 0 && (
                          <button className={rowIconBtn} disabled={saving} onClick={() => removeEmpty(c)} title="Bỏ danh mục trống">
                            <Icon name="trash" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={inputCls + ' w-60'}
              placeholder="Tên danh mục mới"
              value={newName}
              disabled={saving}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addCategory()}
            />
            <button className={btnSecondary} disabled={saving || !newName.trim()} onClick={addCategory}>
              <Icon name="plus" /> Thêm danh mục
            </button>
            <div className="ml-auto flex gap-2">
              <button className={btnSecondary} disabled={!dirty || saving} onClick={() => setList(initial)}>
                Huỷ
              </button>
              <button className={btnPrimary} disabled={!dirty || saving} onClick={() => saveOrder()}>
                <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu thứ tự'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
