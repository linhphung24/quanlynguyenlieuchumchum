import { NextRequest, NextResponse } from 'next/server';
import { getRequestInfo, submitRequest, verifyRequestToken } from '@/lib/einvoice/customerRequest';
import { shopRateOk } from '@/lib/shop/rateLimit';
import { recordConsent } from '@/lib/shop/consentLog';
import { CONSENT_REQUIRED } from '@/lib/shop/consent';
import { publicOrigin } from '@/lib/chat/common';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// API CÔNG KHAI (khai báo trong middleware.ts): khách quét QR trên phiếu thanh toán để xuất hóa đơn công ty

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  if (!shopRateOk(req, 'einv-get', 60, 10 * 60_000)) return NextResponse.json({ error: 'Thao tác quá nhanh, thử lại sau ít phút' }, { status: 429 });
  const orderId = verifyRequestToken(params.token);
  if (!orderId) return NextResponse.json({ error: 'Mã QR không hợp lệ' }, { status: 404 });
  try {
    const info = await getRequestInfo(orderId);
    if (!info) return NextResponse.json({ error: 'Không tìm thấy đơn hàng' }, { status: 404 });
    return NextResponse.json(info);
  } catch (e: any) {
    console.error('[hoa-don] get', e);
    return NextResponse.json({ error: 'Lỗi máy chủ, vui lòng thử lại' }, { status: 500 });
  }
}

/** POST { taxCode, legalName, address, fullName?, phone, email } */
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  if (!shopRateOk(req, 'einv-post', 8, 30 * 60_000)) return NextResponse.json({ error: 'Gửi quá nhiều lần, thử lại sau ít phút' }, { status: 429 });
  const orderId = verifyRequestToken(params.token);
  if (!orderId) return NextResponse.json({ error: 'Mã QR không hợp lệ' }, { status: 404 });
  try {
    const b = await req.json();
    if (b.agree !== true) return NextResponse.json({ error: CONSENT_REQUIRED }, { status: 400 });
    const result = await submitRequest(orderId, {
      taxCode: b.taxCode,
      legalName: b.legalName,
      address: b.address,
      fullName: b.fullName,
      phone: b.phone,
      email: b.email,
    }, publicOrigin(req));
    await recordConsent('invoice', 'PosOrders', orderId, b.phone);
    return NextResponse.json({ success: true, ...result });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Không xuất được hóa đơn' }, { status: 400 });
  }
}
