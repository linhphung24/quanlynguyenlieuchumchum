import crypto from 'crypto';
import { fetchJson } from './common';
import {
  getSettings,
  saveMessage,
  upsertAccount,
  upsertContact,
  markAccountSynced,
  Attachment,
  MsgType,
  ChatAccountRow,
} from './store';

const GRAPH = 'https://graph.facebook.com/v21.0';
const SCOPES = ['pages_show_list', 'pages_messaging', 'pages_manage_metadata', 'pages_read_engagement', 'business_management'];

export async function getFbAppCreds() {
  const s = await getSettings(['fb_app_id', 'fb_app_secret', 'fb_verify_token']);
  return { appId: s.fb_app_id || '', appSecret: s.fb_app_secret || '', verifyToken: s.fb_verify_token || '' };
}

export function buildFbOAuthUrl(appId: string, redirectUri: string, state: string) {
  const q = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    response_type: 'code',
    scope: SCOPES.join(','),
  });
  return `https://www.facebook.com/v21.0/dialog/oauth?${q}`;
}

function graphError(d: any): string | null {
  if (d?.error) return d.error.message || JSON.stringify(d.error);
  return null;
}

/**
 * Hoàn tất OAuth: đổi code → user token dài hạn → lấy danh sách Page →
 * lưu mỗi Page thành 1 tài khoản kênh, đăng ký webhook cho Page.
 */
export async function completeFbOAuth(code: string, redirectUri: string, webhookUrl: string, user: string) {
  const { appId, appSecret, verifyToken } = await getFbAppCreds();
  if (!appId || !appSecret) throw new Error('Chưa cấu hình App ID / App Secret Facebook');

  const short = await fetchJson(
    `${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code })}`
  );
  if (graphError(short)) throw new Error('Đổi mã xác thực thất bại: ' + graphError(short));

  const long = await fetchJson(
    `${GRAPH}/oauth/access_token?${new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: short.access_token,
    })}`
  );
  const userToken = long.access_token || short.access_token;

  const pages = await fetchJson(
    `${GRAPH}/me/accounts?fields=id,name,access_token,picture{url}&limit=100&access_token=${encodeURIComponent(userToken)}`
  );
  if (graphError(pages)) throw new Error('Không lấy được danh sách Page: ' + graphError(pages));
  const list: any[] = pages.data || [];
  if (!list.length) throw new Error('Tài khoản không quản lý Page nào (hoặc chưa tick chọn Page khi cấp quyền)');

  // Đăng ký webhook cấp App (1 lần) bằng app token — đỡ phải cấu hình tay trên Meta
  let appWebhookNote = '';
  if (verifyToken && webhookUrl.startsWith('https://')) {
    const sub = await fetchJson(`${GRAPH}/${appId}/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        object: 'page',
        callback_url: webhookUrl,
        fields: 'messages,message_echoes',
        verify_token: verifyToken,
        include_values: 'true',
        access_token: `${appId}|${appSecret}`,
      }),
    });
    if (graphError(sub)) appWebhookNote = ' (Chưa tự đăng ký được Webhook: ' + graphError(sub) + ')';
  }

  const connected: string[] = [];
  const failed: string[] = [];
  for (const p of list) {
    const sub = await fetchJson(`${GRAPH}/${p.id}/subscribed_apps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ subscribed_fields: 'messages,message_echoes', access_token: p.access_token }),
    });
    if (graphError(sub)) failed.push(`${p.name}: ${graphError(sub)}`);
    await upsertAccount({
      channel: 'facebook',
      externalId: String(p.id),
      name: p.name,
      avatarUrl: p.picture?.data?.url || null,
      accessToken: p.access_token, // Page token từ user token dài hạn → không hết hạn
      createdBy: user,
    });
    connected.push(p.name);
  }
  return { connected, failed, note: appWebhookNote };
}

// ───────────────────────── Webhook ─────────────────────────

export function verifyFbSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!appSecret) return true; // chưa cấu hình secret → không kiểm (chỉ khi đang thử nghiệm)
  if (!header || !header.startsWith('sha256=')) return false;
  const expect = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return header.length === expect.length && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expect));
}

function mapFbAttachments(atts: any[] | undefined): { msgType: MsgType; attachments: Attachment[] } {
  if (!atts || !atts.length) return { msgType: 'text', attachments: [] };
  const out: Attachment[] = [];
  let msgType: MsgType = 'other';
  for (const a of atts) {
    const url = a.payload?.url || a.image_data?.url || a.file_url || '';
    if (!url) continue;
    if (a.type === 'image' || a.image_data) {
      const isSticker = !!a.payload?.sticker_id;
      out.push({ type: isSticker ? 'sticker' : 'image', url });
      msgType = isSticker ? 'sticker' : 'image';
    } else if (a.type === 'video' || a.type === 'audio') {
      out.push({ type: a.type, url });
      msgType = 'file';
    } else {
      out.push({ type: 'file', url, name: a.name || a.title });
      msgType = 'file';
    }
  }
  return { msgType, attachments: out };
}

async function fbProfile(psid: string, pageToken: string) {
  const d = await fetchJson(`${GRAPH}/${psid}?fields=name,first_name,last_name,profile_pic&access_token=${encodeURIComponent(pageToken)}`);
  if (graphError(d)) return null;
  return { name: d.name || [d.last_name, d.first_name].filter(Boolean).join(' ') || null, avatar: d.profile_pic || null };
}

