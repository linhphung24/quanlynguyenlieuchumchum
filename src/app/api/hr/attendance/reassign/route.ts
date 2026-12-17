import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { reassignPunchShifts } from '@/lib/hr/reassignShifts';

export const dynamic = 'force-dynamic';

/**
 * Gắn lại ca cho lượt chấm đã có theo cấu hình ca hiện tại — quyền Sửa `Menu_HR`.
 * `{ from, to, userIds?, dryRun? }` — dryRun (mặc định) = chỉ xem trước, không ghi.
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    const userIds = Array.isArray(body?.userIds) ? body.userIds.map(Number).filter((n: number) => n > 0) : null;
    return NextResponse.json(
      await reassignPunchShifts({ from: body?.from, to: body?.to, userIds, dryRun: body?.dryRun !== false, actor: a.user })
    );
  } catch (e) {
    return hrError(e);
  }
}
