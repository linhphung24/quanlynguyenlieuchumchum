import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, sql } from '@/lib/db';
import { authedUser } from '@/lib/serverAuth';
import { accessSql, getChatAccess } from '@/lib/chat/access';
import { ensureTaskSchema } from '@/lib/production/tasks';
import { computeShiftStats, countPaidOutsideShiftToday, ensureShiftSchema, getOpenShift } from '@/lib/pos/shifts';
import { getPermissionsByRole } from '@/lib/services/permissionService';
import { userMobileModules } from '@/lib/mobile/mobileAuthService';
import { countAwaiting } from '@/lib/einvoice/review';
import { getProfile } from '@/lib/users/profileService';
import { attendanceTile } from '@/lib/hr/punch';
import { countPendingApprovals, listRequests } from '@/lib/hr/requests';
import { computeTimesheet } from '@/lib/hr/timesheet';
import { vnDateStr } from '@/lib/hr/time';
import { getCompanyInfo } from '@/lib/services/companyInfoService';
import { countUnconfirmedPayslips } from '@/lib/hr/payroll';
import { requestAllowedStores, requestedStoreId } from '@/lib/stores';

export const dynamic = 'force-dynamic';

const num = (v: unknown) => Number(v) || 0;

/**
 * Số liệu nhanh cho màn Dashboard của app "Chum Chum": 1 lần gọi cho mọi ô.
 * Chỉ trả phần của phân hệ tài khoản được dùng; 1 phần lỗi không làm hỏng các phần khác (trả `error` trong phần đó).
 */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const permissions = await getPermissionsByRole(a.role);
  const modules = await userMobileModules(a.userId, a.role, permissions);

  const safe = async <T,>(fn: () => Promise<T>): Promise<T | { error: string }> => {
    try {
      return await fn();
    } catch (e: any) {
      console.error('[mobile-dashboard]', e);
      return { error: e?.message || 'Lỗi tải số liệu' };
    }
  };

  // Cửa hàng được phép + cửa hàng đang chọn (app gửi header x-store-id; chưa chọn = cửa hàng bán hàng đầu tiên)
  const stores = await requestAllowedStores(req).catch(() => []);
  const want = requestedStoreId(req);
  const current = stores.find((s) => s.Id === want) || stores.find((s) => s.Kind === 'store') || stores[0] || null;
  const salesStoreId = current && current.Kind === 'store' ? current.Id : stores.find((s) => s.Kind === 'store')?.Id || 1;

  const [me, company, chat, tasks, sales, attendance] = await Promise.all([
    // Tên + ảnh + chức vụ ở góc app (admin vừa đổi chức vụ → app cập nhật không cần đăng nhập lại)
    getProfile(a.userId).catch(() => null),
    getCompanyInfo()
      .then((c: any) => String(c?.CompanyName || c?.Name || '').trim())
      .catch(() => ''),
    modules.includes('chat') ? safe(() => chatSummary(req, a.user)) : null,
    modules.includes('tasks') ? safe(() => taskSummary(a.user)) : null,
    modules.includes('sales') || modules.includes('sales_review')
      ? safe(() => salesSummary(modules.includes('sales'), modules.includes('sales_review'), salesStoreId))
      : null,
    modules.includes('attendance')
      ? safe(async () => {
          const actor = { userId: a.userId, name: a.user, role: a.role };
          const [tile, pendingApprovals, newPayslips, month] = await Promise.all([
            attendanceTile(a.userId),
            countPendingApprovals(actor).catch(() => 0),
            countUnconfirmedPayslips(a.userId).catch(() => 0),
            monthSummary(a.userId).catch(() => null),
          ]);
          return { ...tile, pendingApprovals, newPayslips, ...(month || {}) };
        })
      : null,
  ]);

  const meOut = me
    ? { FullName: me.FullName, DisplayName: me.DisplayName, Role: me.Role, RoleLabel: me.RoleLabel, Position: me.Position, AvatarUrl: me.AvatarUrl }
    : null;
  return NextResponse.json({
    modules,
    me: meOut,
    company,
    chat,
    tasks,
    sales,
    attendance,
    stores: stores.map((s) => ({ Id: s.Id, Code: s.Code, Name: s.Name, Kind: s.Kind })),
    storeId: current?.Id ?? null,
  });
}

/** Công tháng này (theo bảng công) + đơn từ của tôi trong tháng — thẻ đầu trang app (kiểu HappyTime). */
async function monthSummary(userId: number) {
  const month = vnDateStr().slice(0, 7);
  const ts = await computeTimesheet(month, { userId });
  const t = ts.rows[0]?.totals;
  const reqs = await listRequests({ userId, from: ts.from, to: ts.to, limit: 300 });
  return {
    month,
    standardDays: ts.rules.standardDays,
    monthUnits: t ? Math.round((t.units + t.paidLeave + t.business) * 100) / 100 : 0,
    monthHours: t?.hours ?? 0,
    myRequests: {
      total: reqs.length,
      approved: reqs.filter((r) => r.Status === 'approved').length,
      pending: reqs.filter((r) => r.Status === 'pending').length,
      cancelled: reqs.filter((r) => r.Status === 'cancelled' || r.Status === 'rejected').length,
    },
  };
}

