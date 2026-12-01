import { NextRequest, NextResponse } from 'next/server';
import { executeQuery } from '@/lib/db';
import { accessSql, getChatAccess } from '@/lib/chat/access';
import { getRights } from '@/lib/serverAuth';
import { isZaloPersonalLive, restoreZaloPersonalSessions } from '@/lib/chat/zaloPersonal';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Tài khoản chat người gọi được phân quyền. `?all=1` (người quản lý tài khoản người dùng) → mọi tài khoản, để phân quyền. */
export async function GET(req: NextRequest) {
  try {
    const wantAll = req.nextUrl.searchParams.get('all') === '1' && (await getRights(req, 'Menu_Users')).view;
    const access = wantAll ? '' : accessSql(await getChatAccess(req), 'a.Id');
    restoreZaloPersonalSessions().catch(() => {});
    const rows = await executeQuery<any>(
      `SELECT a.Id, a.Channel, a.ExternalId, a.Name, a.AvatarUrl, a.Status, a.LastError, a.LastSyncAt, a.TokenExpiresAt, a.CreatedAt,
              (SELECT COUNT(*) FROM ChatContacts c WHERE c.AccountId = a.Id) AS ContactCount,
              (SELECT COUNT(*) FROM ChatThreads t WHERE t.AccountId = a.Id AND t.LastMessageAt IS NOT NULL) AS ThreadCount
       FROM ChatAccounts a WHERE a.IsActive = 1${access ? ` AND ${access}` : ''} ORDER BY a.Channel, a.Id`
    );
    for (const r of rows) {
      if (r.Channel === 'zalo_personal') r.Live = isZaloPersonalLive(r.Id);
    }
    return NextResponse.json({ accounts: rows });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
