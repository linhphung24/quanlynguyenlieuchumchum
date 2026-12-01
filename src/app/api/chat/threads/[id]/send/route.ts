import { NextRequest, NextResponse } from 'next/server';
import { sendFilesToThread, sendTextToThread, UploadInput } from '@/lib/chat/send';
import { publicOrigin, requestUser } from '@/lib/chat/common';
import { MAX_FILE_BYTES, MAX_FILES_PER_SEND } from '@/lib/chat/files';
import { denyThread } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Gửi tin vào hội thoại.
 *  - JSON { text }: tin văn bản
 *  - multipart/form-data: text (tuỳ chọn) + files (1..10 tệp, mỗi tệp ≤ 25MB)
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    if (!id) return NextResponse.json({ error: 'Hội thoại không hợp lệ' }, { status: 400 });
    const denied = await denyThread(req, id);
    if (denied) return denied;
    const { user } = requestUser(req);
    const isMultipart = (req.headers.get('content-type') || '').includes('multipart/form-data');

    let text = '';
    const files: UploadInput[] = [];
    if (isMultipart) {
      const fd = await req.formData();
      text = String(fd.get('text') || '').trim();
      for (const v of fd.getAll('files')) {
        if (typeof v === 'string') continue;
        if (v.size > MAX_FILE_BYTES) return NextResponse.json({ error: `Tệp "${v.name}" vượt quá 25 MB` }, { status: 400 });
        files.push({ data: Buffer.from(await v.arrayBuffer()), name: v.name || 'tep', mime: v.type });
      }
      if (files.length > MAX_FILES_PER_SEND) {
        return NextResponse.json({ error: `Tối đa ${MAX_FILES_PER_SEND} tệp mỗi lần gửi` }, { status: 400 });
      }
    } else {
      const body = await req.json();
      text = String(body.text || '').trim();
    }

    if (!text && !files.length) return NextResponse.json({ error: 'Tin nhắn trống' }, { status: 400 });
    if (text.length > 2000) return NextResponse.json({ error: 'Tin nhắn tối đa 2000 ký tự' }, { status: 400 });

    if (files.length) {
      const r = await sendFilesToThread(id, files, text, user, publicOrigin(req));
      return NextResponse.json({ success: true, messageIds: r.messageIds });
    }
    const r = await sendTextToThread(id, text, user);
    return NextResponse.json({ success: true, messageId: r.messageId });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
