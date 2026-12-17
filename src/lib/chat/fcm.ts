/**
 * Gửi thông báo tới app điện thoại qua Firebase Cloud Messaging (HTTP v1) — Android trực tiếp, iPhone qua APNs của Firebase.
 * Không dùng firebase-admin: tự ký JWT RS256 bằng service account để lấy access token OAuth2.
 * Cấu hình: env FCM_SERVICE_ACCOUNT_FILE (đường dẫn file JSON) hoặc FCM_SERVICE_ACCOUNT_JSON (nội dung JSON).
 */
import crypto from 'crypto';
import fs from 'fs';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let account: ServiceAccount | null | undefined;
function getAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  try {
    const raw = process.env.FCM_SERVICE_ACCOUNT_JSON || (process.env.FCM_SERVICE_ACCOUNT_FILE ? fs.readFileSync(process.env.FCM_SERVICE_ACCOUNT_FILE, 'utf8') : '');
    account = raw ? (JSON.parse(raw) as ServiceAccount) : null;
  } catch (e) {
    console.error('[fcm] đọc service account lỗi', (e as Error).message);
    account = null;
  }
  return account;
}

export function isFcmConfigured() {
  return !!getAccount();
}

let cachedToken: { token: string; exp: number } | null = null;
async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.token;
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new Error(`FCM OAuth lỗi: ${d.error_description || d.error || res.status}`);
  cachedToken = { token: d.access_token, exp: now + (Number(d.expires_in) || 3600) };
  return cachedToken.token;
}

/** Thiết bị app: Android, iPhone, hoặc 'pwa' = bản web của app (/app/, FCM qua trình duyệt — iPhone chưa có app). */
export type AppPlatform = 'android' | 'ios' | 'pwa';

export function appPlatform(v: unknown): AppPlatform {
  return v === 'ios' ? 'ios' : v === 'pwa' ? 'pwa' : 'android';
}

/** Bấm thông báo trên bản web → mở /app/ kèm việc / hội thoại / tab Nhân sự cần mở (app đọc query lúc khởi động). */
function webLink(data: Record<string, string>): string | null {
  const base = (process.env.PUBLIC_BASE_URL || 'https://kho.chumchumbakery.com').trim().replace(/\/+$/, '');
  if (!base.startsWith('https://')) return null; // FCM chỉ nhận link https
  const q = new URLSearchParams();
  for (const k of ['taskId', 'threadId', 'hr']) if (data[k]) q.set(k, data[k]);
  const qs = q.toString();
  return `${base}/app/${qs ? `?${qs}` : ''}`;
}

export interface FcmMessage {
  title: string;
  body: string;
  /** Cùng tag → thông báo mới thay thông báo cũ (Android tag / iOS collapse-id) */
  tag: string;
  data: Record<string, string>;
}

/**
 * Tin NGẦM (chỉ data, không hiện thông báo) — đánh thức app ở nền để làm việc nhỏ (vd kiểm tra Wi-Fi lúc hết ca).
 * Android: priority HIGH. iPhone: content-available (hệ điều hành có thể bỏ qua / trì hoãn). Không ném lỗi.
 */
export async function sendFcmData(deviceToken: string, data: Record<string, string>): Promise<'ok' | 'gone' | 'error'> {
  const sa = getAccount();
  if (!sa) return 'error';
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getAccessToken(sa)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          data,
          android: { priority: 'HIGH', ttl: '600s' },
          apns: {
            headers: { 'apns-priority': '5', 'apns-push-type': 'background' },
            payload: { aps: { 'content-available': 1 } },
          },
        },
      }),
    });
    if (res.ok) return 'ok';
    const d = await res.json().catch(() => ({}));
    const code = d?.error?.details?.find?.((x: any) => x.errorCode)?.errorCode || d?.error?.status;
    if (res.status === 404 || code === 'UNREGISTERED') return 'gone';
    console.error('[fcm] data send failed', res.status, code, d?.error?.message);
    return 'error';
  } catch (e) {
    console.error('[fcm] data send error', (e as Error).message);
    return 'error';
  }
}

/** Gửi tới 1 thiết bị. Trả 'ok' | 'gone' (token không còn dùng được → xoá) | 'error'. */
export async function sendFcm(deviceToken: string, m: FcmMessage): Promise<'ok' | 'gone' | 'error'> {
  const sa = getAccount();
  if (!sa) return 'error';
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getAccessToken(sa)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title: m.title, body: m.body },
          data: m.data,
          android: { priority: 'HIGH', notification: { tag: m.tag, sound: 'default' } },
          apns: {
            headers: { 'apns-collapse-id': m.tag.slice(0, 64), 'apns-priority': '10' },
            payload: { aps: { sound: 'default', 'thread-id': m.tag } },
          },
          // Bản web (PWA): Android/iOS bỏ qua khối này
          webpush: {
            headers: { Urgency: 'high' },
            notification: { tag: m.tag, icon: '/app/icons/Icon-192.png', badge: '/app/icons/Icon-192.png' },
            ...(webLink(m.data) ? { fcm_options: { link: webLink(m.data) } } : {}),
          },
        },
      }),
    });
    if (res.ok) return 'ok';
    const d = await res.json().catch(() => ({}));
    const code = d?.error?.details?.find?.((x: any) => x.errorCode)?.errorCode || d?.error?.status;
    // Chỉ coi là token chết khi FCM nói rõ; INVALID_ARGUMENT có thể do payload → không xoá thiết bị
    if (res.status === 404 || code === 'UNREGISTERED') return 'gone';
    console.error('[fcm] send failed', res.status, code, d?.error?.message);
    return 'error';
  } catch (e) {
    console.error('[fcm] send error', (e as Error).message);
    return 'error';
  }
}
