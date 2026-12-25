'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { PageName } from '@/types';
import { roleLabel } from '@/lib/constants';
import { Icon, IconName } from '@/components/shared/ui';

interface NavSection {
  title: string;
  items: {
    id: PageName;
    label: string;
    icon: IconName;
    badge?: string;
  }[];
}

export default function Nav() {
  const { activePage, setActivePage, canAccess, user, currentModule, navOpen, setNavOpen } = useApp();

  // Số hợp đồng sắp / đã hết hạn chưa ký tiếp — chỉ hỏi khi đang ở phân hệ Nhân sự
  const [expiring, setExpiring] = useState(0);
  const watchContracts = currentModule === 'hr' && canAccess('hr-contracts');
  useEffect(() => {
    if (!watchContracts) return;
    let alive = true;
    const load = () =>
      fetch('/api/hr/contracts?expiring=1')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => alive && d && setExpiring(d.contracts.length))
        .catch(() => {});
    load();
    const t = setInterval(load, 10 * 60_000);
    window.addEventListener('cc-contracts-changed', load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('cc-contracts-changed', load);
    };
  }, [watchContracts]);
  const contractBadge = expiring ? String(expiring) : undefined;

  const warehouseSections: NavSection[] = [
    {
      title: 'Nghiệp vụ Kho',
      items: [
        { id: 'invoices', label: 'Phiếu Nhập / Xuất kho', icon: 'receipt' },
        { id: 'batches', label: 'Lô hàng FIFO & HSD', icon: 'tag' },
        { id: 'stock-opening', label: 'Kiểm kê & Tồn đầu kỳ', icon: 'clipboard' },
        { id: 'reports', label: 'Nhập - Xuất - Tồn', icon: 'chart' },
      ],
    },
    {
      title: 'Bán hàng tại quầy',
      items: [{ id: 'sales-review', label: 'Duyệt đơn bán & HĐĐT', icon: 'check' }],
    },
    {
      title: 'Sản xuất & Bếp',
      items: [
        { id: 'recipes', label: 'Công thức bánh', icon: 'wheat' },
        { id: 'calc', label: 'Tính định mức mẻ', icon: 'calc' },
        { id: 'pos-menu', label: 'Menu Bán & Định mức', icon: 'list' },
        { id: 'fg-stock', label: 'Kho thành phẩm', icon: 'store' },
      ],
    },
    {
      title: 'Danh mục Kho',
      items: [
        { id: 'products', label: 'Kho hàng & Giá vốn', icon: 'box' },
        { id: 'suppliers', label: 'Nhà cung cấp', icon: 'truck' },
        { id: 'company-info', label: 'Thông tin đơn vị', icon: 'building' },
        { id: 'zalo-notification', label: 'Thông báo Zalo tồn kho', icon: 'bell' },
      ],
    },
  ];

  const accountingSections: NavSection[] = [
    {
      title: 'Bảng điều khiển',
      items: [
        { id: 'accounting-dashboard', label: 'Tổng quan Tài chính', icon: 'dashboard' },
      ],
    },
    {
      title: 'Kế toán Mua hàng & Kho',
      items: [
        { id: 'invoices', label: 'Hóa đơn Mua hàng / Kho', icon: 'receipt' },
        { id: 'stock-opening', label: 'Khai báo Tồn đầu kỳ', icon: 'clipboard' },
      ],
    },
    {
      title: 'Kế toán Bán hàng',
      items: [
        { id: 'sales-review', label: 'Duyệt đơn bán & HĐĐT', icon: 'check' },
        { id: 'einvoices', label: 'Hóa đơn điện tử', icon: 'einvoice' },
      ],
    },
    {
      title: 'Kế toán Tiền mặt & Công nợ',
      items: [
        { id: 'vouchers', label: 'Phiếu thu chi', icon: 'cash' },
        { id: 'expense-review', label: 'Duyệt phiếu chi bán hàng', icon: 'check' },
        { id: 'debts', label: 'Sổ công nợ NCC', icon: 'card' },
      ],
    },
    {
      title: 'Báo cáo Kho',
      items: [
        { id: 'reports', label: 'Nhập - Xuất - Tồn chi tiết', icon: 'chart' },
        { id: 'report-stock-group', label: 'Tổng hợp tồn theo nhóm', icon: 'folder' },
        { id: 'report-stock-expiry', label: 'Tồn theo lô & HSD', icon: 'clock' },
        { id: 'report-stock-aging', label: 'Tuổi tồn kho', icon: 'calendar' },
        { id: 'report-min-stock', label: 'Tồn dưới định mức', icon: 'alert' },
        { id: 'report-stock-reconcile', label: 'Đối chiếu tồn kho', icon: 'search' },
      ],
    },
    {
      title: 'Báo cáo Tài chính',
      items: [
        { id: 'cash-report', label: 'Sổ quỹ tiền mặt', icon: 'book' },
        { id: 'ai-ask', label: 'Hỏi đáp số liệu (AI)', icon: 'chat' },
      ],
    },
    {
      title: 'Danh mục & Đối tác',
      items: [
        { id: 'suppliers', label: 'Nhà cung cấp', icon: 'truck' },
        { id: 'products', label: 'Kho hàng & Giá vốn', icon: 'box' },
        { id: 'company-info', label: 'Thông tin doanh nghiệp', icon: 'building' },
      ],
    },
  ];

  // Phân hệ Quản trị: hệ thống & phân quyền (chuyển từ phân hệ Kế toán) + quy trình sản xuất
  const adminSections: NavSection[] = [
    {
      title: 'Sản xuất',
      items: [
        { id: 'admin-workflows', label: 'Quy trình sản xuất', icon: 'flow' },
        { id: 'admin-kitchen-app', label: 'App Bếp: tab & nhóm', icon: 'users' },
      ],
    },
    {
      title: 'Bán hàng online',
      items: [
        { id: 'admin-shop', label: 'Cửa hàng online', icon: 'store' },
        { id: 'admin-delivery', label: 'Vận chuyển (gọi ship)', icon: 'truck' },
      ],
    },
    {
      title: 'Hệ thống & Phân quyền',
      items: [
        { id: 'users', label: 'Người dùng', icon: 'users' },
        { id: 'admin-stores', label: 'Cửa hàng & kho', icon: 'store' },
        { id: 'permissions', label: 'Phân quyền', icon: 'key' },
        { id: 'zalo-notification', label: 'Thông báo Zalo tồn kho', icon: 'bell' },
        { id: 'audit-log', label: 'Nhật ký', icon: 'history' },
        { id: 'ai-ask', label: 'Hỏi đáp số liệu (AI)', icon: 'chat' },
      ],
    },
  ];

  // Phân hệ Nhân sự: chấm công, xếp ca, đơn từ, bảng công, bảng lương (docs/hr-attendance-plan.md)
  const hrSections: NavSection[] = [
    {
      title: 'Chấm công',
      items: [
        { id: 'hr-dashboard', label: 'Tổng quan', icon: 'dashboard' },
        { id: 'hr-attendance', label: 'Chấm công hằng ngày', icon: 'clock' },
        { id: 'hr-schedule', label: 'Xếp ca', icon: 'grid' },
        { id: 'hr-requests', label: 'Đơn từ', icon: 'clipboard' },
        { id: 'hr-timesheet', label: 'Bảng công tháng', icon: 'list' },
      ],
    },
    {
      title: 'Lương & Hồ sơ',
      items: [
        { id: 'hr-payroll', label: 'Bảng lương', icon: 'wallet' },
        { id: 'hr-insurance', label: 'Bảo hiểm xã hội', icon: 'card' },
        { id: 'hr-contracts', label: 'Hợp đồng', icon: 'note', badge: contractBadge },
        { id: 'hr-employees', label: 'Hồ sơ nhân viên', icon: 'users' },
        { id: 'hr-settings', label: 'Ca làm & Quy định', icon: 'calendar' },
      ],
    },
  ];

  const posSections: NavSection[] = [
    {
      title: 'Bán hàng & Quầy Thu ngân',
      items: [
        { id: 'pos-tables', label: 'Sơ đồ Bàn & Bán hàng', icon: 'store' },
        { id: 'pos-web-orders', label: 'Đơn đặt hàng', icon: 'bag' },
        { id: 'pos-fg-receipts', label: 'Lịch sử nhập hàng bán', icon: 'history' },
        { id: 'pos-labels', label: 'In tem mã vạch', icon: 'tag' },
        { id: 'pos-customers', label: 'Khách hàng & Tích điểm', icon: 'star' },
      ],
    },
    {
      title: 'Thiết kế & Cấu hình',
      items: [
        { id: 'pos-table-settings', label: 'Cài đặt Tầng & Bàn', icon: 'chair' },
        { id: 'pos-payment-settings', label: 'Cấu hình Ngân hàng QR', icon: 'bank' },
        { id: 'pos-receipt-template', label: 'Thiết kế Mẫu Hóa đơn', icon: 'receipt' },
      ],
    },
    {
      title: 'Vận hành Ca & Báo cáo',
      items: [
        { id: 'pos-revenue-report', label: 'Báo cáo Doanh thu', icon: 'trend' },
        { id: 'einvoices', label: 'Hóa đơn điện tử', icon: 'einvoice' },
        { id: 'pos-shifts', label: 'Chốt ca & Quỹ tiền', icon: 'wallet' },
      ],
    },
    {
      title: 'Thực đơn & Menu',
      items: [
        { id: 'pos-menu', label: 'Menu Bánh & Đồ uống', icon: 'list' },
      ],
    },
  ];

  const chatSections: NavSection[] = [
    {
      title: 'Hội thoại & Bán hàng online',
      items: [
        { id: 'chat-inbox', label: 'Hộp thư đa kênh', icon: 'chat' },
        { id: 'chat-orders', label: 'Đơn hàng từ Chat', icon: 'receipt' },
      ],
    },
    {
      title: 'Sản xuất',
      items: [
        { id: 'chat-tasks', label: 'Công việc bếp', icon: 'clipboard' },
        { id: 'fg-stock', label: 'Kho thành phẩm', icon: 'store' },
      ],
    },
    {
      title: 'Khách hàng',
      items: [{ id: 'chat-customers', label: 'Khách hàng & Phân loại', icon: 'users' }],
    },
    {
      title: 'Cài đặt',
      items: [{ id: 'chat-settings', label: 'Kết nối kênh', icon: 'plug' }],
    },
  ];

  const sections =
    currentModule === 'admin'
      ? adminSections
      : currentModule === 'hr'
      ? hrSections
      : currentModule === 'chat'
      ? chatSections
      : currentModule === 'pos'
      ? posSections
      : currentModule === 'warehouse'
      ? warehouseSections
      : accountingSections;

  const THEMES = {
    pos: {
      header: 'bg-transparent',
      logo: 'bg-[#c8773a]',
      icon: 'coffee',
      label: 'Bán hàng (POS)',
      labelText: 'text-[#a8927c]',
      active: 'bg-[#c8773a] text-white font-bold',
      idle: 'text-[#e9d6c2] hover:bg-white/10 hover:text-white',
      avatar: 'bg-[#c8773a] border-[#c8773a] text-white',
    },
    warehouse: {
      header: 'bg-transparent',
      logo: 'bg-[#c8773a]',
      icon: 'box',
      label: 'Phân hệ Kho',
      labelText: 'text-[#a8927c]',
      active: 'bg-[#c8773a] text-white font-bold',
      idle: 'text-[#e9d6c2] hover:bg-white/10 hover:text-white',
      avatar: 'bg-[#c8773a] border-[#c8773a] text-white',
    },
    accounting: {
      header: 'bg-transparent',
      logo: 'bg-[#c8773a]',
      icon: 'chart',
      label: 'Phân hệ Kế toán',
      labelText: 'text-[#a8927c]',
      active: 'bg-[#c8773a] text-white font-bold',
      idle: 'text-[#e9d6c2] hover:bg-white/10 hover:text-white',
      avatar: 'bg-[#c8773a] border-[#c8773a] text-white',
    },
    admin: {
      header: 'bg-transparent',
      logo: 'bg-[#c8773a]',
      icon: 'settings',
      label: 'Phân hệ Quản trị',
      labelText: 'text-[#a8927c]',
      active: 'bg-[#c8773a] text-white font-bold',
      idle: 'text-[#e9d6c2] hover:bg-white/10 hover:text-white',
      avatar: 'bg-[#c8773a] border-[#c8773a] text-white',
    },
    hr: {
      header: 'bg-transparent',
      logo: 'bg-[#c8773a]',
      icon: 'users',
      label: 'Phân hệ Nhân sự',
      labelText: 'text-[#a8927c]',
      active: 'bg-[#c8773a] text-white font-bold',
      idle: 'text-[#e9d6c2] hover:bg-white/10 hover:text-white',
      avatar: 'bg-[#c8773a] border-[#c8773a] text-white',
    },
    chat: {
      header: 'bg-transparent',
      logo: 'bg-[#c8773a]',
      icon: 'chat',
      label: 'Chat đa kênh & CRM',
      labelText: 'text-[#a8927c]',
      active: 'bg-[#c8773a] text-white font-bold',
      idle: 'text-[#e9d6c2] hover:bg-white/10 hover:text-white',
      avatar: 'bg-[#c8773a] border-[#c8773a] text-white',
    },
  } as const;
  const theme = THEMES[currentModule] || THEMES.warehouse;
  // POS chạy trên màn quầy 1024×768: menu trái chỉ cố định từ 1280px, nhỏ hơn thì thành ngăn kéo (nút menu ở Header)
  const posCompact = currentModule === 'pos';

  return (
    <>
    {/* Nền mờ khi mở menu trên điện thoại */}
    {navOpen && <div className={`${posCompact ? 'xl:hidden' : 'md:hidden'} fixed inset-0 z-40 bg-[#1a0f07]/50 print:hidden`} onClick={() => setNavOpen(false)} aria-hidden />}
    <aside
      className={`w-64 bg-[#1a0f07] flex flex-col h-full select-none print:hidden no-print
        fixed inset-y-0 left-0 z-50 transition-transform duration-200
        ${posCompact ? 'xl:static xl:translate-x-0 xl:z-auto' : 'md:static md:translate-x-0 md:z-auto'}
        ${navOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full'}`}
    >
      {/* Brand Header */}
      <div className={`px-4 pt-5 pb-4 flex items-center gap-3 ${theme.header}`}>
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white ${theme.logo}`}>
          <Icon name={theme.icon} size={18} />
        </div>
        <div>
          <h2 className="font-extrabold text-white text-[15px] leading-tight">Chum Chum</h2>
          <span className={`text-[11px] font-medium block ${theme.labelText}`}>{theme.label}</span>
        </div>
        <button onClick={() => setNavOpen(false)} className={`${posCompact ? 'xl:hidden' : 'md:hidden'} ml-auto p-2 text-[#c9b39c] hover:text-white`} aria-label="Đóng menu">
          <Icon name="x" size={18} />
        </button>
      </div>

      {/* Nav Menu */}
      <div className="flex-1 overflow-y-auto py-2 px-3 space-y-5 custom-scrollbar">
        {sections.map((sec, secIdx) => {
          const visibleItems = sec.items.filter((item) => canAccess(item.id));
          if (visibleItems.length === 0) return null;

          return (
            <div key={secIdx}>
              <div className="px-3 mb-1.5 text-[10px] font-bold text-[#8a7562] uppercase tracking-[0.08em]">
                {sec.title}
              </div>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const isActive = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActivePage(item.id);
                        setNavOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors ${
                        isActive ? theme.active : theme.idle
                      }`}
                    >
                      <span className={`shrink-0 ${isActive ? 'text-white' : 'text-[#a8927c]'}`}>
                        <Icon name={item.icon} size={15} />
                      </span>
                      <span className="truncate">{item.label}</span>
                      {item.badge && (
                        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded-full bg-[#b3261e] text-white font-bold">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* User Footer */}
      <div className="p-3 m-3 rounded-xl bg-white/5">
        <div className="flex items-center gap-2.5">
          <div className={`w-9 h-9 rounded-lg border flex items-center justify-center text-xs font-bold ${theme.avatar}`}>
            {user?.FullName ? user.FullName.charAt(0).toUpperCase() : 'U'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-bold text-white truncate">
              {user?.FullName || user?.Username}
            </p>
            <p className="text-[11px] text-[#a8927c] truncate font-medium">
              {roleLabel(user?.Role) || 'Nhân viên bán hàng'}
            </p>
          </div>
        </div>
      </div>
    </aside>
    </>
  );
}