/** Xử lý 1 sự kiện messaging từ webhook. */
export async function handleFbMessagingEvent(account: ChatAccountRow, ev: any) {
  const msg = ev.message;
  if (!msg || msg.is_deleted) return;
  const pageId = account.ExternalId;
  const isEcho = !!msg.is_echo || ev.sender?.id === pageId;
  const userId = isEcho ? ev.recipient?.id : ev.sender?.id;
  if (!userId) return;

  let name: string | null = null;
  let avatar: string | null = null;
  if (!isEcho && account.AccessToken) {
    const p = await fbProfile(userId, account.AccessToken).catch(() => null);
    name = p?.name || null;
    avatar = p?.avatar || null;
  }
  const { msgType, attachments } = mapFbAttachments(msg.attachments);
  await saveMessage({
    accountId: account.Id,
    channel: 'facebook',
    platformUserId: userId,
    contactName: name,
    contactAvatar: avatar,
    platformMsgId: msg.mid,
    direction: isEcho ? 'out' : 'in',
    msgType: msg.text ? 'text' : msgType,
    content: msg.text || null,
    attachments,
    senderName: isEcho ? account.Name : name,
    sentAt: ev.timestamp ? new Date(Number(ev.timestamp)) : new Date(),
  });
}

// ───────────────────────── Gửi tin ─────────────────────────

export async function sendFbText(account: ChatAccountRow, psid: string, text: string): Promise<string | null> {
  return postFbMessage(account, (extra) => ({
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: psid }, message: { text }, ...extra }),
  }));
}

/** Gửi ảnh/video/âm thanh/tệp: tải thẳng nội dung lên Send API (multipart), không cần URL công khai. */
export async function sendFbAttachment(
  account: ChatAccountRow,
  psid: string,
  file: { data: Buffer; name: string; mime: string; kind: 'image' | 'video' | 'audio' | 'file' }
): Promise<string | null> {
  return postFbMessage(
    account,
    (extra) => {
      const fd = new FormData();
      fd.append('recipient', JSON.stringify({ id: psid }));
      fd.append('message', JSON.stringify({ attachment: { type: file.kind, payload: { is_reusable: false } } }));
      for (const [k, v] of Object.entries(extra)) fd.append(k, String(v));
      fd.append('filedata', new Blob([new Uint8Array(file.data)], { type: file.mime }), file.name);
      return { body: fd };
    },
    90000
  );
}

async function postFbMessage(
  account: ChatAccountRow,
  build: (extra: Record<string, string>) => { headers?: Record<string, string>; body: BodyInit },
  timeoutMs?: number
): Promise<string | null> {
  if (!account.AccessToken) throw new Error('Page chưa có access token — hãy kết nối lại Facebook');
  const send = (extra: Record<string, string>) =>
    fetchJson(`${GRAPH}/me/messages?access_token=${encodeURIComponent(account.AccessToken!)}`, { method: 'POST', ...build(extra) }, timeoutMs);
  let d = await send({ messaging_type: 'RESPONSE' });
  // Ngoài cửa sổ 24h → thử tag HUMAN_AGENT (cần quyền Human Agent được duyệt)
  if (graphError(d) && /24|window|outside/i.test(graphError(d) || '')) {
    const d2 = await send({ messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' });
    if (!graphError(d2)) d = d2;
  }
  if (graphError(d)) {
    const m = graphError(d) || '';
    if (/24|window|outside/i.test(m)) {
      throw new Error('Đã quá 24 giờ kể từ tin cuối của khách — Facebook không cho nhắn chủ động. Chờ khách nhắn lại.');
    }
    throw new Error('Facebook từ chối gửi: ' + m);
  }
  return d.message_id || null;
}

// ───────────────────────── Đồng bộ lịch sử ─────────────────────────

/** Đồng bộ danh bạ + tin nhắn cũ qua Conversations API. */
export async function syncFbAccount(account: ChatAccountRow, opts: { maxConversations?: number; messagesPerConversation?: number } = {}) {
  if (!account.AccessToken) throw new Error('Page chưa có access token');
  const maxConv = opts.maxConversations ?? 200;
  const perConv = Math.min(opts.messagesPerConversation ?? 30, 100);
  const pageId = account.ExternalId;
  let url: string | null =
    `${GRAPH}/${pageId}/conversations?platform=messenger&limit=25` +
    `&fields=participants,updated_time,messages.limit(${perConv}){id,message,from,created_time,attachments{image_data,file_url,mime_type,name}}` +
    `&access_token=${encodeURIComponent(account.AccessToken)}`;

  let conversations = 0;
  let messages = 0;
  while (url && conversations < maxConv) {
    const d = await fetchJson(url, undefined, 45000);
    if (graphError(d)) throw new Error('Facebook: ' + graphError(d));
    for (const conv of d.data || []) {
      if (conversations >= maxConv) break;
      const customer = (conv.participants?.data || []).find((p: any) => p.id !== pageId);
      if (!customer) continue;
      conversations++;
      await upsertContact({ accountId: account.Id, channel: 'facebook', platformUserId: customer.id, displayName: customer.name });
      for (const m of conv.messages?.data || []) {
        const out = m.from?.id === pageId;
        const atts = (m.attachments?.data || []).map((a: any) => ({ ...a, type: a.image_data ? 'image' : 'file' }));
        const { msgType, attachments } = mapFbAttachments(atts);
        const r = await saveMessage({
          accountId: account.Id,
          channel: 'facebook',
          platformUserId: customer.id,
          contactName: customer.name,
          platformMsgId: m.id,
          direction: out ? 'out' : 'in',
          msgType: m.message ? 'text' : msgType,
          content: m.message || null,
          attachments,
          senderName: m.from?.name || null,
          sentAt: new Date(m.created_time),
          historical: true,
        });
        if (r.inserted) messages++;
      }
    }
    url = d.paging?.next || null;
  }
  await markAccountSynced(account.Id);
  return { contacts: conversations, messages };
}
