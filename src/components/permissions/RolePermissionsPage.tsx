'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RolePermission } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { APP_ROLES, roleLabel } from '@/lib/constants';
import { Icon, Spinner, btnIcon, btnPrimary, inputCls, pageCls, tableWrapCls, tdCls, thCls, theadCls, toolbarCls } from '@/components/shared/ui';
import { Segmented } from '@/components/shared/controls';

type Field = 'CanView' | 'CanCreate' | 'CanEdit' | 'CanDelete';
const FIELDS: [Field, string][] = [
  ['CanView', 'Xem'],
  ['CanCreate', 'Thêm'],
  ['CanEdit', 'Sửa'],
  ['CanDelete', 'Xoá'],
];

/** Gom quyền theo phân hệ, tên gọi trùng với menu. Khoá không có ở đây rơi vào nhóm "Khác" với tên lưu trong CSDL. */
const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: 'Bán hàng tại quầy',
    items: [
      ['Menu_POSTables', 'Sơ đồ bàn và bán hàng'],
      ['Menu_POSShifts', 'Ca bán hàng và doanh thu'],
      ['Menu_POSMenu', 'Menu bán'],
      ['Menu_POSTableSettings', 'Cài đặt tầng và bàn'],
      ['Menu_POSReceiptTemplate', 'Mẫu hóa đơn in'],
      ['Menu_POSPaymentSettings', 'Ngân hàng QR và màn hình khách'],
      ['Menu_EInvoices', 'Hóa đơn điện tử'],
    ],
  },
  {
    title: 'Kho nguyên liệu',
    items: [
      ['Menu_Products', 'Kho hàng và giá vốn'],
      ['Menu_Invoices_Import', 'Phiếu nhập kho'],
      ['Menu_Invoices_Export', 'Phiếu xuất kho'],
      ['Menu_StockOpening', 'Tồn đầu kỳ'],
      ['Menu_Batches', 'Lô hàng và hạn dùng'],
      ['Menu_SummaryReport', 'Báo cáo tồn kho'],
      ['Menu_Recipes', 'Công thức và định mức'],
      ['Menu_Suppliers', 'Nhà cung cấp'],
    ],
  },
  {
    title: 'Kế toán',
    items: [
      ['Menu_Vouchers_Thu', 'Phiếu thu'],
      ['Menu_Vouchers_Chi', 'Phiếu chi'],
    ],
  },
  {
    title: 'Chat và đơn đặt',
    items: [
      ['Menu_ChatInbox', 'Hộp thư và khách hàng'],
      ['Menu_ChatOrders', 'Đơn đặt hàng'],
      ['Menu_ChatSettings', 'Kết nối kênh chat'],
    ],
  },
  {
    title: 'Bếp và thành phẩm',
    items: [
      ['Menu_ProductionTasks', 'Công việc bếp'],
      ['Menu_FinishedGoods', 'Kho thành phẩm'],
      ['Menu_Workflows', 'Quy trình sản xuất'],
    ],
  },
  {
    title: 'Nhân sự',
    items: [
      ['Menu_HR', 'Nhân sự và chấm công'],
      ['Menu_Payroll', 'Bảng lương'],
    ],
  },
  {
    title: 'Quản trị',
    items: [
      ['Menu_Users', 'Tài khoản người dùng'],
      ['Menu_RolePermissions', 'Phân quyền'],
      ['Menu_ZaloNotification', 'Báo tồn kho qua Zalo'],
      ['Menu_OnlineShop', 'Cửa hàng online'],
    ],
  },
];
const KNOWN = new Set(GROUPS.flatMap((g) => g.items.map(([k]) => k)));
/** Tên lưu trong CSDL có biểu tượng cảm xúc ở đầu → bỏ khi hiển thị */
const plainName = (s: string) => (s || '').replace(/^[^\p{L}\p{N}]+/u, '');

