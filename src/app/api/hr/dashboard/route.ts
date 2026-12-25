import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { isPayUnlocked } from '@/lib/hr/payLock';
import { hrDashboard } from '@/lib/hr/dashboard';

export const dynamic = 'force-dynamic';

/** Số liệu trang Tổng quan Nhân sự (quyền xem `Menu_HR`). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const data = await hrDashboard();
    // Tổng tiền lương: cần quyền xem Bảng lương + đã mở khoá. Trang này tự tải lại nên KHÔNG gia hạn khoá.
    const showPay = (await getRights(req, 'Menu_Payroll')).view && isPayUnlocked(req);
    if (data.lastPayroll && !showPay) data.lastPayroll.total = null;
    return NextResponse.json(data);
  } catch (e) {
    return hrError(e);
  }
}
