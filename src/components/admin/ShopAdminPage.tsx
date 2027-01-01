'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { Tabs } from '@/components/shared/controls';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  fmtQty,
  inputCls,
  labelCls,
  pageCls,
  tdCls,
  textareaCls,
  thCls,
  theadCls,
  toolbarCls,
  tableWrapCls,
} from '@/components/shared/ui';

import ShopCategoriesTab from './ShopCategoriesTab';
import ShopUnitsTab from './ShopUnitsTab';
import ShopCakesTab from './ShopCakesTab';
import ShopCustomersTab from './ShopCustomersTab';

const FEATURE = 'Menu_OnlineShop';

interface Settings {
  enabled: boolean;
  name: string;
  tagline: string;
  notice: string;
  phone: string;
  address: string;
  openTime: string;
  closeTime: string;
  leadMinutes: number;
  maxDays: number;
  allowDelivery: boolean;
  shippingFee: number;
  workflowId: number | null;
  maxQtyPerItem: number;
  cakeCategory: string;
  cakeEnabled: boolean;
  cakeLeadDays: number;
  cakeMaxDays: number;
  cakePickupFrom: string;
  cakePickupTo: string;
  cakeLeadHoursSmall: number;
  cakeLeadHoursLarge: number;
  cakePriceThreshold: number;
  cakeNextDayTime: string;
  cakeContactUrl: string;
  snackContactUrl: string;
  preorderEnabled: boolean;
  preorderCategories: string[];
  preorderCutoff: string;
  preorderFrom: string;
  preorderMaxDays: number;
  preorderGroupId: number | null;
  preorderWorkflowId: number | null;
  cakeGroupId: number | null;
  cakeWorkflowId: number | null;
  payMode: 'cod' | 'both' | 'transfer';
  payTimeoutMinutes: number;
  legalEmail: string;
  bizRegDate: string;
  bizRegPlace: string;
  representative: string;
  bctNoticeUrl: string;
  bctLogoUrl: string;
}
interface Item {
  id: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  imageUrl: string | null;
  description: string;
  hidden: boolean;
  isActive: boolean;
  onHand: number;
  reserved: number;
  available: number;
}
interface WorkflowLite {
  Id: number;
  Name: string;
  Steps: { label: string; stock: 'none' | 'in' | 'out'; onlyDelivery?: boolean }[];
}

type Tab = 'items' | 'units' | 'categories' | 'cakes' | 'customers' | 'settings';
const TAB_LABEL: Record<Tab, string> = {
  items: 'Sản phẩm trên web',
  units: 'Bánh bày từng chiếc',
  categories: 'Danh mục',
  cakes: 'Bánh đặt theo mẫu',
  customers: 'Khách hàng online',
  settings: 'Cài đặt nhận đơn',
};
type Filter = '' | 'online' | 'instock' | 'soldout' | 'hidden' | 'noimage';

/**
 * Quản trị cửa hàng online (/shop): ẩn/hiện món, ảnh, mô tả, cấu hình nhận đơn + quy trình xử lý đơn web.
 * Món + giá lấy từ Menu bán, số lượng từ Kho thành phẩm trừ phần đang giữ cho đơn chưa soạn hàng.
 */
