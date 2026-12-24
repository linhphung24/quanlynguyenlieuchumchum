import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import { getTransfer } from '@/lib/hr/payroll';

export const dynamic = 'force-dynamic';

/** Tài khoản nhận lương + mã QR chuyển khoản của 1 người: ?month&userId. QR vẽ tại server, không gửi dữ liệu lương ra ngoài. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Payroll', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const p = req.nextUrl.searchParams;
    const { payload, ...info } = await getTransfer(p.get('month') || '', Number(p.get('userId')));
    const svg = payload ? await QRCode.toString(payload, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null;
    return NextResponse.json({ ...info, svg }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return hrError(e);
  }
}
