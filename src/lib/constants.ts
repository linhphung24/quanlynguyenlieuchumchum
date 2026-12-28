import { PageName } from '@/types';

export const UNITS = [
  'g',
  'kg',
  'ml',
  'l',
  'muỗng cà phê',
  'muỗng canh',
  'chén',
  'quả/cái',
  'gói',
  'hộp',
  'túi',
];

export const MONTHS_VN = [
  'Tháng 1',
  'Tháng 2',
  'Tháng 3',
  'Tháng 4',
  'Tháng 5',
  'Tháng 6',
  'Tháng 7',
  'Tháng 8',
  'Tháng 9',
  'Tháng 10',
  'Tháng 11',
  'Tháng 12',
];

/**
 * Tài khoản mới tạo chưa được gán vai trò: đăng nhập được nhưng chưa vào phân hệ nào (web chặn ở page.tsx,
 * API nghiệp vụ chặn ở middleware.ts). Quản lý chọn vai trò ở Quản trị → Người dùng thì mới có quyền.
 */
export const UNASSIGNED_ROLE = 'none';
export function isUnassignedRole(role?: string | null): boolean {
  return (role || '').toLowerCase() === UNASSIGNED_ROLE;
}

export const ROLE_LABELS: Record<string, string> = {
  none: 'Chưa phân quyền',
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  ketoan: 'Kế toán',
  thukho: 'Thủ kho',
  staff: 'Nhân viên bán hàng',
  banhang: 'Nhân viên bán hàng',
  trucpage: 'Nhân viên trực page',
  thobanh: 'Thợ bánh (bếp)',
};

/** Vai trò có quyền: dùng cho ma trận quyền (thứ tự hiển thị). Ô chọn vai trò của tài khoản dùng USER_ROLES. */
export const APP_ROLES = ['admin', 'manager', 'ketoan', 'thukho', 'staff', 'trucpage', 'thobanh'] as const;

/** Vai trò chọn được cho 1 tài khoản, "Chưa phân quyền" đứng đầu = mặc định khi tạo mới. */
export const USER_ROLES = [UNASSIGNED_ROLE, ...APP_ROLES] as const;

/**
 * Vai trò được SỬA ĐƠN POS ĐÃ THANH TOÁN và DUYỆT phát hành hóa đơn điện tử bán hàng: Quản lý, Kế toán, Thủ kho (+ admin).
 * Kiểm tra theo VAI TRÒ (không theo ma trận phân quyền) — nhân viên bán hàng / trực page không bao giờ được.
 */
export const SALES_REVIEW_ROLES = ['admin', 'manager', 'ketoan', 'accountant', 'thukho'] as const;
export function canReviewSales(role?: string | null): boolean {
  return (SALES_REVIEW_ROLES as readonly string[]).includes((role || '').toLowerCase());
}

/** Vai trò DUYỆT (ký) phiếu chi bán hàng lập trên app: Kế toán, Quản lý (+ admin). Theo VAI TRÒ. */
export const EXPENSE_APPROVER_ROLES = ['admin', 'manager', 'ketoan', 'accountant'] as const;
export function canApproveExpense(role?: string | null): boolean {
  return (EXPENSE_APPROVER_ROLES as readonly string[]).includes((role || '').toLowerCase());
}

/** Hỏi đáp số liệu bằng AI (doanh thu, nhập hàng, hủy hàng...): admin / quản lý / kế toán — theo VAI TRÒ. */
export const DATA_ASK_ROLES = ['admin', 'manager', 'ketoan', 'accountant'] as const;
export function canAskData(role?: string | null): boolean {
  return (DATA_ASK_ROLES as readonly string[]).includes((role || '').toLowerCase());
}

/** Nhân viên bán hàng: chỉ phân hệ POS (+ Chat nếu được cấp quyền). */
export function isPosOnlyRole(role?: string | null): boolean {
  const r = (role || '').toLowerCase();
  return r === 'staff' || r === 'banhang';
}

