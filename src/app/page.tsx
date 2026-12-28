'use client';

import React from 'react';
import { useApp } from '@/contexts/AppContext';
import { isChatOnlyRole, isPosOnlyRole, isUnassignedRole } from '@/lib/constants';
import AuthScreen from '@/components/auth/AuthScreen';
import NoAccessScreen from '@/components/auth/NoAccessScreen';
import Nav from '@/components/layout/Nav';
import Header from '@/components/layout/Header';
import Toast from '@/components/shared/Toast';
import PushBridge from '@/components/chat/PushBridge';
import DesktopBridge from '@/components/pos/DesktopBridge';

import dynamic from 'next/dynamic';

const PageLoading = () => (
  <div className="flex items-center justify-center h-full min-h-[350px] text-slate-500 text-xs">
    <div className="flex items-center gap-2.5">
      <span className="w-4 h-4 border-2 border-amber-500/30 border-t-amber-600 rounded-full animate-spin" />
      <span>Đang tải nội dung...</span>
    </div>
  </div>
);

const InvoicesPage = dynamic(() => import('@/components/invoices/InvoicesPage'), { loading: () => <PageLoading /> });
const BatchesPage = dynamic(() => import('@/components/batches/BatchesPage'), { loading: () => <PageLoading /> });
const CashVouchersPage = dynamic(() => import('@/components/vouchers/CashVouchersPage'), { loading: () => <PageLoading /> });
const CashReportPage = dynamic(() => import('@/components/vouchers/CashReportPage'), { loading: () => <PageLoading /> });
const DebtsPage = dynamic(() => import('@/components/debts/DebtsPage'), { loading: () => <PageLoading /> });
const StockOpeningPage = dynamic(() => import('@/components/stock-opening/StockOpeningPage'), { loading: () => <PageLoading /> });
const SummaryPage = dynamic(() => import('@/components/summary/SummaryPage'), { loading: () => <PageLoading /> });
const StockGroupReportPage = dynamic(() => import('@/components/reports/StockGroupReportPage'), { loading: () => <PageLoading /> });
const StockExpiryReportPage = dynamic(() => import('@/components/reports/StockExpiryReportPage'), { loading: () => <PageLoading /> });
const StockAgingReportPage = dynamic(() => import('@/components/reports/StockAgingReportPage'), { loading: () => <PageLoading /> });
const StockReconcileReportPage = dynamic(() => import('@/components/reports/StockReconcileReportPage'), { loading: () => <PageLoading /> });
const MinStockReportPage = dynamic(() => import('@/components/reports/MinStockReportPage'), { loading: () => <PageLoading /> });
const ProductsPage = dynamic(() => import('@/components/products/ProductsPage'), { loading: () => <PageLoading /> });
const RecipesPage = dynamic(() => import('@/components/recipes/RecipesPage'), { loading: () => <PageLoading /> });
const RecipeCalcPage = dynamic(() => import('@/components/calc/RecipeCalcPage'), { loading: () => <PageLoading /> });
const SuppliersPage = dynamic(() => import('@/components/suppliers/SuppliersPage'), { loading: () => <PageLoading /> });
const CompanyInfoPage = dynamic(() => import('@/components/company/CompanyInfoPage'), { loading: () => <PageLoading /> });
const UsersPage = dynamic(() => import('@/components/users/UsersPage'), { loading: () => <PageLoading /> });
const RolePermissionsPage = dynamic(() => import('@/components/permissions/RolePermissionsPage'), { loading: () => <PageLoading /> });
const AuditLogPage = dynamic(() => import('@/components/audit/AuditLogPage'), { loading: () => <PageLoading /> });
const AccountingDashboardPage = dynamic(() => import('@/components/dashboard/AccountingDashboardPage'), { loading: () => <PageLoading /> });
const PosTablesPage = dynamic(() => import('@/components/pos/PosTablesPage'), { loading: () => <PageLoading /> });
const PosTableSettingsPage = dynamic(() => import('@/components/pos/PosTableSettingsPage'), { loading: () => <PageLoading /> });
const PosReceiptTemplatePage = dynamic(() => import('@/components/pos/PosReceiptTemplatePage'), { loading: () => <PageLoading /> });
const PosPaymentSettingsPage = dynamic(() => import('@/components/pos/PosPaymentSettingsPage'), { loading: () => <PageLoading /> });
const PosShiftsPage = dynamic(() => import('@/components/pos/PosShiftsPage'), { loading: () => <PageLoading /> });
const PosMenuPage = dynamic(() => import('@/components/pos/PosMenuPage'), { loading: () => <PageLoading /> });
const PosRevenueReportPage = dynamic(() => import('@/components/pos/PosRevenueReportPage'), { loading: () => <PageLoading /> });
const PosCustomersPage = dynamic(() => import('@/components/pos/PosCustomersPage'), { loading: () => <PageLoading /> });
const PosWebOrdersPage = dynamic(() => import('@/components/pos/PosWebOrdersPage'), { loading: () => <PageLoading /> });
const PosLabelPrintPage = dynamic(() => import('@/components/pos/PosLabelPrintPage'), { loading: () => <PageLoading /> });
const FgReceiptsPage = dynamic(() => import('@/components/production/FgReceiptsPage'), { loading: () => <PageLoading /> });
const ZaloNotificationPage = dynamic(() => import('@/components/settings/ZaloNotificationPage'), { loading: () => <PageLoading /> });
const ChatInboxPage = dynamic(() => import('@/components/chat/ChatInboxPage'), { loading: () => <PageLoading /> });
const ChatOrdersPage = dynamic(() => import('@/components/chat/ChatOrdersPage'), { loading: () => <PageLoading /> });
const ProductionBoardPage = dynamic(() => import('@/components/production/ProductionBoardPage'), { loading: () => <PageLoading /> });
const ChatCustomersPage = dynamic(() => import('@/components/chat/ChatCustomersPage'), { loading: () => <PageLoading /> });
const FinishedGoodsPage = dynamic(() => import('@/components/production/FinishedGoodsPage'), { loading: () => <PageLoading /> });
const WorkflowsPage = dynamic(() => import('@/components/admin/WorkflowsPage'), { loading: () => <PageLoading /> });
const DeliverySettingsPage = dynamic(() => import('@/components/admin/DeliverySettingsPage'), { loading: () => <PageLoading /> });
const KitchenAppPage = dynamic(() => import('@/components/admin/KitchenAppPage'), { loading: () => <PageLoading /> });
const StoresPage = dynamic(() => import('@/components/admin/StoresPage'), { loading: () => <PageLoading /> });
const HrAttendancePage = dynamic(() => import('@/components/hr/HrAttendancePage'), { loading: () => <PageLoading /> });
const HrEmployeesPage = dynamic(() => import('@/components/hr/HrEmployeesPage'), { loading: () => <PageLoading /> });
const HrSettingsPage = dynamic(() => import('@/components/hr/HrSettingsPage'), { loading: () => <PageLoading /> });
const HrDashboardPage = dynamic(() => import('@/components/hr/HrDashboardPage'), { loading: () => <PageLoading /> });
const HrSchedulePage = dynamic(() => import('@/components/hr/HrSchedulePage'), { loading: () => <PageLoading /> });
const HrRequestsPage = dynamic(() => import('@/components/hr/HrRequestsPage'), { loading: () => <PageLoading /> });
const HrTimesheetPage = dynamic(() => import('@/components/hr/HrTimesheetPage'), { loading: () => <PageLoading /> });
const HrPayrollPage = dynamic(() => import('@/components/hr/HrPayrollPage'), { loading: () => <PageLoading /> });
const HrContractsPage = dynamic(() => import('@/components/hr/HrContractsPage'), { loading: () => <PageLoading /> });
const HrInsurancePage = dynamic(() => import('@/components/hr/HrInsurancePage'), { loading: () => <PageLoading /> });
const ShopAdminPage = dynamic(() => import('@/components/admin/ShopAdminPage'), { loading: () => <PageLoading /> });
const EInvoicesPage = dynamic(() => import('@/components/einvoices/EInvoicesPage'), { loading: () => <PageLoading /> });
const ExpenseApprovalPage = dynamic(() => import('@/components/vouchers/ExpenseApprovalPage'), { loading: () => <PageLoading /> });
const AiAskPage = dynamic(() => import('@/components/ai/AiAskPage'), { loading: () => <PageLoading /> });
const SalesReviewPage = dynamic(() => import('@/components/einvoices/SalesReviewPage'), { loading: () => <PageLoading /> });
const ChatSettingsPage = dynamic(() => import('@/components/chat/ChatSettingsPage'), { loading: () => <PageLoading /> });

