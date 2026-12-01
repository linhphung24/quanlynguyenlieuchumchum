'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RolePermission } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { APP_ROLES, roleLabel } from '@/lib/constants';

export default function RolePermissionsPage() {
  const { toast } = useApp();
  const [permissions, setPermissions] = useState<RolePermission[]>([]);
  const [selectedRole, setSelectedRole] = useState<string>('ketoan');
  const [saving, setSaving] = useState(false);

  const loadPermissions = useCallback(async () => {
    try {
      const res = await fetch('/api/permissions');
      const data = await res.json();
      if (data.permissions) {
        setPermissions(data.permissions);
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    loadPermissions();
  }, [loadPermissions]);

  const roles = APP_ROLES;

  const currentRolePermissions = useMemo(() => {
    return permissions.filter((p) => p.Role === selectedRole);
  }, [permissions, selectedRole]);

  const handleToggle = (
    id: number,
    field: 'CanView' | 'CanCreate' | 'CanEdit' | 'CanDelete'
  ) => {
    setPermissions((prev) =>
      prev.map((p) => (p.Id === id ? { ...p, [field]: !p[field] } : p))
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: currentRolePermissions }),
      });

      if (res.ok) {
        toast('Đã lưu phân quyền vai trò thành công!', 'success');
        loadPermissions();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu phân quyền');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden">
      {/* Top Toolbar */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-600 font-semibold uppercase">Chọn vai trò:</span>
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
            {roles.map((r) => (
              <button
                key={r}
                onClick={() => setSelectedRole(r)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  selectedRole === r
                    ? 'bg-[#c8773a] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {roleLabel(r)}
              </button>
            ))}
          </div>

          <button
            onClick={loadPermissions}
            className="h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <span>Nạp lại</span>
          </button>
        </div>

        <button
          disabled={saving || selectedRole === 'admin'}
          onClick={handleSave}
          className="h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
        >
          {saving ? 'Đang lưu...' : 'Lưu ma trận phân quyền'}
        </button>
      </div>

      {/* Role Notice */}
      {selectedRole === 'admin' ? (
        <div className="p-3.5 bg-slate-50 border-b border-slate-200 text-slate-900 text-xs flex items-center gap-2">
          <span>Vai trò Quản trị viên (admin) luôn có toàn quyền tuyệt đối đối với tất cả chức năng hệ thống.</span>
        </div>
      ) : null}

      {/* Matrix Table */}
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
        <div>
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2 font-medium w-12 text-center">#</th>
                <th className="px-3 py-2 font-medium">Chức năng / Phân hệ</th>
                <th className="px-3 py-2 font-medium w-48 font-mono">Mã phân hệ (Key)</th>
                <th className="px-3 py-2 font-medium w-24 text-center">Xem</th>
                <th className="px-3 py-2 font-medium w-24 text-center">Thêm</th>
                <th className="px-3 py-2 font-medium w-24 text-center">Sửa</th>
                <th className="px-3 py-2 font-medium w-24 text-center">Xóa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentRolePermissions.map((p, idx) => (
                <tr key={p.Id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                  <td className="px-3 py-2 font-semibold text-slate-800">{p.FeatureName}</td>
                  <td className="px-3 py-2 font-mono text-slate-500">{p.FeatureKey}</td>
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      disabled={selectedRole === 'admin'}
                      checked={p.CanView}
                      onChange={() => handleToggle(p.Id, 'CanView')}
                      className="w-4 h-4 rounded text-[#c8773a] border-slate-300 cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      disabled={selectedRole === 'admin'}
                      checked={p.CanCreate}
                      onChange={() => handleToggle(p.Id, 'CanCreate')}
                      className="w-4 h-4 rounded text-[#c8773a] border-slate-300 cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      disabled={selectedRole === 'admin'}
                      checked={p.CanEdit}
                      onChange={() => handleToggle(p.Id, 'CanEdit')}
                      className="w-4 h-4 rounded text-[#c8773a] border-slate-300 cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      disabled={selectedRole === 'admin'}
                      checked={p.CanDelete}
                      onChange={() => handleToggle(p.Id, 'CanDelete')}
                      className="w-4 h-4 rounded text-[#c8773a] border-slate-300 cursor-pointer"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer */}
      <div className="h-12 bg-white border-t border-slate-200 px-6 flex items-center justify-between text-xs text-slate-600">
        <div>
          Đang xem quyền của vai trò: <strong className="text-[#a35f2c] font-semibold">{roleLabel(selectedRole)} ({selectedRole})</strong>
        </div>
        <div className="text-[11px] text-slate-400">
          Quyền được áp dụng ngay sau khi lưu và người dùng đăng nhập lại hoặc chuyển trang.
        </div>
      </div>
    </div>
  );
}
