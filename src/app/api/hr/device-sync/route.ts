import { NextRequest, NextResponse } from 'next/server';
import { authDevice, receiveSync } from '@/lib/hr/devices';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * App Windows "ChumChum Chấm Công" gửi dữ liệu máy vân tay. Route công khai (middleware), xác thực bằng
 * header `x-device-key` = khoá của máy (Nhân sự → Ca làm & Quy định → Máy chấm công).
 *  GET  → kiểm tra khoá: tên máy, ngày bắt đầu nhận dữ liệu
 *  POST { info, users?, logs?: [{ userId, time: 'YYYY-MM-DD HH:mm:ss', type, state }], status? }
 */
async function device(req: NextRequest) {
  const d = await authDevice(req.headers.get('x-device-key'));
  if (!d) return { error: NextResponse.json({ error: 'Khoá kết nối không đúng — lấy lại khoá trên web' }, { status: 401 }) };
  if (!d.isActive) return { error: NextResponse.json({ error: 'Máy chấm công này đã ngừng dùng trên web' }, { status: 403 }) };
  return { d };
}

export async function GET(req: NextRequest) {
  try {
    const r = await device(req);
    if (r.error) return r.error;
    return NextResponse.json({ ok: true, deviceId: r.d.id, deviceName: r.d.name, importFrom: r.d.importFrom, serverTime: new Date().toISOString() });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi máy chủ' }, { status: e?.status || 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const r = await device(req);
    if (r.error) return r.error;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    const result = await receiveSync(r.d.id, body);
    return NextResponse.json({ ok: true, ...result, serverTime: new Date().toISOString() });
  } catch (e: any) {
    console.error('[hr/device-sync]', e);
    return NextResponse.json({ error: e?.message || 'Lỗi máy chủ' }, { status: e?.status || 500 });
  }
}
