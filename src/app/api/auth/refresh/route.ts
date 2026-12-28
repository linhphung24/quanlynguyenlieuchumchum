import { NextRequest, NextResponse } from 'next/server';
import { parseMobileApp, refreshTokens } from '@/lib/mobile/mobileAuthService';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** { refreshToken, deviceName?, app?: 'chat'|'tasks'|'hub' } → cặp token mới (refresh token cũ bị thu hồi) */
export async function POST(req: NextRequest) {
  try {
    const { refreshToken, deviceName, app } = await req.json().catch(() => ({}));
    if (!refreshToken) return NextResponse.json({ error: 'Thiếu refreshToken' }, { status: 400 });
    return NextResponse.json(await refreshTokens(String(refreshToken), deviceName ? String(deviceName) : null, parseMobileApp(app)));
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status || 500 });
  }
}
