'use client';

import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { normalizeProductName, suggestProducts } from '@/lib/productMatch';
import { toLocalDateStr } from '@/lib/utils';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  btnPrimary,
  btnSecondary,
  fmtQty,
  fmtMoney,
  inputCls,
  tdCls,
  thCls,
  theadCls,
} from '@/components/shared/ui';

export interface OpeningStockRow {
  MenuItemId: number;
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  CostPrice: number;
  IsActive: boolean;
  Qty: number;
}

interface ImportIssue {
  row: number;
  text: string;
  suggest?: string;
}

const QTY_HEADERS = ['so luong khai bao', 'khai bao', 'so luong ton', 'ton dau', 'so luong', 'sl', 'ton'];
const CODE_HEADERS = ['ma mon', 'ma', 'ma hang', 'code'];
const NAME_HEADERS = ['ten mon', 'ten', 'ten hang', 'ten san pham', 'name'];

/** Tìm cột theo tên tiêu đề (bỏ dấu, không phân biệt hoa thường) — ưu tiên khớp đúng, rồi khớp chứa. */
function findCol(headers: string[], wanted: string[]): string | null {
  const norm = headers.map((h) => ({ h, n: normalizeProductName(h) }));
  for (const w of wanted) {
    const f = norm.find((x) => x.n === w);
    if (f) return f.h;
  }
  for (const w of wanted) {
    const f = norm.find((x) => x.n.includes(w) && !x.n.includes('hien tai'));
    if (f) return f.h;
  }
  return null;
}

/**
 * Khai báo tồn đầu kho thành phẩm — bắt đầu bán hàng theo tồn (POS + web).
 * Nhập SỐ ĐANG CÓ thực tế từng món (gõ tay hoặc nhập Excel) → server ghi chênh lệch (Kind 'opening').
 */
