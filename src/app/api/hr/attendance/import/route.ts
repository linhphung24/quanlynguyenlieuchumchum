import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { importPunches } from '@/lib/hr/importPunches';

export const dynamic = 'force-dynamic';

/**
 * Nhập chấm công từ file Excel — quyền Sửa `Menu_HR`.
 * `{ rows: [{ code, name?, date, in?, out?, note? }], dryRun?: boolean }` — dryRun = kiểm tra, không ghi.
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    return NextResponse.json(await importPunches(body?.rows, a.user, body?.dryRun !== false));
  } catch (e) {
    return hrError(e);
  }
}
