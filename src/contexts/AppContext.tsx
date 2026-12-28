'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { User, RolePermission, PageName, Toast, AppModule } from '@/types';
import { isDesktopApp } from '@/lib/desktop';
import { canApproveExpense, canAskData, canReviewSales, isChatOnlyRole, isPosOnlyRole, isProductionOnlyRole, isUnassignedRole } from '@/lib/constants';

/** Dấu "đã đăng nhập trong lần mở app máy POS này" (sessionStorage) */
const DESKTOP_SESSION_KEY = 'cc_desktop_session';

interface PermissionEntry {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

interface AppContextValue {
  user: User | null;
  permissions: Record<string, PermissionEntry>;
  hasPermission: (
    featureKey: string,
    action?: 'view' | 'create' | 'edit' | 'delete'
  ) => boolean;
  canAccess: (page: PageName) => boolean;
  activePage: PageName;
  setActivePage: (page: PageName) => void;
  currentModule: AppModule;
  setCurrentModule: (mod: AppModule) => void;
  canSwitchModule: boolean;
  availableModules: AppModule[];
  toasts: Toast[];
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
  loading: boolean;
  startLoading: () => void;
  stopLoading: () => void;
  login: (
    username: string,
    pass: string,
    opts?: { remember?: boolean; pin?: string; deviceName?: string }
  ) => Promise<{ success: boolean; error?: string; code?: string; quick?: { token: string; card: any } | null }>;
  /** Đăng nhập nhanh bằng mã PIN trên máy đã ghi nhớ (xem lib/users/quickLoginService) */
  loginWithPin: (
    token: string,
    pin: string
  ) => Promise<{ success: boolean; error?: string; code?: string; left?: number; card?: any }>;
  logout: () => void;
  /** Đọc lại vai trò + quyền mới nhất từ server; trả vai trò hiện tại (null = chưa đọc được / hết phiên) */
  refreshSession: () => Promise<string | null>;
  initialized: boolean;
  /** Menu trái dạng ngăn kéo trên màn hình nhỏ (< md) */
  navOpen: boolean;
  setNavOpen: (open: boolean) => void;
  /** Cửa hàng / kho tài khoản được dùng (nhiều địa điểm — lib/stores.ts) */
  stores: StoreBrief[];
  /** Cửa hàng máy / trình duyệt này đang làm việc (cookie cc_store). null = chưa tải */
  storeId: number | null;
  /** Đổi cửa hàng của máy này rồi tải lại trang (mọi màn hình đọc lại theo cửa hàng mới) */
  selectStore: (id: number) => Promise<void>;
}

export interface StoreBrief {
  Id: number;
  Code: string;
  Name: string;
  Kind: 'store' | 'production';
  AtWorkshop?: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const PAGE_FEATURE_MAP: Record<PageName, string> = {
  'accounting-dashboard': 'Menu_Vouchers_Chi',
  invoices: 'Menu_Invoices_Import',
  batches: 'Menu_Batches',
  vouchers: 'Menu_Vouchers_Chi',
  'cash-report': 'Menu_Vouchers_Chi',
  debts: 'Menu_Vouchers_Chi',
  'stock-opening': 'Menu_StockOpening',
  reports: 'Menu_SummaryReport',
  'report-stock-group': 'Menu_SummaryReport',
  'report-stock-expiry': 'Menu_SummaryReport',
  'report-stock-aging': 'Menu_SummaryReport',
  'report-min-stock': 'Menu_SummaryReport',
  'report-stock-reconcile': 'Menu_SummaryReport',
  products: 'Menu_Products',
  recipes: 'Menu_Recipes',
  calc: 'Menu_Recipes',
  suppliers: 'Menu_Suppliers',
  'company-info': 'Menu_Products',
  users: 'Menu_Users',
  permissions: 'Menu_RolePermissions',
  'audit-log': 'Menu_Users',
  'pos-tables': 'Menu_POSTables',
  'pos-table-settings': 'Menu_POSTableSettings',
  'pos-menu': 'Menu_POSMenu',
  'pos-receipt-template': 'Menu_POSReceiptTemplate',
  'pos-payment-settings': 'Menu_POSPaymentSettings',
  'pos-shifts': 'Menu_POSShifts',
  'pos-revenue-report': 'Menu_POSShifts',
  'pos-customers': 'Menu_POSTables',
  // Đơn đặt trên web: bấm bước quy trình = quyền Xem Công việc sản xuất (bước của cửa hàng)
  'pos-web-orders': 'Menu_ProductionTasks',
  // Phiếu xuất kho thành phẩm (bếp → quầy / khách): xem được khi có quyền xem Công việc bếp
  'pos-fg-receipts': 'Menu_ProductionTasks',
  // In tem mã vạch dán bánh: ai bán hàng tại quầy cũng in được
  'pos-labels': 'Menu_POSTables',
  'zalo-notification': 'Menu_ZaloNotification',
  'chat-inbox': 'Menu_ChatInbox',
  'chat-customers': 'Menu_ChatInbox',
  'chat-orders': 'Menu_ChatOrders',
  'chat-tasks': 'Menu_ProductionTasks',
  'chat-settings': 'Menu_ChatSettings',
  'fg-stock': 'Menu_FinishedGoods',
  'admin-workflows': 'Menu_Workflows',
  'admin-kitchen-app': 'Menu_Workflows',
  'admin-stores': 'Menu_Users',
  'admin-shop': 'Menu_OnlineShop',
  'admin-delivery': 'Menu_OnlineShop',
  einvoices: 'Menu_EInvoices',
  // Quyền thật theo VAI TRÒ (canReviewSales) — xem canAccess
  'sales-review': 'Menu_EInvoices',
  // Quyền thật theo VAI TRÒ (canApproveExpense) — xem canAccess
  'expense-review': 'Menu_Vouchers_Chi',
  // Quyền thật theo VAI TRÒ (canAskData) — xem canAccess
  'ai-ask': 'Menu_SummaryReport',
  'hr-dashboard': 'Menu_HR',
  'hr-attendance': 'Menu_HR',
  'hr-employees': 'Menu_HR',
  'hr-settings': 'Menu_HR',
  'hr-schedule': 'Menu_HR',
  'hr-requests': 'Menu_HR',
  'hr-timesheet': 'Menu_HR',
  'hr-payroll': 'Menu_Payroll',
  'hr-contracts': 'Menu_HR',
  'hr-insurance': 'Menu_Payroll',
};

const VALID_PAGES: PageName[] = [
  'accounting-dashboard',
  'ai-ask',
  'invoices',
  'batches',
  'vouchers',
  'cash-report',
  'debts',
  'stock-opening',
  'reports',
  'report-stock-group',
  'report-stock-expiry',
  'report-stock-aging',
  'report-min-stock',
  'report-stock-reconcile',
  'products',
  'recipes',
  'calc',
  'suppliers',
  'company-info',
  'users',
  'permissions',
  'audit-log',
  'pos-tables',
  'pos-table-settings',
  'pos-menu',
  'pos-receipt-template',
  'pos-payment-settings',
  'pos-shifts',
  'pos-revenue-report',
  'pos-customers',
  'pos-web-orders',
  'pos-fg-receipts',
  'pos-labels',
  'zalo-notification',
  'chat-inbox',
  'chat-orders',
  'chat-tasks',
  'chat-customers',
  'chat-settings',
  'fg-stock',
  'admin-workflows',
  'admin-kitchen-app',
  'admin-stores',
  'admin-shop',
  'admin-delivery',
  'einvoices',
  'sales-review',
  'expense-review',
  'hr-dashboard',
  'hr-attendance',
  'hr-employees',
  'hr-settings',
  'hr-schedule',
  'hr-requests',
  'hr-timesheet',
  'hr-payroll',
  'hr-contracts',
  'hr-insurance',
];

function getInitialTabFromUrl(): PageName | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as PageName | null;
    if (tabParam && VALID_PAGES.includes(tabParam)) {
      return tabParam;
    }
    const hash = window.location.hash.replace('#', '') as PageName;
    if (hash && VALID_PAGES.includes(hash)) {
      return hash;
    }
  } catch {}
  return null;
}

