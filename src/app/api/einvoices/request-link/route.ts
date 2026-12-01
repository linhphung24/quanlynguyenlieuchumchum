import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { authedUser } from '@/lib/serverAuth';
import { publicOrigin } from '@/lib/chat/common';
import { makeRequestToken, REQUEST_WINDOW_MINUTES } from '@/lib/einvoice/customerRequest';
import { getEInvoiceSettings } from '@/lib/einvoice/store';
import { getMeInvoiceConfig } from '@/lib/einvoice/meinvoice';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET ?orderId= — link + mã QR (SVG, sinh tại máy chủ) để in lên phiếu thanh toán POS cho khách tự xuất hóa đơn công ty.
 * Cùng mức quyền với các API POS (đã đăng nhập). Chưa bật hóa đơn điện tử → { enabled: false }.
 */
export async function GET(req: NextRequest) {
  if (!authedUser(req).userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const orderId = Number(req.nextUrl.searchParams.get('orderId'));
    if (!orderId) return NextResponse.json({ error: 'Thiếu mã đơn' }, { status: 400 });
    const settings = await getEInvoiceSettings();
    if (!settings.enabled || !getMeInvoiceConfig()) return NextResponse.json({ enabled: false });
    const url = `${publicOrigin(req)}/hoa-don/${makeRequestToken(orderId)}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
    return NextResponse.json({ enabled: true, url, svg, hours: REQUEST_WINDOW_MINUTES / 60 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
