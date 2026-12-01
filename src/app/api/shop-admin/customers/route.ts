import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { getAccountById, listAccountOrders, listAccountsForAdmin, setAccountActive, setAccountPassword } from '@/lib/shop/customerAuth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_OnlineShop';

/** GET ?search= → tài khoản khách web; GET ?id= → 1 tài khoản + lịch sử đơn. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const id = Number(q.get('id'));
    if (id > 0) {
      const acc = await getAccountById(id);
      if (!acc) return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
      return NextResponse.json({ account: acc, orders: await listAccountOrders(acc, 200) });
    }
    return NextResponse.json({ accounts: await listAccountsForAdmin(q.get('search') || '') });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** POST { action: 'reset_password', id, password } | { action: 'set_active', id, active } (quyền sửa). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    const id = Number(b?.id);
    const acc = id > 0 ? await getAccountById(id) : null;
    if (!acc) return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
    if (b.action === 'reset_password') {
      await setAccountPassword(id, b.password);
      await logAudit(a.user, a.user, 'UPDATE', 'ShopAccounts', String(id), `Đặt lại mật khẩu tài khoản khách web ${acc.Phone}`);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'set_active') {
      await setAccountActive(id, !!b.active);
      await logAudit(a.user, a.user, 'UPDATE', 'ShopAccounts', String(id), `${b.active ? 'Mở khoá' : 'Khoá'} tài khoản khách web ${acc.Phone}`);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
