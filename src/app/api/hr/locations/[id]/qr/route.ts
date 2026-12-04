import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { requirePermission } from '@/lib/serverAuth';
import { currentQrToken } from '@/lib/hr/punch';

export const dynamic = 'force-dynamic';

/**
 * Mã QR chấm công đang có hiệu lực của 1 địa điểm (màn hình đặt tại quầy, trang /cham-cong-qr).
 * Cần đăng nhập + quyền Xem `Menu_HR`. Mã đổi mỗi 20 giây.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const t = await currentQrToken(Number(params.id));
    if (!t) return NextResponse.json({ error: 'Địa điểm không tồn tại hoặc đã ngừng dùng' }, { status: 404 });
    const svg = await QRCode.toString(t.token, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
    return NextResponse.json({ svg, expiresInMs: t.expiresInMs }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: e?.status || 500 });
  }
}
