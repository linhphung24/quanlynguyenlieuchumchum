import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { hrDashboard } from '@/lib/hr/dashboard';

export const dynamic = 'force-dynamic';

/** Số liệu trang Tổng quan Nhân sự (quyền xem `Menu_HR`). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json(await hrDashboard());
  } catch (e) {
    return hrError(e);
  }
}
