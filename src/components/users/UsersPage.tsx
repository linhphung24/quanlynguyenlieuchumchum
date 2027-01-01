'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { User } from '@/types';
import { UNASSIGNED_ROLE, USER_ROLES, isUnassignedRole, roleLabel } from '@/lib/constants';
import { useApp } from '@/contexts/AppContext';

import {
  Badge,
  BadgeTone,
  Icon,
  Modal,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  inputCls,
  labelCls,
  pageCls,
  rowIconBtn,
  rowIconBtnDanger,
  tableWrapCls,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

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
  { id: 'chat', label: 'Chat khách hàng', hint: 'cần quyền Hộp thư' },
  { id: 'tasks', label: 'Công việc bếp', hint: 'cần quyền Công việc bếp' },
  { id: 'sales', label: 'Bán hàng và duyệt hóa đơn', hint: 'cần quyền Ca bán hàng' },
];

const ROLE_TONES: Record<string, BadgeTone> = { admin: 'red', manager: 'amber', none: 'blue' };
const fmtDay = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/** Danh sách ô tích: dòng đầu = "tất cả / mặc định", tích thì các dòng dưới mờ đi. */
function CheckList({
  allLabel,
  value,
  onAll,
  onToggle,
  options,
  empty,
}: {
  allLabel: string;
  /** null = tất cả */
  value: (string | number)[] | null;
  onAll: (on: boolean) => void;
  onToggle: (id: any) => void;
  options: { id: string | number; label: string; hint?: string }[];
  empty?: string;
}) {
  const row = 'flex items-center gap-2.5 px-3 py-2 text-[13px]';
  return (
    <div className="border border-[#d6c7b6] rounded-lg overflow-hidden">
      <label className={`${row} bg-[#faf6f1] border-b border-[#efe6db] font-semibold cursor-pointer`}>
        <input type="checkbox" checked={value === null} onChange={(e) => onAll(e.target.checked)} className="w-4 h-4 accent-[#1a0f07]" />
        {allLabel}
      </label>
      <div className="max-h-44 overflow-y-auto custom-scrollbar">
        {!options.length && empty && <p className={`${row} text-[#7a6656]`}>{empty}</p>}
        {options.map((o) => (
          <label key={o.id} className={`${row} ${value === null ? 'opacity-50' : 'cursor-pointer hover:bg-[#faf6f1]'}`}>
            <input
              type="checkbox"
              disabled={value === null}
              checked={value === null || value.includes(o.id)}
              onChange={() => onToggle(o.id)}
              className="w-4 h-4 accent-[#1a0f07]"
            />
            <span className="flex-1 min-w-0 truncate">{o.label}</span>
            {o.hint && <span className="text-xs text-[#7a6656] shrink-0">{o.hint}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}

const Warn = ({ children }: { children: React.ReactNode }) => <p className="mt-1.5 text-xs font-semibold text-[#8c1d16]">{children}</p>;

export default function UsersPage() {
  const { hasPermission, toast, user: currentUser, stores: myStores } = useApp();
  const [users, setUsers] = useState<User[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [saving, setSaving] = useState(false);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [role, setRole] = useState<User['Role']>(UNASSIGNED_ROLE);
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
      if (!res.ok || !data.users) throw new Error(data.error || 'Không tải được danh sách tài khoản');
      setUsers(data.users);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setLoaded(true);
    }
  }, [toast]);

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
    setRole(UNASSIGNED_ROLE);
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
      toast('Nhập tên đăng nhập và họ tên', 'error');
      return;
    }
    // Tạo mới bắt buộc có mật khẩu; sửa thì để trống = giữ mật khẩu cũ
    if ((!editingUser || password) && password.length < 6) {
      toast('Mật khẩu cần ít nhất 6 ký tự', 'error');
      return;
    }

    setSaving(true);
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
        toast(editingUser ? `Đã lưu tài khoản ${username}` : `Đã thêm tài khoản ${username}`, 'success');
        setModalOpen(false);
        loadUsers();
      } else {
        const d = await res.json().catch(() => ({}));
        toast(d.error || 'Không lưu được tài khoản', 'error');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (u: User) => {
    if (u.Id === currentUser?.Id) {
      toast('Không thể xoá tài khoản bạn đang dùng', 'error');
      return;
    }
    const ok = window.confirm(`Xoá tài khoản ${u.Username} (${u.FullName})?\nNgười này sẽ không đăng nhập được nữa.`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/users?id=${u.Id}`, { method: 'DELETE' });
      if (res.ok) {
        toast(`Đã xoá tài khoản ${u.Username}`, 'success');
        loadUsers();
      } else {
        const d = await res.json().catch(() => ({}));
        toast(d.error || 'Không xoá được tài khoản', 'error');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const shown = useMemo(() => {
    const q = foldText(search.trim());
    return users.filter(
      (u) =>
        (!roleFilter || u.Role === roleFilter) &&
        (!q || [u.Username, u.FullName, u.Position, u.Phone].some((v) => foldText(v).includes(q)))
    );
  }, [users, search, roleFilter]);

  const access = (ids: number[] | null | undefined, isAdmin: boolean, name: (id: number) => string) =>
    isAdmin || ids == null ? (
      <span className="text-[#7a6656]">Tất cả</span>
    ) : ids.length === 0 ? (
      <span className="text-[#8c1d16] font-semibold">Không có</span>
    ) : (
      ids.map(name).join(', ')
    );

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          <button onClick={handleOpenAdd} className={btnPrimary}>
            <Icon name="plus" /> Thêm tài khoản
          </button>
          <button onClick={loadUsers} className={btnIcon} title="Tải lại" aria-label="Tải lại">
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-[#5b4a3b] mr-1">
            <b className="text-[#1a0f07] tabular-nums">{shown.length}</b> tài khoản
          </span>
          <select className={inputCls} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Lọc vai trò">
            <option value="">Mọi vai trò</option>
            {USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Tên, tài khoản, SĐT..." />
        </div>
      </div>

      <div className={tableWrapCls}>
        {!loaded ? (
          <div className="py-16">
            <Spinner />
          </div>
        ) : (
          <table className="w-full min-w-[44rem] text-left text-[13px]">
            <thead className={theadCls}>
              <tr>
                <th className={thCls}>Người dùng</th>
                <th className={thCls}>Vai trò</th>
                <th className={thCls}>Tài khoản chat</th>
                {allStores.length > 1 && <th className={thCls}>Cửa hàng</th>}
                <th className={thCls}>Ngày tạo</th>
                <th className={`${thCls} w-20`} aria-label="Thao tác" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efe6db]">
              {!shown.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-12 text-center text-[#7a6656]">
                    Không có tài khoản nào khớp.
                  </td>
                </tr>
              )}
              {shown.map((u) => (
                <tr key={u.Id} className="hover:bg-[#faf6f1]" onDoubleClick={() => handleOpenEdit(u)}>
                  <td className={tdCls}>
                    <span className="block font-semibold">{u.FullName}</span>
                    <span className="block text-xs text-[#7a6656]">{[u.Username, u.Position, u.Phone].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className={`${tdCls} whitespace-nowrap`}>
                    <Badge tone={ROLE_TONES[u.Role] || 'neutral'}>{roleLabel(u.Role) || 'Nhân viên bán hàng'}</Badge>
                  </td>
                  <td className={tdCls}>{isUnassignedRole(u.Role) ? <span className="text-[#7a6656]">Chưa có quyền</span> : access(u.ChatAccountIds, u.Role === 'admin', accountName)}</td>
                  {allStores.length > 1 && <td className={tdCls}>{isUnassignedRole(u.Role) ? <span className="text-[#7a6656]">Chưa có quyền</span> : access(u.StoreIds, u.Role === 'admin', storeLabel)}</td>}
                  <td className={`${tdCls} whitespace-nowrap`}>
                    <span className="block tabular-nums">{fmtDay(u.CreatedAt)}</span>
                    {u.CreatedBy && <span className="block text-xs text-[#7a6656]">{u.CreatedBy}</span>}
                  </td>
                  <td className={`${tdCls} text-right whitespace-nowrap`}>
                    <button onClick={() => handleOpenEdit(u)} className={rowIconBtn} title="Sửa" aria-label={`Sửa ${u.Username}`}>
                      <Icon name="edit" />
                    </button>
                    <button onClick={() => handleDelete(u)} className={rowIconBtnDanger} title="Xoá" aria-label={`Xoá ${u.Username}`}>
                      <Icon name="trash" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <Modal
          title={editingUser ? `Sửa tài khoản ${editingUser.Username}` : 'Thêm tài khoản'}
          onClose={() => setModalOpen(false)}
          width="max-w-xl"
          footer={
            <>
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" form="user-form" disabled={saving} className={btnPrimary}>
                <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu tài khoản'}
              </button>
            </>
          }
        >
          <form id="user-form" onSubmit={handleSave} className="p-5 space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="u-name">Tên đăng nhập *</label>
                <input
                  id="u-name"
                  required
                  disabled={Boolean(editingUser)}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="VD: ketoan01"
                  className={fieldCls}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="u-pass">{editingUser ? 'Mật khẩu mới' : 'Mật khẩu *'}</label>
                <input
                  id="u-pass"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingUser ? 'Để trống nếu không đổi' : 'Ít nhất 6 ký tự'}
                  className={fieldCls}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="u-full">Họ và tên *</label>
                <input id="u-full" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="VD: Nguyễn Văn A" className={fieldCls} />
              </div>
              <div>
                <label className={labelCls} htmlFor="u-pos">Chức vụ</label>
                <input
                  id="u-pos"
                  maxLength={100}
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  placeholder="Để trống thì hiện tên vai trò"
                  className={fieldCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls} htmlFor="u-role">Vai trò</label>
                <select id="u-role" value={role} onChange={(e) => setRole(e.target.value as any)} className={fieldCls}>
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </select>
                {isUnassignedRole(role) && <p className="mt-1.5 text-xs text-[#7a6656]">Người này đăng nhập được nhưng chưa vào phân hệ nào. Chọn vai trò để cấp quyền.</p>}
              </div>
            </div>

            <div>
              <p className={labelCls}>Tài khoản chat được xem</p>
              {role === 'admin' ? (
                <p className="text-[13px] text-[#5b4a3b]">Quản trị viên xem được mọi tài khoản chat.</p>
              ) : (
                <CheckList
                  allLabel="Tất cả, kể cả tài khoản kết nối sau này"
                  value={chatAccess}
                  onAll={(on) => setChatAccess(on ? null : [])}
                  onToggle={toggleChatAccount}
                  options={chatAccounts.map((a) => ({ id: a.Id, label: a.Name, hint: CHANNEL_NAMES[a.Channel] || a.Channel }))}
                  empty="Chưa kết nối tài khoản chat nào."
                />
              )}
              {role !== 'admin' && chatAccess !== null && chatAccess.length === 0 && <Warn>Chưa chọn tài khoản nào nên người này không xem được hội thoại.</Warn>}
            </div>

            {allStores.length > 1 && (
              <div>
                <p className={labelCls}>Cửa hàng được làm việc</p>
                <CheckList
                  allLabel="Mọi cửa hàng"
                  value={storeAccess}
                  onAll={(on) => setStoreAccess(on ? null : [])}
                  onToggle={(id: number) => setStoreAccess((prev) => (prev === null ? prev : prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                  options={allStores.filter((st) => st.IsActive).map((st) => ({ id: st.Id, label: st.Name }))}
                />
                {role !== 'admin' && storeAccess !== null && storeAccess.length === 0 && <Warn>Chưa chọn cửa hàng nào nên người này không bán hàng, không xem kho được.</Warn>}
              </div>
            )}

            <div>
              <p className={labelCls}>Các mục hiện trên app điện thoại</p>
              <CheckList
                allLabel="Theo quyền của vai trò"
                value={mobileTiles}
                onAll={(on) => setMobileTiles(on ? null : MOBILE_TILE_OPTIONS.map((t) => t.id))}
                onToggle={(id: MobileTile) => setMobileTiles((prev) => (prev === null ? prev : prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                options={MOBILE_TILE_OPTIONS}
              />
              <p className="mt-1.5 text-xs text-[#7a6656]">Chỉ ẩn bớt mục, không cấp thêm quyền.</p>
              {mobileTiles !== null && mobileTiles.length === 0 && <Warn>Chưa chọn mục nào nên người này không đăng nhập được app.</Warn>}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
