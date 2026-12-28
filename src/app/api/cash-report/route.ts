import { NextRequest, NextResponse } from 'next/server';
import { getCashReport } from '@/lib/services/cashVoucherService';
import { toLocalDateStr } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const defaultFrom = toLocalDateStr(new Date(y, m, 1));
    const defaultTo = toLocalDateStr(new Date(y, m + 1, 0));

    const fromDate = searchParams.get('fromDate') || defaultFrom;
    const toDate = searchParams.get('toDate') || defaultTo;
    const keyword = searchParams.get('keyword') || '';

    const supplierId = Number(searchParams.get('supplierId')) || null;

    const report = await getCashReport(fromDate, toDate, keyword, supplierId);
    return NextResponse.json({ report });
  } catch (err: any) {
    console.error('Error fetching cash report:', err);
    return NextResponse.json(
      { error: err.message || 'Lỗi lấy báo cáo sổ quỹ tiền mặt' },
      { status: 500 }
    );
  }
}
