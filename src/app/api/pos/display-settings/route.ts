import { NextRequest, NextResponse } from 'next/server';
import { authedUser, requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { MAX_FILE_BYTES, saveUpload } from '@/lib/chat/files';
import { getDisplaySettings, saveDisplaySettings } from '@/lib/pos/displaySettings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_POSPaymentSettings';

/** GET — cấu hình màn hình phụ (màn khách nhìn đọc, cần đăng nhập như các trang POS) */
export async function GET(req: NextRequest) {
  if (!authedUser(req).userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    return NextResponse.json(await getDisplaySettings());
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PUT { welcomeText?, backgroundUrl?: '' (gỡ ảnh) } */
export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    const s = await saveDisplaySettings(
      { welcomeText: b.welcomeText, backgroundUrl: b.backgroundUrl === '' ? '' : undefined },
      a.user
    );
    await logAudit(a.user, a.user, 'UPDATE', 'PosDisplaySettings', '', JSON.stringify(s));
    return NextResponse.json(s);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST multipart { photo } — tải ảnh nền */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const file = (await req.formData()).get('photo');
    if (!file || typeof file === 'string') return NextResponse.json({ error: 'Chọn ảnh' }, { status: 400 });
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Ảnh vượt quá 25 MB' }, { status: 400 });
    const stored = await saveUpload(Buffer.from(await file.arrayBuffer()), file.name || 'nen.jpg', file.type);
    if (stored.kind !== 'image' || !['jpg', 'jpeg', 'png', 'webp'].includes(stored.ext)) {
      return NextResponse.json({ error: 'Chỉ nhận ảnh JPG, PNG hoặc WEBP' }, { status: 400 });
    }
    const s = await saveDisplaySettings({ backgroundUrl: stored.path }, a.user);
    await logAudit(a.user, a.user, 'UPDATE', 'PosDisplaySettings', '', 'Đổi hình nền màn hình phụ');
    return NextResponse.json(s);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
