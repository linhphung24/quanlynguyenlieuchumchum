import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { addTaskComment, deleteTaskComment, listTaskComments } from '@/lib/production/tasks';
import { readPhotoForm } from '@/lib/production/upload';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_ProductionTasks';

/** Bình luận + nhật ký hoạt động của 1 việc (mới nhất trước). */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ comments: await listTaskComments(parseInt(params.id, 10)) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** Bình luận: JSON { body } hoặc multipart (body + photos). Ai xem được việc đều bình luận được (quầy, trực page). */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const { photos, fields } = await readPhotoForm(req, false);
    const comment = await addTaskComment(parseInt(params.id, 10), String(fields.body || ''), photos, a.user);
    return NextResponse.json({ success: true, comment });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE ?commentId= — xoá bình luận của mình (quản lý xoá được mọi bình luận). */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const commentId = Number(req.nextUrl.searchParams.get('commentId'));
    const m = await requirePermission(req, FEATURE, 'create');
    await deleteTaskComment(parseInt(params.id, 10), commentId, a.user, !(m instanceof NextResponse));
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
