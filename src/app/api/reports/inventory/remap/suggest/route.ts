import { NextRequest, NextResponse } from 'next/server';
import { getSafeHeaderRole, getSafeHeaderUser } from '@/lib/serverUtils';
import { AiError } from '@/lib/ai/client';
import { suggestRemap } from '@/lib/ai/remapSuggest';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = ['admin', 'manager', 'ketoan', 'accountant'];

/** POST {fromName, unit?, qty?, value?}: AI gợi ý sản phẩm trong danh mục cho dòng "hàng ngoài danh mục". */
export async function POST(req: NextRequest) {
  try {
    if (!ALLOWED_ROLES.includes(getSafeHeaderRole(req))) {
      return NextResponse.json({ error: 'Chỉ admin, quản lý hoặc kế toán' }, { status: 403 });
    }
    const body = await req.json().catch(() => ({}));
    const r = await suggestRemap(
      { fromName: String(body.fromName || ''), unit: body.unit ? String(body.unit) : undefined, qty: Number(body.qty) || 0, value: Number(body.value) || 0 },
      getSafeHeaderUser(req, 'system')
    );
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e instanceof AiError ? e.status : 500 });
  }
}
