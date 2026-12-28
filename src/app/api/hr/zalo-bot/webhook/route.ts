import { NextRequest, NextResponse } from 'next/server';
import { onBotUpdate, verifyBotSecret } from '@/lib/hr/zaloIntake';

export const dynamic = 'force-dynamic';

/** Zalo Bot gọi khi có người nhắc tên bot / trả lời tin của bot. Trả lời ngay, xử lý nền (AI có thể mất vài giây). */
export async function POST(req: NextRequest) {
  if (!(await verifyBotSecret(req.headers.get('x-bot-api-secret-token')))) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  void onBotUpdate(body);
  return NextResponse.json({ message: 'Success' });
}
