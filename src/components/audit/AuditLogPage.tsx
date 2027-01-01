'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { AuditLogItem } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { Badge, BadgeTone, Icon, SearchInput, Spinner, btnIcon, inputCls, pageCls, tableWrapCls, tdCls, thCls, theadCls, toolbarCls } from '@/components/shared/ui';

/** Tên thao tác tiếng Việt; mã lạ hiện nguyên để vẫn tra được */
const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Thêm',
  UPDATE: 'Sửa',
  DELETE: 'Xoá',
  LOGIN: 'Đăng nhập',
  LOGOUT: 'Đăng xuất',
  IMPORT: 'Nhập Excel',
  CONNECT: 'Kết nối',
  SYNC: 'Đồng bộ',
  DEACTIVATE: 'Ngừng dùng',
  BATCH: 'Làm hàng loạt',
  BATCH_CREATE: 'Thêm hàng loạt',
  CREATE_PENDING: 'Lập phiếu chờ duyệt',
  APPROVE_INVOICE: 'Duyệt phiếu',
  REJECT_INVOICE: 'Từ chối phiếu',
  LOCK_PERIOD: 'Khoá sổ',
  UNLOCK_PERIOD: 'Mở khoá sổ',
  REBUILD_FIFO: 'Tính lại lô',
  REMAP_PRODUCT: 'Gán lại sản phẩm',
  UPDATE_OPENING: 'Sửa tồn đầu kỳ',
  DELETE_OPENING: 'Xoá tồn đầu kỳ',
  UPDATE_OPENING_DEBT: 'Sửa công nợ đầu kỳ',
  UPDATE_OPENING_CASH: 'Sửa quỹ đầu kỳ',
  UPDATE_PERMISSIONS: 'Sửa phân quyền',
  UPDATE_ZALO_CONFIG: 'Sửa cấu hình Zalo',
  SEND_ZALO_ALERT: 'Gửi báo Zalo',
  UPDATE_ALERT: 'Đổi báo Zalo',
  BULK_UPDATE_ALERT: 'Đổi báo Zalo',
};

const ENTITY_LABELS: Record<string, string> = {
  User: 'Tài khoản',
  MobileApp: 'App điện thoại',
  RolePermissions: 'Phân quyền',
  Product: 'Hàng hoá kho',
  Products: 'Hàng hoá kho',
  Invoice: 'Phiếu kho',
  Invoices: 'Phiếu kho',
  CashVoucher: 'Phiếu thu chi',
  CashVouchers: 'Phiếu thu chi',
  Supplier: 'Nhà cung cấp',
  Recipe: 'Công thức',
  Batches: 'Lô hàng',
  Customers: 'Khách hàng',
  PosMenuItem: 'Món bán',
  PosMenuItems: 'Món bán',
  PosOrders: 'Đơn tại quầy',
  PosShifts: 'Ca bán hàng',
  PosExpenseVouchers: 'Phiếu chi bán hàng',
  PosDisplaySettings: 'Màn hình khách',
  PaymentConfig: 'Cấu hình thanh toán',
  EInvoices: 'Hóa đơn điện tử',
  ProductionTasks: 'Việc bếp',
  ProductionWorkflows: 'Quy trình sản xuất',
  ProductionGroups: 'Nhóm nhân sự',
  ProductionViolations: 'Vi phạm',
  ProductionSettings: 'Cấu hình bếp',
  FgMovements: 'Kho thành phẩm',
  FgVouchers: 'Phiếu xuất thành phẩm',
  ChatOrders: 'Đơn đặt hàng',
  ChatAccounts: 'Kênh chat',
  ChatContacts: 'Liên hệ chat',
  ChatSettings: 'Cấu hình chat',
  AiSettings: 'Trợ lý AI',
  ShopSettings: 'Cửa hàng online',
  ShopAccounts: 'Khách online',
  ShopCakeDesigns: 'Mẫu bánh',
  ShopCakeCategories: 'Danh mục mẫu bánh',
  DeliverySettings: 'Cấu hình gọi ship',
  DeliveryBookings: 'Chuyến ship',
  Stores: 'Cửa hàng',
};

