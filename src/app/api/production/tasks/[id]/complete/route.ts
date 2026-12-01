import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { publicOrigin } from '@/lib/chat/common';
import { completeTask } from '@/lib/production/tasks';
import { readPhotoForm } from '@/lib/production/upload';
import { actorChecker, TASK_FEATURE } from '@/lib/production/actorRights';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * (API cũ — app Bếp ≤ 1.4) Hoàn thành việc = bước kế tiếp có trạng thái "Đã xong" của quy trình.
 * multipart/form-data, field `photos`. Ảnh bắt buộc hay không do quy trình quyết định. App mới dùng /advance.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const { canActor } = await actorChecker(req);
    const { photos } = await readPhotoForm(req, false);
    const r = await completeTask(parseInt(params.id, 10), photos, a.user, publicOrigin(req), canActor);
    return NextResponse.json({ success: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
