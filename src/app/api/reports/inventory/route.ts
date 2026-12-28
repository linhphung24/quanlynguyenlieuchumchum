import { NextRequest, NextResponse } from 'next/server';
import {
  getStockByGroup,
  getStockByExpiry,
  getStockAging,
  getMinStockReport,
  getStockReconciliation,
} from '@/lib/services/inventoryReportService';

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const type = params.get('type') || '';

    switch (type) {
      case 'group': {
        const now = new Date();
        const year = Number(params.get('year')) || now.getFullYear();
        const month = Number(params.get('month')) || now.getMonth() + 1;
        return NextResponse.json({ rows: await getStockByGroup(year, month) });
      }
      case 'expiry': {
        const nearDays = Number(params.get('nearDays')) || 30;
        return NextResponse.json({ rows: await getStockByExpiry(nearDays) });
      }
      case 'aging':
        return NextResponse.json({ rows: await getStockAging() });
      case 'reconcile':
        return NextResponse.json({ rows: await getStockReconciliation() });
      case 'minstock':
        return NextResponse.json({ rows: await getMinStockReport() });
      default:
        return NextResponse.json({ error: 'Loại báo cáo không hợp lệ' }, { status: 400 });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
