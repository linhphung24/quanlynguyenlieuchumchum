import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSettings, setSettings } from '@/lib/chat/store';
import { isManagerRole, publicOrigin, requestUser } from '@/lib/chat/common';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const SECRET_KEYS = ['fb_app_secret', 'zalo_app_secret', 'zalo_oa_secret', 'trello_token'];
const ALLOWED_KEYS = [
  'fb_app_id',
  'fb_app_secret',
  'zalo_app_id',
  'zalo_app_secret',
  'zalo_oa_secret',
  'trello_api_key',
  'trello_token',
  'trello_board_id',
  'trello_list_id',
  'trello_enabled',
  'customer_zalo_account_id',
];

/** Trả cấu hình (ẩn secret) + các URL cần khai báo trên Meta/Zalo. */
export async function GET(req: NextRequest) {
  try {
    const { role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin xem được cấu hình' }, { status: 403 });
    const s = await getSettings();
    if (!s.fb_verify_token) {
      s.fb_verify_token = crypto.randomBytes(16).toString('hex');
      await setSettings({ fb_verify_token: s.fb_verify_token }, 'system');
    }
    const out: Record<string, string | boolean> = {};
    for (const k of ALLOWED_KEYS) {
      if (SECRET_KEYS.includes(k)) out[k + '_set'] = !!s[k];
      else out[k] = s[k] || '';
    }
    const origin = publicOrigin(req);
    return NextResponse.json({
      settings: out,
      urls: {
        origin,
        fbCallback: `${origin}/api/chat/facebook/oauth/callback`,
        fbWebhook: `${origin}/api/chat/facebook/webhook`,
        fbVerifyToken: s.fb_verify_token,
        zaloCallback: `${origin}/api/chat/zalo-oa/oauth/callback`,
        zaloWebhook: `${origin}/api/chat/zalo-oa/webhook`,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** Lưu cấu hình. Secret để trống = giữ nguyên giá trị cũ. */
export async function PUT(req: NextRequest) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý/admin được sửa cấu hình' }, { status: 403 });
    const body = await req.json();
    const values: Record<string, string> = {};
    for (const k of ALLOWED_KEYS) {
      if (body[k] === undefined || body[k] === null) continue;
      const v = String(body[k]).trim();
      if (SECRET_KEYS.includes(k) && !v) continue;
      values[k] = v;
    }
    await setSettings(values, user);
    await logAudit(user, user, 'UPDATE', 'ChatSettings', '-', `Cập nhật cấu hình chat: ${Object.keys(values).join(', ')}`);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