function getInitialTabFromStorage(): PageName | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem('chumchum_active_page') as PageName | null;
    if (saved && VALID_PAGES.includes(saved)) {
      return saved;
    }
  } catch {}
  return null;
}

/** Trang của phân hệ Quản trị (hệ thống, phân quyền, quy trình). */
const ADMIN_PAGES: PageName[] = ['users', 'permissions', 'audit-log', 'admin-workflows', 'admin-kitchen-app', 'admin-stores', 'admin-shop', 'admin-delivery'];

function getModuleForPage(page: PageName, preferredModule?: AppModule): AppModule {
  if (ADMIN_PAGES.includes(page)) return 'admin';
  if (page.startsWith('hr-')) return 'hr';
  if (page === 'zalo-notification') return preferredModule === 'admin' ? 'admin' : 'warehouse';
  if (page === 'fg-stock') return preferredModule === 'chat' ? 'chat' : 'warehouse';
  // Hóa đơn điện tử: ở cả POS (thu ngân xuất lại cho công ty) và Kế toán
  if (page === 'einvoices') return preferredModule === 'pos' ? 'pos' : 'accounting';
  // Duyệt đơn bán & HĐĐT: Kế toán (kế toán, quản lý) + Kho (thủ kho)
  if (page === 'sales-review') return preferredModule === 'warehouse' ? 'warehouse' : 'accounting';
  // Hỏi đáp số liệu (AI): Kế toán → Báo cáo Tài chính, và Quản trị
  if (page === 'ai-ask') return preferredModule === 'admin' ? 'admin' : 'accounting';
  if (page.startsWith('chat-')) return 'chat';
  if (page.startsWith('report-')) return preferredModule === 'warehouse' ? 'warehouse' : 'accounting';
  if (page.startsWith('pos-')) {
    if (page === 'pos-menu' && preferredModule === 'warehouse') return 'warehouse';
    return 'pos';
  }
  if (['accounting-dashboard', 'vouchers', 'cash-report', 'debts', 'expense-review'].includes(page)) {
    return 'accounting';
  }
  if (['batches', 'recipes', 'calc'].includes(page)) {
    return 'warehouse';
  }
  if (preferredModule === 'accounting') return 'accounting';
  if (preferredModule === 'chat' || preferredModule === 'admin') return 'warehouse';
  if (preferredModule === 'pos' && ['products', 'company-info'].includes(page)) return 'pos';
  return preferredModule || 'warehouse';
}

