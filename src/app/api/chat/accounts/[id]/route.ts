import { NextRequest, NextResponse } from 'next/server';
import { getAccount, disconnectAccount, purgeAccountData, updateAccountStatus } from '@/lib/chat/store';
import { isManagerRole, requestUser } from '@/lib/chat/common';
import { syncFbAccount } from '@/lib/chat/facebook';
import { syncZaloOAAccount } from '@/lib/chat/zaloOA';
import { syncZaloPersonal, reconnectZaloPersonal, stopZaloPersonal } from '@/lib/chat/zaloPersonal';
import { logAudit } from '@/lib/audit';
import { denyAccount } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/** POST { action: 'sync' | 'reconnect' } */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const { user, role } = requestUser(req);
  if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin thao tác được' }, { status: 403 });
  const id = parseInt(params.id, 10);
  const denied = await denyAccount(req, id);
  if (denied) return denied;
  try {
    const account = await getAccount(id);
    if (!account || !account.IsActive) return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const action = body?.action || 'sync';

    if (action === 'reconnect') {
      if (account.Channel !== 'zalo_personal') {
        return NextResponse.json({ error: 'Kênh này kết nối lại bằng nút Kết nối (OAuth)' }, { status: 400 });
      }
      await reconnectZaloPersonal(id);
      return NextResponse.json({ success: true });
    }

    let result: { contacts: number; messages: number };
    if (account.Channel === 'facebook') result = await syncFbAccount(account);
    else if (account.Channel === 'zalo_oa') result = await syncZaloOAAccount(account);
    else result = await syncZaloPersonal(id);
    await logAudit(
      user,
      user,
      'SYNC',
      'ChatAccounts',
      String(id),
      `Đồng bộ ${account.Channel} ${account.Name}: ${result.contacts} liên hệ, ${result.messages} tin`
    );
    return NextResponse.json({ success: true, ...result });
  } catch (e: any) {
    await updateAccountStatus(id, 'error', e.message).catch(() => {});
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** Ngắt kết nối. Mặc định giữ lịch sử; Zalo cá nhân có thể kèm `?purge=1` để xoá tin nhắn + danh bạ. */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin thao tác được' }, { status: 403 });
    const id = parseInt(params.id, 10);
    const denied = await denyAccount(req, id);
    if (denied) return denied;
    const account = await getAccount(id);
    if (!account) return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
    const purge = req.nextUrl.searchParams.get('purge') === '1';
    if (purge && account.Channel !== 'zalo_personal') {
      return NextResponse.json({ error: 'Chỉ Zalo cá nhân hỗ trợ xoá lịch sử khi ngắt kết nối' }, { status: 400 });
    }
    if (account.Channel === 'zalo_personal') await stopZaloPersonal(id);
    await disconnectAccount(id);
    let purged: { threads: number; contacts: number } | null = null;
    if (purge) purged = await purgeAccountData(id);
    await logAudit(
      user,
      user,
      'DELETE',
      'ChatAccounts',
      String(id),
      `Ngắt kết nối ${account.Channel} ${account.Name}` +
        (purged ? ` + xoá ${purged.threads} hội thoại, ${purged.contacts} liên hệ` : '')
    );
    return NextResponse.json({ success: true, purged });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
