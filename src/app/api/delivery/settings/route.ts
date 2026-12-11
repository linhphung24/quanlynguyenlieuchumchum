import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { publicOrigin } from '@/lib/chat/common';
import { getDeliverySettings, publicSettings, rotateWebhookKey, saveDeliverySettings, SECRET_KEYS } from '@/lib/delivery/settings';
import { ahamoveTest } from '@/lib/delivery/ahamove';
import { lalamoveSetWebhook, lalamoveTest } from '@/lib/delivery/lalamove';
import { geocode } from '@/lib/delivery/geo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Cấu hình gọi ship (Quản trị → Vận chuyển). Quyền: Cửa hàng online (xem / sửa). */
const FEATURE = 'Menu_OnlineShop';

function webhooks(req: NextRequest, key: string) {
  const o = publicOrigin(req);
  return {
    ahamove: `${o}/api/delivery/webhook/ahamove?key=${key}`,
    lalamove: `${o}/api/delivery/webhook/lalamove?key=${key}`,
  };
}

export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  const s = await getDeliverySettings();
  return NextResponse.json({ settings: publicSettings(s), webhooks: webhooks(req, s.webhookKey) });
}

export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    const { settings, changed } = await saveDeliverySettings(body || {}, a.user);
    if (changed.length) {
      const list = changed.map((k) => (SECRET_KEYS.includes(k) ? `${k} (khoá)` : k)).join(', ');
      await logAudit(a.user, a.user, 'UPDATE', 'DeliverySettings', 'delivery', `Sửa cấu hình vận chuyển: ${list}`);
    }
    return NextResponse.json({ settings: publicSettings(settings), webhooks: webhooks(req, settings.webhookKey) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

/**
 * POST { action }
 *  - test { provider }        : kiểm tra kết nối (Ahamove: token + dịch vụ; Lalamove: thành phố + loại xe)
 *  - geocode { address, coords? } : tra toạ độ điểm lấy hàng
 *  - lalamove_webhook         : đăng ký URL webhook với Lalamove
 *  - rotate_key               : đổi khoá webhook (phải khai lại URL ở Ahamove / Lalamove)
 */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    const s = await getDeliverySettings();
    switch (body.action) {
      case 'test':
        if (body.provider === 'ahamove') {
          if (!s.ahamoveApiKey || !s.ahamoveMobile) throw new Error('Nhập API key + SĐT tài khoản Ahamove rồi Lưu trước');
          return NextResponse.json({ ok: true, ...(await ahamoveTest(s)) });
        }
        if (body.provider === 'lalamove') {
          if (!s.lalamoveApiKey || !s.lalamoveSecret) throw new Error('Nhập API key + secret Lalamove rồi Lưu trước');
          return NextResponse.json({ ok: true, ...(await lalamoveTest(s)) });
        }
        throw new Error('Chọn hãng');
      case 'geocode': {
        const g = await geocode(String(body.address || ''), { coords: body.coords, goongKey: s.goongKey });
        return NextResponse.json({ lat: g.lat, lng: g.lng, label: g.label || null, source: g.source });
      }
      case 'lalamove_webhook': {
        if (!s.lalamoveApiKey || !s.lalamoveSecret) throw new Error('Nhập API key + secret Lalamove rồi Lưu trước');
        const url = webhooks(req, s.webhookKey).lalamove;
        await lalamoveSetWebhook(s, url);
        await logAudit(a.user, a.user, 'UPDATE', 'DeliverySettings', 'delivery', 'Đăng ký webhook Lalamove');
        return NextResponse.json({ ok: true, url });
      }
      case 'rotate_key': {
        const key = await rotateWebhookKey(a.user);
        await logAudit(a.user, a.user, 'UPDATE', 'DeliverySettings', 'delivery', 'Đổi khoá webhook vận chuyển');
        return NextResponse.json({ webhooks: webhooks(req, key) });
      }
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