function getDefaultPageForRole(role?: string): PageName {
  const r = (role || '').toLowerCase();
  if (isPosOnlyRole(r)) return 'pos-tables';
  if (isChatOnlyRole(r)) return 'chat-inbox';
  if (isProductionOnlyRole(r)) return 'chat-tasks';
  if (r === 'ketoan' || r === 'accountant') return 'accounting-dashboard';
  if (r === 'thukho') return 'invoices';
  return 'invoices';
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<Record<string, PermissionEntry>>({});
  const [activePage, setActivePageState] = useState<PageName>(() => {
    if (typeof window !== 'undefined') {
      const fromUrl = getInitialTabFromUrl();
      if (fromUrl) return fromUrl;
      const fromStorage = getInitialTabFromStorage();
      if (fromStorage) return fromStorage;
    }
    return 'invoices';
  });
  const [currentModule, setCurrentModuleState] = useState<AppModule>(() => {
    if (typeof window !== 'undefined') {
      const tab = getInitialTabFromUrl() || getInitialTabFromStorage();
      const savedMod = localStorage.getItem('chumchum_module') as AppModule | null;
      if (tab) {
        return getModuleForPage(tab, savedMod || undefined);
      }
      if (savedMod === 'accounting' || savedMod === 'pos' || savedMod === 'warehouse' || savedMod === 'chat' || savedMod === 'admin' || savedMod === 'hr') {
        return savedMod;
      }
    }
    return 'warehouse';
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loadingCount, setLoadingCount] = useState(0);
  const [initialized, setInitialized] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [stores, setStores] = useState<StoreBrief[]>([]);
  const [storeId, setStoreId] = useState<number | null>(null);

  const availableModules = useMemo<AppModule[]>(() => {
    if (!user) return [];
    const role = (user.Role || '').toLowerCase();
    if (isUnassignedRole(role)) return [];
    const chatAllowed =
      role === 'admin' ||
      !!permissions['Menu_ChatInbox']?.canView ||
      !!permissions['Menu_ChatOrders']?.canView ||
      !!permissions['Menu_ProductionTasks']?.canView;
    // Phân hệ Quản trị: ai có quyền xem 1 trong các trang hệ thống / phân quyền / quy trình
    const adminAllowed =
      role === 'admin' ||
      !!permissions['Menu_Users']?.canView ||
      !!permissions['Menu_RolePermissions']?.canView ||
      !!permissions['Menu_Workflows']?.canView ||
      !!permissions['Menu_OnlineShop']?.canView;
    // Phân hệ Nhân sự: ai có quyền xem Nhân sự & Chấm công
    const hrAllowed = role === 'admin' || !!permissions['Menu_HR']?.canView || !!permissions['Menu_Payroll']?.canView;
    const hrMod: AppModule[] = hrAllowed ? ['hr'] : [];
    if (role === 'admin' || role === 'manager') return ['pos', 'warehouse', 'accounting', 'chat', ...hrMod, ...(adminAllowed ? (['admin'] as AppModule[]) : [])];
    if (isChatOnlyRole(role) || isProductionOnlyRole(role)) return ['chat'];
    const base: AppModule[] =
      isPosOnlyRole(role)
        ? ['pos']
        : role === 'ketoan' || role === 'accountant'
        ? ['accounting']
        : ['warehouse'];
    if (chatAllowed) base.push('chat');
    if (hrAllowed) base.push('hr');
    if (adminAllowed) base.push('admin');
    return base;
  }, [user, permissions]);

  const canSwitchModule = availableModules.length > 1;

  const setActivePage = useCallback(
    (pageOrFn: PageName | ((prev: PageName) => PageName)) => {
      setActivePageState((prev) => {
        const next = typeof pageOrFn === 'function' ? pageOrFn(prev) : pageOrFn;
        if (!VALID_PAGES.includes(next)) return prev;

        const nextMod = getModuleForPage(next, currentModule);
        if (nextMod !== currentModule) {
          setCurrentModuleState(nextMod);
          try {
            localStorage.setItem('chumchum_module', nextMod);
          } catch {}
        }

        try {
          localStorage.setItem('chumchum_active_page', next);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            if (url.searchParams.get('tab') !== next) {
              url.searchParams.set('tab', next);
              window.history.pushState({ tab: next }, '', url.toString());
            }
          }
        } catch {}
        return next;
      });
    },
    [currentModule]
  );

  const setCurrentModule = useCallback(
    (mod: AppModule) => {
      if (user && availableModules.length && !availableModules.includes(mod)) {
        return;
      }
      setCurrentModuleState(mod);
      try {
        localStorage.setItem('chumchum_module', mod);
      } catch {}

      setActivePageState((prev) => {
        let next = prev;
        if (mod === 'chat') {
          if (!prev.startsWith('chat-') && prev !== 'fg-stock') {
            next = 'chat-inbox';
          }
        } else if (mod === 'admin') {
          if (!ADMIN_PAGES.includes(prev) && prev !== 'zalo-notification' && prev !== 'ai-ask') {
            const canView = (k: string) => user?.Role === 'admin' || !!permissions[k]?.canView;
            next = canView('Menu_Workflows')
              ? 'admin-workflows'
              : canView('Menu_OnlineShop')
              ? 'admin-shop'
              : canView('Menu_Users')
              ? 'users'
              : 'permissions';
          }
        } else if (mod === 'hr') {
          if (!prev.startsWith('hr-')) next = 'hr-dashboard';
        } else if (mod === 'warehouse') {
          if (prev.startsWith('pos-') || prev.startsWith('chat-') || prev.startsWith('hr-') || ADMIN_PAGES.includes(prev) || ['vouchers', 'debts', 'accounting-dashboard', 'ai-ask'].includes(prev)) {
            next = 'invoices';
          }
        } else if (mod === 'accounting') {
          if (prev.startsWith('pos-') || prev.startsWith('chat-') || prev.startsWith('hr-') || ADMIN_PAGES.includes(prev) || ['calc', 'batches', 'fg-stock', 'zalo-notification'].includes(prev)) {
            next = 'accounting-dashboard';
          }
        } else if (mod === 'pos') {
          if (!prev.startsWith('pos-')) {
            next = 'pos-tables';
          }
        }

        try {
          localStorage.setItem('chumchum_active_page', next);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            if (url.searchParams.get('tab') !== next) {
              url.searchParams.set('tab', next);
              window.history.pushState({ tab: next }, '', url.toString());
            }
          }
        } catch {}

        return next;
      });
    },
    [user, availableModules, permissions]
  );

  const toast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'success') => {
      const id = Math.random().toString(36).slice(2);
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3500);
    },
    []
  );

  // Cửa hàng được dùng + cửa hàng của máy này (tải lại khi đổi người đăng nhập)
  useEffect(() => {
    if (!user || isUnassignedRole(user.Role)) {
      setStores([]);
      setStoreId(null);
      return;
    }
    let alive = true;
    fetch('/api/stores')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setStores(d.stores || []);
        setStoreId(d.storeId ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user]);

  const selectStore = useCallback(async (id: number) => {
    const r = await fetch('/api/stores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'select', storeId: id }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Không đổi được cửa hàng');
    window.location.reload();
  }, []);

  const startLoading = useCallback(() => setLoadingCount((c) => c + 1), []);
  const stopLoading = useCallback(() => setLoadingCount((c) => Math.max(0, c - 1)), []);

  const loadPermissions = useCallback(async (role: string) => {
    try {
      const res = await fetch(`/api/auth/me?role=${encodeURIComponent(role)}`);
      if (res.ok) {
        const data = await res.json();
        setPermissions(data.permissions || {});
      }
    } catch (err) {
      console.error('Failed to load permissions:', err);
    }
  }, []);

  const initModuleAndPageForUser = useCallback(
    (userRole: string, permissionsMap?: Record<string, PermissionEntry>) => {
      if (isUnassignedRole(userRole)) return; // chưa có phân hệ nào để mở
      let targetPage: PageName | null = getInitialTabFromUrl() || getInitialTabFromStorage();
      const posOnly = isPosOnlyRole(userRole);
      const chatOnly = isChatOnlyRole(userRole);

      if (posOnly) {
        if (!targetPage || !(targetPage.startsWith('pos-') || targetPage.startsWith('chat-'))) {
          targetPage = 'pos-tables';
        }
      }
      if (chatOnly) {
        if (!targetPage || !targetPage.startsWith('chat-')) {
          targetPage = 'chat-inbox';
        }
      }
      if (isProductionOnlyRole(userRole) && targetPage !== 'chat-tasks') {
        targetPage = 'chat-tasks';
      }

      if (targetPage && userRole !== 'admin') {
        const fKey = PAGE_FEATURE_MAP[targetPage];
        if (fKey && permissionsMap && permissionsMap[fKey] && !permissionsMap[fKey].canView) {
          targetPage = getDefaultPageForRole(userRole);
        }
      }

      if (!targetPage) {
        targetPage = getDefaultPageForRole(userRole);
      }

      let savedMod: AppModule | null = null;
      try {
        savedMod = localStorage.getItem('chumchum_module') as AppModule | null;
      } catch {}

      let targetMod: AppModule = 'warehouse';
      if (chatOnly) {
        targetMod = 'chat';
      } else if (posOnly) {
        targetMod = targetPage.startsWith('chat-') ? 'chat' : 'pos';
      } else {
        targetMod = getModuleForPage(targetPage, savedMod || undefined);
      }

      setCurrentModuleState(targetMod);
      setActivePageState(targetPage);

      try {
        localStorage.setItem('chumchum_active_page', targetPage);
        localStorage.setItem('chumchum_module', targetMod);
        // Chỉ ở app nội bộ (/) — trang khác (/shop, /customer-display) giữ nguyên URL
        if (typeof window !== 'undefined' && window.location.pathname === '/') {
          const url = new URL(window.location.href);
          if (url.searchParams.get('tab') !== targetPage) {
            url.searchParams.set('tab', targetPage);
            window.history.replaceState(null, '', url.toString());
          }
        }
      } catch {}
    },
    []
  );

  // Initialize session from localStorage
  useEffect(() => {
    try {
      // App máy POS (Windows): mỗi lần mở app phải đăng nhập lại (mật khẩu hoặc mã PIN).
      // Dấu phiên nằm trong sessionStorage → còn khi tải lại trang / chuyển offline rồi về, mất khi thoát app.
      if (isDesktopApp() && !sessionStorage.getItem(DESKTOP_SESSION_KEY)) {
        if (localStorage.getItem('chumchum_session')) {
          localStorage.removeItem('chumchum_session');
          fetch('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => {});
        }
        setInitialized(true);
        return;
      }
      const saved = localStorage.getItem('chumchum_session');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.user) {
          setUser(parsed.user);
          const perms = parsed.permissions || {};
          initModuleAndPageForUser(parsed.user.Role, perms);
          if (parsed.permissions) {
            setPermissions(parsed.permissions);
          } else {
            loadPermissions(parsed.user.Role);
          }
        }
      }
    } catch {}
    setInitialized(true);
  }, [loadPermissions, initModuleAndPageForUser]);

  // Phiên web nằm trong cookie httpOnly (server cấp khi đăng nhập). Kiểm tra lại khi mở trang, gia hạn định kỳ
  // và khi quay lại tab; server trả vai trò/quyền mới nhất. Cookie hết hạn / tài khoản bị xoá → về màn đăng nhập.
  const userId = user?.Id;
  const roleRef = useRef<string | undefined>(undefined);
  roleRef.current = user?.Role;
  const refreshSession = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      if (res.status === 401) {
        setUser(null);
        setPermissions({});
        localStorage.removeItem('chumchum_session');
        toast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.', 'info');
        return null;
      }
      if (!res.ok) return null; // lỗi mạng / server tạm thời: giữ nguyên, lần sau thử lại
      const data = await res.json();
      // Vừa được cấp vai trò → mở trang đầu tiên của vai trò đó
      if (isUnassignedRole(roleRef.current) && !isUnassignedRole(data.user.Role)) {
        initModuleAndPageForUser(data.user.Role, data.permissions || {});
      }
      setUser(data.user);
      setPermissions(data.permissions || {});
      localStorage.setItem('chumchum_session', JSON.stringify({ user: data.user, permissions: data.permissions }));
      return data.user.Role;
    } catch {
      return null;
    }
  }, [toast, initModuleAndPageForUser]);
  useEffect(() => {
    if (!userId) return;
    let last = 0;
    const check = () => {
      last = Date.now();
      void refreshSession();
    };
    check();
    const iv = setInterval(check, 30 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > 5 * 60 * 1000) check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, refreshSession]);

  // Sync state with browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const tabFromUrl = getInitialTabFromUrl();
      if (tabFromUrl && VALID_PAGES.includes(tabFromUrl)) {
        setActivePageState(tabFromUrl);
        const mod = getModuleForPage(tabFromUrl, currentModule);
        setCurrentModuleState(mod);
        try {
          localStorage.setItem('chumchum_active_page', tabFromUrl);
          localStorage.setItem('chumchum_module', mod);
        } catch {}
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentModule]);

  const applyLogin = useCallback(
    (data: any) => {
      setUser(data.user);
      initModuleAndPageForUser(data.user.Role, data.permissions || {});
      setPermissions(data.permissions || {});
      localStorage.setItem('chumchum_session', JSON.stringify({ user: data.user, permissions: data.permissions }));
      try {
        if (isDesktopApp()) sessionStorage.setItem(DESKTOP_SESSION_KEY, '1');
      } catch {}
      toast(`Xin chào, ${data.user.FullName || data.user.Username}!`, 'success');
    },
    [toast, initModuleAndPageForUser]
  );

  const login = useCallback(
    async (username: string, pass: string, opts?: { remember?: boolean; pin?: string; deviceName?: string }) => {
      startLoading();
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password: pass, ...(opts || {}) }),
        });

        const data = await res.json();
        if (!res.ok) {
          return { success: false, error: data.error || 'Đăng nhập không thành công.', code: data.code };
        }
        applyLogin(data);
        return { success: true, quick: data.quick || null };
      } catch (err: any) {
        return { success: false, error: err.message || 'Lỗi kết nối máy chủ.' };
      } finally {
        stopLoading();
      }
    },
    [startLoading, stopLoading, applyLogin]
  );

  const loginWithPin = useCallback(
    async (token: string, pin: string) => {
      startLoading();
      try {
        const res = await fetch('/api/auth/pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, pin }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { success: false, error: data.error || 'Đăng nhập không thành công.', code: data.code, left: data.left };
        }
        applyLogin(data);
        return { success: true, card: data.card };
      } catch (err: any) {
        return { success: false, error: err.message || 'Lỗi kết nối máy chủ.' };
      } finally {
        stopLoading();
      }
    },
    [startLoading, stopLoading, applyLogin]
  );

  const logout = useCallback(() => {
    // Xoá cookie phiên httpOnly phía server (JS không tự xoá được)
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setPermissions({});
    localStorage.removeItem('chumchum_session');
    localStorage.removeItem('chumchum_active_page');
    try {
      sessionStorage.removeItem(DESKTOP_SESSION_KEY);
    } catch {}
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('tab');
      url.searchParams.delete('subtab');
      window.history.replaceState(null, '', url.toString());
    }
    toast('Đã đăng xuất.', 'info');
  }, [toast]);

  const hasPermission = useCallback(
    (featureKey: string, action: 'view' | 'create' | 'edit' | 'delete' = 'view'): boolean => {
      if (!user) return false;
      if (user.Role === 'admin') return true;

      const perm = permissions[featureKey];
      if (!perm) return false;

      switch (action) {
        case 'view':
          return perm.canView;
        case 'create':
          return perm.canCreate;
        case 'edit':
          return perm.canEdit;
        case 'delete':
          return perm.canDelete;
        default:
          return false;
      }
    },
    [user, permissions]
  );

  const canAccess = useCallback(
    (page: PageName): boolean => {
      if (!user) return false;
      if (user.Role === 'admin') return true;
      if (isUnassignedRole(user.Role)) return false;
      // Theo VAI TRÒ, không theo ma trận quyền: chỉ Quản lý / Kế toán / Thủ kho
      if (page === 'sales-review') return canReviewSales(user.Role);
      if (page === 'expense-review') return canApproveExpense(user.Role);
      if (page === 'ai-ask') return canAskData(user.Role);
      const fKey = PAGE_FEATURE_MAP[page];
      if (!fKey) return true;
      return hasPermission(fKey, 'view');
    },
    [user, hasPermission]
  );

  return (
    <AppContext.Provider
      value={{
        user,
        permissions,
        hasPermission,
        canAccess,
        activePage,
        setActivePage,
        currentModule,
        setCurrentModule,
        canSwitchModule,
        availableModules,
        toasts,
        toast,
        loading: loadingCount > 0,
        startLoading,
        stopLoading,
        login,
        loginWithPin,
        logout,
        refreshSession,
        initialized,
        navOpen,
        setNavOpen,
        stores,
        storeId,
        selectStore,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
