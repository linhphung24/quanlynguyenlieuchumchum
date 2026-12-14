'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import {
  Badge,
  Icon,
  Modal,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  labelCls,
  pageCls,
  rowIconBtn,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

interface StoreRow {
  Id: number;
  Code: string;
  Name: string;
  Kind: 'store' | 'production';
  Address: string;
  Phone: string;
  AtWorkshop: boolean;
  SalesGroupId: number | null;
  SalesGroupName: string | null;
  SortOrder: number;
  IsActive: boolean;
}

interface GroupRow {
  Id: number;
  Name: string;
  IsActive?: boolean;
}

const EMPTY: Partial<StoreRow> = { Code: '', Name: '', Kind: 'store', Address: '', Phone: '', AtWorkshop: false, SortOrder: 0, IsActive: true };

/**
 * Quản trị → Cửa hàng & kho: các địa điểm kinh doanh + xưởng sản xuất (lib/stores.ts).
 * Mỗi cửa hàng có kho thành phẩm, ca bán hàng, sơ đồ bàn, tổ bán hàng riêng. Phân quyền người dùng theo cửa hàng ở trang Người dùng.
 */
export default function StoresPage() {
  const { toast, hasPermission, user, selectStore, storeId } = useApp();
  const canEdit = user?.Role === 'admin' || hasPermission('Menu_Users', 'edit');
  const canCreate = user?.Role === 'admin' || hasPermission('Menu_Users', 'create');
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Partial<StoreRow> | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, g] = await Promise.all([fetch('/api/stores?manage=1'), fetch('/api/production/groups')]);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Không tải được danh sách cửa hàng');
      setStores(d.stores || []);
      const gd = await g.json().catch(() => ({}));
      setGroups(gd.groups || []);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const r = await fetch('/api/stores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          store: {
            id: editing.Id,
            code: editing.Code,
            name: editing.Name,
            kind: editing.Kind,
            address: editing.Address,
            phone: editing.Phone,
            atWorkshop: editing.AtWorkshop,
            salesGroupId: editing.SalesGroupId || null,
            sortOrder: editing.SortOrder,
            isActive: editing.IsActive,
          },
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Lưu thất bại');
      toast(editing.Id ? 'Đã lưu cửa hàng' : 'Đã thêm cửa hàng — nhớ phân quyền người dùng và tạo sơ đồ bàn', 'success');
      setEditing(null);
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const set = (patch: Partial<StoreRow>) => setEditing((e) => (e ? { ...e, ...patch } : e));

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          {canCreate && (
            <button className={btnPrimary} onClick={() => setEditing({ ...EMPTY })}>
              <Icon name="plus" />
              Thêm cửa hàng
            </button>
          )}
          <button className={btnSecondary} onClick={load} disabled={loading}>
            <Icon name="refresh" />
            Tải lại
          </button>
        </div>
        <p className="text-[11px] text-slate-500 max-w-xl">
          Máy POS chọn cửa hàng ở góc trên màn hình (ghi nhớ theo trình duyệt). Người dùng được làm việc ở cửa hàng nào: Quản trị →
          Người dùng.
        </p>
      </div>

      <div className="flex-1 overflow-auto">
        {loading && !stores.length ? (
          <div className="p-10 flex justify-center">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Mã</th>
                <th className={`${thCls} text-left`}>Tên</th>
                <th className={`${thCls} text-left`}>Loại</th>
                <th className={`${thCls} text-left`}>Địa chỉ / SĐT</th>
                <th className={`${thCls} text-left`}>Tổ bán hàng</th>
                <th className={`${thCls} text-left`}>Trạng thái</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody>
              {stores.map((s) => (
                <tr
                  key={s.Id}
                  className={`border-b border-slate-100 ${s.IsActive ? '' : 'opacity-50'}`}
                  onDoubleClick={() => canEdit && setEditing({ ...s })}
                >
                  <td className="px-3 py-2 font-mono text-xs">{s.Code}</td>
                  <td className="px-3 py-2 font-medium">
                    {s.Name}
                    {storeId === s.Id && <span className="ml-2 text-[11px] text-[#c8773a]">máy này</span>}
                  </td>
                  <td className="px-3 py-2">
                    {s.Kind === 'production' ? (
                      <Badge tone="amber">Xưởng sản xuất</Badge>
                    ) : (
                      <Badge>{s.AtWorkshop ? 'Cửa hàng · chung chỗ xưởng' : 'Cửa hàng'}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {s.Address || '—'}
                    {s.Phone && <div className="text-slate-400">{s.Phone}</div>}
                  </td>
                  <td className="px-3 py-2 text-xs">{s.SalesGroupName || <span className="text-slate-400">tự tạo khi dùng</span>}</td>
                  <td className="px-3 py-2">{s.IsActive ? <Badge tone="green">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {s.IsActive && storeId !== s.Id && (
                      <button
                        className="text-xs text-slate-600 hover:text-slate-900 mr-2"
                        onClick={() => selectStore(s.Id).catch((e) => toast((e as Error).message, 'error'))}
                        title="Dùng cửa hàng này cho máy / trình duyệt hiện tại"
                      >
                        Dùng cho máy này
                      </button>
                    )}
                    {canEdit && (
                      <button className={rowIconBtn} onClick={() => setEditing({ ...s })} title="Sửa">
                        <Icon name="edit" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <Modal
          title={editing.Id ? `Sửa ${editing.Name}` : 'Thêm cửa hàng'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className={btnSecondary} onClick={() => setEditing(null)}>
                Huỷ
              </button>
              <button className={btnPrimary} onClick={save} disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu'}
              </button>
            </>
          }
        >
          <div className="p-5 grid grid-cols-2 gap-3 text-sm">
            <div>
              <label className={labelCls}>Mã *</label>
              <input className={fieldCls} value={editing.Code || ''} onChange={(e) => set({ Code: e.target.value.toUpperCase() })} placeholder="CH2" />
            </div>
            <div>
              <label className={labelCls}>Thứ tự</label>
              <input
                type="number"
                className={fieldCls}
                value={editing.SortOrder ?? 0}
                onChange={(e) => set({ SortOrder: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Tên *</label>
              <input className={fieldCls} value={editing.Name || ''} onChange={(e) => set({ Name: e.target.value })} placeholder="Cửa hàng Cầu Giấy" />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Loại</label>
              <select
                className={fieldCls}
                value={editing.Kind || 'store'}
                disabled={editing.Id === 1}
                onChange={(e) => set({ Kind: e.target.value as StoreRow['Kind'] })}
              >
                <option value="store">Cửa hàng (bán hàng)</option>
                <option value="production">Xưởng sản xuất (chỉ 1)</option>
              </select>
            </div>
            {editing.Kind !== 'production' && (
              <label className="col-span-2 flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={!!editing.AtWorkshop} onChange={(e) => set({ AtWorkshop: e.target.checked })} className="mt-0.5" />
                <span>
                  Cửa hàng nằm chung chỗ với xưởng — bếp làm xong nhập thẳng kho cửa hàng này (không cần chuyển hàng)
                </span>
              </label>
            )}
            <div className="col-span-2">
              <label className={labelCls}>Địa chỉ</label>
              <input className={fieldCls} value={editing.Address || ''} onChange={(e) => set({ Address: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Số điện thoại</label>
              <input className={fieldCls} value={editing.Phone || ''} onChange={(e) => set({ Phone: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Tổ bán hàng</label>
              <select
                className={fieldCls}
                value={editing.SalesGroupId || ''}
                onChange={(e) => set({ SalesGroupId: Number(e.target.value) || null })}
              >
                <option value="">Tự tạo / tự chọn</option>
                {groups.map((g) => (
                  <option key={g.Id} value={g.Id}>
                    {g.Name}
                  </option>
                ))}
              </select>
            </div>
            <p className="col-span-2 text-[11px] text-slate-500">
              Tổ bán hàng nhận việc kiểm kê cuối ca, hủy hàng và nhận hàng chuyển đến của cửa hàng. Để trống: hệ thống tự tạo
              &quot;Tổ bán hàng &lt;tên cửa hàng&gt;&quot; — thêm thành viên ở Quản trị → App Bếp: tab &amp; nhóm.
            </p>
            {editing.Id !== 1 && (
              <label className="col-span-2 flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={editing.IsActive !== false} onChange={(e) => set({ IsActive: e.target.checked })} />
                Đang dùng
              </label>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
