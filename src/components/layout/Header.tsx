'use client';

import React from 'react';
import { useApp } from '@/contexts/AppContext';

import { Icon, IconName } from '@/components/shared/ui';
import DesktopWindowControls from './DesktopWindowControls';
const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  'accounting-dashboard': {
    title: 'Tổng quan tài chính',
    subtitle: 'Tiền mặt, công nợ và giá trị kho theo kỳ',
  },
  invoices: {
    title: 'Phiếu nhập, xuất kho',
    subtitle: 'Lập, duyệt và in phiếu nhập, phiếu xuất kho',
  },
  batches: {
    title: 'Lô hàng và hạn dùng',
    subtitle: 'Lô nhập trước được xuất trước (FIFO)',
  },
  vouchers: {
    title: 'Phiếu thu chi tiền mặt',
    subtitle: 'Lập, sửa, in phiếu thu và phiếu chi',
  },
  'cash-report': {
    title: 'Sổ quỹ tiền mặt',
    subtitle: 'Từng phiếu thu chi và tồn quỹ sau mỗi phiếu',
  },
  debts: {
    title: 'Sổ công nợ nhà cung cấp',
    subtitle: 'Tiền nhập hàng, đã trả và còn nợ (TK 331)',
  },
  'stock-opening': {
    title: 'Tồn đầu kỳ',
    subtitle: 'Số lượng và đơn giá tồn khi bắt đầu kỳ',
  },
  reports: {
    title: 'Nhập - Xuất - Tồn',
    subtitle: 'Bấm tên hàng để xem thẻ kho',
  },
  'report-stock-group': {
    title: 'Tồn kho theo nhóm',
    subtitle: 'Gom theo danh mục, đơn vị tính hoặc nhà cung cấp',
  },
  'report-stock-expiry': {
    title: 'Hạn dùng theo lô',
    subtitle: 'Lô hết hạn trước xếp trên cùng',
  },
  'report-stock-aging': {
    title: 'Tuổi tồn kho',
    subtitle: 'Hàng nằm trong kho bao lâu kể từ ngày nhập',
  },
  'report-min-stock': {
    title: 'Hàng cần nhập thêm',
    subtitle: 'Hàng đã hết hoặc dưới mức tồn tối thiểu',
  },
  'report-stock-reconcile': {
    title: 'Đối chiếu tồn kho',
    subtitle: 'Tìm mặt hàng có số liệu lệch nhau',
  },
  products: {
    title: 'Kho hàng và giá vốn',
    subtitle: 'Danh mục nguyên vật liệu, tồn kho và mức tồn tối thiểu',
  },
  recipes: {
    title: 'Công thức bánh',
    subtitle: 'Nguyên liệu và giá vốn của từng loại bánh',
  },
  calc: {
    title: 'Tính nguyên liệu theo mẻ',
    subtitle: 'Cần bao nhiêu nguyên liệu, kho có đủ không',
  },
  suppliers: {
    title: 'Nhà cung cấp',
    subtitle: 'Liên hệ nơi cung cấp nguyên vật liệu',
  },
  'zalo-notification': {
    title: 'Báo tồn kho qua Zalo',
    subtitle: 'Tự nhắn khi hàng chạm mức tồn tối thiểu',
  },
  'company-info': {
    title: 'Thông tin đơn vị',
    subtitle: 'Tên, địa chỉ, mã số thuế in trên phiếu',
  },
  users: {
    title: 'Tài khoản người dùng',
    subtitle: 'Ai được đăng nhập, vai trò và phạm vi làm việc',
  },
  permissions: {
    title: 'Phân quyền',
    subtitle: 'Mỗi vai trò được xem, thêm, sửa, xoá những gì',
  },
  'audit-log': {
    title: 'Nhật ký thao tác',
    subtitle: 'Ai đã làm gì, lúc nào',
  },
  'pos-tables': {
    title: 'Bán hàng tại quầy',
    subtitle: 'Chọn bàn để lên món và thu tiền',
  },
  'pos-menu': {
    title: 'Menu bán',
    subtitle: 'Món bánh, đồ uống và định mức nguyên liệu',
  },
  'pos-receipt-template': {
    title: 'Mẫu hóa đơn in',
    subtitle: 'Nội dung in trên giấy K80, K57',
  },
  'pos-payment-settings': {
    title: 'Ngân hàng QR và màn hình khách',
    subtitle: 'Tài khoản nhận chuyển khoản, SMS ngân hàng, hình nền màn hình khách',
  },
  'pos-shifts': {
    title: 'Ca bán hàng',
    subtitle: 'Mở ca, đếm két, chốt ca',
  },
  'pos-fg-receipts': {
    title: 'Lịch sử nhập hàng bán',
    subtitle: 'Phiếu tự lập khi bếp làm xong và giao ra quầy',
  },
  'pos-labels': {
    title: 'In tem mã vạch',
    subtitle: 'Tem dán bánh, quét ở quầy là lên đúng món',
  },
  'pos-customers': { title: 'Khách hàng và tích điểm', subtitle: 'Hạng thẻ, điểm và sinh nhật' },
  'pos-web-orders': {
    title: 'Đơn đặt hàng',
    subtitle: 'Đơn khách đặt trước, chờ lấy hoặc chờ giao',
  },
  'pos-table-settings': {
    title: 'Tầng và bàn',
    subtitle: 'Khu vực, bàn và số chỗ ngồi',
  },
  'pos-revenue-report': {
    title: 'Doanh thu bán hàng',
    subtitle: 'Theo ngày, hình thức thu tiền và món bán',
  },
  'chat-inbox': {
    title: 'Hộp thư',
    subtitle: 'Messenger, Zalo OA và Zalo cá nhân ở một nơi',
  },
  'chat-orders': {
    title: 'Đơn hàng từ Chat',
    subtitle: 'Đơn khách đặt qua tin nhắn và trên web',
  },
  'chat-tasks': {
    title: 'Công việc bếp',
    subtitle: 'Kéo thẻ sang cột kế để làm xong một bước',
  },
  'chat-customers': {
    title: 'Khách hàng',
    subtitle: 'Hồ sơ, đơn đã mua và điểm tích luỹ',
  },
  'fg-stock': {
    title: 'Kho thành phẩm',
    subtitle: 'Bánh đã làm xong, còn trong tủ',
  },
  einvoices: {
    title: 'Hóa đơn điện tử',
    subtitle: 'Hóa đơn bán hàng phát hành qua MISA meInvoice',
  },
  'ai-ask': {
    title: 'Hỏi đáp số liệu',
    subtitle: 'Hỏi về doanh thu, tồn kho, nhập hàng bằng câu thường',
  },
  'expense-review': {
    title: 'Duyệt phiếu chi bán hàng',
    subtitle: 'Phiếu chi thu ngân lập trên app, kèm ảnh',
  },
  'sales-review': {
    title: 'Duyệt đơn bán và hóa đơn',
    subtitle: 'Hóa đơn công ty khách yêu cầu và đơn phát hành lỗi',
  },
  'hr-attendance': {
    title: 'Chấm công hằng ngày',
    subtitle: 'Ai đang trong ca, ai đi muộn hoặc về sớm',
  },
  'hr-employees': {
    title: 'Hồ sơ nhân viên',
    subtitle: 'Thông tin cá nhân, ca mặc định và mức lương',
  },
  'hr-settings': {
    title: 'Ca làm và quy định',
    subtitle: 'Ca, địa điểm chấm công, ngày lễ, mức phạt và phép năm',
  },
  'hr-dashboard': {
    title: 'Tổng quan nhân sự',
    subtitle: 'Chấm công hôm nay và việc cần xử lý',
  },
  'hr-schedule': {
    title: 'Xếp ca',
    subtitle: 'Ai làm ca nào, ngày nào',
  },
  'hr-requests': {
    title: 'Đơn từ',
    subtitle: 'Nghỉ phép, đi muộn, quên chấm công, làm thêm giờ',
  },
  'hr-timesheet': {
    title: 'Bảng công tháng',
    subtitle: 'Công, giờ làm, phép và vắng của từng người',
  },
  'hr-payroll': {
    title: 'Bảng lương',
    subtitle: 'Tính lương từ bảng công, công bố và chi lương',
  },
  'hr-contracts': {
    title: 'Hợp đồng',
    subtitle: 'Hợp đồng, phụ lục và nhắc hết hạn',
  },
  'hr-insurance': {
    title: 'Bảo hiểm xã hội',
    subtitle: 'Người tham gia, biến động, số phải nộp và tờ khai',
  },
  'admin-delivery': {
    title: 'Gọi ship',
    subtitle: 'Kết nối Ahamove, Lalamove và điểm lấy hàng',
  },
  'admin-shop': {
    title: 'Cửa hàng online',
    subtitle: 'Món hiện trên web, đơn đặt và khách hàng',
  },
  'admin-stores': {
    title: 'Cửa hàng và kho',
    subtitle: 'Mỗi cửa hàng có kho thành phẩm, ca và sơ đồ bàn riêng',
  },
  'admin-kitchen-app': {
    title: 'App bếp',
    subtitle: 'Tab trên điện thoại, nhóm nhân sự và nhắc việc',
  },
  'admin-workflows': {
    title: 'Quy trình sản xuất',
    subtitle: 'Các bước làm bánh, ai làm và khi nào tính kho',
  },
  'chat-settings': {
    title: 'Kết nối kênh chat',
    subtitle: 'Facebook, Zalo và trợ lý AI',
  },
};

