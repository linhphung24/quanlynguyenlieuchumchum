import crypto from 'crypto';
import { fetchJson } from './common';
import {
  getSettings,
  saveMessage,
  upsertAccount,
  upsertContact,
  updateAccountTokens,
  updateAccountStatus,
  markAccountSynced,
  getAccount,
  Attachment,
  MsgType,
  ChatAccountRow,
} from './store';

const OAUTH = 'https://oauth.zaloapp.com/v4/oa';
const OPENAPI = 'https://openapi.zalo.me';

export async function getZaloAppCreds() {
  const s = await getSettings(['zalo_app_id', 'zalo_app_secret', 'zalo_oa_secret']);
  return { appId: s.zalo_app_id || '', appSecret: s.zalo_app_secret || '', oaSecret: s.zalo_oa_secret || '' };
}

export function genCodeVerifier() {
  return crypto.randomBytes(32).toString('base64url');
}

export function codeChallengeS256(verifier: string) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function buildZaloOAuthUrl(appId: string, redirectUri: string, challenge: string, state: string) {
  const q = new URLSearchParams({ app_id: appId, redirect_uri: redirectUri, code_challenge: challenge, state });
  return `${OAUTH}/permission?${q}`;
}

async function tokenRequest(body: Record<string, string>) {
  const { appId, appSecret } = await getZaloAppCreds();
  if (!appId || !appSecret) throw new Error('Chưa cấu hình App ID / Secret Key Zalo');
  const d = await fetchJson(`${OAUTH}/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', secret_key: appSecret },
    body: new URLSearchParams({ app_id: appId, ...body }),
  });
  if (!d.access_token) throw new Error(d.error_description || d.error_name || d.message || JSON.stringify(d.error || d));
  return {
    accessToken: String(d.access_token),
    refreshToken: d.refresh_token ? String(d.refresh_token) : null,
    expiresAt: new Date(Date.now() + (Number(d.expires_in) || 3600) * 1000),
  };
}

async function oaGet(path: string, token: string, data?: Record<string, unknown>) {
  const qs = data ? `?data=${encodeURIComponent(JSON.stringify(data))}` : '';
  return fetchJson(`${OPENAPI}${path}${qs}`, { headers: { access_token: token } });
}

export async function completeZaloOAuth(code: string, verifier: string, user: string) {
  const tk = await tokenRequest({ code, grant_type: 'authorization_code', code_verifier: verifier });
  const info = await oaGet('/v2.0/oa/getoa', tk.accessToken);
  if (info.error && info.error !== 0) throw new Error('Không đọc được thông tin OA: ' + (info.message || info.error));
  const oa = info.data || {};
  const id = await upsertAccount({
    channel: 'zalo_oa',
    externalId: String(oa.oa_id),
    name: oa.name || 'Zalo OA',
    avatarUrl: oa.avatar || null,
    accessToken: tk.accessToken,
    refreshToken: tk.refreshToken,
    tokenExpiresAt: tk.expiresAt,
    createdBy: user,
  });
  return { accountId: id, name: oa.name as string };
}

// Chống refresh song song (refresh_token Zalo chỉ dùng được 1 lần)
const refreshing = new Map<number, Promise<string>>();

/** Lấy access token còn hạn, tự refresh khi sắp hết hạn (< 5 phút). */
export async function getValidOAToken(account: ChatAccountRow): Promise<string> {
  const exp = account.TokenExpiresAt ? new Date(account.TokenExpiresAt).getTime() : 0;
  if (account.AccessToken && exp - Date.now() > 5 * 60 * 1000) return account.AccessToken;
  if (!account.RefreshToken) throw new Error('Zalo OA hết phiên — hãy bấm Kết nối lại');
  const existing = refreshing.get(account.Id);
  if (existing) return existing;
  const p = (async () => {
    try {
      // Đọc lại từ DB phòng khi tiến trình khác vừa refresh
      const fresh = (await getAccount(account.Id)) || account;
      const freshExp = fresh.TokenExpiresAt ? new Date(fresh.TokenExpiresAt).getTime() : 0;
      if (fresh.AccessToken && freshExp - Date.now() > 5 * 60 * 1000) return fresh.AccessToken;
      const tk = await tokenRequest({ refresh_token: fresh.RefreshToken || '', grant_type: 'refresh_token' });
      await updateAccountTokens(account.Id, tk.accessToken, tk.refreshToken, tk.expiresAt);
      return tk.accessToken;
    } catch (e: any) {
      await updateAccountStatus(account.Id, 'error', 'Refresh token thất bại: ' + e.message);
      throw new Error('Zalo OA hết phiên — hãy bấm Kết nối lại (' + e.message + ')');
    } finally {
      refreshing.delete(account.Id);
    }
  })();
  refreshing.set(account.Id, p);
  return p;
}

// ───────────────────────── Webhook ─────────────────────────

/** X-ZEvent-Signature: mac=sha256(appId + rawBody + timestamp + OA secret key) */
export function verifyZaloSignature(rawBody: string, header: string | null, appId: string, oaSecret: string, timestamp: string) {
  if (!oaSecret) return true;
  if (!header) return false;
  const mac = crypto.createHash('sha256').update(appId + rawBody + timestamp + oaSecret).digest('hex');
  return header.replace(/^mac=/, '') === mac;
}

function mapZaloAttachments(atts: any[] | undefined): { msgType: MsgType; attachments: Attachment[] } {
  if (!atts || !atts.length) return { msgType: 'text', attachments: [] };
  const out: Attachment[] = [];
  let msgType: MsgType = 'other';
  for (const a of atts) {
    const p = a.payload || {};
    const url = p.url || p.thumbnail || '';
    if (a.type === 'image' || a.type === 'gif') {
      out.push({ type: 'image', url, thumb: p.thumbnail });
      msgType = 'image';
    } else if (a.type === 'sticker') {
      out.push({ type: 'sticker', url: p.url || '' });
      msgType = 'sticker';
    } else if (url) {
      out.push({ type: 'file', url, name: p.name });
      msgType = 'file';
    }
  }
  return { msgType, attachments: out };
}

async function oaUserDetail(token: string, userId: string) {
  const d = await oaGet('/v3.0/oa/user/detail', token, { user_id: userId });
  if (!d.data) return null;
  const u = d.data;
  return {
    name: u.display_name || null,
    avatar: u.avatars?.['240'] || u.avatar || null,
    phone: u.shared_info?.phone ? String(u.shared_info.phone) : null,
    isFollower: u.user_is_follower !== false,
  };
}

export async function handleZaloOAEvent(account: ChatAccountRow, ev: any) {
  const name: string = ev.event_name || '';
  const oaId = account.ExternalId;

  if (name === 'follow' || name === 'unfollow') {
    const uid = ev.follower?.id;
    if (uid) {
      let detail = null;
      if (name === 'follow') {
        const token = await getValidOAToken(account).catch(() => null);
        if (token) detail = await oaUserDetail(token, uid).catch(() => null);
      }
      await upsertContact({
        accountId: account.Id,
        channel: 'zalo_oa',
        platformUserId: uid,
        displayName: detail?.name,
        avatarUrl: detail?.avatar,
        phone: detail?.phone,
        isFriend: name === 'follow',
      });
    }
    return;
  }

  if (name === 'user_submit_info') {
    const uid = ev.sender?.id;
    if (uid) {
      await upsertContact({
        accountId: account.Id,
        channel: 'zalo_oa',
        platformUserId: uid,
        displayName: ev.info?.name,
        phone: ev.info?.phone,
      });
    }
    return;
  }

  // Cuộc gọi qua OA (sự kiện có chữ "call") → chỉ lưu nhật ký "Cuộc gọi", không báo đẩy
  if (/call/.test(name)) {
    const out = name.startsWith('oa_') || ev.sender?.id === oaId;
    const uid = out ? ev.recipient?.id : ev.sender?.id;
    if (!uid) return;
    const missed = /miss|reject|cancel/.test(name);
    await saveMessage({
      accountId: account.Id,
      channel: 'zalo_oa',
      platformUserId: uid,
      platformMsgId: ev.message?.msg_id || (ev.timestamp ? `call-${uid}-${ev.timestamp}` : null),
      direction: out ? 'out' : 'in',
      msgType: 'call',
      content: missed ? 'Cuộc gọi nhỡ' : 'Cuộc gọi',
      senderName: out ? account.Name : null,
      sentAt: ev.timestamp ? new Date(Number(ev.timestamp)) : new Date(),
    });
    return;
  }

  const isUserMsg = name.startsWith('user_send_');
  const isOaMsg = name.startsWith('oa_send_');
  if (!isUserMsg && !isOaMsg) return;

  const out = isOaMsg || ev.sender?.id === oaId;
  const uid = out ? ev.recipient?.id : ev.sender?.id;
  if (!uid) return;

  let detail: { name: string | null; avatar: string | null; phone: string | null } | null = null;
  if (!out) {
    const token = await getValidOAToken(account).catch(() => null);
    if (token) detail = await oaUserDetail(token, uid).catch(() => null);
    if (detail?.phone) {
      await upsertContact({ accountId: account.Id, channel: 'zalo_oa', platformUserId: uid, phone: detail.phone });
    }
  }
  const m = ev.message || {};
  const { msgType, attachments } = mapZaloAttachments(m.attachments);
  await saveMessage({
    accountId: account.Id,
    channel: 'zalo_oa',
    platformUserId: uid,
    contactName: detail?.name,
    contactAvatar: detail?.avatar,
    platformMsgId: m.msg_id || null,
    direction: out ? 'out' : 'in',
    msgType: m.text ? 'text' : msgType,
    content: m.text || null,
    attachments,
    senderName: out ? account.Name : detail?.name,
    sentAt: ev.timestamp ? new Date(Number(ev.timestamp)) : new Date(),
  });
}

// ───────────────────────── Gửi tin ─────────────────────────

export async function sendZaloOAText(account: ChatAccountRow, userId: string, text: string): Promise<string | null> {
  return postZaloOAMessage(account, userId, { text });
}

async function postZaloOAMessage(account: ChatAccountRow, userId: string, message: Record<string, unknown>): Promise<string | null> {
  const token = await getValidOAToken(account);
  const d = await fetchJson(`${OPENAPI}/v3.0/oa/message/cs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', access_token: token },
    body: JSON.stringify({ recipient: { user_id: userId }, message }),
  });
  if (d.error && d.error !== 0) {
    throw new Error('Zalo OA từ chối gửi: ' + (d.message || d.error) + ' (tin tư vấn chỉ gửi được trong 7 ngày từ lần cuối khách tương tác)');
  }
  return d.data?.message_id || null;
}