export default function FgOpeningTab({
  rows,
  canEdit,
  onSaved,
}: {
  rows: OpeningStockRow[];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const fileRef = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<Record<number, string>>({});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [issues, setIssues] = useState<ImportIssue[] | null>(null);

  const activeRows = useMemo(() => rows.filter((r) => r.IsActive || r.Qty !== 0), [rows]);
  const categories = useMemo(() => Array.from(new Set(activeRows.map((r) => r.Category).filter(Boolean))).sort(), [activeRows]);

  const declared = (r: OpeningStockRow): number | null => {
    const v = values[r.MenuItemId];
    if (v === undefined || v.trim() === '') return null;
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  };

  const changes = useMemo(
    () =>
      activeRows
        .map((r) => ({ r, qty: declared(r) }))
        .filter((x): x is { r: OpeningStockRow; qty: number } => x.qty !== null && Math.round((x.qty - x.r.Qty) * 1000) !== 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeRows, values]
  );
  const invalid = changes.filter((c) => !Number.isFinite(c.qty) || c.qty < 0);

  const shown = useMemo(() => {
    const q = normalizeProductName(search);
    const changedIds = new Set(changes.map((c) => c.r.MenuItemId));
    return activeRows.filter(
      (r) =>
        (!category || r.Category === category) &&
        (!onlyChanged || changedIds.has(r.MenuItemId)) &&
        (!q || normalizeProductName(`${r.Code} ${r.Name}`).includes(q))
    );
  }, [activeRows, search, category, onlyChanged, changes]);

  const tracked = rows.filter((r) => r.Qty !== 0).length;
  const totalAfter = changes.reduce((t, c) => t + (Number.isFinite(c.qty) ? (c.qty - c.r.Qty) * c.r.CostPrice : 0), 0);

  const downloadTemplate = () => {
    const data = activeRows.map((r) => ({
      'Mã món': r.Code,
      'Tên món': r.Name,
      'Nhóm': r.Category,
      'ĐVT': r.Unit,
      'Tồn hiện tại': r.Qty,
      'Số lượng khai báo': '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 18 }, { wch: 8 }, { wch: 13 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TonDauThanhPham');
    XLSX.writeFile(wb, `Mau_Khai_Bao_Ton_Thanh_Pham_${toLocalDateStr(new Date())}.xlsx`);
  };

  const importFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
      if (!data.length) throw new Error('File không có dòng dữ liệu');
      const headers = Object.keys(data[0]);
      const qtyCol = findCol(headers, QTY_HEADERS);
      const codeCol = findCol(headers, CODE_HEADERS);
      const nameCol = findCol(headers, NAME_HEADERS);
      if (!qtyCol) throw new Error('Không thấy cột "Số lượng khai báo" trong file');
      if (!codeCol && !nameCol) throw new Error('Không thấy cột "Mã món" hoặc "Tên món" trong file');

      const byCode = new Map(rows.filter((r) => r.Code).map((r) => [r.Code.trim().toLowerCase(), r]));
      const byName = new Map(rows.map((r) => [normalizeProductName(r.Name), r]));
      const next: Record<number, string> = {};
      const errs: ImportIssue[] = [];
      let used = 0;
      data.forEach((d, i) => {
        const rowNo = i + 2;
        const rawQty = String(d[qtyCol] ?? '').trim();
        if (rawQty === '') return; // dòng không khai → bỏ qua
        const code = codeCol ? String(d[codeCol] ?? '').trim() : '';
        const name = nameCol ? String(d[nameCol] ?? '').trim() : '';
        const item = (code && byCode.get(code.toLowerCase())) || (name && byName.get(normalizeProductName(name))) || null;
        if (!item) {
          const sug = name ? suggestProducts(name, rows, 1)[0]?.item.Name : undefined;
          errs.push({ row: rowNo, text: `Không khớp món trong Menu bán: ${[code, name].filter(Boolean).join(' · ')}`, suggest: sug });
          return;
        }
        const qty = Number(rawQty.replace(',', '.'));
        if (!Number.isFinite(qty) || qty < 0) {
          errs.push({ row: rowNo, text: `${item.Name}: số lượng "${rawQty}" không hợp lệ` });
          return;
        }
        if (next[item.MenuItemId] !== undefined) errs.push({ row: rowNo, text: `${item.Name}: trùng dòng — lấy số của dòng sau` });
        next[item.MenuItemId] = String(qty);
        used++;
      });
      setValues((v) => ({ ...v, ...next }));
      setOnlyChanged(true);
      setIssues(errs);
      toast(`Đã đọc ${used} món từ Excel${errs.length ? `, ${errs.length} dòng lỗi` : ''} — kiểm tra rồi bấm Lưu khai báo`, errs.length ? 'error' : 'success');
    } catch (e) {
      toast('Lỗi đọc file: ' + (e as Error).message, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ changed: number }>('/api/finished-goods/opening', {
        method: 'POST',
        body: { lines: changes.map((c) => ({ menuItemId: c.r.MenuItemId, qty: c.qty })), note },
      });
      toast(`Đã khai báo tồn cho ${r.changed} món`, 'success');
      setValues({});
      setNote('');
      setOnlyChanged(false);
      setIssues(null);
      setConfirm(false);
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="px-4 py-2 bg-[#fdf6ec] border-b border-slate-200 text-xs text-slate-700 flex flex-wrap items-center gap-2">
        <Icon name="info" />
        <span>
          Nhập <b>số đang có thực tế</b> của từng món (không phải số cộng thêm). Món đã khai báo sẽ được POS và web bán theo tồn, hết thì báo
          “Hết”. Để trống = không đổi. Đồ uống pha tại chỗ không cần khai báo.
        </span>
      </div>

      <KpiGrid cols={4}>
        <Kpi label="Món đang theo dõi tồn" value={tracked} hint={`/ ${activeRows.length} món đang bán`} />
        <Kpi label="Món sẽ thay đổi" value={changes.length} active={onlyChanged} onClick={() => setOnlyChanged((v) => !v)} />
        <Kpi label="Chênh lệch giá trị (giá vốn)" value={`${fmtMoney(totalAfter)}đ`} />
        <Kpi label="Dòng Excel lỗi" value={issues?.length ?? 0} />
      </KpiGrid>

      <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2">
        <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Tất cả nhóm</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã, tên món..." />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className={btnSecondary} onClick={downloadTemplate}>
            <Icon name="download" /> Tải file mẫu
          </button>
          {canEdit && (
            <>
              <button className={btnSecondary} onClick={() => fileRef.current?.click()}>
                <Icon name="upload" /> Nhập từ Excel
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
              />
              {changes.length > 0 && (
                <button className={btnSecondary} onClick={() => (setValues({}), setIssues(null), setOnlyChanged(false))}>
                  Bỏ thay đổi
                </button>
              )}
              <button className={btnPrimary} disabled={!changes.length || invalid.length > 0} onClick={() => setConfirm(true)}>
                <Icon name="save" /> Lưu khai báo ({changes.length})
              </button>
            </>
          )}
        </div>
      </div>

      {issues && issues.length > 0 && (
        <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 max-h-32 overflow-y-auto">
          {issues.map((x, i) => (
            <div key={i}>
              Dòng {x.row}: {x.text}
              {x.suggest && <span className="text-rose-600"> — gần giống “{x.suggest}”?</span>}
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-auto">
        <table className="w-full text-[13px]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} text-left`}>Mã</th>
              <th className={`${thCls} text-left`}>Tên món</th>
              <th className={`${thCls} text-left`}>ĐVT</th>
              <th className={`${thCls} text-right`}>Tồn hiện tại</th>
              <th className={`${thCls} text-right w-40`}>Số lượng khai báo</th>
              <th className={`${thCls} text-right`}>Chênh lệch</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {shown.map((r) => {
              const q = declared(r);
              const bad = q !== null && (!Number.isFinite(q) || q < 0);
              const diff = q !== null && !bad ? q - r.Qty : 0;
              return (
                <tr key={r.MenuItemId} className={q !== null && diff !== 0 ? 'bg-[#fdf6ec]' : ''}>
                  <td className={`${tdCls} tabular-nums text-slate-500`}>{r.Code}</td>
                  <td className={tdCls}>
                    {r.Name}
                    {r.Category && <span className="block text-xs text-slate-500">{r.Category}</span>}
                  </td>
                  <td className={tdCls}>{r.Unit}</td>
                  <td className={`${tdCls} text-right tabular-nums ${r.Qty < 0 ? 'text-rose-600' : ''}`}>{fmtQty(r.Qty)}</td>
                  <td className={`${tdCls} text-right`}>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      disabled={!canEdit}
                      value={values[r.MenuItemId] ?? ''}
                      placeholder={fmtQty(r.Qty)}
                      onChange={(e) => setValues((v) => ({ ...v, [r.MenuItemId]: e.target.value }))}
                      className={`${inputCls} w-28 text-right tabular-nums ${bad ? '!border-rose-500' : ''}`}
                    />
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>
                    {q === null || bad ? (
                      bad ? (
                        <Badge tone="red">Sai số</Badge>
                      ) : (
                        ''
                      )
                    ) : diff === 0 ? (
                      <span className="text-slate-500">không đổi</span>
                    ) : (
                      <span className={diff > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                        {diff > 0 ? '+' : ''}
                        {fmtQty(diff)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  Không có món phù hợp
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {confirm && (
        <Modal
          title="Lưu khai báo tồn đầu kho thành phẩm"
          subtitle={`${changes.length} món thay đổi`}
          onClose={() => setConfirm(false)}
          footer={
            <>
              <button className={btnSecondary} onClick={() => setConfirm(false)}>
                Huỷ
              </button>
              <button className={btnPrimary} disabled={saving} onClick={save}>
                <Icon name="save" /> {saving ? 'Đang lưu...' : 'Xác nhận lưu'}
              </button>
            </>
          }
        >
          <div className="p-5 space-y-3 text-sm">
            <div className="max-h-60 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100 text-xs">
              {changes.map((c) => (
                <div key={c.r.MenuItemId} className="px-3 py-1.5 flex justify-between gap-3">
                  <span>{c.r.Name}</span>
                  <span className="tabular-nums">
                    {fmtQty(c.r.Qty)} → <b>{fmtQty(c.qty)}</b>
                  </span>
                </div>
              ))}
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Ghi chú (tuỳ chọn)</label>
              <input
                className={`${inputCls} w-full`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: Khai báo tồn đầu ngày bắt đầu bán theo kho"
              />
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