export default function Home() {
  const { user, initialized, activePage, canAccess, setActivePage } = useApp();

  if (!initialized) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-600 text-sm">
        <div className="flex items-center gap-3">
          <span className="w-5 h-5 border-2 border-amber-500/30 border-t-amber-600 rounded-full animate-spin" />
          <span>Đang khởi tạo hệ thống Chum Chum Bakery...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen />
        <Toast />
      </>
    );
  }

  if (isUnassignedRole(user.Role)) {
    return (
      <>
        <NoAccessScreen />
        <Toast />
      </>
    );
  }

  const renderActivePage = () => {
    if (!canAccess(activePage)) {
      return (
        <div className="flex flex-col items-center justify-center h-full p-8 text-center bg-slate-50">
          <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-3xl mb-4 shadow-sm">
            🔒
          </div>
          <h2 className="text-lg font-bold text-slate-800 mb-1">Không có quyền truy cập</h2>
          <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
            Tài khoản của bạn không được phân quyền xem hoặc thao tác trên chức năng này. Vui lòng liên hệ Quản trị viên nếu cần cấp quyền.
          </p>
          <button
            onClick={() =>
              setActivePage(
                isPosOnlyRole(user?.Role)
                  ? 'pos-tables'
                  : isChatOnlyRole(user?.Role)
                  ? 'chat-inbox'
                  : 'invoices'
              )
            }
            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-semibold shadow-sm transition-all"
          >
            Quay lại trang được phép
          </button>
        </div>
      );
    }

    switch (activePage) {
      case 'accounting-dashboard':
        return <AccountingDashboardPage />;
      case 'invoices':
        return <InvoicesPage />;
      case 'batches':
        return <BatchesPage />;
      case 'vouchers':
        return <CashVouchersPage />;
      case 'cash-report':
        return <CashReportPage />;
      case 'debts':
        return <DebtsPage />;
      case 'stock-opening':
        return <StockOpeningPage />;
      case 'reports':
        return <SummaryPage />;
      case 'report-stock-group':
        return <StockGroupReportPage />;
      case 'report-stock-expiry':
        return <StockExpiryReportPage />;
      case 'report-stock-aging':
        return <StockAgingReportPage />;
      case 'report-min-stock':
        return <MinStockReportPage />;
      case 'report-stock-reconcile':
        return <StockReconcileReportPage />;
      case 'products':
        return <ProductsPage />;
      case 'recipes':
        return <RecipesPage />;
      case 'calc':
        return <RecipeCalcPage />;
      case 'suppliers':
        return <SuppliersPage />;
      case 'company-info':
        return <CompanyInfoPage />;
      case 'users':
        return <UsersPage />;
      case 'permissions':
        return <RolePermissionsPage />;
      case 'audit-log':
        return <AuditLogPage />;
      case 'pos-tables':
        return <PosTablesPage />;
      case 'pos-table-settings':
        return <PosTableSettingsPage />;
      case 'pos-menu':
        return <PosMenuPage />;
      case 'pos-receipt-template':
        return <PosReceiptTemplatePage />;
      case 'pos-payment-settings':
        return <PosPaymentSettingsPage />;
      case 'pos-shifts':
        return <PosShiftsPage />;
      case 'pos-revenue-report':
        return <PosRevenueReportPage />;
      case 'pos-customers':
        return <PosCustomersPage />;
      case 'pos-web-orders':
        return <PosWebOrdersPage />;
      case 'pos-labels':
        return <PosLabelPrintPage />;
      case 'pos-fg-receipts':
        return <FgReceiptsPage />;
      case 'zalo-notification':
        return <ZaloNotificationPage />;
      case 'chat-inbox':
        return <ChatInboxPage />;
      case 'chat-orders':
        return <ChatOrdersPage />;
      case 'chat-tasks':
        return <ProductionBoardPage />;
      case 'chat-customers':
        return <ChatCustomersPage />;
      case 'chat-settings':
        return <ChatSettingsPage />;
      case 'fg-stock':
        return <FinishedGoodsPage />;
      case 'admin-workflows':
        return <WorkflowsPage />;
      case 'admin-kitchen-app':
        return <KitchenAppPage />;
      case 'admin-stores':
        return <StoresPage />;
      case 'hr-attendance':
        return <HrAttendancePage />;
      case 'hr-employees':
        return <HrEmployeesPage />;
      case 'hr-settings':
        return <HrSettingsPage />;
      case 'hr-dashboard':
        return <HrDashboardPage />;
      case 'hr-schedule':
        return <HrSchedulePage />;
      case 'hr-requests':
        return <HrRequestsPage />;
      case 'hr-timesheet':
        return <HrTimesheetPage />;
      case 'hr-payroll':
        return <HrPayrollPage />;
      case 'hr-contracts':
        return <HrContractsPage />;
      case 'hr-insurance':
        return <HrInsurancePage />;
      case 'admin-shop':
        return <ShopAdminPage />;
      case 'admin-delivery':
        return <DeliverySettingsPage />;
      case 'einvoices':
        return <EInvoicesPage />;
      case 'sales-review':
        return <SalesReviewPage />;
      case 'ai-ask':
        return <AiAskPage />;
      case 'expense-review':
        return <ExpenseApprovalPage />;
      default:
        return <PosTablesPage />;
    }
  };

  return (
    <div className="flex h-[100dvh] bg-[#f4efe8] text-[#1a0f07] overflow-hidden print:block print:h-auto print:overflow-visible print:bg-white">
      {/* Sidebar Navigation */}
      <Nav />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden print:block print:h-auto print:overflow-visible">
        <Header />
        <main className="flex-1 overflow-hidden relative bg-[#f4efe8] print:block print:h-auto print:overflow-visible print:bg-white">
          {renderActivePage()}
        </main>
      </div>

      <PushBridge />
      <DesktopBridge />

      {/* Toast Notification Container */}
      <div className="print:hidden no-print">
        <Toast />
      </div>
    </div>
  );
}
