import { NextRequest, NextResponse } from 'next/server';
import { listCrmCustomers, listAllTags, SEGMENTS } from '@/lib/chat/customers';

export const dynamic = 'force-dynamic';

/** CRM: ?search=&segment=&rank=&tag=&channel= */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const [{ items, segmentCounts }, tags] = await Promise.all([
      listCrmCustomers({
        search: sp.get('search')?.trim() || undefined,
        segment: sp.get('segment') || undefined,
        rank: sp.get('rank') || undefined,
        tag: sp.get('tag') || undefined,
        channel: sp.get('channel') || undefined,
        limit: parseInt(sp.get('limit') || '200', 10),
      }),
      listAllTags(),
    ]);
    return NextResponse.json({ items, segmentCounts, segments: SEGMENTS, tags });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