export default function RolePermissionsPage() {
  const { toast } = useApp();
  const [permissions, setPermissions] = useState<RolePermission[]>([]);
  const [saved, setSaved] = useState<RolePermission[]>([]);
  const [selectedRole, setSelectedRole] = useState<string>('ketoan');
  const [saving, setSaving] = useState(false);

  const loadPermissions = useCallback(async () => {
    try {
      const res = await fetch('/api/permissions');
      const data = await res.json();
      if (!res.ok || !data.permissions) throw new Error(data.error || 'Không tải được phân quyền');
      setPermissions(data.permissions);
      setSaved(data.permissions);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  }, [toast]);

  useEffect(() => {
    loadPermissions();
  }, [loadPermissions]);

  const current = useMemo(() => permissions.filter((p) => p.Role === selectedRole), [permissions, selectedRole]);
  const isAdmin = selectedRole === 'admin';
  /** Số ô đã đổi so với bản đã lưu, tính theo từng vai trò */
  const changedByRole = useMemo(() => {
    const old = new Map(saved.map((p) => [p.Id, p]));
    const m: Record<string, number> = {};
    for (const p of permissions) for (const [f] of FIELDS) if (old.get(p.Id) && old.get(p.Id)![f] !== p[f]) m[p.Role] = (m[p.Role] || 0) + 1;
    return m;
  }, [permissions, saved]);
  const changed = changedByRole[selectedRole] || 0;
  const otherChanged = Object.keys(changedByRole).filter((r) => r !== selectedRole);

  const sections = useMemo(() => {
    const byKey = new Map(current.map((p) => [p.FeatureKey, p]));
    const list = GROUPS.map((g) => ({
      title: g.title,
      rows: g.items.filter(([k]) => byKey.has(k)).map(([k, label]) => ({ p: byKey.get(k)!, label })),
    }));
    list.push({ title: 'Khác', rows: current.filter((p) => !KNOWN.has(p.FeatureKey)).map((p) => ({ p, label: plainName(p.FeatureName) || p.FeatureKey })) });
    return list.filter((g) => g.rows.length);
  }, [current]);

  const toggle = (id: number, field: Field) => setPermissions((prev) => prev.map((p) => (p.Id === id ? { ...p, [field]: !p[field] } : p)));

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: current }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Không lưu được phân quyền');
      toast(`Đã lưu quyền của ${roleLabel(selectedRole)}`, 'success');
      // Chỉ ghi nhận vai trò vừa lưu, giữ thay đổi đang dở của vai trò khác
      setSaved((prev) => prev.map((p) => (p.Role === selectedRole ? current.find((c) => c.Id === p.Id) || p : p)));
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const reload = () => {
    if (Object.keys(changedByRole).length && !window.confirm('Bỏ các thay đổi chưa lưu và tải lại?')) return;
    loadPermissions();
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="hidden lg:block">
          <Segmented value={selectedRole} onChange={setSelectedRole} label="Vai trò" options={APP_ROLES.map((r) => [r, roleLabel(r)] as [string, string])} />
        </div>
        <select className={`${inputCls} lg:hidden flex-1 min-w-0`} value={selectedRole} onChange={(e) => setSelectedRole(e.target.value)} aria-label="Vai trò">
          {APP_ROLES.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <button onClick={reload} className={btnIcon} title="Tải lại" aria-label="Tải lại">
            <Icon name="refresh" />
          </button>
          <button disabled={saving || isAdmin || !changed} onClick={handleSave} className={btnPrimary}>
            <Icon name="save" /> {saving ? 'Đang lưu...' : changed ? `Lưu ${changed} thay đổi` : 'Lưu'}
          </button>
        </div>
      </div>

      <p className="px-4 md:px-5 pb-3 text-[13px] text-[#5b4a3b]">
        {isAdmin
          ? 'Quản trị viên luôn có mọi quyền, không cần chỉnh.'
          : 'Bỏ ô Xem thì mục đó không hiện trong menu. Người dùng đăng nhập lại sẽ nhận quyền mới.'}
        {otherChanged.length > 0 && <b className="text-[#6b3a10]"> Còn thay đổi chưa lưu ở: {otherChanged.map(roleLabel).join(', ')}.</b>}
      </p>

      <div className={tableWrapCls}>
        {!permissions.length ? (
          <div className="py-16">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className={theadCls}>
              <tr>
                <th className={thCls}>Chức năng</th>
                {FIELDS.map(([f, label]) => (
                  <th key={f} className="px-1 md:px-3 py-2.5 font-bold w-14 md:w-28 text-center">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            {sections.map((g) => (
              <tbody key={g.title}>
                <tr className="bg-[#faf6f1] border-y border-[#efe6db]">
                  <th colSpan={5} scope="colgroup" className="px-3 py-2 text-[13px] font-extrabold text-[#1a0f07]">
                    {g.title}
                  </th>
                </tr>
                {g.rows.map(({ p, label }) => (
                  <tr key={p.Id} className="border-b border-[#efe6db] hover:bg-[#faf6f1]">
                    <td className={`${tdCls} font-semibold`} title={p.FeatureKey}>
                      {label}
                    </td>
                    {FIELDS.map(([f, fl]) => (
                      <td key={f} className="p-0 text-center">
                        <label className={`flex h-11 items-center justify-center ${isAdmin ? '' : 'cursor-pointer'}`}>
                          <input
                            type="checkbox"
                            aria-label={`${fl}: ${label}`}
                            disabled={isAdmin}
                            checked={p[f]}
                            onChange={() => toggle(p.Id, f)}
                            className="w-[18px] h-[18px] accent-[#1a0f07]"
                          />
                        </label>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}
      </div>
    </div>
  );
}
