'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Modal,
  SearchInput,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  inputCls,
  labelCls,
  rowIconBtn,
  rowIconBtnDanger,
  selectedRowCls,
  textareaCls,
} from '@/components/shared/ui';

interface Size {
  id: string;
  label: string;
  note: string;
  price: number;
}
interface Category {
  Id: number;
  Name: string;
  Description: string | null;
  ImageUrl: string | null;
  SortOrder: number;
  IsActive: boolean;
  DesignCount: number;
}
interface Design {
  Id: number;
  CategoryId: number | null;
  Code: string | null;
  Name: string;
  Description: string | null;
  Images: string[];
  Sizes: Size[];
  Flavors: string[];
  LeadDays: number | null;
  AllowMessage: boolean;
  SortOrder: number;
  IsActive: boolean;
  IsFeatured: boolean;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

interface DesignForm {
  id: number | null;
  categoryId: number | '';
  code: string;
  name: string;
  description: string;
  images: string[];
  sizes: { id: string; label: string; note: string; price: string }[];
  flavors: string;
  leadDays: string;
  allowMessage: boolean;
  isFeatured: boolean;
  isActive: boolean;
  sortOrder: string;
}

const UNCAT = -1;
const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString('vi-VN')}k` : fmtMoney(n));

function toForm(d: Design | null, categoryId: number | ''): DesignForm {
  return {
    id: d?.Id ?? null,
    categoryId: d ? d.CategoryId ?? '' : categoryId,
    code: d?.Code || '',
    name: d?.Name || '',
    description: d?.Description || '',
    images: d?.Images || [],
    sizes: d?.Sizes.length
      ? d.Sizes.map((s) => ({ id: s.id, label: s.label, note: s.note, price: String(s.price) }))
      : [
          { id: '', label: '16cm', note: '4–6 người', price: '' },
          { id: '', label: '20cm', note: '8–10 người', price: '' },
        ],
    flavors: (d?.Flavors || []).join('\n'),
    leadDays: d?.LeadDays == null ? '' : String(d.LeadDays),
    allowMessage: d ? d.AllowMessage : true,
    isFeatured: d?.IsFeatured || false,
    isActive: d ? d.IsActive : true,
    sortOrder: String(d?.SortOrder ?? 0),
  };
}

/**
 * Bánh đặt theo mẫu (trang khách /dat-banh): danh mục tự đặt (bánh cưới, bánh trẻ em...) + mẫu bánh có giá theo size.
 * Không dính Menu bán / kho thành phẩm — bánh làm mới theo từng đơn.
 */
export default function ShopCakesTab({ canEdit, defaultLeadDays }: { canEdit: boolean; defaultLeadDays: number }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [cats, setCats] = useState<Category[] | null>(null);
  const [designs, setDesigns] = useState<Design[]>([]);
  const [catId, setCatId] = useState<number | null>(null); // null = tất cả
  const [search, setSearch] = useState('');
  const [catForm, setCatForm] = useState<{ id: number | null; name: string; description: string; isActive: boolean } | null>(null);
  const [form, setForm] = useState<DesignForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ categories: Category[]; designs: Design[] }>('/api/shop-admin/cakes');
      setCats(r.categories);
      setDesigns(r.designs);
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
      setCats([]);
    }
  }, [api, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const post = async (body: Record<string, unknown>, ok?: string) => {
    setBusy(true);
    try {
      await api('/api/shop-admin/cakes', { method: 'POST', body });
      if (ok) toast(ok, 'success');
      await load();
      return true;
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const catName = useMemo(() => new Map((cats || []).map((c) => [c.Id, c.Name])), [cats]);
  const uncatCount = designs.filter((d) => d.CategoryId == null).length;
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return designs.filter((d) => {
      if (catId === UNCAT && d.CategoryId != null) return false;
      if (catId != null && catId !== UNCAT && d.CategoryId !== catId) return false;
      return !q || `${d.Code || ''} ${d.Name}`.toLowerCase().includes(q);
    });
  }, [designs, catId, search]);

  const moveCat = async (idx: number, dir: -1 | 1) => {
    if (!cats) return;
    const list = [...cats];
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    [list[idx], list[j]] = [list[j], list[idx]];
    setCats(list);
    await post({ action: 'reorder_categories', ids: list.map((c) => c.Id) });
  };

  const uploadImages = async (files: FileList | null) => {
    if (!files?.length || !form) return;
    const list = Array.from(files).slice(0, Math.max(0, 12 - form.images.length));
    setUploading(list.length);
    for (const f of list) {
      try {
        const fd = new FormData();
        fd.append('photo', f);
        const r = await api<{ url: string }>('/api/shop-admin/cakes/photo', { method: 'POST', body: fd });
        setForm((p) => (p ? { ...p, images: [...p.images, r.url] } : p));
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, 'error');
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const saveDesign = async () => {
    if (!form) return;
    if (form.name.trim().length < 2) return toast('Nhập tên mẫu bánh', 'error');
    const sizes = form.sizes
      .filter((s) => s.label.trim())
      .map((s) => ({ id: s.id, label: s.label.trim(), note: s.note.trim(), price: Number(String(s.price).replace(/[^\d]/g, '')) }));
    if (!sizes.length) return toast('Cần ít nhất 1 size kèm giá', 'error');
    const bad = sizes.find((s) => !(s.price > 0));
    if (bad) return toast(`Size "${bad.label}": nhập giá`, 'error');
    const ok = await post(
      {
        action: 'save_design',
        id: form.id,
        categoryId: form.categoryId || null,
        code: form.code,
        name: form.name,
        description: form.description,
        images: form.images,
        sizes,
        flavors: form.flavors.split(/\n|,/).map((x) => x.trim()).filter(Boolean),
        leadDays: form.leadDays === '' ? null : Number(form.leadDays),
        allowMessage: form.allowMessage,
        isFeatured: form.isFeatured,
        isActive: form.isActive,
        sortOrder: Number(form.sortOrder) || 0,
      },
      form.id ? 'Đã lưu mẫu bánh' : 'Đã thêm mẫu bánh'
    );
    if (ok) setForm(null);
  };

  const setF = <K extends keyof DesignForm>(key: K, v: DesignForm[K]) => setForm((p) => (p ? { ...p, [key]: v } : p));
  const setSize = (i: number, key: 'label' | 'note' | 'price', v: string) =>
    setForm((p) => (p ? { ...p, sizes: p.sizes.map((s, j) => (j === i ? { ...s, [key]: v } : s)) } : p));

  if (!cats) return <Spinner />;

  return (
    <div className="flex-1 min-h-0 flex flex-col md:flex-row">
      {/* Danh mục */}
      <aside className="md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 bg-white flex flex-col min-h-0">
        <div className="px-3 py-2 flex items-center justify-between border-b border-slate-100">
          <span className="text-[11px] uppercase tracking-wide text-slate-500">Danh mục bánh đặt</span>
          {canEdit && (
            <button className={rowIconBtn} title="Thêm danh mục" onClick={() => setCatForm({ id: null, name: '', description: '', isActive: true })}>
              <Icon name="plus" />
            </button>
          )}
        </div>
        <ul className="flex-1 overflow-auto custom-scrollbar text-xs max-h-56 md:max-h-none">
          <li>
            <button onClick={() => setCatId(null)} className={`w-full text-left px-3 py-2 flex justify-between hover:bg-slate-50 ${catId === null ? selectedRowCls : ''}`}>
              <span>Tất cả mẫu</span>
              <span className="text-slate-400">{designs.length}</span>
            </button>
          </li>
          {cats.map((c, i) => (
            <li key={c.Id} className={`group flex items-center hover:bg-slate-50 ${catId === c.Id ? selectedRowCls : ''}`}>
              <button onClick={() => setCatId(c.Id)} className="flex-1 min-w-0 text-left px-3 py-2">
                <span className={`block truncate ${c.IsActive ? '' : 'text-slate-400 line-through'}`}>{c.Name}</span>
              </button>
              <span className="text-slate-400 pr-1">{c.DesignCount}</span>
              {canEdit && (
                <span className="flex opacity-0 group-hover:opacity-100 pr-1">
                  <button className={rowIconBtn} title="Lên" disabled={busy || i === 0} onClick={() => moveCat(i, -1)}>
                    <Icon name="arrowUp" size={12} />
                  </button>
                  <button className={rowIconBtn} title="Xuống" disabled={busy || i === cats.length - 1} onClick={() => moveCat(i, 1)}>
                    <Icon name="arrowDown" size={12} />
                  </button>
                  <button className={rowIconBtn} title="Sửa" onClick={() => setCatForm({ id: c.Id, name: c.Name, description: c.Description || '', isActive: c.IsActive })}>
                    <Icon name="edit" size={12} />
                  </button>
                </span>
              )}
            </li>
          ))}
          {uncatCount > 0 && (
            <li>
              <button onClick={() => setCatId(UNCAT)} className={`w-full text-left px-3 py-2 flex justify-between hover:bg-slate-50 italic text-slate-500 ${catId === UNCAT ? selectedRowCls : ''}`}>
                <span>Chưa phân loại</span>
                <span>{uncatCount}</span>
              </button>
            </li>
          )}
        </ul>
        <p className="px-3 py-2 text-[10px] text-slate-400 border-t border-slate-100">
          Danh mục ẩn (gạch ngang) và mẫu của nó không hiện trên web. Danh mục chưa có mẫu đang hiện cũng không hiện.
        </p>
      </aside>

      {/* Mẫu bánh */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0">
        <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2 justify-between">
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã / tên mẫu..." />
          {canEdit && (
            <button className={btnPrimary} onClick={() => setForm(toForm(null, catId && catId > 0 ? catId : ''))}>
              <Icon name="plus" /> Thêm mẫu bánh
            </button>
          )}
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar p-4">
          {visible.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-16">Chưa có mẫu bánh nào{catId != null ? ' trong danh mục này' : ''}.</p>
          ) : (
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {visible.map((d) => {
                const prices = d.Sizes.map((s) => s.price);
                return (
                  <div key={d.Id} className={`bg-white border rounded-lg overflow-hidden flex flex-col ${d.IsActive ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-70'}`}>
                    <button className="aspect-square bg-slate-100 relative" onClick={() => setForm(toForm(d, ''))} title="Sửa mẫu">
                      {d.Images[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.Images[0]} alt={d.Name} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-slate-300">
                          <Icon name="image" size={28} />
                        </span>
                      )}
                      {d.Images.length > 1 && <span className="absolute right-1.5 bottom-1.5 text-[10px] bg-black/50 text-white px-1.5 rounded">{d.Images.length} ảnh</span>}
                    </button>
                    <div className="p-2.5 flex-1 flex flex-col gap-1 text-xs">
                      <div className="flex items-start justify-between gap-1">
                        <span className="font-medium text-slate-900 leading-snug">{d.Name}</span>
                        {d.Code && <span className="text-[10px] text-slate-400 shrink-0">{d.Code}</span>}
                      </div>
                      <span className="text-slate-500">{d.CategoryId ? catName.get(d.CategoryId) || '—' : 'Chưa phân loại'}</span>
                      <span className="text-slate-800 tabular-nums">
                        {prices.length ? (Math.min(...prices) === Math.max(...prices) ? k(prices[0]) : `${k(Math.min(...prices))} – ${k(Math.max(...prices))}`) : '—'}
                        <span className="text-slate-400"> · {d.Sizes.length} size</span>
                      </span>
                      <div className="flex flex-wrap gap-1 mt-auto pt-1">
                        {!d.IsActive && <Badge>Đang ẩn</Badge>}
                        {d.IsFeatured && <Badge tone="amber">Nổi bật</Badge>}
                        {d.LeadDays != null && <Badge>Đặt trước {d.LeadDays} ngày</Badge>}
                      </div>
                      {canEdit && (
                        <div className="flex justify-end gap-0.5 border-t border-slate-100 pt-1.5 mt-1">
                          <button className={rowIconBtn} title={d.IsActive ? 'Ẩn khỏi web' : 'Hiện trên web'} disabled={busy} onClick={() => post({ action: 'toggle_design', id: d.Id, active: !d.IsActive }, d.IsActive ? 'Đã ẩn mẫu' : 'Đã hiện mẫu')}>
                            <Icon name={d.IsActive ? 'eye' : 'lock'} />
                          </button>
                          <button className={rowIconBtn} title="Sửa" onClick={() => setForm(toForm(d, ''))}>
                            <Icon name="edit" />
                          </button>
                          <button
                            className={rowIconBtnDanger}
                            title="Xoá mẫu"
                            disabled={busy}
                            onClick={() => {
                              if (confirm(`Xoá mẫu "${d.Name}"? Đơn đã đặt không bị ảnh hưởng. Muốn tạm ngừng nhận đặt thì nên Ẩn.`)) post({ action: 'delete_design', id: d.Id }, 'Đã xoá mẫu');
                            }}
                          >
                            <Icon name="trash" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {catForm && (
        <Modal
          title={catForm.id ? 'Sửa danh mục' : 'Thêm danh mục bánh đặt'}
          onClose={() => setCatForm(null)}
          footer={
            <>
              {catForm.id && (
                <button
                  className={`${btnSecondary} mr-auto`}
                  disabled={busy}
                  onClick={async () => {
                    if (!confirm(`Xoá danh mục "${catForm.name}"?`)) return;
                    if (await post({ action: 'delete_category', id: catForm.id }, 'Đã xoá danh mục')) {
                      if (catId === catForm.id) setCatId(null);
                      setCatForm(null);
                    }
                  }}
                >
                  <Icon name="trash" /> Xoá
                </button>
              )}
              <button className={btnSecondary} onClick={() => setCatForm(null)}>
                Huỷ
              </button>
              <button
                className={btnPrimary}
                disabled={busy || catForm.name.trim().length < 2}
                onClick={async () => {
                  if (await post({ action: 'save_category', ...catForm }, 'Đã lưu danh mục')) setCatForm(null);
                }}
              >
                Lưu
              </button>
            </>
          }
        >
          <div className="p-4 space-y-3">
            <div>
              <label className={labelCls}>Tên danh mục *</label>
              <input className={inputCls} autoFocus value={catForm.name} maxLength={100} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder="Vd: Bánh cưới" />
            </div>
            <div>
              <label className={labelCls}>Mô tả ngắn (hiện trên web)</label>
              <textarea className={textareaCls} rows={2} maxLength={500} value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={catForm.isActive} onChange={(e) => setCatForm({ ...catForm, isActive: e.target.checked })} />
              Hiện trên web
            </label>
          </div>
        </Modal>
      )}

      {form && (
        <Modal
          width="max-w-3xl"
          title={form.id ? `Sửa mẫu — ${form.name}` : 'Thêm mẫu bánh đặt'}
          subtitle="Khách chọn mẫu → size (giá) → vị → ngày nhận. Bếp nhận việc kèm ảnh mẫu."
          onClose={() => setForm(null)}
          footer={
            <>
              <button className={btnSecondary} onClick={() => setForm(null)}>
                Huỷ
              </button>
              {canEdit && (
                <button className={btnPrimary} disabled={busy || uploading > 0} onClick={saveDesign}>
                  <Icon name="save" /> {busy ? 'Đang lưu...' : 'Lưu mẫu'}
                </button>
              )}
            </>
          }
        >
          <div className="p-4 space-y-4 overflow-auto custom-scrollbar">
            <div className="grid sm:grid-cols-6 gap-3">
              <div className="sm:col-span-4">
                <label className={labelCls}>Tên mẫu *</label>
                <input className={inputCls} value={form.name} maxLength={150} onChange={(e) => setF('name', e.target.value)} placeholder="Vd: Bánh kem hoa hồng 2 tầng" />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Mã mẫu</label>
                <input className={inputCls} value={form.code} maxLength={30} onChange={(e) => setF('code', e.target.value.toUpperCase())} placeholder="Vd: BC01" />
              </div>
              <div className="sm:col-span-3">
                <label className={labelCls}>Danh mục</label>
                <select className={fieldCls} value={form.categoryId} onChange={(e) => setF('categoryId', e.target.value ? Number(e.target.value) : '')}>
                  <option value="">— Chưa phân loại —</option>
                  {cats.map((c) => (
                    <option key={c.Id} value={c.Id}>
                      {c.Name}
                      {c.IsActive ? '' : ' (đang ẩn)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Đặt trước tối thiểu (ngày)</label>
                <input type="number" min={0} max={60} className={inputCls} value={form.leadDays} onChange={(e) => setF('leadDays', e.target.value)} placeholder={`Mặc định ${defaultLeadDays}`} />
              </div>
              <div className="sm:col-span-1">
                <label className={labelCls}>Thứ tự</label>
                <input type="number" className={inputCls} value={form.sortOrder} onChange={(e) => setF('sortOrder', e.target.value)} />
              </div>
              <div className="sm:col-span-6">
                <label className={labelCls}>Mô tả (cốt bánh, kem, trang trí...)</label>
                <textarea className={textareaCls} rows={3} maxLength={2000} value={form.description} onChange={(e) => setF('description', e.target.value)} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className={labelCls + ' mb-0'}>Ảnh mẫu (ảnh đầu tiên là ảnh bìa, tối đa 12)</label>
                {uploading > 0 && <span className="text-[11px] text-slate-500">Đang tải {uploading} ảnh...</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                {form.images.map((url, i) => (
                  <div key={url} className="relative h-24 w-24 rounded border border-slate-200 overflow-hidden group">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" className="h-full w-full object-cover" />
                    {i === 0 && <span className="absolute left-1 top-1 text-[9px] bg-[#c8773a] text-white px-1 rounded">Bìa</span>}
                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 opacity-0 group-hover:opacity-100">
                      <button
                        type="button"
                        className="p-1 text-white disabled:opacity-30"
                        disabled={i === 0}
                        title="Đặt làm ảnh bìa"
                        onClick={() => setF('images', [url, ...form.images.filter((x) => x !== url)])}
                      >
                        <Icon name="star" size={12} />
                      </button>
                      <button type="button" className="p-1 text-white" title="Bỏ ảnh" onClick={() => setF('images', form.images.filter((x) => x !== url))}>
                        <Icon name="x" size={12} />
                      </button>
                    </div>
                  </div>
                ))}
                {form.images.length < 12 && (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="h-24 w-24 rounded border border-dashed border-slate-300 text-slate-400 hover:text-slate-700 hover:border-slate-400 flex flex-col items-center justify-center gap-1 text-[11px]"
                  >
                    <Icon name="upload" size={18} /> Thêm ảnh
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => uploadImages(e.target.files)} />
              </div>
            </div>

            <div>
              <label className={labelCls}>Size & giá *</label>
              <div className="border border-slate-200 rounded overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 text-[11px]">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">Size</th>
                      <th className="px-2 py-1.5 text-left font-medium">Ghi chú (số người, kích thước)</th>
                      <th className="px-2 py-1.5 text-right font-medium w-36">Giá (đ)</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.sizes.map((s, i) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="p-1">
                          <input className={inputCls} value={s.label} maxLength={50} placeholder="16cm" onChange={(e) => setSize(i, 'label', e.target.value)} />
                        </td>
                        <td className="p-1">
                          <input className={inputCls} value={s.note} maxLength={100} placeholder="4–6 người" onChange={(e) => setSize(i, 'note', e.target.value)} />
                        </td>
                        <td className="p-1">
                          <input
                            className={inputCls + ' text-right tabular-nums'}
                            inputMode="numeric"
                            value={s.price ? Number(String(s.price).replace(/[^\d]/g, '') || 0).toLocaleString('vi-VN') : ''}
                            placeholder="350.000"
                            onChange={(e) => setSize(i, 'price', e.target.value.replace(/[^\d]/g, ''))}
                          />
                        </td>
                        <td className="p-1 text-center">
                          <button type="button" className={rowIconBtnDanger} title="Bỏ size" onClick={() => setF('sizes', form.sizes.filter((_, j) => j !== i))}>
                            <Icon name="x" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {form.sizes.length < 15 && (
                  <button type="button" className="w-full text-left px-3 py-1.5 text-xs text-[#9a5a2a] hover:bg-[#fdf6ec] border-t border-slate-100" onClick={() => setF('sizes', [...form.sizes, { id: '', label: '', note: '', price: '' }])}>
                    + Thêm size
                  </button>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Vị bánh cho khách chọn (mỗi dòng 1 vị, để trống = không hỏi)</label>
                <textarea className={textareaCls} rows={4} value={form.flavors} onChange={(e) => setF('flavors', e.target.value)} placeholder={'Vani\nSô cô la\nTrà xanh'} />
              </div>
              <div className="space-y-2 pt-5 text-xs text-slate-700">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={form.allowMessage} onChange={(e) => setF('allowMessage', e.target.checked)} />
                  Cho khách ghi chữ trên bánh
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={form.isFeatured} onChange={(e) => setF('isFeatured', e.target.checked)} />
                  Mẫu nổi bật (lên đầu danh sách)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={form.isActive} onChange={(e) => setF('isActive', e.target.checked)} />
                  Hiện trên web
                </label>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