const MODULE_META: Record<string, { label: string; short: string; icon: IconName; active: string; badge: string }> = {
  pos: { label: 'Phân hệ Bán hàng (POS)', short: 'Bán hàng (POS)', icon: 'coffee', active: 'bg-slate-900 text-white shadow-xs', badge: 'bg-slate-50 border-slate-200 text-slate-800' },
  warehouse: { label: 'Phân hệ Quản lý Kho', short: 'Phân hệ Kho', icon: 'box', active: 'bg-slate-900 text-white shadow-xs', badge: 'bg-slate-50 border-slate-200 text-slate-800' },
  accounting: { label: 'Phân hệ Kế toán - Tài chính', short: 'Phân hệ Kế toán', icon: 'chart', active: 'bg-slate-900 text-white shadow-xs', badge: 'bg-slate-50 border-slate-200 text-slate-800' },
  chat: { label: 'Phân hệ Chat đa kênh & CRM', short: 'Chat & CRM', icon: 'chat', active: 'bg-slate-900 text-white shadow-xs', badge: 'bg-slate-50 border-slate-200 text-slate-800' },
  hr: { label: 'Phân hệ Nhân sự', short: 'Nhân sự', icon: 'users', active: 'bg-slate-900 text-white shadow-xs', badge: 'bg-slate-50 border-slate-200 text-slate-800' },
  admin: { label: 'Phân hệ Quản trị', short: 'Quản trị', icon: 'settings', active: 'bg-slate-900 text-white shadow-xs', badge: 'bg-slate-50 border-slate-200 text-slate-800' },
};

