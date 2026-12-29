import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { createStocktakeForClosedShift } from '@/lib/production/stocktake';
import { getStore, resolveStoreId, storeErrorResponse } from '@/lib/stores';
import {
  ShiftError,
  buildShiftReport,
  cancelPendingOrder,
  closeShift,
  computeShiftStats,
  countPaidOutsideShiftToday,
  ensureShiftSchema,
  expectedCashOf,
  getLastClosingCash,
  getMovements,
  getOpenShift,
  getPendingOrders,
  listClosedShifts,
  openShift,
} from '@/lib/pos/shifts';
import { ceilMoney } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const FEATURE = 'Menu_POSShifts';
const vnd = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;

/**
 * GET                → ca đang mở (số liệu trực tiếp + thu/chi + đơn chưa thanh toán)
 * GET ?history=1     → danh sách ca đã chốt (lọc from/to theo ngày mở ca)
 */
export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, FEATURE, 'view');
  if (auth instanceof NextResponse) return auth;
  try {
    await ensureShiftSchema();
    const sp = req.nextUrl.searchParams;

    // Lịch sử: ?store=all → mọi cửa hàng (báo cáo tổng); mặc định cửa hàng đang chọn
    if (sp.get('history')) {
      const all = sp.get('store') === 'all';
      const shifts = await listClosedShifts(sp.get('from'), sp.get('to'), all ? null : await resolveStoreId(req, { sales: true }));
      return NextResponse.json({ shifts });
    }

    const storeId = await resolveStoreId(req, { sales: true });
    const store = await getStore(storeId);
    const storeInfo = { storeId, storeName: store?.Name || '' };
    const shift = await getOpenShift(storeId);
    // App điện thoại: hiện nút "Lập phiếu chi" + "Chốt ca" khi có quyền Thêm ca bán hàng
    const canCreateExpense = (await getRights(req, FEATURE)).create;
    const canClose = canCreateExpense;
    if (!shift) {
      const [lastClosingCash, outside] = await Promise.all([getLastClosingCash(storeId), countPaidOutsideShiftToday(storeId)]);
      return NextResponse.json({ activeShift: null, lastClosingCash, paidOutsideShift: outside, canCreateExpense, canClose, ...storeInfo });
    }

    const [stats, movements, pendingOrders] = await Promise.all([
      computeShiftStats(shift.Id),
      getMovements(shift.Id),
      getPendingOrders(storeId),
    ]);

    return NextResponse.json({
      activeShift: {
        ...shift,
        ClosingDenominations: undefined,
        TotalOrders: stats.TotalOrders,
        CancelledOrders: stats.CancelledOrders,
        LiveCashSales: stats.CashSales,
        LiveQRSales: stats.QRSales,
        LiveOtherSales: stats.OtherSales,
        LiveTotalSales: stats.TotalSales,
        LiveDiscount: stats.DiscountTotal,
        QROrders: stats.QROrders,
        ManualQROrders: stats.ManualQROrders,
        ManualQRAmount: stats.ManualQRAmount,
        EditedOrders: stats.EditedOrders,
        TotalPaidIn: stats.PaidIn,
        TotalPaidOut: stats.PaidOut,
        ExpectedCash: expectedCashOf(shift.OpeningCash, stats.CashSales, stats.PaidIn, stats.PaidOut),
      },
      movements,
      pendingOrders,
      canCreateExpense,
      canClose,
      ...storeInfo,
    });
  } catch (error: any) {
    const se = storeErrorResponse(error);
    if (se) return se;
    console.error('Error getting shift status:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy thông tin ca bán hàng' }, { status: 500 });
  }
}

/**
 * Cần quyền Thêm trên Menu_POSShifts.
 * POST { action: 'open', openingCash, notes }
 * POST { action: 'close', denominations, closingCashActual?, transferActual?, notes, confirmPending? }
 *      → 409 { pendingOrders } nếu còn đơn chưa thanh toán và chưa xác nhận
 * POST { action: 'cancel_pending', orderId, reason } → huỷ đơn treo chưa thanh toán (CHỈ admin)
 * Thu/chi két trên web đã bỏ → phiếu chi bán hàng lập trên app (/api/pos/expense-vouchers).
 */
