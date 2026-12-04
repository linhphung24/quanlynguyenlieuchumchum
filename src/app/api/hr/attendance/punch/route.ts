import { NextRequest, NextResponse } from 'next/server';
import { authedUser } from '@/lib/serverAuth';
import { MAX_FILE_BYTES } from '@/lib/chat/files';
import { punch } from '@/lib/hr/punch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const numOrNull = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));

/**
 * Chấm công (app). multipart: kind (in|out|auto), shiftId?, lat, lng, accuracy, mocked, wifiSsid, wifiBssid, qr?,
 * deviceId, deviceName, note? + tệp `selfie`. JSON cũng được (không có ảnh).
 */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    let f: Record<string, any> = {};
    let selfie: { data: Buffer; name: string; mime?: string } | null = null;
    if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
      const fd = await req.formData();
      for (const [k, v] of Array.from(fd.entries())) {
        if (typeof v === 'string') f[k] = v;
        else if (k === 'selfie') {
          if (v.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Ảnh quá lớn' }, { status: 400 });
          selfie = { data: Buffer.from(await v.arrayBuffer()), name: v.name || 'selfie.jpg', mime: v.type };
        }
      }
    } else {
      f = await req.json().catch(() => ({}));
    }
    const result = await punch({
      userId: a.userId,
      userName: a.user,
      kind: f.kind,
      shiftId: numOrNull(f.shiftId),
      lat: numOrNull(f.lat),
      lng: numOrNull(f.lng),
      accuracy: numOrNull(f.accuracy),
      mocked: f.mocked === true || f.mocked === '1' || f.mocked === 'true',
      wifiSsid: f.wifiSsid || null,
      wifiBssid: f.wifiBssid || null,
      qr: f.qr || null,
      selfie,
      deviceId: f.deviceId || null,
      deviceName: f.deviceName || null,
      note: f.note || null,
    });
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Lỗi chấm công', code: e?.code }, { status: e?.status || 500 });
  }
}
