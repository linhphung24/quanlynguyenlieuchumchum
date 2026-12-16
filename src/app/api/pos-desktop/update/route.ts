/**
 * Máy chủ cập nhật cho app máy POS (tauri-plugin-updater, dạng dynamic). CÔNG KHAI (khai báo trong middleware):
 * bộ cài đã ký bằng khoá riêng, app kiểm tra chữ ký trước khi cài.
 * GET ?target=windows&arch=x86_64&current_version=1.0.1 → 204 nếu không có bản mới, ngược lại JSON
 * { version, notes, pub_date, url, signature }.
 */
import { NextRequest, NextResponse } from 'next/server';
import { compareVersion, getLatest } from '@/lib/posDesktop/releases';

export const dynamic = 'force-dynamic';

/** Tải về từ đúng tên miền máy đang gọi (bản test tải bộ cài của bản test) */
function originOf(req: NextRequest) {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!host) return (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
  const proto = req.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const target = sp.get('target') || 'windows';
  const arch = sp.get('arch') || 'x86_64';
  const current = sp.get('current_version') || '0.0.0';
  if (target !== 'windows' || arch !== 'x86_64') return new NextResponse(null, { status: 204 });

  const rel = await getLatest();
  if (!rel || compareVersion(rel.version, current) <= 0) return new NextResponse(null, { status: 204 });

  return NextResponse.json(
    {
      version: rel.version,
      notes: rel.notes || `ChumChum POS ${rel.version}`,
      pub_date: rel.pubDate,
      url: `${originOf(req)}/api/pos-desktop/download/${encodeURIComponent(rel.file)}`,
      signature: rel.signature,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