export async function POST(req: NextRequest) {
  // Mở/chốt ca = quyền Thêm (quyền Xem chỉ xem ca + báo cáo, vd kế toán)
  const auth = await requirePermission(req, FEATURE, 'create');
  if (auth instanceof NextResponse) return auth;
  try {
    await ensureShiftSchema();
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const user = auth.user;

    const storeId = await resolveStoreId(req, { sales: true });
    const storeLabel = (await getStore(storeId))?.Name || '';

    if (action === 'open') {
      const shift = await openShift({
        storeId,
        openingCash: Number(body.openingCash) || 0,
        cashierId: auth.userId,
        cashierName: user,
        notes: String(body.notes || '').trim(),
      });
      await logAudit(user, user, 'CREATE', 'PosShifts', String(shift.Id), `Mở ca ${shift.ShiftCode} (${storeLabel}) — tiền đầu ca ${vnd(shift.OpeningCash)}`);
      return NextResponse.json({ success: true, message: 'Mở ca bán hàng thành công!', shift });
    }

    if (action === 'cancel_pending') {
      if (auth.role !== 'admin') {
        return NextResponse.json({ error: 'Chỉ quản trị viên được huỷ đơn treo' }, { status: 403 });
      }
      const orderId = Number(body.orderId) || 0;
      const reason = String(body.reason || '').trim();
      if (!orderId) return NextResponse.json({ error: 'Thiếu mã đơn' }, { status: 400 });
      if (!reason) return NextResponse.json({ error: 'Vui lòng ghi lý do huỷ' }, { status: 400 });
      const o = await cancelPendingOrder(orderId, storeId);
      await logAudit(
        user,
        user,
        'DELETE',
        'PosOrders',
        String(orderId),
        `Huỷ đơn treo ${o.OrderCode} (${o.TableName || 'mang về'}, ${vnd(o.FinalAmount)}, ${storeLabel}) — lý do: ${reason}`
      );
      return NextResponse.json({ success: true, message: `Đã huỷ đơn ${o.OrderCode}`, pendingOrders: await getPendingOrders(storeId) });
    }

    if (action === 'close') {
      const { shiftId, difference, transferDifference } = await closeShift({
        storeId,
        denominations: body.denominations && typeof body.denominations === 'object' ? body.denominations : null,
        closingCashActual: Number(body.closingCashActual) || 0,
        transferActual: body.transferActual === '' || body.transferActual === undefined ? null : body.transferActual,
        notes: String(body.notes || '').trim(),
        user,
        confirmPending: !!body.confirmPending,
      });
      const closedReport = await buildShiftReport(shiftId);
      await logAudit(
        user,
        user,
        'UPDATE',
        'PosShifts',
        String(shiftId),
        `Chốt ca ${closedReport?.shift.ShiftCode} (${storeLabel}) — tiền thực tế ${vnd(closedReport?.summary.closingCashActual || 0)}, chênh lệch ${vnd(difference)}${
          transferDifference === null ? ', chưa đối soát chuyển khoản' : `, chênh lệch chuyển khoản ${vnd(transferDifference)}`
        }`
      );
      // Chốt ca → việc kiểm kê thành phẩm cho Tổ bán hàng (lỗi không ảnh hưởng chốt ca)
      const stocktake = await createStocktakeForClosedShift(shiftId, user);
      const report = stocktake.code ? await buildShiftReport(shiftId) : closedReport; // kèm phiếu kiểm kê vừa tạo
      return NextResponse.json({
        success: true,
        message: 'Chốt ca bán hàng thành công!' + (stocktake.code ? ` Đã giao việc kiểm kê ${stocktake.code} cho Tổ bán hàng.` : ''),
        shiftId,
        cashDifference: difference,
        report,
        stocktake,
      });
    }

    if (action === 'cash_in' || action === 'cash_out' || action === 'delete_movement') {
      return NextResponse.json(
        { error: 'Đã bỏ thu/chi két trên web. Phiếu chi bán hàng lập trên app điện thoại (kèm ảnh hàng hóa + biên nhận).' },
        { status: 410 }
      );
    }

    return NextResponse.json({ error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error: any) {
    const se = storeErrorResponse(error);
    if (se) return se;
    if (error instanceof ShiftError) {
      return NextResponse.json({ error: error.message, ...(error.data || {}) }, { status: error.status });
    }
    console.error('Error handling shift action:', error);
    return NextResponse.json({ error: error.message || 'Lỗi thao tác ca bán hàng' }, { status: 500 });
  }
}