const p2 = (n: number) => String(n).padStart(2, '0');
/** CreatedAt lưu GETDATE() = giờ VN nhưng driver gắn "Z" → đọc theo UTC mới ra đúng giờ */
function fmtTime(v?: string) {
  const d = v ? new Date(v) : null;
  if (!d || isNaN(d.getTime())) return { day: '', time: '' };
  return {
    day: `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`,
    time: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`,
  };
}

const toneOf = (a: string): BadgeTone => (/DELETE|REJECT|DEACTIVATE/.test(a) ? 'red' : /CREATE|APPROVE|IMPORT/.test(a) ? 'green' : /LOGIN|LOGOUT/.test(a) ? 'neutral' : 'amber');
const actionLabel = (a: string) => ACTION_LABELS[a] || a;
const entityLabel = (e: string) => ENTITY_LABELS[e] || e;

export default function AuditLogPage() {
  const { toast } = useApp();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/audit-logs?limit=${limit}`);
      const data = await res.json();
      if (!res.ok || !data.logs) throw new Error(data.error || 'Không tải được nhật ký');
      setLogs(data.logs);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [limit, toast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    const q = foldText(search.trim());
    if (!q) return logs;
    return logs.filter((l) =>
      [l.Action, actionLabel(l.Action), l.Entity, entityLabel(l.Entity), l.UserName, l.Detail, l.EntityId].some((v) => foldText(v).includes(q))
    );
  }, [logs, search]);

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="w-full sm:w-96">
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm người, thao tác, nội dung..." className="w-full" />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-[#5b4a3b]">
            <b className="text-[#1a0f07] tabular-nums">{filteredLogs.length}</b> dòng
          </span>
          <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className={inputCls} aria-label="Số dòng tải về">
            {[50, 100, 200, 500].map((n) => (
              <option key={n} value={n}>
                {n} dòng mới nhất
              </option>
            ))}
          </select>
          <button onClick={loadLogs} className={btnIcon} title="Tải lại" aria-label="Tải lại">
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      <div className={tableWrapCls}>
        {loading && !logs.length ? (
          <div className="py-16">
            <Spinner />
          </div>
        ) : (
          <table className="w-full min-w-[46rem] text-left text-[13px]">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} w-28`}>Thời gian</th>
                <th className={`${thCls} w-44`}>Người làm</th>
                <th className={`${thCls} w-36`}>Thao tác</th>
                <th className={`${thCls} w-44`}>Ở phần</th>
                <th className={thCls}>Nội dung</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efe6db]">
              {!filteredLogs.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-12 text-center text-[#7a6656]">
                    {search ? 'Không có dòng nào khớp từ khoá.' : 'Chưa có nhật ký.'}
                  </td>
                </tr>
              )}
              {filteredLogs.map((l) => {
                const t = fmtTime(l.CreatedAt);
                return (
                  <tr key={l.Id} className="align-top hover:bg-[#faf6f1]">
                    <td className={`${tdCls} whitespace-nowrap tabular-nums`}>
                      <span className="block font-semibold">{t.time}</span>
                      <span className="block text-xs text-[#7a6656]">{t.day}</span>
                    </td>
                    <td className={`${tdCls} font-semibold`}>{l.UserName || l.UserId || 'Hệ thống'}</td>
                    <td className={tdCls}>
                      <Badge tone={toneOf(l.Action)} title={l.Action}>
                        {actionLabel(l.Action)}
                      </Badge>
                    </td>
                    <td className={tdCls} title={l.Entity}>
                      {entityLabel(l.Entity)}
                      {l.EntityId && <span className="block text-xs text-[#7a6656] break-all">{l.EntityId}</span>}
                    </td>
                    <td className={`${tdCls} text-[#3d2a1c] break-words`}>{l.Detail}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
