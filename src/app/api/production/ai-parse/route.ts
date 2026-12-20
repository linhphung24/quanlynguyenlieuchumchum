import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { AiError } from '@/lib/ai/client';
import { parseTaskText } from '@/lib/ai/taskParse';

export const dynamic = 'force-dynamic';

/** POST {text, kind}: AI tách đơn dán dạng chữ thành món + thông tin khách (bản nháp cho form Lên việc). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_ProductionTasks', 'create');
  if (a instanceof NextResponse) return a;
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = await parseTaskText(String(body.text || ''), String(body.kind || 'wholesale'), a.user);
    return NextResponse.json({ parsed });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e instanceof AiError ? e.status : 500 });
  }
}