export default function ShopAdminPage() {
  const { toast, hasPermission, user } = useApp();
  const api = useChatApi();
  const canEdit = user?.Role === 'admin' || hasPermission(FEATURE, 'edit');

  const [tab, setTab] = useState<Tab>('items');
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowLite[]>([]);
  const [groups, setGroups] = useState<{ Id: number; Name: string }[]>([]);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [filter, setFilter] = useState<Filter>('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [descItem, setDescItem] = useState<Item | null>(null);
  const [descText, setDescText] = useState('');
  const [categoryOrder, setCategoryOrder] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api<{
        settings: Settings;
        items: Item[];
        workflows: WorkflowLite[];
        groups?: { Id: number; Name: string }[];
        shopUrl: string | null;
        categoryOrder: string[];
      }>('/api/shop-admin');
      setGroups(r.groups || []);
      setPublicUrl(r.shopUrl);
      setCategoryOrder(r.categoryOrder || []);
      setSettings(r.settings);
      setForm(r.settings);
      setItems(r.items);
      setWorkflows(r.workflows);
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const shopUrl = publicUrl || (typeof window !== 'undefined' ? `${window.location.origin}/shop` : '/shop');
  const sellable = useMemo(() => items.filter((i) => i.isActive && i.price > 0), [items]);
  const online = useMemo(() => sellable.filter((i) => !i.hidden), [sellable]);
  // Theo thứ tự đã sắp ở tab Danh mục, danh mục chưa sắp xếp theo ABC ở cuối
  const categories = useMemo(() => {
    const all = Array.from(new Set(items.map((i) => i.category)));
    // Danh mục mới tạo ở tab Danh mục (chưa có món) vẫn chọn được cho món
    return [...categoryOrder, ...all.filter((c) => !categoryOrder.includes(c)).sort()];
  }, [items, categoryOrder]);

  const visible = useMemo(() => {
    const q = foldText(search.trim());
    return sellable.filter((i) => {
      if (category && i.category !== category) return false;
      if (q && !foldText(`${i.code} ${i.name}`).includes(q)) return false;
      if (filter === 'online') return !i.hidden;
      if (filter === 'instock') return !i.hidden && i.available > 0;
      if (filter === 'soldout') return !i.hidden && i.available <= 0;
      if (filter === 'hidden') return i.hidden;
      if (filter === 'noimage') return !i.imageUrl;
      return true;
    });
  }, [sellable, search, category, filter]);

  const patchItem = async (it: Item, body: Record<string, unknown>, ok: string) => {
    setBusyId(it.id);
    try {
      await api('/api/shop-admin/items', { method: 'PATCH', body: { menuItemId: it.id, ...body } });
      setItems((prev) =>
        prev.map((x) =>
          x.id !== it.id
            ? x
            : {
                ...x,
                ...(typeof body.hidden === 'boolean' ? { hidden: body.hidden } : {}),
                ...(typeof body.description === 'string' ? { description: body.description.trim() } : {}),
                ...(typeof body.category === 'string' ? { category: body.category } : {}),
                ...(body.removeImage ? { imageUrl: null } : {}),
              }
        )
      );
      toast(ok, 'success');
      return true;
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const pickImage = (it: Item) => {
    uploadFor.current = it.id;
    fileRef.current?.click();
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const id = uploadFor.current;
    if (!file || !id) return;
    setBusyId(id);
    try {
      const fd = new FormData();
      fd.append('menuItemId', String(id));
      fd.append('photo', file);
      const r = await api<{ imageUrl: string }>('/api/shop-admin/items', { method: 'POST', body: fd });
      setItems((prev) => prev.map((x) => (x.id === id ? { ...x, imageUrl: r.imageUrl } : x)));
      toast('Đã cập nhật ảnh', 'success');
    } catch (err) {
      toast('Lỗi: ' + (err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const saveSettings = async (patch?: Partial<Settings>) => {
    if (!form) return;
    setSaving(true);
    try {
      const r = await api<{ settings: Settings }>('/api/shop-admin', { method: 'PUT', body: { ...form, ...patch } });
      setSettings(r.settings);
      setForm(r.settings);
      toast(patch && 'enabled' in patch ? (r.settings.enabled ? 'Đã mở nhận đơn online' : 'Đã tạm ngừng nhận đơn online') : 'Đã lưu cấu hình', 'success');
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const dirty = !!form && !!settings && JSON.stringify(form) !== JSON.stringify(settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const wf = workflows.find((w) => w.Id === form?.workflowId);

  if (loading && !settings) return <div className={pageCls}><Spinner /></div>;

  const stats = {
    online: online.length,
    inStock: online.filter((i) => i.available > 0).length,
    soldOut: online.filter((i) => i.available <= 0).length,
    reserved: online.reduce((s, i) => s + i.reserved, 0),
    noImage: online.filter((i) => !i.imageUrl).length,
  };

  return (
    <div className={pageCls}>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />

      <div className={toolbarCls}>
        <div className="flex items-center gap-2 flex-wrap">
          {settings?.enabled ? <Badge tone="green">Đang nhận đơn</Badge> : <Badge tone="neutral">Tạm ngừng nhận đơn</Badge>}
          {canEdit && settings && (
            <button className={settings.enabled ? btnSecondary : btnPrimary} disabled={saving || dirty} onClick={() => saveSettings({ enabled: !settings.enabled })} title={dirty ? 'Lưu cấu hình đang sửa trước' : ''}>
              <Icon name={settings.enabled ? 'lock' : 'unlock'} />
              {settings.enabled ? 'Tạm ngừng' : 'Mở nhận đơn'}
            </button>
          )}
          <a className={btnSecondary} href={shopUrl} target="_blank" rel="noreferrer" title={shopUrl}>
            <Icon name="eye" /> Xem cửa hàng
          </a>
          <button
            className={btnSecondary}
            onClick={() => {
              navigator.clipboard?.writeText(shopUrl).then(() => toast('Đã chép link cửa hàng', 'success'));
            }}
            title={shopUrl}
          >
            <Icon name="copy" /> Chép link
          </button>
          <button className={btnSecondary} onClick={load} disabled={loading}>
            <Icon name="refresh" /> Nạp lại
          </button>
        </div>
      </div>

      <div className="px-4 md:px-5 pb-3">
        <Tabs
          value={tab}
          onChange={setTab}
          options={(['items', 'units', 'categories', 'cakes', 'customers', 'settings'] as Tab[]).map((t) => [
            t,
            t === 'settings' && dirty ? `${TAB_LABEL[t]} (chưa lưu)` : TAB_LABEL[t],
          ])}
        />
      </div>

      {tab === 'items' ? (
        <>
          <KpiGrid cols={5}>
            <Kpi label="Món hiện trên web" value={stats.online} onClick={() => setFilter(filter === 'online' ? '' : 'online')} active={filter === 'online'} />
            <Kpi label="Còn đặt được" value={stats.inStock} onClick={() => setFilter(filter === 'instock' ? '' : 'instock')} active={filter === 'instock'} />
            <Kpi label="Hết hàng" value={stats.soldOut} onClick={() => setFilter(filter === 'soldout' ? '' : 'soldout')} active={filter === 'soldout'} />
            <Kpi label="Đang giữ cho đơn" value={fmtQty(stats.reserved)} hint="chưa trừ kho" />
            <Kpi label="Chưa có ảnh" value={stats.noImage} onClick={() => setFilter(filter === 'noimage' ? '' : 'noimage')} active={filter === 'noimage'} />
          </KpiGrid>

          <div className="px-4 md:px-5 pb-3 flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Tìm món..." />
            <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Tất cả danh mục</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select className={inputCls} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
              <option value="">Mọi trạng thái</option>
              <option value="online">Hiện trên web</option>
              <option value="instock">Còn đặt được</option>
              <option value="soldout">Hết hàng</option>
              <option value="hidden">Đang ẩn</option>
              <option value="noimage">Chưa có ảnh</option>
            </select>
            <span className="text-xs text-[#7a6656] lg:ml-auto">Tên và giá sửa ở Menu bán. Bấm danh mục dưới tên món để đổi.</span>
          </div>

          <div className={tableWrapCls}>
            <table className="w-full min-w-[52rem] text-[13px]">
              <thead className={theadCls}>
                <tr>
                  <th className={thCls + ' text-left w-16'}>Ảnh</th>
                  <th className={thCls + ' text-left'}>Món</th>
                  <th className={thCls + ' text-right'}>Giá bán</th>
                  <th className={thCls + ' text-right'} title="Tồn kho thành phẩm hiện tại">Tồn kho</th>
                  <th className={thCls + ' text-right'} title="Đơn đã đặt nhưng chưa tới bước trừ kho">Đang giữ</th>
                  <th className={thCls + ' text-right'}>Còn đặt được</th>
                  <th className={thCls + ' text-center'}>Hiện trên web</th>
                  <th className={thCls + ' text-left'}>Mô tả</th>
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-10 text-center text-slate-400">
                      Không có món phù hợp
                    </td>
                  </tr>
                ) : (
                  visible.map((it) => (
                    <tr key={it.id} className={`border-t border-slate-100 ${it.hidden ? 'opacity-60' : ''}`}>
                      <td className={tdCls}>
                        <button
                          type="button"
                          disabled={!canEdit || busyId === it.id}
                          onClick={() => pickImage(it)}
                          className="relative h-12 w-12 rounded-md border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center text-slate-400 hover:border-[#1a0f07] disabled:cursor-default"
                          title={canEdit ? 'Bấm để đổi ảnh' : ''}
                        >
                          {it.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={it.imageUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <Icon name="image" size={16} />
                          )}
                        </button>
                        {canEdit && it.imageUrl && (
                          <button className="block mt-0.5 text-xs text-slate-400 hover:text-rose-600" onClick={() => patchItem(it, { removeImage: true }, 'Đã gỡ ảnh')}>
                            Gỡ ảnh
                          </button>
                        )}
                      </td>
                      <td className={tdCls}>
                        <div className="font-medium text-slate-800">{it.name}</div>
                        <div className="text-xs text-slate-500">
                          {canEdit ? (
                            <select
                              className="bg-transparent border-0 p-0 pr-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer focus:outline-none"
                              value={it.category}
                              disabled={busyId === it.id}
                              onChange={(e) => patchItem(it, { category: e.target.value }, `Đã chuyển "${it.name}" sang ${e.target.value}`)}
                              title="Đổi danh mục"
                            >
                              {categories.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          ) : (
                            it.category
                          )}
                          {it.code ? ` · ${it.code}` : ''}
                          {it.unit ? ` · ${it.unit}` : ''}
                        </div>
                      </td>
                      <td className={tdCls + ' text-right tabular-nums'}>{fmtMoney(it.price)}</td>
                      <td className={`${tdCls} text-right tabular-nums ${it.onHand < 0 ? 'text-rose-600' : ''}`}>{fmtQty(it.onHand)}</td>
                      <td className={tdCls + ' text-right tabular-nums text-slate-500'}>{it.reserved ? fmtQty(it.reserved) : '—'}</td>
                      <td className={tdCls + ' text-right'}>
                        {it.available > 0 ? <span className="font-semibold tabular-nums">{fmtQty(it.available)}</span> : <Badge tone="red">Hết</Badge>}
                      </td>
                      <td className={tdCls + ' text-center'}>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={!it.hidden}
                          disabled={!canEdit || busyId === it.id}
                          onClick={() => patchItem(it, { hidden: !it.hidden }, it.hidden ? `Đã hiện "${it.name}" trên web` : `Đã ẩn "${it.name}"`)}
                          className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${!it.hidden ? 'bg-[#c8773a]' : 'bg-slate-300'} disabled:opacity-50`}
                        >
                          <span className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${!it.hidden ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
                        </button>
                      </td>
                      <td className={tdCls + ' max-w-[260px]'}>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            setDescItem(it);
                            setDescText(it.description);
                          }}
                          className="text-left w-full text-slate-600 hover:text-slate-900 disabled:cursor-default"
                        >
                          {it.description ? <span className="line-clamp-2">{it.description}</span> : <span className="text-slate-400 italic">{canEdit ? 'Thêm mô tả' : '—'}</span>}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : tab === 'units' ? (
        <ShopUnitsTab canEdit={canEdit} />
      ) : tab === 'categories' ? (
        <ShopCategoriesTab items={sellable} order={categoryOrder} canEdit={canEdit} onChanged={load} />
      ) : tab === 'cakes' ? (
        <ShopCakesTab canEdit={canEdit} defaultLeadDays={settings?.cakeLeadDays ?? 2} />
      ) : tab === 'customers' ? (
        <ShopCustomersTab canEdit={canEdit} />
      ) : (
        form && (
          <div className="flex-1 overflow-auto custom-scrollbar">
            <div className="max-w-3xl mx-auto p-4 space-y-4">
              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Thông tin hiển thị</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Tên cửa hàng</label>
                    <input className={fieldCls} value={form.name} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Số điện thoại / hotline</label>
                    <input className={fieldCls} value={form.phone} disabled={!canEdit} onChange={(e) => set('phone', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Địa chỉ tiệm (nơi khách đến lấy)</label>
                    <input className={fieldCls} value={form.address} disabled={!canEdit} onChange={(e) => set('address', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Thông báo đầu trang (để trống thì không hiện)</label>
                    <textarea className={textareaCls} rows={2} value={form.notice} disabled={!canEdit} onChange={(e) => set('notice', e.target.value)} placeholder="Vd: Tiệm nghỉ Tết từ 28/1 đến 3/2" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Page tư vấn bánh sinh nhật, bánh theo mẫu</label>
                    <input className={fieldCls} placeholder="https://www.facebook.com/..." value={form.cakeContactUrl} disabled={!canEdit} onChange={(e) => set('cakeContactUrl', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Page tư vấn trà, chè, ăn vặt</label>
                    <input className={fieldCls} placeholder="https://www.facebook.com/..." value={form.snackContactUrl} disabled={!canEdit} onChange={(e) => set('snackContactUrl', e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-slate-500">Nút &quot;Nhắn page&quot; trên web dẫn khách tới 2 link này. Để trống page nào thì web không hiện page đó.</p>
              </section>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Nhận đơn</h3>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelCls}>Nhận hàng từ</label>
                    <input type="time" className={fieldCls} value={form.openTime} disabled={!canEdit} onChange={(e) => set('openTime', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Đến</label>
                    <input type="time" className={fieldCls} value={form.closeTime} disabled={!canEdit} onChange={(e) => set('closeTime', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Chuẩn bị tối thiểu (phút)</label>
                    <input type="number" min={0} className={fieldCls} value={form.leadMinutes} disabled={!canEdit} onChange={(e) => set('leadMinutes', Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={labelCls}>Hẹn lấy bánh có sẵn tối đa (ngày)</label>
                    <input type="number" min={0} className={fieldCls} value={form.maxDays} disabled={!canEdit} onChange={(e) => set('maxDays', Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={labelCls}>Tối đa mỗi món / đơn</label>
                    <input type="number" min={1} className={fieldCls} value={form.maxQtyPerItem} disabled={!canEdit} onChange={(e) => set('maxQtyPerItem', Number(e.target.value))} />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelCls}>Danh mục bánh gato (hiện đầu trang web, chia tab theo giá)</label>
                    <select className={fieldCls} value={form.cakeCategory || ''} disabled={!canEdit} onChange={(e) => set('cakeCategory', e.target.value)}>
                      <option value="">Không dùng khu bánh gato</option>
                      {Array.from(new Set([...categories, form.cakeCategory].filter(Boolean))).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-3 items-end">
                  <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-1">
                    <input type="checkbox" checked={form.allowDelivery} disabled={!canEdit} onChange={(e) => set('allowDelivery', e.target.checked)} />
                    Cho phép giao hàng
                  </label>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Phí ship cố định (đ), để 0 thì báo sau</label>
                    <input type="number" min={0} step={1000} className={fieldCls} value={form.shippingFee} disabled={!canEdit || !form.allowDelivery} onChange={(e) => set('shippingFee', Number(e.target.value))} />
                  </div>
                </div>
              </section>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Đặt trước món đang hết</h3>
                <p className="text-xs text-slate-500">
                  Món đã hết trong tủ vẫn nhận đặt, bếp làm mới theo đơn cho ngày khách chọn. Không trừ kho thành phẩm.
                </p>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={form.preorderEnabled} disabled={!canEdit} onChange={(e) => set('preorderEnabled', e.target.checked)} />
                  Nhận đặt trước món đang hết
                </label>
                {form.preorderEnabled && (
                  <>
                    <div>
                      <label className={labelCls}>Danh mục được đặt trước ({form.preorderCategories.length})</label>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...categories, ...form.preorderCategories])).map((c) => {
                          const on = form.preorderCategories.includes(c);
                          const n = items.filter((i) => i.category === c && i.isActive && !i.hidden && i.price > 0).length;
                          return (
                            <button
                              key={c}
                              type="button"
                              aria-pressed={on}
                              disabled={!canEdit}
                              onClick={() => set('preorderCategories', on ? form.preorderCategories.filter((x) => x !== c) : [...form.preorderCategories, c])}
                              className={`h-8 px-3 rounded-lg border text-[13px] ${on ? 'bg-[#1a0f07] border-[#1a0f07] text-white font-semibold' : 'border-[#ddd0c1] text-slate-600 hover:border-[#1a0f07]'}`}
                            >
                              {c} <span className="opacity-70">{n}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500">
                        Mọi món đang hiện trên web của danh mục đã chọn đều đặt trước được. Ẩn hàng nội bộ, món trái mùa ở tab Sản phẩm trước khi chọn. Gato chọn theo ảnh không đặt trước.
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className={labelCls}>Chốt đơn cho ngày mai lúc</label>
                        <input type="time" className={fieldCls} value={form.preorderCutoff} disabled={!canEdit} onChange={(e) => set('preorderCutoff', e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Nhận sớm nhất lúc</label>
                        <input type="time" className={fieldCls} value={form.preorderFrom} disabled={!canEdit} onChange={(e) => set('preorderFrom', e.target.value)} />
                      </div>
                      <div>
                        <label className={labelCls}>Đặt xa nhất (ngày)</label>
                        <input type="number" min={1} max={60} className={fieldCls} value={form.preorderMaxDays} disabled={!canEdit} onChange={(e) => set('preorderMaxDays', Number(e.target.value))} />
                      </div>
                      <div>
                        <label className={labelCls}>Tổ nhận việc</label>
                        <select className={fieldCls} value={form.preorderGroupId ?? ''} disabled={!canEdit} onChange={(e) => set('preorderGroupId', Number(e.target.value) || null)}>
                          <option value="">Chưa giao tổ nào</option>
                          {groups.map((g) => (
                            <option key={g.Id} value={g.Id}>
                              {g.Name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Quy trình</label>
                        <select className={fieldCls} value={form.preorderWorkflowId ?? ''} disabled={!canEdit} onChange={(e) => set('preorderWorkflowId', Number(e.target.value) || null)}>
                          <option value="">Đặt trước trên web (tự tạo khi có đơn đầu tiên)</option>
                          {workflows
                            .filter((w) => w.Steps.every((s) => s.stock === 'none'))
                            .map((w) => (
                              <option key={w.Id} value={w.Id}>
                                {w.Name}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500">
                      Đơn đặt từ {form.preorderCutoff} trở đi nhận từ ngày kia. Bật đặt trước làm đổi trang chính sách: nếu Bộ Công Thương đã xác nhận website thì phải khai sửa đổi trong 20 ngày làm việc.
                    </p>
                  </>
                )}
              </section>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Thanh toán</h3>
                <p className="text-xs text-slate-500">
                  Tài khoản nhận tiền và SMS ngân hàng cài ở phân hệ Bán hàng, trang Ngân hàng QR. Chưa cài thì web chỉ nhận trả tiền khi nhận hàng.
                </p>
                <div className="grid sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Cách thanh toán</label>
                    <select className={fieldCls} value={form.payMode} disabled={!canEdit} onChange={(e) => set('payMode', e.target.value as Settings['payMode'])}>
                      <option value="cod">Chỉ thanh toán khi nhận hàng</option>
                      <option value="both">Khách chọn: chuyển khoản QR hoặc trả khi nhận</option>
                      <option value="transfer">Bắt buộc chuyển khoản QR khi đặt</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Giữ đơn chờ chuyển khoản (phút)</label>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      className={fieldCls}
                      value={form.payTimeoutMinutes}
                      disabled={!canEdit || form.payMode === 'cod'}
                      onChange={(e) => set('payTimeoutMinutes', Number(e.target.value))}
                    />
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  Hết giờ giữ mà chưa nhận được tiền thì đơn tự huỷ và bánh bày bán lại. Để 0 thì không tự huỷ.
                </p>
              </section>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Quy trình xử lý đơn web</h3>
                <p className="text-xs text-slate-500">
                  Bánh được giữ ngay khi khách đặt. Kho thành phẩm trừ khi nhân viên làm bước <b>giảm kho</b>. Sửa các bước ở trang Quy trình sản xuất.
                </p>
                <select className={fieldCls} value={form.workflowId ?? ''} disabled={!canEdit} onChange={(e) => set('workflowId', Number(e.target.value) || null)}>
                  {workflows.map((w) => (
                    <option key={w.Id} value={w.Id}>
                      {w.Name}
                    </option>
                  ))}
                </select>
                {wf && (
                  <ol className="flex flex-wrap items-center gap-1.5 text-xs">
                    {wf.Steps.map((s, i) => (
                      <li key={i} className="flex items-center gap-1.5">
                        {i > 0 && <span className="text-slate-300">→</span>}
                        <span className={`px-2 py-0.5 rounded border ${s.stock === 'out' ? 'border-[#c8773a] text-[#9a5a2a] bg-[#fdf6ec]' : 'border-slate-200 text-slate-600'}`}>
                          {s.label}
                          {s.stock === 'out' && ' · trừ kho'}
                          {s.stock === 'in' && ' · cộng kho'}
                          {s.onlyDelivery && ' · chỉ đơn ship'}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                {wf && !wf.Steps.some((s) => s.stock === 'out') && (
                  <p className="text-xs text-rose-600">Quy trình này không có bước giảm kho nên đơn web sẽ không trừ kho thành phẩm.</p>
                )}
                {wf && wf.Steps.some((s) => s.stock === 'in') && (
                  <p className="text-xs text-amber-700">
                    Quy trình này có bước cộng kho nên bánh chỉ được giữ sau khi bếp làm xong. Khách có thể đặt nhiều hơn số đang có.
                  </p>
                )}
              </section>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Bánh đặt theo mẫu</h3>
                <p className="text-xs text-slate-500">
                  Khách đăng nhập rồi chọn mẫu, size, vị và ngày nhận ở trang <b>/dat-banh</b>. Đơn lên thẳng bảng Công việc bếp kèm ảnh mẫu.
                </p>
                <div className="grid sm:grid-cols-3 gap-3 items-end">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input type="checkbox" checked={form.cakeEnabled} disabled={!canEdit} onChange={(e) => set('cakeEnabled', e.target.checked)} />
                    Nhận đặt bánh theo mẫu
                  </label>
                  <div>
                    <label className={labelCls}>Đặt trước thêm (ngày)</label>
                    <input type="number" min={0} max={60} className={fieldCls} value={form.cakeLeadDays} disabled={!canEdit} onChange={(e) => set('cakeLeadDays', Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={labelCls}>Đặt trước tối đa (ngày)</label>
                    <input type="number" min={1} max={365} className={fieldCls} value={form.cakeMaxDays} disabled={!canEdit} onChange={(e) => set('cakeMaxDays', Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={labelCls}>Nhận bánh từ</label>
                    <input type="time" className={fieldCls} value={form.cakePickupFrom} disabled={!canEdit} onChange={(e) => set('cakePickupFrom', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Nhận bánh đến</label>
                    <input type="time" className={fieldCls} value={form.cakePickupTo} disabled={!canEdit} onChange={(e) => set('cakePickupTo', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Đặt ngoài giờ thì hôm sau nhận từ</label>
                    <input type="time" className={fieldCls} value={form.cakeNextDayTime} disabled={!canEdit} onChange={(e) => set('cakeNextDayTime', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Mốc giá (đ)</label>
                    <input type="number" min={0} step={10000} className={fieldCls} value={form.cakePriceThreshold} disabled={!canEdit} onChange={(e) => set('cakePriceThreshold', Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={labelCls}>Giờ chuẩn bị, bánh từ mốc giá trở xuống</label>
                    <input type="number" min={0} max={72} className={fieldCls} value={form.cakeLeadHoursSmall} disabled={!canEdit} onChange={(e) => set('cakeLeadHoursSmall', Number(e.target.value))} />
                  </div>
                  <div>
                    <label className={labelCls}>Giờ chuẩn bị, bánh trên mốc giá</label>
                    <input type="number" min={0} max={72} className={fieldCls} value={form.cakeLeadHoursLarge} disabled={!canEdit} onChange={(e) => set('cakeLeadHoursLarge', Number(e.target.value))} />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelCls}>Tổ làm bánh theo mẫu</label>
                    <select className={fieldCls} value={form.cakeGroupId ?? ''} disabled={!canEdit} onChange={(e) => set('cakeGroupId', Number(e.target.value) || null)}>
                      <option value="">Sản xuất tầng 2 (tự tạo nếu chưa có)</option>
                      {groups.map((g) => (
                        <option key={g.Id} value={g.Id}>
                          {g.Name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="sm:col-span-3 text-xs text-slate-500">
                    Đơn tự giao cho tổ trên với ưu tiên cao. Khách đặt không kịp trong ngày sẽ được mời nhắn Fanpage hoặc nhận bánh hôm sau.
                  </p>
                  <div className="sm:col-span-3">
                    <label className={labelCls}>Quy trình làm bánh cho đơn đặt theo mẫu</label>
                    <select className={fieldCls} value={form.cakeWorkflowId ?? ''} disabled={!canEdit} onChange={(e) => set('cakeWorkflowId', Number(e.target.value) || null)}>
                      <option value="">Quy trình mặc định của Bánh đặt</option>
                      {workflows.map((w) => (
                        <option key={w.Id} value={w.Id}>
                          {w.Name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <h3 className="text-[15px] font-extrabold text-[#1a0f07]">Thông tin pháp lý</h3>
                <p className="text-xs text-slate-500">
                  Hiện ở chân trang web bán hàng. Tên, địa chỉ, mã số thuế và điện thoại lấy từ trang Thông tin doanh nghiệp, phải khớp giấy đăng ký kinh doanh.
                </p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelCls}>Ngày cấp GCN đăng ký DN</label>
                    <input className={fieldCls} placeholder="dd/mm/yyyy" value={form.bizRegDate} disabled={!canEdit} onChange={(e) => set('bizRegDate', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Nơi cấp</label>
                    <input className={fieldCls} placeholder="Phòng Đăng ký kinh doanh - Sở Tài chính ..." value={form.bizRegPlace} disabled={!canEdit} onChange={(e) => set('bizRegPlace', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Người đại diện theo pháp luật</label>
                    <input className={fieldCls} value={form.representative} disabled={!canEdit} onChange={(e) => set('representative', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Email liên hệ (hiện công khai)</label>
                    <input className={fieldCls} type="email" value={form.legalEmail} disabled={!canEdit} onChange={(e) => set('legalEmail', e.target.value)} />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelCls}>Link xác nhận Bộ Công Thương (chỉ điền khi đã được xác nhận)</label>
                    <input className={fieldCls} placeholder="http://online.gov.vn/Home/WebDetails/..." value={form.bctNoticeUrl} disabled={!canEdit} onChange={(e) => set('bctNoticeUrl', e.target.value)} />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelCls}>Ảnh logo do hệ thống cấp (để trống = logo chuẩn của online.gov.vn)</label>
                    <input className={fieldCls} placeholder="https://..." value={form.bctLogoUrl} disabled={!canEdit} onChange={(e) => set('bctLogoUrl', e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  Gắn logo khi chưa được xác nhận là vi phạm. Để trống link thì website không hiện logo. Xem trang chính sách:{' '}
                  <a href="/shop/chinh-sach" target="_blank" rel="noreferrer" className="underline">
                    /shop/chinh-sach
                  </a>
                </p>
              </section>

              {canEdit && (
                <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-[#f4efe8] flex items-center justify-end gap-2">
                  {dirty && <span className="mr-auto text-[13px] font-semibold text-[#6b3a10]">Có thay đổi chưa lưu</span>}
                  <button className={btnSecondary} disabled={!dirty || saving} onClick={() => setForm(settings)}>
                    Huỷ thay đổi
                  </button>
                  <button className={btnPrimary} disabled={!dirty || saving} onClick={() => saveSettings()}>
                    <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu cấu hình'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {descItem && (
        <Modal
          title={`Mô tả: ${descItem.name}`}
          subtitle="Hiện trên trang sản phẩm cho khách (dùng chung với Menu bán)"
          onClose={() => setDescItem(null)}
          footer={
            <>
              <button className={btnSecondary} onClick={() => setDescItem(null)}>
                Huỷ
              </button>
              <button
                className={btnPrimary}
                disabled={busyId === descItem.id}
                onClick={async () => {
                  if (await patchItem(descItem, { description: descText }, 'Đã lưu mô tả')) setDescItem(null);
                }}
              >
                Lưu
              </button>
            </>
          }
        >
          <div className="p-4">
            <textarea className={textareaCls} rows={5} maxLength={1000} value={descText} onChange={(e) => setDescText(e.target.value)} placeholder="Vd: Cốt bông lan mềm, kem phô mai ít ngọt, size 16cm cho 4–6 người" />
            <div className="text-right text-xs text-slate-400 mt-1">{descText.length}/1000</div>
          </div>
        </Modal>
      )}
    </div>
  );
}
