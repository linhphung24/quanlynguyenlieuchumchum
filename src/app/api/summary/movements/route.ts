import { NextRequest, NextResponse } from 'next/server';
import { getPeriodMovements } from '@/lib/services/summaryReportService';

// Phát sinh nhập/xuất chi tiết từng dòng phiếu trong tháng (dùng cho Excel NXT chi tiết)
export async function GET(req: NextRequest) {
  try {
    const now = new Date();
    const year = Number(req.nextUrl.searchParams.get('year')) || now.getFullYear();
    const month = Number(req.nextUrl.searchParams.get('month')) || now.getMonth() + 1;

    const movements = await getPeriodMovements(year, month);
    return NextResponse.json({ movements });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