export default function Header() {
  const { activePage, user, logout, loading, currentModule, setCurrentModule, canSwitchModule, availableModules, setNavOpen, stores, storeId, selectStore, toast } =
    useApp();
  const pageInfo = PAGE_TITLES[activePage] || {
    title: 'Quản lý Chum Chum Bakery',
    subtitle: 'Hệ thống quản lý tiệm bánh Chum Chum',
  };

  return (
    <header className="h-14 md:h-16 shrink-0 bg-[#f4efe8] border-b border-[#e6dccf] px-2 md:px-6 flex items-center justify-between gap-2 select-none print:hidden no-print pt-[env(safe-area-inset-top)] box-content md:box-border">
      <div className="flex items-center gap-1 md:gap-4 min-w-0 flex-1">
        <button
          onClick={() => setNavOpen(true)}
          className={`${currentModule === 'pos' ? 'xl:hidden' : 'md:hidden'} p-2 -ml-1 rounded-lg hover:bg-slate-100 text-slate-700 shrink-0`}
          aria-label="Mở menu"
        >
          <Icon name="list" size={20} />
        </button>
        <div className={`min-w-0 ${canSwitchModule ? 'hidden sm:block' : ''}`}>
          <h1 className="text-base md:text-lg font-extrabold text-[#1a0f07] tracking-tight leading-none flex items-center gap-2 min-w-0">
            <span className="truncate">{pageInfo.title}</span>
            {loading && (
              <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-slate-700 rounded-full animate-spin" />
            )}
          </h1>
          <p className="hidden md:block text-xs text-[#7a6656] mt-1 truncate">{pageInfo.subtitle}</p>
        </div>
      </div>

      {/* Center: Module Switcher */}
      <div className="flex items-center shrink-0">
        {canSwitchModule ? (
          <div className="flex items-center p-1 bg-white rounded-xl border border-[#e6dccf] gap-0.5">
            {availableModules.map((mod) => {
              const meta = MODULE_META[mod];
              const isActive = currentModule === mod;
              return (
                <button
                  key={mod}
                  onClick={() => setCurrentModule(mod)}
                  title={meta.label}
                  className={`flex items-center gap-1.5 px-1.5 md:px-3 py-1.5 rounded-lg text-xs transition-all ${
                    isActive 
                      ? 'bg-[#1a0f07] text-white font-bold' 
                      : 'text-[#5b4a3b] hover:text-[#1a0f07] hover:bg-[#f4efe8] font-medium'
                  }`}
                >
                  <Icon name={meta.icon} size={13} />
                  <span className={isActive ? 'hidden xl:inline' : 'hidden 2xl:inline'}>{meta.short}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div
            className={`hidden sm:flex px-3 py-1 rounded-lg text-xs font-semibold items-center gap-1.5 border shadow-2xs ${
              (MODULE_META[currentModule] || MODULE_META.warehouse).badge
            }`}
          >
            <Icon name={(MODULE_META[currentModule] || MODULE_META.warehouse).icon} size={13} />
            <span>{(MODULE_META[currentModule] || MODULE_META.warehouse).label}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 md:gap-3 shrink-0">
        {/* Cửa hàng của máy này (mỗi máy POS 1 cửa hàng) — chỉ hiện khi tài khoản dùng được > 1 cửa hàng / kho */}
        {stores.length > 1 && (
          <label
            className="flex items-center gap-1.5 px-2 py-1 rounded-xl border border-slate-200/80 bg-white text-xs text-slate-700 shadow-2xs"
            title="Cửa hàng / kho máy này đang làm việc"
          >
            <Icon name="store" size={13} />
            <select
              value={storeId ?? ''}
              onChange={(e) => {
                const id = Number(e.target.value);
                if (!id || id === storeId) return;
                selectStore(id).catch((err) => toast((err as Error).message, 'error'));
              }}
              className="bg-transparent outline-none font-medium max-w-[4.5rem] sm:max-w-[8rem] 2xl:max-w-[12rem] truncate"
            >
              {stores.map((st) => (
                <option key={st.Id} value={st.Id}>
                  {st.Name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="hidden 2xl:flex px-3 py-1 rounded-full bg-emerald-50/80 border border-emerald-200/60 text-xs text-emerald-800 items-center gap-2 font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-mono text-[11px]">103.163.214.101</span>
        </div>

        <button
          onClick={logout}
          title="Đăng xuất"
          className="px-2.5 md:px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200/80 text-xs transition-colors flex items-center gap-1.5 font-medium shadow-2xs"
        >
          <Icon name="logout" size={13} />
          <span className="hidden xl:inline">Đăng xuất</span>
        </button>
        <DesktopWindowControls onError={(m) => toast(m, 'error')} />
      </div>
    </header>
  );
}
