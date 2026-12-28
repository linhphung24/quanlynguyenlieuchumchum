'use client';

import React, { useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import DesktopWindowControls from '@/components/layout/DesktopWindowControls';
import { Icon, btnPrimary, btnSecondary } from '@/components/shared/ui';

/** Tài khoản mới tạo, chưa được gán vai trò (UNASSIGNED_ROLE) → chưa vào được phân hệ nào. */
export default function NoAccessScreen() {
  const { user, logout, refreshSession, toast } = useApp();
  const [checking, setChecking] = useState(false);

  const recheck = async () => {
    setChecking(true);
    try {
      const role = await refreshSession();
      if (role === user?.Role) toast('Tài khoản vẫn chưa được phân quyền', 'info');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="relative min-h-[100dvh] bg-[#f4efe8] flex items-center justify-center p-5">
      <DesktopWindowControls className="absolute top-3 right-3" onError={(m) => toast(m, 'error')} />
      <div className="w-full max-w-md bg-white rounded-2xl p-6 sm:p-8 text-center">
        <div className="mx-auto w-12 h-12 rounded-xl bg-[#ffe7c7] text-[#6b3a10] flex items-center justify-center">
          <Icon name="key" size={22} />
        </div>
        <h1 className="mt-4 text-lg font-extrabold text-[#1a0f07]">Tài khoản chưa được phân quyền</h1>
        <p className="mt-2 text-sm text-[#5b4a3b] leading-relaxed">
          Bạn đã đăng nhập bằng <b>{user?.FullName || user?.Username}</b> nhưng chưa vào được phân hệ nào. Nhờ quản lý chọn vai trò cho bạn, rồi bấm Kiểm tra lại.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button type="button" onClick={logout} className={btnSecondary}>
            Đăng xuất
          </button>
          <button type="button" onClick={recheck} disabled={checking} className={btnPrimary}>
            <Icon name="refresh" /> {checking ? 'Đang kiểm tra...' : 'Kiểm tra lại'}
          </button>
        </div>
      </div>
    </div>
  );
}
