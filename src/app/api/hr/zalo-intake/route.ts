import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { listZaloGroups } from '@/lib/hr/zaloGroup';
import {
  countIntakeReview, getIntakeConfig, intakeStaff, listIntake, listMembers, mapMember, resolveIntake, saveIntakeConfig, syncMembers, testRead,
} from '@/lib/hr/zaloIntake';

export const dynamic = 'force-dynamic';

/** AI đọc tin nhóm Zalo. ?count=1 (số tin cần xem) | ?items=review|all | (không) cấu hình + thành viên của nhóm (?threadId=). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    if (q.get('count')) return NextResponse.json({ count: await countIntakeReview() });
    if (q.get('items')) return NextResponse.json({ items: await listIntake(q.get('items') !== 'all') });
    const config = await getIntakeConfig();
    const threadId = Number(q.get('threadId')) || config.threadId;
    const [groups, members, staff] = await Promise.all([
      listZaloGroups(),
      threadId ? listMembers(threadId).catch(() => []) : Promise.resolve([]),
      intakeStaff(),
    ]);
    return NextResponse.json({ config, groups, members, staff });
  } catch (e) {
    return hrError(e);
  }
}

/** { action: 'config', config } | 'sync_members' {threadId} | 'map' {threadId, uid, userId, ignored} | 'test' {text} | 'resolve' {id, requestId} | 'dismiss' {id} */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json().catch(() => null);
    switch (b?.action) {
      case 'config':
        return NextResponse.json({ config: await saveIntakeConfig(b.config, a.user) });
      case 'sync_members':
        return NextResponse.json({ count: await syncMembers(Number(b.threadId)) });
      case 'map':
        await mapMember(Number(b.threadId), String(b.uid || ''), Number(b.userId) || null, !!b.ignored, a.user);
        return NextResponse.json({ ok: true });
      case 'test':
        return NextResponse.json(await testRead(b.text, a.user));
      case 'resolve':
        if (!Number(b.requestId)) return NextResponse.json({ error: 'Thiếu mã đơn' }, { status: 400 });
        await resolveIntake(Number(b.id), Number(b.requestId), a.user);
        return NextResponse.json({ ok: true });
      case 'dismiss':
        await resolveIntake(Number(b.id), null, a.user);
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return hrError(e);
  }
}
