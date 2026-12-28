import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { publicOrigin } from '@/lib/chat/common';
import {
  connectBot, countIntakeReview, getIntakeConfig, intakeStaff, listIntake, listMembers, mapMember, publicBot, resolveIntake, saveIntakeConfig, seenGroups, testRead,
} from '@/lib/hr/zaloIntake';

export const dynamic = 'force-dynamic';

/** Bot Zalo nhận đơn từ. ?count=1 (số tin cần xem) | ?items=review|all | (không) cấu hình, bot, nhóm, thành viên. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    if (q.get('count')) return NextResponse.json({ count: await countIntakeReview() });
    if (q.get('items')) return NextResponse.json({ items: await listIntake(q.get('items') !== 'all') });
    const [config, bot, groups, members, staff] = await Promise.all([getIntakeConfig(), publicBot(), seenGroups(), listMembers(), intakeStaff()]);
    return NextResponse.json({ config, bot, groups, members, staff });
  } catch (e) {
    return hrError(e);
  }
}

/** { action: 'connect_bot', token } | 'config' {config} | 'map' {uid, userId, ignored} | 'test' {text} | 'resolve' {id, requestId} | 'dismiss' {id} */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json().catch(() => null);
    switch (b?.action) {
      case 'connect_bot':
        return NextResponse.json({ bot: await connectBot(b.token, publicOrigin(req), a.user) });
      case 'config':
        return NextResponse.json({ config: await saveIntakeConfig(b.config, a.user) });
      case 'map':
        await mapMember(String(b.uid || ''), Number(b.userId) || null, !!b.ignored, a.user);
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
