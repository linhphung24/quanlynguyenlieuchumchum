import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { TASK_FEATURE } from '@/lib/production/actorRights';
import { bookDelivery, cancelDelivery, getDeliveryContext, quoteDelivery, syncBooking } from '@/lib/delivery/bookings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Gọi ship (Ahamove / Lalamove) cho 1 việc bếp. Quyền: XEM Công việc bếp (nhân viên quầy gọi ship). */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json(await getDeliveryContext(parseInt(params.id, 10)));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

/**
 * POST { action }
 *  - quote { name?, phone?, address?, coords?, cod?, note? } : báo giá các hãng đang bật
 *  - book  { provider: 'ahamove'|'lalamove', ...như quote }    : đặt tài xế
 *  - cancel { bookingId, reason? }                              : huỷ chuyến (trước khi tài xế lấy hàng)
 *  - sync  { bookingId }                                        : đọc lại trạng thái từ hãng
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  const id = parseInt(params.id, 10);
  try {
    const body = await req.json().catch(() => ({}));
    const input = {
      name: body.name,
      phone: body.phone,
      address: body.address,
      coords: body.coords,
      cod: body.cod === undefined || body.cod === '' ? undefined : Number(body.cod),
      note: body.note,
    };
    switch (body.action) {
      case 'quote':
        return NextResponse.json(await quoteDelivery(id, input));
      case 'book': {
        if (body.provider !== 'ahamove' && body.provider !== 'lalamove') throw new Error('Chọn hãng vận chuyển');
        const booking = await bookDelivery(id, body.provider, input, a.user);
        return NextResponse.json({ booking });
      }
      case 'cancel':
        return NextResponse.json({ booking: await cancelDelivery(Number(body.bookingId), a.user, String(body.reason || '').slice(0, 300)) });
      case 'sync':
        return NextResponse.json({ booking: await syncBooking(Number(body.bookingId)) });
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
