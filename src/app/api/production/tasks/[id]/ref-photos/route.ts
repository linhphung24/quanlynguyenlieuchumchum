import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { addRefPhotos, removeRefPhoto } from '@/lib/production/tasks';
import { readPhotoForm } from '@/lib/production/upload';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_ProductionTasks';

/** Thêm ảnh mẫu (ảnh khách gửi để bếp làm theo): multipart field `photos`. Quầy / trực page (quyền xem) cũng thêm được. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const { photos } = await readPhotoForm(req, true);
    return NextResponse.json({ success: true, task: await addRefPhotos(parseInt(params.id, 10), photos, a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE ?photoId= — cần quyền giao việc. */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'create');
  if (a instanceof NextResponse) return a;
  try {
    const photoId = String(req.nextUrl.searchParams.get('photoId') || '');
    return NextResponse.json({ success: true, task: await removeRefPhoto(parseInt(params.id, 10), photoId, a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
