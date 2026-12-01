import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { buildShiftReport, ensureShiftSchema } from '@/lib/pos/shifts';

export const dynamic = 'force-dynamic';

/** Báo cáo chốt ca (Z-Report) của 1 ca — ca đã chốt lấy số tiền đã lưu lúc chốt. */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requirePermission(req, 'Menu_POSShifts', 'view');
  if (auth instanceof NextResponse) return auth;
  try {
    const shiftId = parseInt(params.id, 10);
    if (!shiftId) {
      return NextResponse.json({ error: 'Mã ca không hợp lệ' }, { status: 400 });
    }
    await ensureShiftSchema();
    const report = await buildShiftReport(shiftId);
    if (!report) {
      return NextResponse.json({ error: 'Không tìm thấy ca bán hàng' }, { status: 404 });
    }
    return NextResponse.json(report);
  } catch (error: any) {
    console.error('Error fetching shift report:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy báo cáo ca' }, { status: 500 });
  }
}
