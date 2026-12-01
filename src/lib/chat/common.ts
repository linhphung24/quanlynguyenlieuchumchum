import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { getSetting, setSettings } from './store';
import { getSafeHeaderRole, getSafeHeaderUser } from '@/lib/serverUtils';

/** Secret ký state OAuth: env CHAT_STATE_SECRET, nếu không có thì tự sinh & lưu DB. */
async function getStateSecret(): Promise<string> {
  if (process.env.CHAT_STATE_SECRET) return process.env.CHAT_STATE_SECRET;
  let s = await getSetting('state_secret');
  if (!s) {
    s = crypto.randomBytes(32).toString('hex');
    await setSettings({ state_secret: s }, 'system');
  }
  return s;
}

export async function signState(payload: Record<string, unknown>): Promise<string> {
  const body = Buffer.from(JSON.stringify({ ...payload, ts: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', await getStateSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export async function verifyState<T = Record<string, unknown>>(state: string | null, maxAgeMs = 15 * 60 * 1000): Promise<T | null> {
  if (!state || !state.includes('.')) return null;
  const [body, sig] = state.split('.');
  const expect = crypto.createHmac('sha256', await getStateSecret()).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!data.ts || Date.now() - data.ts > maxAgeMs) return null;
    return data as T;
  } catch {
    return null;
  }
}

/** Origin công khai (sau Nginx) để dựng callback/webhook URL. */
export function publicOrigin(req: NextRequest): string {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000';
  const proto = req.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export function requestUser(req: NextRequest) {
  return {
    user: getSafeHeaderUser(req, 'system'),
    role: getSafeHeaderRole(req, 'staff'),
  };
}

export function isManagerRole(role: string) {
  return role === 'admin' || role === 'manager';
}

/** Trang HTML nhỏ trả về sau OAuth callback (tự đóng popup / quay lại app). */
export function callbackHtml(ok: boolean, title: string, detail: string, origin: string) {
  const color = ok ? '#15803d' : '#b91c1c';
  const safe = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safe(title)}</title></head>
<body style="font-family:system-ui,sans-serif;background:#fdf6ec;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px">
<div style="background:#fff;border-radius:16px;padding:28px;max-width:440px;box-shadow:0 8px 30px rgba(0,0,0,.08);text-align:center">
<div style="font-size:40px">${ok ? '✅' : '⚠️'}</div>
<h2 style="color:${color};margin:8px 0">${safe(title)}</h2>
<p style="color:#475569;font-size:14px;line-height:1.5">${safe(detail)}</p>
<a href="${origin}/?tab=chat-settings" style="display:inline-block;margin-top:12px;padding:10px 18px;background:#c8773a;color:#fff;border-radius:10px;text-decoration:none;font-weight:600">↩ Quay lại ứng dụng</a>
${ok ? '<p style="color:#94a3b8;font-size:12px" id="cd">Tự đóng sau 3 giây…</p>' : ''}
</div>
<script>
try { if (window.opener) { window.opener.postMessage({ type: 'chat-oauth', ok: ${ok} }, '*'); } } catch (e) {}
${ok ? `setTimeout(function(){ if (window.opener) { window.close(); } else { location.href='${origin}/?tab=chat-settings'; } }, 3000);` : ''}
</script></body></html>`;
}

export async function fetchJson(url: string, init?: RequestInit, timeoutMs = 20000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal, cache: 'no-store' });
    const text = await res.text();
    let data: any;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok && !data.error) data.error = { message: `HTTP ${res.status}` };
    return data;
  } finally {
    clearTimeout(t);
  }
}
