import { NextRequest, NextResponse } from 'next/server';
import { getQrLogin, startQrLogin } from '@/lib/chat/zaloPersonal';
import { isManagerRole, requestUser } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Bắt đầu phiên đăng nhập QR → trả key để client hỏi trạng thái. */
export async function POST(req: NextRequest) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin kết nối kênh' }, { status: 403 });
    const key = await startQrLogin(user);
    return NextResponse.json({ key });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** GET ?key= → { status, qrImage, scannedName, error, accountId } */
export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') || '';
  const s = getQrLogin(key);
  if (!s) return NextResponse.json({ error: 'Phiên QR không tồn tại hoặc đã hết hạn' }, { status: 404 });
  return NextResponse.json(s);
}
