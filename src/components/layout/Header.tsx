'use client';

import React from 'react';
import { useApp } from '@/contexts/AppContext';

import { Icon, IconName } from '@/components/shared/ui';
import DesktopWindowControls from './DesktopWindowControls';
const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  'accounting-dashboard': {
    title: 'Tổng quan Tài chính & Kế toán',
    subtitle: 'Bảng điều khiển dòng tiền, thu chi tiền mặt, tổng công nợ và giá trị tồn kho',
  },
  invoices: {
    title: 'Chứng từ Kho',
    subtitle: 'Quản lý phiếu nhập / xuất kho, phê duyệt và phân bổ FIFO (Mẫu 01-VT / 02-VT)',
  },
  batches: {
    title: 'Quản lý Lô hàng FIFO',
    subtitle: 'Theo dõi hạn sử dụng, số dư tồn theo từng lô và tính toán giá trị FIFO',
  },
  vouchers: {
    title: 'Phiếu Thu / Chi Tiền Mặt',
    subtitle: 'Quản lý sổ quỹ tiền mặt và định khoản kép (Mẫu 01-TT / 02-TT TT 132/2018/TT-BTC)',
  },
  'cash-report': {
    title: 'Báo Cáo Sổ Quỹ Tiền Mặt',
    subtitle: 'Tổng hợp thu chi và số dư tồn quỹ tiền mặt theo kỳ (Mẫu số S11-DN TT 132/2018/TT-BTC)',
  },
  debts: {
    title: 'Báo Cáo Công Nợ Khách Hàng Đầu Vào & Nhà Cung Cấp',
    subtitle: 'Theo dõi tổng hợp và chi tiết công nợ phải trả (TK 331), đối soát tiền hàng và số dư đầu kỳ',
  },
  'stock-opening': {
    title: 'Khai báo Tồn Đầu Kỳ',
    subtitle: 'Khai báo tồn kho đầu kỳ, kiểm soát đếm đôi và đồng bộ lô',
  },
  reports: {
    title: 'Báo cáo Tổng hợp Nhập - Xuất - Tồn',
    subtitle: 'Bảng tổng hợp tồn kho, biến động nhập xuất và giá trị tồn theo kỳ',
  },
  'report-stock-group': {
    title: 'Báo cáo Tổng hợp Tồn kho theo Nhóm',
    subtitle: 'Số lượng và giá trị tồn cuối kỳ gom theo danh mục, đơn vị tính hoặc nhà cung cấp',
  },
  'report-stock-expiry': {
    title: 'Báo cáo Tồn kho theo Lô & Hạn sử dụng',
    subtitle: 'Theo dõi lô đã hết hạn, sắp hết hạn để xuất trước (FEFO) và hạn chế hàng hủy',
  },
  'report-stock-aging': {
    title: 'Báo cáo Tuổi Tồn kho',
    subtitle: 'Phân tích hàng tồn lâu theo khoảng thời gian kể từ ngày nhập lô',
  },
  'report-min-stock': {
    title: 'Báo cáo Tồn dưới Định mức',
    subtitle: 'Danh sách hàng hết / dưới định mức tối thiểu và dự toán tiền nhập bổ sung',
  },
  'report-stock-reconcile': {
    title: 'Đối chiếu Tồn kho',
    subtitle: 'So sánh tồn theo lô FIFO, theo phiếu Nhập - Xuất và theo danh mục sản phẩm để tìm số liệu sai',
  },
  products: {
    title: 'Danh mục Sản phẩm & Nguyên vật liệu',
    subtitle: 'Quản lý danh sách nguyên vật liệu, định giá vốn và cảnh báo tồn tối thiểu',
  },
  recipes: {
    title: 'Công thức Bánh & Định mức (BOM)',
    subtitle: 'Định mức nguyên vật liệu sản xuất cho từng dòng bánh',
  },
  calc: {
    title: 'Máy tính Định mức Sản xuất',
    subtitle: 'Tính toán tổng nguyên liệu cần chuẩn bị theo số lượng mẻ bánh sản xuất',
  },
  suppliers: {
    title: 'Danh mục Nhà Cung Cấp',
    subtitle: 'Danh bạ đối tác cung cấp nguyên vật liệu và liên hệ',
  },
  'company-info': {
    title: 'Thông tin Doanh nghiệp',
    subtitle: 'Cấu hình tên đơn vị, địa chỉ, mã số thuế hiển thị khi in chứng từ',
  },
  users: {
    title: 'Quản lý Tài khoản Người dùng',
    subtitle: 'Danh sách tài khoản người dùng và phân quyền truy cập',
  },
  permissions: {
    title: 'Ma trận Phân quyền Hệ thống',
    subtitle: 'Cấu hình chi tiết quyền Xem, Thêm, Sửa, Xóa cho từng vai trò',
  },
  'audit-log': {
    title: 'Nhật ký Hoạt động Hệ thống',
    subtitle: 'Lịch sử thao tác tạo, sửa, xóa chứng từ và số liệu kho',
  },
  'pos-tables': {
    title: 'Sơ đồ Bàn & Quầy Bán Hàng (POS)',
    subtitle: 'Quản lý bàn theo tầng, order món, in bill tạm và thanh toán VietQR tự động',
  },
  'pos-menu': {
    title: 'Menu Bánh & Đồ Uống',
    subtitle: 'Quản lý danh mục món bánh, đồ uống tại quầy và định mức nguyên liệu để tính giá vốn món',
  },
  'pos-receipt-template': {
    title: 'Thiết Kế Mẫu In Hóa Đơn (K80 / K57)',
    subtitle: 'Tùy chỉnh nội dung in nhiệt, logo, WiFi, QR và xem trước trực quan WYSIWYG',
  },
  'pos-payment-settings': {
    title: 'Cấu Hình Ngân Hàng & Thanh Toán VietQR',
    subtitle: 'Cài đặt số tài khoản nhận tiền, ngân hàng thụ hưởng, mã QR động và nội dung chuyển khoản tự động',
  },
  'pos-shifts': {
    title: 'Quản Lý Ca & Báo Cáo Chốt Ca',
    subtitle: 'Mở ca, kiểm đếm két tiền thực tế, đối soát thừa thiếu và in báo cáo bàn giao Z-Report',
  },
  'pos-fg-receipts': {
    title: 'Lịch sử nhập hàng bán',
    subtitle: 'Phiếu xuất kho thành phẩm tự lập khi công việc bếp hoàn thành quy trình — in mẫu 02-VT khổ A4',
  },
  'pos-labels': {
    title: 'In tem mã vạch',
    subtitle: 'In tem dán bánh (tên, mã vạch, giá, NSX/HSD) thẳng ra máy in tem — quét tem ở POS là thêm đúng món',
  },
  'pos-revenue-report': {
    title: 'Báo Cáo Doanh Thu Bán Hàng (POS)',
    subtitle: 'Thống kê doanh thu độc lập, cơ cấu tiền mặt vs VietQR, top món bán chạy và chi tiết đơn hàng',
  },
  'chat-inbox': {
    title: 'Hộp thư Chat đa kênh',
    subtitle: 'Trả lời Messenger, Zalo OA, Zalo cá nhân tại một nơi — xem hồ sơ khách và tạo đơn ngay trong hội thoại',
  },
  'chat-orders': {
    title: 'Đơn hàng từ Chat',
    subtitle: 'Theo dõi đơn đặt bánh qua tin nhắn và trạng thái xử lý',
  },
  'chat-tasks': {
    title: 'Công việc bếp',
    subtitle: 'Bảng việc bánh đặt, đơn sỉ, bánh lẻ — kéo thả giữa các cột, bình luận, checklist, ảnh mẫu (đồng bộ app Chum Chum Bếp)',
  },
  'chat-customers': {
    title: 'Khách hàng & Phân loại (CRM)',
    subtitle: 'Hồ sơ khách, lịch sử mua hàng, phân nhóm, gắn thẻ và tích điểm thành viên',
  },
  'fg-stock': {
    title: 'Kho thành phẩm',
    subtitle: 'Tồn bánh đã làm theo món — tự tăng/giảm theo bước quy trình, kiểm kê và huỷ hàng',
  },
  einvoices: {
    title: 'Hóa đơn điện tử',
    subtitle: 'Hóa đơn bán hàng phát hành qua MISA meInvoice — đơn POS phát hành sau khi duyệt, xuất cho đơn chat / đơn sỉ, hóa đơn thay thế',
  },
  'ai-ask': {
    title: 'Hỏi đáp số liệu (AI)',
    subtitle: 'Hỏi bằng tiếng Việt — AI tra các báo cáo có sẵn (doanh thu quầy, món bán chạy, hủy hàng, tồn kho, nhập hàng, đơn online, việc bếp) rồi trả lời',
  },
  'expense-review': {
    title: 'Duyệt phiếu chi bán hàng',
    subtitle: 'Phiếu chi thu ngân lập trên app (ảnh hàng hóa + biên nhận), đã tính vào chi két lúc chốt ca — duyệt để ghi phiếu chi vào sổ quỹ',
  },
  'sales-review': {
    title: 'Duyệt đơn bán & Hóa đơn điện tử',
    subtitle: 'Hóa đơn bán lẻ tự xuất khi thanh toán — duyệt hóa đơn công ty khách yêu cầu và đơn phát hành lỗi (Quản lý / Kế toán / Thủ kho)',
  },
  'hr-attendance': {
    title: 'Chấm công hằng ngày',
    subtitle: 'Ai đang trong ca, lượt chấm vào / ra trên app (GPS, Wi-Fi, QR, ảnh selfie), đi muộn / về sớm',
  },
  'hr-employees': {
    title: 'Hồ sơ nhân viên',
    subtitle: 'Bật chấm công, ca mặc định, địa điểm, hồ sơ (CCCD, ngân hàng, hợp đồng) và mức lương của từng tài khoản',
  },
  'hr-settings': {
    title: 'Ca làm, Địa điểm & Quy định',
    subtitle: 'Ca làm việc, địa điểm chấm (GPS, Wi-Fi, QR), ngày lễ, phạt muộn / sớm, thưởng, phép năm, làm tròn giờ',
  },
  'hr-dashboard': {
    title: 'Tổng quan Nhân sự',
    subtitle: 'Nhân viên, chấm công hôm nay, đơn chờ duyệt, hợp đồng sắp hết hạn, sinh nhật, bảng lương',
  },
  'hr-schedule': {
    title: 'Xếp ca theo tuần',
    subtitle: 'Ai làm ca nào ngày nào — chép tuần trước, điền ca mặc định; ngày đã xếp mà không chấm tính vắng',
  },
  'hr-requests': {
    title: 'Đơn từ',
    subtitle: 'Nghỉ phép, nghỉ không lương, đi muộn / về sớm, quên chấm công, đổi ca, làm thêm giờ, công tác — gửi trên app',
  },
  'hr-timesheet': {
    title: 'Bảng công tháng',
    subtitle: 'Công, giờ, phép, lễ, đi muộn / về sớm, vắng của từng người — khoá bảng công, xuất Excel',
  },
  'hr-payroll': {
    title: 'Bảng lương',
    subtitle: 'Tính lương từ bảng công + quy định, thưởng / khấu trừ / tạm ứng, công bố phiếu lương lên app, chi lương',
  },
  'admin-delivery': {
    title: 'Vận chuyển (gọi ship)',
    subtitle: 'Kết nối Ahamove / Lalamove: điểm lấy hàng, khoá API, webhook — nhân viên bấm Gọi ship ở đơn đi ship',
  },
  'admin-shop': {
    title: 'Cửa hàng online',
    subtitle: 'Web đặt bánh cho khách — món lấy từ Menu bán, số lượng theo kho thành phẩm, đơn chạy theo quy trình',
  },
  'admin-stores': {
    title: 'Cửa hàng & kho',
    subtitle: 'Các địa điểm kinh doanh + xưởng sản xuất: mỗi cửa hàng có kho thành phẩm, ca bán hàng, sơ đồ bàn và tổ bán hàng riêng',
  },
  'admin-kitchen-app': {
    title: 'App Bếp: tab & nhóm',
    subtitle: 'Sắp xếp các tab trên điện thoại (lọc theo trạng thái, hạn, hình thức nhận, loại việc) và nhóm nhân sự để giao việc theo nhóm',
  },
  'admin-workflows': {
    title: 'Quy trình sản xuất',
    subtitle: 'Các bước cho bánh đặt, bánh lẻ, đơn sỉ, bánh bán sẵn — ảnh bắt buộc, người xác nhận, tăng/giảm kho thành phẩm',
  },
  'chat-settings': {
    title: 'Kết nối kênh Chat',
    subtitle: 'Đăng nhập Facebook, Zalo OA, quét QR Zalo cá nhân, đồng bộ danh bạ và tin nhắn cũ',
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
