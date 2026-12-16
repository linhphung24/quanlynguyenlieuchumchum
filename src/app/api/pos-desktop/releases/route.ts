/**
 * Đăng bản phát hành mới của app máy POS (gọi từ GitHub Actions sau khi build, workflow pos-desktop.yml).
 * CÔNG KHAI ở middleware nhưng bắt buộc header `x-release-key` = env POS_RELEASE_KEY (thiếu env → 503).
 * POST multipart: version, notes?, signature (nội dung tệp .sig), installer (tệp .exe).
 * GET (cùng khoá) → bản đang phát hành.
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getLatest, MAX_INSTALLER_BYTES, saveRelease } from '@/lib/posDesktop/releases';

export const dynamic = 'force-dynamic';

function authorized(req: NextRequest): NextResponse | null {
  const want = process.env.POS_RELEASE_KEY || '';
  if (want.length < 24) return NextResponse.json({ error: 'Máy chủ chưa cấu hình POS_RELEASE_KEY' }, { status: 503 });
  const got = req.headers.get('x-release-key') || '';
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  if (!got || !crypto.timingSafeEqual(a, b)) return NextResponse.json({ error: 'Sai khoá phát hành' }, { status: 401 });
  return null;
}

export async function GET(req: NextRequest) {
  const denied = authorized(req);
  if (denied) return denied;
  return NextResponse.json({ release: await getLatest() });
}

export async function POST(req: NextRequest) {
  const denied = authorized(req);
  if (denied) return denied;
  try {
    const form = await req.formData();
    const installer = form.get('installer');
    if (!(installer instanceof Blob)) return NextResponse.json({ error: 'Thiếu tệp installer' }, { status: 400 });
    if (installer.size > MAX_INSTALLER_BYTES) return NextResponse.json({ error: 'Tệp quá lớn' }, { status: 413 });
    const rel = await saveRelease({
      version: String(form.get('version') || ''),
      notes: String(form.get('notes') || ''),
      signature: String(form.get('signature') || ''),
      data: Buffer.from(await installer.arrayBuffer()),
    });
    console.log(`[pos-desktop] phát hành bản ${rel.version} (${rel.size} byte)`);
    return NextResponse.json({ ok: true, release: rel });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
