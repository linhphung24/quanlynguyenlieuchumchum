import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import {
  addViolationComment,
  changeViolationStatus,
  getViolation,
  listViolationComments,
  resolveViolation,
} from '@/lib/production/violations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_ProductionTasks';

/** Chi tiết vi phạm + phản ánh (cũ trước). */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const id = parseInt(params.id, 10);
    const violation = await getViolation(id);
    if (!violation) return NextResponse.json({ error: 'Không tìm thấy vi phạm' }, { status: 404 });
    const r = await getRights(req, FEATURE);
    return NextResponse.json({ violation, comments: await listViolationComments(id), canManage: !!r.create });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/**
 * POST { action: 'comment', body, suggest?: {type:'group'|'user', groupId?, user?} }  — ai xem được Công việc
 *      { action: 'resolve', targets: [{type, groupId?, user?, penalty?}], note? } (app cũ: type, groupId?, user?, penalty?)  — quản lý chốt lỗi
 *      { action: 'reopen' | 'cancel', reason }                                       — quản lý
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => ({}));
  const manage = body?.action === 'resolve' || body?.action === 'reopen' || body?.action === 'cancel';
  const a = await requirePermission(req, FEATURE, manage ? 'create' : 'view');
  if (a instanceof NextResponse) return a;
  try {
    const id = parseInt(params.id, 10);
    let violation;
    if (body.action === 'comment') violation = await addViolationComment(id, body.body, body.suggest || {}, a.user);
    else if (body.action === 'resolve') violation = await resolveViolation(id, body, a.user);
    else if (body.action === 'reopen' || body.action === 'cancel') violation = await changeViolationStatus(id, body.action, body.reason, a.user);
    else return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    return NextResponse.json({ success: true, violation, comments: await listViolationComments(id) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