async function chatSummary(req: NextRequest, me: string) {
  const access = accessSql(await getChatAccess(req), 't.AccountId');
  const [r] = await executeQuery<any>(
    `SELECT SUM(CASE WHEN t.UnreadCount > 0 THEN 1 ELSE 0 END) AS Unread,
            SUM(CASE WHEN t.Status = 'open' THEN 1 ELSE 0 END) AS OpenThreads,
            SUM(CASE WHEN t.Status = 'open' AND t.AssignedTo = @Me THEN 1 ELSE 0 END) AS Mine,
            SUM(CASE WHEN t.Status = 'open' AND (t.AssignedTo IS NULL OR t.AssignedTo = '') AND t.UnreadCount > 0 THEN 1 ELSE 0 END) AS Unassigned
     FROM ChatThreads t JOIN ChatAccounts a ON a.Id = t.AccountId
     WHERE a.IsActive = 1 AND t.LastMessageAt IS NOT NULL${access ? ` AND ${access}` : ''}`,
    { Me: { type: sql.NVarChar(100), value: me } }
  );
  return { unread: num(r?.Unread), open: num(r?.OpenThreads), mine: num(r?.Mine), unassigned: num(r?.Unassigned) };
}

async function taskSummary(me: string) {
  await ensureTaskSchema();
  // "Của tôi" giống listTasks({assignedTo}): giao cho tôi | tôi hỗ trợ | chưa giao ai | giao nhóm có tôi (chưa có người cụ thể)
  const mineSql = `(t.AssignedTo = @A OR EXISTS (SELECT 1 FROM ProductionTaskHelpers h WHERE h.TaskId = t.Id AND h.UserName = @A) OR (t.AssignedTo IS NULL AND (t.AssignedGroupId IS NULL OR t.AssignedGroupId IN (
      SELECT m.GroupId FROM ProductionGroupMembers m JOIN Users u ON u.Id = m.UserId WHERE u.Username = @A OR u.FullName = @A))))`;
  const P = { A: { type: sql.NVarChar(100), value: me } };
  const todayVn = `CAST(DATEADD(HOUR, 7, SYSUTCDATETIME()) AS DATE)`;
  const [[r], upcoming] = await Promise.all([
    executeQuery<any>(
      `SELECT SUM(CASE WHEN t.Status = 'todo' THEN 1 ELSE 0 END) AS Todo,
              SUM(CASE WHEN t.Status = 'doing' THEN 1 ELSE 0 END) AS Doing,
              SUM(CASE WHEN t.Status = 'done' THEN 1 ELSE 0 END) AS Done,
              SUM(CASE WHEN t.Status IN ('todo','doing') AND t.DueAt < SYSUTCDATETIME() THEN 1 ELSE 0 END) AS Overdue,
              SUM(CASE WHEN t.Status IN ('todo','doing') AND CAST(DATEADD(HOUR, 7, t.DueAt) AS DATE) = ${todayVn} THEN 1 ELSE 0 END) AS DueToday,
              SUM(CASE WHEN t.Status IN ('todo','doing') AND t.IsMine = 1 THEN 1 ELSE 0 END) AS Mine
       FROM (
         -- SQL Server không cho SUM() bọc biểu thức có truy vấn con → tính cờ "của tôi" ở bảng con trước
         SELECT t.Status, t.DueAt, CASE WHEN ${mineSql} THEN 1 ELSE 0 END AS IsMine
         FROM ProductionTasks t
         WHERE t.Status IN ('todo','doing','done')
       ) t`,
      P
    ),
    // Việc cần chú ý: chưa xong, quá hạn hoặc tới hạn trong 24 giờ, hoặc ưu tiên Gấp
    executeQuery<any>(
      `SELECT TOP 6 t.Id, t.Code, t.Kind, t.Title, t.Status, t.Priority, t.DueAt, t.AssignedTo
       FROM ProductionTasks t
       WHERE t.Status IN ('todo','doing')
         AND (t.Priority >= 3 OR t.DueAt < DATEADD(HOUR, 24, SYSUTCDATETIME()))
       ORDER BY CASE WHEN t.DueAt IS NULL THEN 1 ELSE 0 END, t.DueAt, t.Priority DESC, t.Id`,
      {}
    ),
  ]);
  return {
    todo: num(r?.Todo),
    doing: num(r?.Doing),
    done: num(r?.Done),
    overdue: num(r?.Overdue),
    dueToday: num(r?.DueToday),
    mine: num(r?.Mine),
    upcoming,
  };
}

async function salesSummary(withShift: boolean, withReview: boolean, storeId: number) {
  // Đơn POS 7 ngày gần nhất cần duyệt hóa đơn (công ty / thay thế / lỗi phát hành)
  const awaiting = withReview ? await countAwaiting(7) : null;
  if (!withShift) return { shift: null, awaiting };
  await ensureShiftSchema();
  // Ô Bán hàng trên app: cửa hàng đang chọn (header x-store-id), chưa chọn = cửa hàng đầu tiên được phép
  const shift = await getOpenShift(storeId);
  if (!shift) {
    const outside = await countPaidOutsideShiftToday(storeId);
    return { shift: null, paidOutsideShift: outside, awaiting };
  }
  const st = await computeShiftStats(shift.Id);
  return {
    awaiting,
    shift: {
      Id: shift.Id,
      ShiftCode: shift.ShiftCode,
      CashierName: shift.CashierName,
      OpenedAt: shift.OpenedAt,
      TotalSales: st.TotalSales,
      CashSales: st.CashSales,
      QRSales: st.QRSales,
      OtherSales: st.OtherSales,
      TotalOrders: st.TotalOrders,
    },
  };
}
