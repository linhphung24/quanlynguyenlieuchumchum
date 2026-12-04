import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { listMaterials } from '@/lib/production/materialRequest';
import { TASK_FEATURE } from '@/lib/production/actorRights';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?search= — nguyên liệu trong danh mục kho (đang dùng) + tồn hiện tại, để chọn khi Báo gọi nguyên liệu. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const items = await listMaterials(req.nextUrl.searchParams.get('search') || '');
    return NextResponse.json({ items });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
