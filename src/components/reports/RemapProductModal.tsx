'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import { fieldCls, btnPrimary, btnSecondary, Icon } from '@/components/shared/ui';
import { safeHeaderValue, ceilMoney } from '@/lib/utils';
import { normalizeProductName } from '@/lib/productMatch';

interface Suggestion {
  Id: number;
  Code: string;
  Name: string;
  Unit: string;
  Score: number;
}

interface ProductOption {
  Id: number;
  Code: string;
  Name: string;
  Unit: string;
}

interface Conflict {
  Year: number;
  Month: number;
  OrphanQty: number;
  TargetQty: number;
}

type ConflictMode = 'sum' | 'keep_target' | 'use_orphan';

interface Props {
  orphanName: string;
  orphanQty: number;
  orphanUnit: string;
  orphanValue: number;
  suggestions: Suggestion[];
  onClose: () => void;
  onDone: () => void;
}

const qty = (n: number) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

export default function RemapProductModal({ orphanName, orphanQty, orphanUnit, orphanValue, suggestions, onClose, onDone }: Props) {
  const { user, toast, setActivePage } = useApp();
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(suggestions[0]?.Id ?? null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [mode, setMode] = useState<ConflictMode>('sum');
  const [saving, setSaving] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPicks, setAiPicks] = useState<(ProductOption & { confidence: number; reason: string })[] | null>(null);
  const [aiNote, setAiNote] = useState('');

  useEffect(() => {
    fetch('/api/ai/settings')
      .then((r) => r.json())
      .then((d) => setAiOn(!!d.features?.remapSuggest))
      .catch(() => {});
  }, []);

  const askAi = async () => {
    setAiBusy(true);
    setAiNote('');
    try {
      const res = await fetch('/api/reports/inventory/remap/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromName: orphanName, unit: orphanUnit, qty: orphanQty, value: orphanValue }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'AI không gợi ý được');
      setAiPicks(d.picks || []);
      setAiNote(d.noMatch ? d.note || 'AI không thấy sản phẩm nào trùng — có thể cần thêm sản phẩm mới.' : d.note || '');
      if (d.picks?.[0]) {
        setSelectedId(d.picks[0].Id);
        setConflicts(null);
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  useEffect(() => {
    fetch('/api/products')
      .then((r) => r.json())
      .then((d) => setProducts(Array.isArray(d) ? d : d.products || []))
      .catch(() => toast('Không tải được danh mục sản phẩm', 'error'));
  }, [toast]);

  const searchResults = useMemo(() => {
    const q = normalizeProductName(search);
    if (!q) return [];
    return products
      .filter((p) => normalizeProductName(p.Name).includes(q) || (p.Code || '').toLowerCase().includes(search.trim().toLowerCase()))
      .slice(0, 8);
  }, [products, search]);

  const selected =
    suggestions.find((s) => s.Id === selectedId) || aiPicks?.find((p) => p.Id === selectedId) || products.find((p) => p.Id === selectedId) || null;

  const submit = async (conflictMode: ConflictMode | null) => {
    if (!selectedId) return;
    setSaving(true);
    try {
      const userName = user?.FullName || user?.Username || 'system';
      const res = await fetch('/api/reports/inventory/remap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user': safeHeaderValue(userName, 'system'),
          'x-user-role': safeHeaderValue(user?.Role || 'staff', 'staff'),
        },
        body: JSON.stringify({ fromName: orphanName, toProductId: selectedId, conflictMode, currentUser: userName }),
      });
      const data = await res.json();
      if (res.status === 409 && data.conflicts) {
        setConflicts(data.conflicts);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Gán lại thất bại');
      toast(`Đã gán '${orphanName}' → '${selected?.Name}' (${data.openingRows} dòng tồn đầu kỳ, ${data.invoiceLines} dòng chứng từ)`, 'success');
      onDone();
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const option = (p: ProductOption | Suggestion, extra?: React.ReactNode) => (
    <label
      key={p.Id}
      className={`flex items-center gap-2 px-3 py-2 rounded-md border cursor-pointer ${selectedId === p.Id ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-200 hover:bg-slate-50'}`}
    >
      <input
        type="radio"
        checked={selectedId === p.Id}
        onChange={() => {
          setSelectedId(p.Id);
          setConflicts(null);
        }}
        className="accent-[#c8773a]"
      />
      <span className="flex-1">
        <span className="font-medium">{p.Name}</span>
        <span className="ml-2 font-mono text-[11px] text-slate-500">{p.Code || '—'} · {p.Unit}</span>
      </span>
      {extra}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="bg-white rounded-lg shadow-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col text-xs text-slate-800">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Gán lại sản phẩm cho dòng lạc</h2>
          <button onClick={onClose} title="Đóng" className="h-7 w-7 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 flex items-center justify-center">
            <Icon name="x" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500">Tên đang lưu (không có trong danh mục)</div>
            <div className="font-semibold text-slate-900">{orphanName}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Chưa gán mã: {qty(orphanQty)} {orphanUnit} · {ceilMoney(orphanValue).toLocaleString('vi-VN')} ₫
            </div>
          </div>

          {aiOn && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-slate-700">AI gợi ý</div>
                <button onClick={askAi} disabled={aiBusy} className={btnSecondary}>
                  {aiBusy ? 'AI đang xem…' : aiPicks ? 'Hỏi lại AI' : 'Hỏi AI'}
                </button>
              </div>
              {aiPicks?.map((p) =>
                option(
                  p,
                  <span className="text-right max-w-[45%]">
                    <span className={`block text-[10px] font-semibold ${p.confidence >= 80 ? 'text-emerald-700' : p.confidence >= 50 ? 'text-amber-700' : 'text-slate-500'}`}>
                      {p.confidence}% chắc
                    </span>
                    <span className="block text-[10px] text-slate-500">{p.reason}</span>
                  </span>
                )
              )}
              {aiNote && <div className="text-[11px] text-slate-600">{aiNote}</div>}
              {aiPicks && <div className="text-[11px] text-[#a35f2c]">AI có thể nhầm — kiểm tra đúng hàng, đúng đơn vị trước khi gán.</div>}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700">Gợi ý gần giống</div>
            {suggestions.length === 0 ? (
              <div className="text-slate-400">Không có sản phẩm nào gần giống.</div>
            ) : (
              suggestions.map((s) =>
                option(s, <span className="text-[10px] text-slate-500">{Math.round(s.Score * 100)}% giống</span>)
              )
            )}
            <div className="text-[11px] text-[#a35f2c]">Gợi ý chỉ dựa trên chữ trùng nhau — hãy kiểm tra đúng hàng trước khi gán.</div>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700">Hoặc tìm sản phẩm khác</div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Gõ tên hoặc mã sản phẩm..."
              className={fieldCls}
            />
            {searchResults.filter((p) => !suggestions.some((s) => s.Id === p.Id)).map((p) => option(p))}
            <div className="text-[11px] text-slate-500">
              Hàng chưa có trong danh mục?{' '}
              <button onClick={() => setActivePage('products')} className="text-[#c8773a] hover:underline">
                Thêm ở Danh mục SP/NVL
              </button>{' '}
              rồi quay lại gán.
            </div>
          </div>

          {conflicts && (
            <div className="p-3 rounded-md bg-[#fdf6ec] border border-[#e8c9a8] space-y-2">
              <div className="font-semibold text-slate-900">
                &quot;{selected?.Name}&quot; đã có khai báo tồn đầu kỳ trong cùng tháng:
              </div>
              <ul className="list-disc pl-5 text-slate-700">
                {conflicts.map((c) => (
                  <li key={`${c.Year}-${c.Month}`}>
                    Tháng {c.Month}/{c.Year}: dòng đúng tên = <b>{qty(c.TargetQty)}</b>, dòng lạc = <b>{qty(c.OrphanQty)}</b>
                  </li>
                ))}
              </ul>
              <div className="space-y-1">
                {(
                  [
                    ['sum', 'Cộng dồn 2 dòng', 'Hai dòng là 2 phần hàng khác nhau (giữ đơn giá của dòng đúng tên)'],
                    ['keep_target', 'Giữ dòng đúng tên, bỏ dòng lạc', 'Dòng lạc là khai báo trùng'],
                    ['use_orphan', 'Lấy số của dòng lạc', 'Dòng lạc mới là số đúng, thay cho dòng đúng tên'],
                  ] as [ConflictMode, string, string][]
                ).map(([k, label, hint]) => (
                  <label key={k} className="flex items-start gap-2 cursor-pointer">
                    <input type="radio" checked={mode === k} onChange={() => setMode(k)} className="mt-0.5 accent-[#c8773a]" />
                    <span>
                      <span className="font-medium">{label}</span>
                      <span className="block text-[11px] text-slate-500">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">Sẽ sửa khai báo tồn đầu kỳ + chứng từ có tên này, rồi tạo lại lô FIFO.</span>
          <div className="flex gap-2">
            <button onClick={onClose} className={btnSecondary}>
              Huỷ
            </button>
            <button
              onClick={() => submit(conflicts ? mode : null)}
              disabled={!selectedId || saving}
              className={btnPrimary}
            >
              {saving ? 'Đang gán...' : conflicts ? 'Xác nhận gán' : 'Gán lại'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
