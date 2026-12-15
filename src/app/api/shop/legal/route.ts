import { NextResponse } from 'next/server';
import { getLegalInfo } from '@/lib/site/legal';
import { POLICY_LINKS } from '@/lib/site/policies';

/** Thông tin pháp lý cho chân trang các trang khách (công khai — /api/shop/* trong middleware). */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const legal = await getLegalInfo();
    return NextResponse.json({ legal, policies: POLICY_LINKS }, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
