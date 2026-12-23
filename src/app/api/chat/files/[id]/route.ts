import { NextRequest, NextResponse } from 'next/server';
import { readThumb, readUpload } from '@/lib/chat/files';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Phục vụ tệp đính kèm chat. Công khai (không cần đăng nhập) vì Facebook/Zalo phải tải được
 * qua URL; tên tệp chứa 128 bit ngẫu nhiên nên không đoán được.
 * `?w=480|960|1440` = ảnh thu nhỏ cho trang công khai (không tạo được thì trả ảnh gốc).
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const w = Number(req.nextUrl.searchParams.get('w')) || 0;
  const f = (w && (await readThumb(params.id, w))) || (await readUpload(params.id));
  if (!f) return new NextResponse('Not found', { status: 404 });
  const name = (req.nextUrl.searchParams.get('name') || params.id).replace(/["\r\n]/g, '_');
  const inline = /^(image|video|audio)\//.test(f.mime) || f.mime === 'application/pdf';
  return new NextResponse(new Uint8Array(f.data), {
    status: 200,
    headers: {
      'Content-Type': f.mime,
      'Content-Length': String(f.data.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
