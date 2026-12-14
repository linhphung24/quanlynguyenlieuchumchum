'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { User } from '@/types';
import { APP_ROLES, roleLabel } from '@/lib/constants';
import { useApp } from '@/contexts/AppContext';

import { Icon } from '@/components/shared/ui';

interface ChatAccountOpt {
  Id: number;
  Channel: string;
  Name: string;
}

const CHANNEL_NAMES: Record<string, string> = {
  facebook: 'Facebook',
  zalo_oa: 'Zalo OA',
  zalo_personal: 'Zalo cá nhân',
};


type MobileTile = 'chat' | 'tasks' | 'sales';
const MOBILE_TILE_OPTIONS: { id: MobileTile; label: string; hint: string }[] = [
  { id: 'chat', label: 'Chat khách hàng', hint: 'quyền Chat' },
  { id: 'tasks', label: 'Giao việc (Công việc bếp)', hint: 'quyền Công việc' },
  { id: 'sales', label: 'Bán hàng (ca, duyệt HĐĐT)', hint: 'quyền Ca bán hàng / QL·KT·thủ kho' },
];

export default function UsersPage() {
  const { hasPermission, toast, user: currentUser, stores: myStores } = useApp();
  const [users, setUsers] = useState<User[]>([]);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [role, setRole] = useState<User['Role']>('staff');
  // Phân quyền tài khoản chat: null = tất cả
  const [chatAccess, setChatAccess] = useState<number[] | null>(null);
  /** Ô Dashboard app điện thoại: null = theo quyền vai trò */
  const [mobileTiles, setMobileTiles] = useState<MobileTile[] | null>(null);
  const [chatAccounts, setChatAccounts] = useState<ChatAccountOpt[]>([]);
  /** Cửa hàng được làm việc: null = mọi cửa hàng */
  const [storeAccess, setStoreAccess] = useState<number[] | null>(null);
  const [allStores, setAllStores] = useState<{ Id: number; Name: string; IsActive: boolean }[]>([]);

  const loadUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/users');
      const data = await res.json();
      if (data.users) {
        setUsers(data.users);
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  const loadChatAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/chat/accounts?all=1');
      const data = await res.json();
      if (Array.isArray(data.accounts)) setChatAccounts(data.accounts);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    loadUsers();
    loadChatAccounts();
    fetch('/api/stores?manage=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setAllStores(d.stores || []))
      .catch(() => {});
  }, [loadUsers, loadChatAccounts]);

  const storeLabel = (id: number) => allStores.find((s) => s.Id === id)?.Name || myStores.find((s) => s.Id === id)?.Name || `#${id}`;

  const accountName = (id: number) => chatAccounts.find((a) => a.Id === id)?.Name || `#${id}`;

  const toggleChatAccount = (id: number) => {
    setChatAccess((prev) => {
      const cur = prev ?? [];
      return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    });
  };

  const handleOpenAdd = () => {
    setEditingUser(null);
    setUsername('');
    setPassword('123456');
    setFullName('');
    setPosition('');
    setRole('staff');
    setChatAccess(null);
    setMobileTiles(null);
    setStoreAccess(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (u: User) => {
    setEditingUser(u);
    setUsername(u.Username);
    setPassword('');
    setFullName(u.FullName);
    setPosition(u.Position || '');
    setRole(u.Role);
    setChatAccess(u.ChatAccountIds ?? null);
    setMobileTiles(u.MobileModules ?? null);
    setStoreAccess(u.StoreIds ?? null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !fullName.trim()) {
      alert('Vui lòng điền đầy đủ tên đăng nhập và họ tên.');
      return;
    }
    // Tạo mới bắt buộc có mật khẩu; sửa thì để trống = giữ mật khẩu cũ
    if ((!editingUser || password) && password.length < 6) {
      alert('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user: {
            Id: editingUser?.Id || 0,
            Username: username,
            FullName: fullName,
            Position: position,
            Role: role,
            // Chỉ gửi những Id còn tồn tại (tài khoản đã ngắt sẽ tự rơi khỏi danh sách)
            ChatAccountIds:
              chatAccess === null ? null : chatAccess.filter((id) => chatAccounts.some((a) => a.Id === id)),
            MobileModules: mobileTiles,
            // Chỉ gửi khi đã tải được danh sách cửa hàng (không thì giữ nguyên)
            ...(allStores.length ? { StoreIds: storeAccess } : {}),
          },
          password,
        }),
      });

      if (res.ok) {
        toast(editingUser ? 'Cập nhật tài khoản thành công' : 'Thêm tài khoản thành công', 'success');
        setModalOpen(false);
        loadUsers();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDelete = async (u: User) => {
    if (u.Id === currentUser?.Id) {
      alert('Bạn không thể xóa chính tài khoản đang đăng nhập.');
      return;
    }
    const ok = confirm(`Bạn có chắc muốn xóa tài khoản '${u.Username}'?`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/users?id=${u.Id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Đã xóa tài khoản thành công', 'success');
        loadUsers();
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={handleOpenAdd}
            className="h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <span>Thêm tài khoản</span>
          </button>

          <button
            onClick={loadUsers}
            className="h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <span>Nạp lại</span>
          </button>
        </div>

        <div className="text-xs text-slate-500">
          Tổng số tài khoản: <strong className="text-slate-800">{users.length}</strong>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
        <div>
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2 font-medium w-12 text-center">#</th>
                <th className="px-3 py-2 font-medium w-40">Tên đăng nhập</th>
                <th className="px-3 py-2 font-medium w-52">Họ và tên</th>
                <th className="px-3 py-2 font-medium w-36 text-center">Vai trò</th>
                <th className="px-3 py-2 font-medium">Tài khoản chat</th>
                {allStores.length > 1 && <th className="px-3 py-2 font-medium">Cửa hàng</th>}
                <th className="px-3 py-2 font-medium w-36">Ngày tạo</th>
                <th className="px-3 py-2 font-medium w-36">Người tạo</th>
                <th className="px-3 py-2 font-medium w-24 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u, idx) => {
                const roleDisplay = roleLabel(u.Role) || 'Nhân viên bán hàng';

                const roleBadgeColor =
                  u.Role === 'admin'
                    ? 'bg-rose-100 text-rose-800 border-rose-200'
                    : u.Role === 'manager'
                    ? 'bg-slate-100 text-slate-800 border-slate-200'
                    : u.Role === 'ketoan'
                    ? 'bg-slate-100 text-slate-900 border-slate-200'
                    : u.Role === 'thukho'
                    ? 'bg-[#f7e9d7] text-[#a35f2c] border-[#e8c9a8]'
                    : u.Role === 'trucpage'
                    ? 'bg-teal-50 text-teal-800 border-teal-200'
                    : 'bg-emerald-100 text-emerald-800 border-emerald-200';

                return (
                  <tr key={u.Id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">{u.Username}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">
                      {u.FullName}
                      {(u.Position || u.Phone) && (
                        <div className="text-[11px] font-normal text-slate-500">
                          {[u.Position, u.Phone].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${roleBadgeColor}`}
                      >
                        {roleDisplay}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {u.Role === 'admin' || u.ChatAccountIds == null ? (
                        <span className="text-slate-400">Tất cả</span>
                      ) : u.ChatAccountIds.length === 0 ? (
                        <span className="text-rose-700">Không có</span>
                      ) : (
                        <span title={u.ChatAccountIds.map(accountName).join(', ')}>
                          {u.ChatAccountIds.map(accountName).join(', ')}
                        </span>
                      )}
                    </td>
                    {allStores.length > 1 && (
                      <td className="px-3 py-2 text-slate-600">
                        {u.Role === 'admin' || u.StoreIds == null ? (
                          <span className="text-slate-400">Tất cả</span>
                        ) : u.StoreIds.length === 0 ? (
                          <span className="text-rose-700">Không có</span>
                        ) : (
                          u.StoreIds.map(storeLabel).join(', ')
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2 text-slate-500">
                      {u.CreatedAt ? u.CreatedAt.split('T')[0] : '—'}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{u.CreatedBy || '—'}</td>
                    <td className="px-3 py-2 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => handleOpenEdit(u)}
                          className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                          title="Sửa"
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          onClick={() => handleDelete(u)}
                          className="p-1 rounded text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                          title="Xóa"
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 text-slate-800 w-full max-w-md rounded-lg shadow-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingUser ? 'Sửa Tài Khoản' : 'Thêm Tài Khoản Mới'}
              </h2>
              <button
                onClick={() => setModalOpen(false)}
                className="h-7 w-7 shrink-0 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 flex items-center justify-center" title="Đóng"
              >
                <Icon name="x" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Tên đăng nhập *
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingUser)}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="VD: ketoan01"
                  className="w-full bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs font-mono text-slate-800 focus:outline-none focus:border-[#c8773a] disabled:opacity-50 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Họ và tên *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="VD: Nguyễn Văn A"
                  className="w-full bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs text-slate-800 focus:outline-none focus:border-[#c8773a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Chức vụ
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  placeholder="Để trống = theo vai trò (VD: Tổ trưởng bếp)"
                  className="w-full bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs text-slate-800 focus:outline-none focus:border-[#c8773a]"
                />
                <p className="mt-1 text-[11px] text-slate-500">Hiện ở góc app điện thoại cạnh tên nhân viên.</p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Vai trò (Role)
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs text-slate-800 focus:outline-none focus:border-[#c8773a]"
                >
                  {APP_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)} ({r})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Tài khoản chat được truy cập
                </label>
                {role === 'admin' ? (
                  <p className="text-xs text-slate-500">Quản trị viên luôn xem được mọi tài khoản chat.</p>
                ) : (
                  <div className="border border-slate-200 rounded-md">
                    <label className="flex items-center gap-2 px-2.5 py-1.5 text-xs border-b border-slate-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={chatAccess === null}
                        onChange={(e) => setChatAccess(e.target.checked ? null : [])}
                        className="accent-[#c8773a]"
                      />
                      <span className="font-medium">Tất cả tài khoản (kể cả tài khoản kết nối sau này)</span>
                    </label>
                    <div className="max-h-40 overflow-y-auto custom-scrollbar">
                      {chatAccounts.length === 0 && (
                        <p className="px-2.5 py-2 text-xs text-slate-400">Chưa kết nối tài khoản chat nào.</p>
                      )}
                      {chatAccounts.map((a) => (
                        <label
                          key={a.Id}
                          className={`flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer ${
                            chatAccess === null ? 'opacity-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={chatAccess === null}
                            checked={chatAccess === null || chatAccess.includes(a.Id)}
                            onChange={() => toggleChatAccount(a.Id)}
                            className="accent-[#c8773a]"
                          />
                          <span className="flex-1 truncate">{a.Name}</span>
                          <span className="text-[11px] text-slate-400">{CHANNEL_NAMES[a.Channel] || a.Channel}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {role !== 'admin' && chatAccess !== null && chatAccess.length === 0 && (
                  <p className="mt-1 text-[11px] text-rose-700">Không chọn tài khoản nào → không xem được hội thoại chat.</p>
                )}
              </div>

              {allStores.length > 1 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">Cửa hàng được làm việc</label>
                  <div className="border border-slate-200 rounded-md">
                    <label className="flex items-center gap-2 px-2.5 py-1.5 text-xs border-b border-slate-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={storeAccess === null}
                        onChange={(e) => setStoreAccess(e.target.checked ? null : [])}
                        className="accent-[#c8773a]"
                      />
                      <span className="font-medium">Mọi cửa hàng / kho</span>
                    </label>
                    {allStores
                      .filter((st) => st.IsActive)
                      .map((st) => (
                        <label
                          key={st.Id}
                          className={`flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer ${
                            storeAccess === null ? 'opacity-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={storeAccess === null}
                            checked={storeAccess === null || storeAccess.includes(st.Id)}
                            onChange={() =>
                              setStoreAccess((prev) =>
                                prev === null ? prev : prev.includes(st.Id) ? prev.filter((x) => x !== st.Id) : [...prev, st.Id]
                              )
                            }
                            className="accent-[#c8773a]"
                          />
                          <span>{st.Name}</span>
                        </label>
                      ))}
                  </div>
                  {role !== 'admin' && storeAccess !== null && storeAccess.length === 0 && (
                    <p className="mt-1 text-[11px] text-rose-700">Không chọn cửa hàng nào → không bán hàng / không xem kho được.</p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Ô trên Dashboard app điện thoại
                </label>
                <div className="border border-slate-200 rounded-md">
                  <label className="flex items-center gap-2 px-2.5 py-1.5 text-xs border-b border-slate-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mobileTiles === null}
                      onChange={(e) => setMobileTiles(e.target.checked ? null : MOBILE_TILE_OPTIONS.map((t) => t.id))}
                      className="accent-[#c8773a]"
                    />
                    <span className="font-medium">Theo quyền của vai trò (mặc định)</span>
                  </label>
                  {MOBILE_TILE_OPTIONS.map((t) => (
                    <label
                      key={t.id}
                      className={`flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer ${
                        mobileTiles === null ? 'opacity-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={mobileTiles === null}
                        checked={mobileTiles === null || mobileTiles.includes(t.id)}
                        onChange={() =>
                          setMobileTiles((prev) =>
                            prev === null ? prev : prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                          )
                        }
                        className="accent-[#c8773a]"
                      />
                      <span className="flex-1">{t.label}</span>
                      <span className="text-[11px] text-slate-400">{t.hint}</span>
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Chỉ ẩn bớt ô, không cấp thêm quyền: ô vẫn cần quyền tương ứng của vai trò (Ma trận phân quyền).
                </p>
                {mobileTiles !== null && mobileTiles.length === 0 && (
                  <p className="mt-1 text-[11px] text-rose-700">Không chọn ô nào → không đăng nhập được app điện thoại.</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  {editingUser ? 'Mật khẩu mới (để trống nếu không đổi)' : 'Mật khẩu khởi tạo'}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingUser ? '••••••••' : 'Nhập mật khẩu'}
                  className="w-full bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs text-slate-800 focus:outline-none focus:border-[#c8773a]"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
                >
                  Lưu tài khoản
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