async function uploadZaloOA(account: ChatAccountRow, kind: 'image' | 'gif' | 'file', file: { data: Buffer; name: string; mime: string }) {
  const token = await getValidOAToken(account);
  const fd = new FormData();
  fd.append('file', new Blob([new Uint8Array(file.data)], { type: file.mime }), file.name);
  const d = await fetchJson(`${OPENAPI}/v2.0/oa/upload/${kind}`, { method: 'POST', headers: { access_token: token }, body: fd }, 90000);
  if (d.error && d.error !== 0) throw new Error('Zalo OA không nhận tệp: ' + (d.message || d.error));
  return d.data || {};
}

/**
 * Gửi tệp qua Zalo OA. Zalo OA chỉ hỗ trợ:
 *  - Ảnh: upload JPG/PNG ≤ 1MB, GIF ≤ 5MB; ảnh lớn hơn gửi bằng URL công khai
 *  - Tệp: PDF/DOC/DOCX ≤ 5MB
 * Loại khác → gửi tin văn bản kèm link tải.
 */
export async function sendZaloOAFile(
  account: ChatAccountRow,
  userId: string,
  file: { data: Buffer; name: string; mime: string; ext: string; kind: string; width?: number; height?: number },
  publicUrl: string
): Promise<{ msgId: string | null; asLink: boolean }> {
  const MB = 1024 * 1024;
  if (file.kind === 'image') {
    let element: Record<string, unknown>;
    if (file.ext === 'gif' && file.data.length <= 5 * MB) {
      const up = await uploadZaloOA(account, 'gif', file);
      element = { media_type: 'gif', attachment_id: up.attachment_id, width: file.width || 300, height: file.height || 300 };
    } else if (['jpg', 'jpeg', 'png'].includes(file.ext) && file.data.length <= MB) {
      const up = await uploadZaloOA(account, 'image', file);
      element = { media_type: 'image', attachment_id: up.attachment_id };
    } else {
      element = { media_type: 'image', url: publicUrl };
    }
    const msgId = await postZaloOAMessage(account, userId, {
      attachment: { type: 'template', payload: { template_type: 'media', elements: [element] } },
    });
    return { msgId, asLink: false };
  }
  if (['pdf', 'doc', 'docx'].includes(file.ext) && file.data.length <= 5 * MB) {
    const up = await uploadZaloOA(account, 'file', file);
    const msgId = await postZaloOAMessage(account, userId, { attachment: { type: 'file', payload: { token: up.token } } });
    return { msgId, asLink: false };
  }
  const msgId = await postZaloOAMessage(account, userId, { text: `📎 ${file.name}\n${publicUrl}` });
  return { msgId, asLink: true };
}

