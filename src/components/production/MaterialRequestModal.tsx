'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { normalizeProductName } from '@/lib/productMatch';
import { Icon, Modal, btnPrimary, btnSecondary, fieldCls, fmtQty, labelCls, rowIconBtnDanger, textareaCls } from '@/components/shared/ui';
import { PRIORITY_LABELS, Task, priorityCls, toLocalInput } from './taskTypes';

interface Material {
  Id: number;
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  StockQty: number;
}
interface Line {
  m: Material;
  qty: string;
}

/**
 * Báo gọi nguyên liệu: chọn NVL trong danh mục kho + số lượng → việc vào Công việc của Tổ kho (báo đẩy cho kho).
 * Kho bàn giao → người gọi chụp ảnh + xác nhận số lượng → phiếu xuất kho NVL chờ kế toán duyệt.
 */
export default function MaterialRequestModal({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Task | null) => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState(1);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ items: Material[] }>('/api/production/materials')
      .then((d) => setMaterials(d.items))
      .catch((e) => toast('Không tải được danh mục nguyên liệu: ' + (e as Error).message, 'error'));
  }, [api, toast]);

  const results = useMemo(() => {
    const q = normalizeProductName(search);
    if (!q) return [];
    const picked = new Set(lines.map((l) => l.m.Id));
    return materials.filter((m) => !picked.has(m.Id) && normalizeProductName(`${m.Code} ${m.Name}`).includes(q)).slice(0, 12);
  }, [materials, search, lines]);

  const add = (m: Material) => {
    setLines((l) => [...l, { m, qty: '' }]);
    setSearch('');
  };

  const submit = async () => {
    const items = lines.map((l) => ({ productId: l.m.Id, name: l.m.Name, unit: l.m.Unit, qty: Number(l.qty.replace(',', '.')) || 0 }));
    if (!items.length) return toast('Chọn ít nhất 1 nguyên liệu', 'error');
    const bad = items.find((i) => !(i.qty > 0));
    if (bad) return toast(`Nhập số lượng cho "${bad.name}"`, 'error');
    setSaving(true);
    try {
      const d = await api<{ task: Task | null }>('/api/production/tasks', {
        method: 'POST',
        body: { kind: 'material', items, detail: note.trim(), priority, dueAt: due ? new Date(due).toISOString() : null },
      });
      toast(`Đã gửi phiếu gọi nguyên liệu ${d.task?.Code || ''} cho kho`, 'success');
      onCreated(d.task);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Báo gọi nguyên liệu"
      subtitle="Tổ kho nhận phiếu này. Nhận hàng xong bạn chụp ảnh và xác nhận số lượng"
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} disabled={saving || !lines.length} onClick={submit}>
            <Icon name="send" /> {saving ? 'Đang gửi...' : `Gửi kho (${lines.length})`}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4 text-sm">
        <div className="relative">
          <label className={labelCls}>Thêm nguyên liệu</label>
          <input className={fieldCls} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Gõ mã hoặc tên nguyên liệu..." autoFocus />
          {results.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-slate-200 rounded shadow-lg max-h-64 overflow-y-auto">
              {results.map((m) => (
                <button
                  key={m.Id}
                  type="button"
                  onClick={() => add(m)}
                  className="w-full text-left px-3 py-2 hover:bg-[#fdf6ec] flex justify-between gap-3 text-xs"
                >
                  <span>
                    <span className="tabular-nums text-slate-400 mr-1">{m.Code}</span>
                    {m.Name}
                    {m.Category && <span className="text-slate-400"> · {m.Category}</span>}
                  </span>
                  <span className={`tabular-nums ${m.StockQty <= 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                    tồn {fmtQty(m.StockQty)} {m.Unit}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="border border-slate-200 rounded divide-y divide-slate-100">
          {lines.map((l, i) => {
            const q = Number(l.qty.replace(',', '.')) || 0;
            return (
              <div key={l.m.Id} className="px-3 py-2 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="truncate">{l.m.Name}</div>
                  <div className={`text-xs ${q > l.m.StockQty ? 'text-rose-600' : 'text-slate-400'}`}>
                    Tồn kho: {fmtQty(l.m.StockQty)} {l.m.Unit}
                    {q > l.m.StockQty ? ', gọi nhiều hơn tồn' : ''}
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  className={`${fieldCls} !w-28 text-right tabular-nums`}
                  value={l.qty}
                  onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
                  placeholder="SL"
                />
                <span className="w-12 text-xs text-slate-500">{l.m.Unit}</span>
                <button className={rowIconBtnDanger} title="Bỏ" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  <Icon name="trash" />
                </button>
              </div>
            );
          })}
          {!lines.length && <div className="px-3 py-6 text-center text-xs text-slate-400">Chưa chọn nguyên liệu nào</div>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Cần lúc (tuỳ chọn)</label>
            <input type="datetime-local" className={fieldCls} value={due} min={toLocalInput(new Date())} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Mức ưu tiên</label>
            <div className="flex gap-1">
              {[1, 2, 3].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`flex-1 h-8 rounded border text-xs ${priority === p ? priorityCls(p) + ' font-semibold' : 'border-slate-200 text-slate-500'}`}
                >
                  {PRIORITY_LABELS[p]}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <label className={labelCls}>Ghi chú cho kho</label>
          <textarea className={textareaCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: làm 20 gato sinh nhật chiều nay" />
        </div>
      </div>
    </Modal>
  );
}