/** Nhân viên trực page: chỉ phân hệ Chat đa kênh. */
export function isChatOnlyRole(role?: string | null): boolean {
  return (role || '').toLowerCase() === 'trucpage';
}

/** Thợ bánh: dùng app điện thoại "Chum Chum Bếp" (công việc sản xuất), chưa có trang web riêng. */
export function isProductionOnlyRole(role?: string | null): boolean {
  return (role || '').toLowerCase() === 'thobanh';
}

export function roleLabel(role?: string | null): string {
  const r = (role || '').toLowerCase();
  if (r === 'accountant') return ROLE_LABELS.ketoan;
  return ROLE_LABELS[r] || role || '';
}

export const ACTION_LABELS: Record<string, string> = {
  create: 'Tạo mới',
  update: 'Cập nhật',
  delete: 'Xóa',
  login: 'Đăng nhập',
  logout: 'Đăng xuất',
  approve: 'Duyệt',
  reject: 'Từ chối',
};

export const ASSIGNABLE_PAGES: {
  id: PageName;
  label: string;
  icon: string;
  section: string;
}[] = [
  { id: 'invoices', label: 'Chứng từ kho', icon: '📥', section: 'Quản lý Nhập Xuất' },
  { id: 'batches', label: 'Lô hàng FIFO', icon: '🏷️', section: 'Quản lý Nhập Xuất' },
  { id: 'stock-opening', label: 'Tồn đầu kỳ', icon: '📝', section: 'Quản lý Nhập Xuất' },
  { id: 'reports', label: 'Tổng hợp NXT', icon: '📊', section: 'Quản lý Nhập Xuất' },
  { id: 'vouchers', label: 'Thu chi tiền mặt', icon: '💵', section: 'Quản lý Thu Chi' },
  { id: 'recipes', label: 'Công thức bánh', icon: '🥖', section: 'Sản xuất & Định mức' },
  { id: 'calc', label: 'Tính định mức mẻ', icon: '⊞', section: 'Sản xuất & Định mức' },
  { id: 'pos-tables', label: 'Sơ đồ Bàn & POS', icon: '🏪', section: 'Bán hàng & POS' },
  { id: 'pos-table-settings', label: 'Cài đặt Tầng & Bàn', icon: '🪑', section: 'Bán hàng & POS' },
  { id: 'pos-menu', label: 'Menu Bánh & Đồ uống', icon: '🥐', section: 'Bán hàng & POS' },
  { id: 'pos-shifts', label: 'Chốt ca & Quỹ tiền', icon: '💰', section: 'Bán hàng & POS' },
  { id: 'pos-revenue-report', label: 'Báo cáo Doanh thu Bán hàng', icon: '📈', section: 'Bán hàng & POS' },
  { id: 'pos-receipt-template', label: 'Mẫu hóa đơn POS', icon: '🧾', section: 'Bán hàng & POS' },
  { id: 'pos-payment-settings', label: 'Cấu hình Ngân hàng QR', icon: '🏦', section: 'Bán hàng & POS' },
  { id: 'products', label: 'Kho hàng / SP', icon: '📦', section: 'Danh mục & Hệ thống' },
  { id: 'suppliers', label: 'Nhà cung cấp', icon: '🏢', section: 'Danh mục & Hệ thống' },
  { id: 'company-info', label: 'Thông tin đơn vị', icon: '🏬', section: 'Danh mục & Hệ thống' },
  { id: 'users', label: 'Người dùng', icon: '👥', section: 'Danh mục & Hệ thống' },
  { id: 'permissions', label: 'Phân quyền', icon: '🔑', section: 'Danh mục & Hệ thống' },
  { id: 'zalo-notification', label: 'Thông báo Zalo tồn kho', icon: '🔔', section: 'Danh mục & Hệ thống' },
  { id: 'audit-log', label: 'Nhật ký', icon: '📜', section: 'Danh mục & Hệ thống' },
];
