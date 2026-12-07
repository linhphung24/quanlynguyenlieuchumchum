import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import {
  deleteDevice,
  listDeviceLogs,
  listDeviceUsers,
  listDevices,
  processPendingLogs,
  retryLogs,
  rotateDeviceKey,
  saveDevice,
  setAttendanceCode,
} from '@/lib/hr/devices';

export const dynamic = 'force-dynamic';

const fail = (e: any) => NextResponse.json({ error: e?.message || 'Lỗi xử lý' }, { status: e?.status || 500 });

/**
 * Máy chấm công vân tay (xem `Menu_HR`):
 *  GET                      → danh sách máy
 *  GET ?users=<id>          → mã chấm công trên máy + nhân viên đã gắn
 *  GET ?logs=<id>&status&code → lượt chấm thô
 * POST (sửa `Menu_HR`): lưu máy | { action: 'rotate_key', id } | { action: 'map', userId, code }
 *      | { action: 'retry', deviceId } | { action: 'process' }
 * DELETE ?id= (sửa)
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    if (q.get('users')) return NextResponse.json(await listDeviceUsers(Number(q.get('users'))));
    if (q.get('logs')) {
      return NextResponse.json({
        logs: await listDeviceLogs({ deviceId: Number(q.get('logs')), status: q.get('status'), code: q.get('code'), limit: Number(q.get('limit')) || 300 }),
      });
    }
    return NextResponse.json({ devices: await listDevices() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json();
    switch (body?.action) {
      case 'rotate_key':
        return NextResponse.json({ key: await rotateDeviceKey(Number(body.id), a.user) });
      case 'map':
        return NextResponse.json({ processed: await setAttendanceCode(Number(body.userId), body.code ? String(body.code) : null, a.user) });
      case 'retry':
        return NextResponse.json({ processed: await retryLogs(Number(body.deviceId) || null) });
      case 'process':
        return NextResponse.json({ processed: await processPendingLogs() });
      default:
        return NextResponse.json(await saveDevice(body, a.user));
    }
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ result: await deleteDevice(Number(req.nextUrl.searchParams.get('id')), a.user) });
  } catch (e) {
    return fail(e);
  }
}