// ───────────────────────── Đồng bộ ─────────────────────────

function mapConvMessage(m: any): { msgType: MsgType; content: string | null; attachments: Attachment[] } {
  const t = m.type;
  if (t === 'text' || t === 'nosupport') return { msgType: 'text', content: m.message || null, attachments: [] };
  if (t === 'photo' || t === 'gif') return { msgType: 'image', content: null, attachments: [{ type: 'image', url: m.url || m.thumb, thumb: m.thumb }] };
  if (t === 'sticker') return { msgType: 'sticker', content: null, attachments: [{ type: 'sticker', url: m.url || '' }] };
  if (m.url) return { msgType: 'file', content: m.message || null, attachments: [{ type: 'file', url: m.url, name: m.message }] };
  return { msgType: 'other', content: m.message || `[${t}]`, attachments: [] };
}

/**
 * Đồng bộ: danh sách follower (danh bạ), các hội thoại gần đây và tin nhắn cũ.
 * Giới hạn API Zalo: tối đa 10 tin/lần gọi, 50 follower/lần gọi.
 */
export async function syncZaloOAAccount(
  account: ChatAccountRow,
  opts: { maxFollowers?: number; maxConversations?: number; messagesPerConversation?: number } = {}
) {
  const token = await getValidOAToken(account);
  const oaId = account.ExternalId;
  const maxFollowers = opts.maxFollowers ?? 500;
  const maxConv = opts.maxConversations ?? 100;
  const perConv = opts.messagesPerConversation ?? 30;
  let contacts = 0;
  let messages = 0;

  // 1) Followers
  for (let offset = 0; offset < maxFollowers; offset += 50) {
    const d = await oaGet('/v3.0/oa/user/getlist', token, { offset, count: 50, is_follower: 'true' });
    if (d.error && d.error !== 0) throw new Error('Zalo OA: ' + (d.message || d.error));
    const users: any[] = d.data?.users || d.data?.followers || [];
    for (const u of users) {
      const uid = String(u.user_id);
      const det = await oaUserDetail(token, uid).catch(() => null);
      await upsertContact({
        accountId: account.Id,
        channel: 'zalo_oa',
        platformUserId: uid,
        displayName: det?.name,
        avatarUrl: det?.avatar,
        phone: det?.phone,
        isFriend: true,
      });
      contacts++;
    }
    if (users.length < 50) break;
  }

  // 2) Hội thoại gần đây + tin cũ
  const seen = new Set<string>();
  for (let offset = 0; offset < maxConv; offset += 10) {
    const d = await oaGet('/v2.0/oa/listrecentchat', token, { offset, count: 10 });
    const rows: any[] = d.data || [];
    for (const r of rows) {
      const out = String(r.from_id) === oaId;
      const uid = String(out ? r.to_id : r.from_id);
      if (seen.has(uid)) continue;
      seen.add(uid);
      const name = out ? r.to_display_name : r.from_display_name;
      const avatar = out ? r.to_avatar : r.from_avatar;
      for (let mOff = 0; mOff < perConv; mOff += 10) {
        const c = await oaGet('/v2.0/oa/conversation', token, { user_id: uid, offset: mOff, count: 10 });
        const msgs: any[] = c.data || [];
        for (const m of msgs) {
          const mOut = String(m.from_id) === oaId;
          const mapped = mapConvMessage(m);
          const res = await saveMessage({
            accountId: account.Id,
            channel: 'zalo_oa',
            platformUserId: uid,
            contactName: name,
            contactAvatar: avatar,
            platformMsgId: m.message_id ? String(m.message_id) : null,
            direction: mOut ? 'out' : 'in',
            ...mapped,
            senderName: mOut ? account.Name : name,
            sentAt: new Date(Number(m.time)),
            historical: true,
          });
          if (res.inserted) messages++;
        }
        if (msgs.length < 10) break;
      }
    }
    if (rows.length < 10) break;
  }

  await markAccountSynced(account.Id);
  return { contacts: Math.max(contacts, seen.size), messages };
}
