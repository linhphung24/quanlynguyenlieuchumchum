import { NextRequest, NextResponse } from 'next/server';
import { checkSmsKey, handleBankSms } from '@/lib/payments/bankSms';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * CÔNG KHAI (khai báo trong middleware) — iPhone chuyển tiếp SMS biến động số dư.
 * Xác thực bằng khoá bí mật: ?key=… hoặc header x-sms-key.
 * Nội dung: JSON { text, sender } (Phím tắt "Lấy nội dung URL" → Yêu cầu JSON), form, hoặc text thuần.
 */
export async function POST(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') || req.headers.get('x-sms-key');
  if (!(await checkSmsKey(key))) return NextResponse.json({ ok: false, error: 'Sai khoá' }, { status: 401 });

  let text = '';
  let sender = '';
  const type = req.headers.get('content-type') || '';
  try {
    if (type.includes('application/json')) {
      const b = await req.json();
      text = String(b?.text ?? b?.message ?? b?.content ?? b?.body ?? '');
      sender = String(b?.sender ?? b?.from ?? '');
    } else if (type.includes('form')) {
      const f = await req.formData();
      text = String(f.get('text') ?? f.get('message') ?? f.get('content') ?? '');
      sender = String(f.get('sender') ?? f.get('from') ?? '');
    } else {
      text = await req.text();
    }
  } catch {
    return NextResponse.json({ ok: false, error: 'Dữ liệu không hợp lệ' }, { status: 400 });
  }
  if (!text.trim()) return NextResponse.json({ ok: false, error: 'Thiếu nội dung tin nhắn' }, { status: 400 });

  try {
    const r = await handleBankSms({ text, sender });
    console.log(`[bank-sms] ${r.status}: ${r.message}`);
    return NextResponse.json({ ok: true, ...r });
  } catch (e: any) {
    console.error('[bank-sms] lỗi', e);
    return NextResponse.json({ ok: false, error: 'Lỗi xử lý tin nhắn' }, { status: 500 });
  }
}
