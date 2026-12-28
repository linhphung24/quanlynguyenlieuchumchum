import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { payJson, requirePay } from '@/lib/hr/payLock';
import { hrError } from '@/lib/hr/apiUtil';
import { getTransfer } from '@/lib/hr/payroll';

export const dynamic = 'force-dynamic';

/** Tài khoản nhận lương + mã QR chuyển khoản của 1 người: ?month&userId. QR vẽ tại server, không gửi dữ liệu lương ra ngoài. */
export async function GET(req: NextRequest) {
  const a = await requirePay(req, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const p = req.nextUrl.searchParams;
    const { payload, ...info } = await getTransfer(p.get('month') || '', Number(p.get('userId')));
    const svg = payload ? await QRCode.toString(payload, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null;
    return payJson(req, a.userId, { ...info, svg });
  } catch (e) {
    return hrError(e);
  }
}
