/** Tải bộ cài app máy POS (CÔNG KHAI — khai báo trong middleware). Chỉ phục vụ đúng tên tệp bộ cài. */
import { createReadStream } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { NextRequest, NextResponse } from 'next/server';
import { FILE_RE, releaseDir } from '@/lib/posDesktop/releases';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: { file: string } }) {
  const file = decodeURIComponent(params.file || '');
  if (!FILE_RE.test(file)) return NextResponse.json({ error: 'Không tìm thấy' }, { status: 404 });
  const full = path.join(releaseDir(), file);
  let size = 0;
  try {
    size = (await fs.stat(full)).size;
  } catch {
    return NextResponse.json({ error: 'Không tìm thấy' }, { status: 404 });
  }
  const stream = Readable.toWeb(createReadStream(full)) as unknown as ReadableStream;
  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
