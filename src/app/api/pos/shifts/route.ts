import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { createStocktakeForClosedShift } from '@/lib/production/stocktake';
import {
  ShiftError,
  buildShiftReport,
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

export const dynamic = 'force-dynamic';

const FEATURE = 'Menu_POSShifts';
const vnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')}đ`;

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

    if (sp.get('history')) {
      const shifts = await listClosedShifts(sp.get('from'), sp.get('to'));
      return NextResponse.json({ shifts });
    }

    const shift = await getOpenShift();
    // App điện thoại: hiện nút "Lập phiếu chi" + "Chốt ca" khi có quyền Thêm ca bán hàng
    const canCreateExpense = (await getRights(req, FEATURE)).create;
    const canClose = canCreateExpense;
    if (!shift) {
      const [lastClosingCash, outside] = await Promise.all([getLastClosingCash(), countPaidOutsideShiftToday()]);
      return NextResponse.json({ activeShift: null, lastClosingCash, paidOutsideShift: outside, canCreateExpense, canClose });
    }

    const [stats, movements, pendingOrders] = await Promise.all([
      computeShiftStats(shift.Id),
      getMovements(shift.Id),
      getPendingOrders(),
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
    });
  } catch (error: any) {
    console.error('Error getting shift status:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy thông tin ca bán hàng' }, { status: 500 });
  }
}

/**
 * Cần quyền Thêm trên Menu_POSShifts.
 * POST { action: 'open', openingCash, notes }
 * POST { action: 'close', denominations, closingCashActual?, transferActual?, notes, confirmPending? }
 *      → 409 { pendingOrders } nếu còn đơn chưa thanh toán và chưa xác nhận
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

    if (action === 'open') {
      const shift = await openShift({
        openingCash: Number(body.openingCash) || 0,
        cashierId: auth.userId,
        cashierName: user,
        notes: String(body.notes || '').trim(),
      });
      await logAudit(user, user, 'CREATE', 'PosShifts', String(shift.Id), `Mở ca ${shift.ShiftCode} — tiền đầu ca ${vnd(shift.OpeningCash)}`);
      return NextResponse.json({ success: true, message: 'Mở ca bán hàng thành công!', shift });
    }

    if (action === 'close') {
      const { shiftId, difference, transferDifference } = await closeShift({
        denominations: body.denominations && typeof body.denominations === 'object' ? body.denominations : null,
        closingCashActual: Number(body.closingCashActual) || 0,
        transferActual: body.transferActual === '' || body.transferActual === undefined ? null : body.transferActual,
        notes: String(body.notes || '').trim(),
        user,
        confirmPending: !!body.confirmPending,
      });
      const report = await buildShiftReport(shiftId);
      await logAudit(
        user,
        user,
        'UPDATE',
        'PosShifts',
        String(shiftId),
        `Chốt ca ${report?.shift.ShiftCode} — tiền thực tế ${vnd(report?.summary.closingCashActual || 0)}, chênh lệch ${vnd(difference)}${
          transferDifference === null ? ', chưa đối soát chuyển khoản' : `, chênh lệch chuyển khoản ${vnd(transferDifference)}`
        }`
      );
      // Chốt ca → việc kiểm kê thành phẩm cho Tổ bán hàng (lỗi không ảnh hưởng chốt ca)
      const stocktake = await createStocktakeForClosedShift(shiftId, user);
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
    if (error instanceof ShiftError) {
      return NextResponse.json({ error: error.message, ...(error.data || {}) }, { status: error.status });
    }
    console.error('Error handling shift action:', error);
    return NextResponse.json({ error: error.message || 'Lỗi thao tác ca bán hàng' }, { status: 500 });
  }
}
