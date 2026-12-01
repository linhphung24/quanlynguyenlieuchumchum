/**
 * Zalo cá nhân qua thư viện KHÔNG chính thức `zca-js` (giả lập Zalo Web).
 * - Đăng nhập bằng quét QR trên điện thoại, lưu cookie/imei để tự đăng nhập lại khi server khởi động.
 * - Nhận tin realtime qua WebSocket listener, đồng bộ bạn bè + tin nhắn cũ.
 * - Hỗ trợ nhiều tài khoản cùng lúc: mỗi lần quét QR bằng 1 số Zalo khác → thêm 1 tài khoản (ChatAccounts riêng,
 *   phiên/listener riêng trong `state().live`). Quét lại số đã có → cập nhật phiên của tài khoản đó.
 * Lưu ý: mỗi số Zalo chỉ 1 phiên Zalo Web hoạt động cùng lúc; mở Zalo Web của số đó ở trình duyệt khác sẽ đá phiên này.
 * Chỉ xử lý hội thoại 1-1 (bỏ qua nhóm) để danh bạ khách hàng sạch.
 */
import crypto from 'crypto';
import {
  getAccount,
  getAccountByExternal,
  listAccounts,
  saveMessage,
  upsertAccount,
  upsertContact,
  updateAccountStatus,
  updateAccountSession,
  markAccountSynced,
  Attachment,
  MsgType,
} from './store';

type ZcaModule = typeof import('zca-js');
type ZaloAPI = import('zca-js').API;

export type QrLoginStatus = 'starting' | 'qr' | 'scanned' | 'success' | 'expired' | 'declined' | 'error';

interface QrLoginSession {
  key: string;
  status: QrLoginStatus;
  qrImage: string | null;
  scannedName: string | null;
  scannedAvatar: string | null;
  error: string | null;
  accountId: number | null;
  /** Tên tài khoản sau khi đăng nhập xong */
  accountName: string | null;
  /** true = quét lại tài khoản đã có (không tạo tài khoản mới) */
  existing: boolean;
  createdAt: number;
  abort?: () => unknown;
}

interface LiveSession {
  api: ZaloAPI;
  ownId: string;
  name: string;
  avatarFetched: Set<string>;
  saveTimer?: NodeJS.Timeout;
}

interface State {
  live: Map<number, LiveSession>;
  logins: Map<string, QrLoginSession>;
  restored: boolean;
}

const g = globalThis as unknown as { __zaloPersonal?: State };
function state(): State {
  if (!g.__zaloPersonal) g.__zaloPersonal = { live: new Map(), logins: new Map(), restored: false };
  return g.__zaloPersonal;
}

let zcaPromise: Promise<ZcaModule> | null = null;
function loadZca(): Promise<ZcaModule> {
  if (!zcaPromise) zcaPromise = import('zca-js');
  return zcaPromise;
}

async function newZalo() {
  const { Zalo } = await loadZca();
  return new Zalo({ selfListen: true, checkUpdate: false, logging: false });
}

function serializeSession(api: ZaloAPI, userAgent: string, imei: string) {
  const jar = api.getCookie();
  const cookies = (jar.toJSON() as any)?.cookies || [];
  return JSON.stringify({ cookie: cookies, imei, userAgent });
}

// ───────────────────────── QR login ─────────────────────────

export function getQrLogin(key: string) {
  const s = state().logins.get(key);
  if (!s) return null;
  const { abort, ...rest } = s;
  return rest;
}

export async function startQrLogin(user: string): Promise<string> {
  const st = state();
  // dọn phiên QR cũ > 10 phút
  for (const [k, v] of st.logins) if (Date.now() - v.createdAt > 10 * 60 * 1000) st.logins.delete(k);

  const key = crypto.randomBytes(12).toString('hex');
  const sess: QrLoginSession = {
    key,
    status: 'starting',
    qrImage: null,
    scannedName: null,
    scannedAvatar: null,
    error: null,
    accountId: null,
    accountName: null,
    existing: false,
    createdAt: Date.now(),
  };
  st.logins.set(key, sess);

  const { LoginQRCallbackEventType } = await loadZca();
  const zalo = await newZalo();
  let creds: { cookie: any; imei: string; userAgent: string } | null = null;

  zalo
    .loginQR({}, (event: any) => {
      switch (event.type) {
        case LoginQRCallbackEventType.QRCodeGenerated: {
          const img: string = event.data.image || '';
          sess.qrImage = img.startsWith('data:') ? img : `data:image/png;base64,${img}`;
          sess.status = 'qr';
          sess.abort = event.actions?.abort;
          break;
        }
        case LoginQRCallbackEventType.QRCodeExpired:
          sess.status = 'expired';
          sess.qrImage = null;
          event.actions?.abort?.();
          break;
        case LoginQRCallbackEventType.QRCodeScanned:
          sess.status = 'scanned';
          sess.scannedName = event.data?.display_name || null;
          sess.scannedAvatar = event.data?.avatar || null;
          break;
        case LoginQRCallbackEventType.QRCodeDeclined:
          sess.status = 'declined';
          event.actions?.abort?.();
          break;
        case LoginQRCallbackEventType.GotLoginInfo:
          creds = event.data;
          break;
      }
    })
    .then(async (api: ZaloAPI) => {
      const ownId = String(api.getOwnId());
      let name = sess.scannedName || 'Zalo cá nhân';
      let avatar = sess.scannedAvatar;
      try {
        const info = await api.fetchAccountInfo();
        name = info.profile?.displayName || info.profile?.zaloName || name;
        avatar = info.profile?.avatar || avatar;
      } catch {}
      const ctx = api.getContext();
      const sessionData = serializeSession(api, creds?.userAgent || ctx.userAgent, creds?.imei || ctx.imei);
      const before = await getAccountByExternal('zalo_personal', ownId).catch(() => null);
      sess.existing = !!before?.IsActive;
      const accountId = await upsertAccount({
        channel: 'zalo_personal',
        externalId: ownId,
        name,
        avatarUrl: avatar,
        sessionData,
        createdBy: user,
      });
      await updateAccountSession(accountId, sessionData);
      attachSession(accountId, api, name);
      sess.accountId = accountId;
      sess.accountName = name;
      sess.status = 'success';
      // Đồng bộ lần đầu chạy nền
      syncZaloPersonal(accountId).catch((e) => console.error('[zalo-personal] first sync', e));
    })
    .catch((e: any) => {
      if (sess.status !== 'expired' && sess.status !== 'declined') {
        sess.status = 'error';
        sess.error = e?.message || String(e);
      }
    });

  return key;
}

// ───────────────────────── Phiên realtime ─────────────────────────

function fmtCallDuration(sec: number) {
  if (!(sec > 0)) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m} phút${s ? ` ${s} giây` : ''}` : `${s} giây`;
}

/**
 * Nhật ký cuộc gọi Zalo: đến dạng `chat.recommended` với action `recommened.misscall` / `recommened.calltime`
 * (Zalo viết sai chính tả "recommened"), params JSON có duration (giây) + calltype (1 = video).
 * Trả về câu hiển thị, hoặc null nếu không phải cuộc gọi.
 */
function zaloCallText(t: string, obj: Record<string, any>): string | null {
  const action = String(obj.action || '').toLowerCase();
  if (!/call/.test(action) && !/call/.test(t.toLowerCase())) return null;
  let params: Record<string, any> = {};
  try {
    params = typeof obj.params === 'string' ? JSON.parse(obj.params) : obj.params || {};
  } catch {}
  const video = Number(params.calltype) === 1 || /video/.test(action);
  const kind = video ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
  const missed = /miss/.test(action) || Number(params.duration) === 0;
  if (missed) return video ? 'Cuộc gọi video nhỡ' : 'Cuộc gọi nhỡ';
  const dur = fmtCallDuration(Number(params.duration));
  return dur ? `${kind} · ${dur}` : kind;
}

function mapZcaMessage(d: any): { msgType: MsgType; content: string | null; attachments: Attachment[] } {
  const t: string = d.msgType || '';
  const c = d.content;
  if (typeof c === 'string') return { msgType: 'text', content: c, attachments: [] };
  const obj = (c || {}) as Record<string, any>;
  const href = obj.href || obj.thumb || '';
  if (t === 'chat.photo' || t === 'chat.gif') {
    return { msgType: 'image', content: obj.title || null, attachments: href ? [{ type: 'image', url: href, thumb: obj.thumb }] : [] };
  }
  if (t === 'chat.sticker') {
    return { msgType: 'sticker', content: null, attachments: [] };
  }
  if (t === 'share.file' || t === 'chat.video.msg' || t === 'chat.voice') {
    return { msgType: 'file', content: obj.title || null, attachments: href ? [{ type: 'file', url: href, name: obj.title }] : [] };
  }
  const call = zaloCallText(t, obj);
  if (call) return { msgType: 'call', content: call, attachments: [] };
  if (t === 'chat.recommended' || t === 'chat.link') {
    return { msgType: 'text', content: [obj.title, obj.href].filter(Boolean).join(' — ') || null, attachments: [] };
  }
  return { msgType: 'other', content: obj.title || obj.description || null, attachments: [] };
}

async function handleZcaMessage(accountId: number, live: LiveSession, m: any, historical: boolean) {
  const { ThreadType } = await loadZca();
  if (m.type !== ThreadType.User) return; // bỏ qua nhóm
  const d = m.data || {};
  const uid = String(m.threadId);
  if (!uid || uid === live.ownId) return;
  const out = !!m.isSelf;

  let avatar: string | null = null;
  let name: string | null = out ? null : d.dName || null;
  if (!live.avatarFetched.has(uid)) {
    live.avatarFetched.add(uid);
    try {
      const info = await live.api.getUserInfo(uid);
      const p: any = info?.changed_profiles?.[uid] || info?.changed_profiles?.[`${uid}_0`];
      if (p) {
        avatar = p.avatar || null;
        name = p.displayName || p.zaloName || name;
      }
    } catch {}
  }

  const mapped = mapZcaMessage(d);
  await saveMessage({
    accountId,
    channel: 'zalo_personal',
    platformUserId: uid,
    contactName: name,
    contactAvatar: avatar,
    platformMsgId: d.msgId ? String(d.msgId) : null,
    direction: out ? 'out' : 'in',
    ...mapped,
    senderName: out ? live.name : d.dName || name,
    sentAt: d.ts ? new Date(Number(d.ts)) : new Date(),
    historical,
  });
}

function attachSession(accountId: number, api: ZaloAPI, name: string) {
  const st = state();
  const old = st.live.get(accountId);
  if (old && old.api !== api) {
    try {
      old.api.listener.stop();
    } catch {}
    if (old.saveTimer) clearInterval(old.saveTimer);
  }
  const live: LiveSession = { api, ownId: String(api.getOwnId()), name, avatarFetched: new Set() };
  st.live.set(accountId, live);

  const l = api.listener;
  l.on('connected', () => {
    updateAccountStatus(accountId, 'connected').catch(() => {});
  });
  l.on('message', (m: any) => {
    handleZcaMessage(accountId, live, m, false).catch((e) => console.error('[zalo-personal] message', e));
  });
  l.on('closed', (code: number, reason: string) => {
    const msg =
      code === 3000
        ? 'Tài khoản đang mở Zalo Web ở nơi khác nên phiên này bị ngắt. Đóng Zalo Web khác rồi bấm Kết nối lại.'
        : `Mất kết nối (${code}${reason ? ': ' + reason : ''})`;
    updateAccountStatus(accountId, code === 3000 ? 'error' : 'disconnected', msg).catch(() => {});
    if (st.live.get(accountId)?.api === api) st.live.delete(accountId);
  });
  l.on('error', (e: unknown) => console.error('[zalo-personal] listener error', e));
  l.start({ retryOnClose: true });

  // Lưu lại cookie định kỳ (cookie có thể được gia hạn)
  live.saveTimer = setInterval(() => {
    try {
      const ctx = api.getContext();
      updateAccountSession(accountId, serializeSession(api, ctx.userAgent, ctx.imei)).catch(() => {});
    } catch {}
  }, 6 * 60 * 60 * 1000);
}

/** Khôi phục mọi phiên Zalo cá nhân đã lưu (gọi khi server khởi động). */
export async function restoreZaloPersonalSessions(force = false) {
  if (process.env.CHAT_DISABLE_ZALO_PERSONAL === '1') return;
  const st = state();
  if (st.restored && !force) return;
  st.restored = true;
  let accounts;
  try {
    accounts = await listAccounts('zalo_personal');
  } catch (e) {
    console.error('[zalo-personal] cannot list accounts (chưa chạy migration?)', (e as Error).message);
    st.restored = false;
    return;
  }
  for (const a of accounts) {
    if (st.live.has(a.Id) || !a.SessionData) continue;
    await reconnectZaloPersonal(a.Id).catch((e) => console.error('[zalo-personal] restore', a.Id, e.message));
  }
}

export async function reconnectZaloPersonal(accountId: number) {
  const a = await getAccount(accountId);
  if (!a || !a.SessionData) throw new Error('Không có phiên đã lưu — hãy quét QR');
  try {
    const creds = JSON.parse(a.SessionData);
    const zalo = await newZalo();
    const api = await zalo.login(creds);
    attachSession(a.Id, api, a.Name || 'Zalo cá nhân');
    await updateAccountStatus(a.Id, 'connected');
  } catch (e: any) {
    await updateAccountStatus(a.Id, 'error', 'Phiên đăng nhập Zalo đã hết hạn — hãy quét QR lại. ' + (e?.message || ''));
    throw e;
  }
}

export function isZaloPersonalLive(accountId: number) {
  return state().live.has(accountId);
}

export async function stopZaloPersonal(accountId: number) {
  const st = state();
  const live = st.live.get(accountId);
  if (live) {
    try {
      live.api.listener.stop();
    } catch {}
    if (live.saveTimer) clearInterval(live.saveTimer);
    st.live.delete(accountId);
  }
}

async function requireLive(accountId: number): Promise<LiveSession> {
  let live = state().live.get(accountId);
  if (!live) {
    await reconnectZaloPersonal(accountId);
    live = state().live.get(accountId);
  }
  if (!live) throw new Error('Zalo cá nhân chưa kết nối');
  return live;
}

export async function sendZaloPersonalText(accountId: number, uid: string, text: string): Promise<string | null> {
  const live = await requireLive(accountId);
  const { ThreadType } = await loadZca();
  const res = await live.api.sendMessage(text, uid, ThreadType.User);
  return res?.message?.msgId ? String(res.message.msgId) : null;
}

/** Gửi 1 ảnh/tệp (mỗi tệp 1 tin để có msgId riêng). */
export async function sendZaloPersonalFile(
  accountId: number,
  uid: string,
  file: { data: Buffer; name: string; width?: number; height?: number }
): Promise<string | null> {
  const live = await requireLive(accountId);
  const { ThreadType } = await loadZca();
  const res = await live.api.sendMessage(
    {
      msg: '',
      attachments: [
        {
          data: file.data,
          filename: file.name as `${string}.${string}`,
          metadata: { totalSize: file.data.length, width: file.width, height: file.height },
        },
      ],
    },
    uid,
    ThreadType.User
  );
  const id = res?.attachment?.[0]?.msgId;
  return id ? String(id) : null;
}

/**
 * Tìm tài khoản Zalo theo số điện thoại (Zalo cho tìm người lạ theo SĐT nếu họ không chặn).
 * Trả null khi không tìm thấy. SĐT dạng 0xxxxxxxxx.
 */
export async function findZaloPersonalUserByPhone(
  accountId: number,
  phone: string
): Promise<{ uid: string; name: string | null; avatar: string | null } | null> {
  const live = await requireLive(accountId);
  try {
    const u: any = await live.api.findUser(phone);
    const uid = u?.uid ? String(u.uid) : '';
    if (!uid || uid === live.ownId) return null;
    return { uid, name: u.display_name || u.zalo_name || null, avatar: u.avatar || null };
  } catch {
    return null;
  }
}

/** Đồng bộ bạn bè (danh bạ) + tin nhắn cũ 1-1. */
export async function syncZaloPersonal(accountId: number, opts: { rounds?: number } = {}) {
  const live = await requireLive(accountId);
  const { ThreadType } = await loadZca();
  let contacts = 0;
  let messages = 0;

  // 1) Bạn bè
  try {
    const friends: any[] = (await live.api.getAllFriends()) || [];
    for (const f of friends) {
      if (!f?.userId) continue;
      await upsertContact({
        accountId,
        channel: 'zalo_personal',
        platformUserId: String(f.userId),
        displayName: f.displayName || f.zaloName,
        avatarUrl: f.avatar,
        phone: f.phoneNumber,
        isFriend: true,
      });
      live.avatarFetched.add(String(f.userId));
      contacts++;
    }
  } catch (e) {
    console.error('[zalo-personal] getAllFriends', e);
  }

  // 2) Tin nhắn cũ: yêu cầu qua WebSocket, nhận ở sự kiện old_messages
  const rounds = opts.rounds ?? 5;
  let lastId: string | null = null;
  for (let i = 0; i < rounds; i++) {
    const batch = await new Promise<any[]>((resolve) => {
      const timer = setTimeout(() => {
        live.api.listener.off('old_messages', onOld);
        resolve([]);
      }, 15000);
      const onOld = (msgs: any[], type: number) => {
        if (type !== ThreadType.User) return;
        clearTimeout(timer);
        live.api.listener.off('old_messages', onOld);
        resolve(msgs || []);
      };
      live.api.listener.on('old_messages', onOld);
      live.api.listener.requestOldMessages(ThreadType.User, lastId);
    });
    if (!batch.length) break;
    for (const m of batch) {
      await handleZcaMessage(accountId, live, m, true).catch(() => {});
      messages++;
    }
    const ids = batch.map((m) => String(m.data?.msgId || '')).filter(Boolean);
    const num = (s: string) => {
      try {
        return BigInt(s);
      } catch {
        return BigInt(0);
      }
    };
    const oldest = ids.sort((a, b) => (num(a) < num(b) ? -1 : 1))[0] || null;
    if (!oldest || oldest === lastId) break;
    lastId = oldest;
  }

  await markAccountSynced(accountId);
  return { contacts, messages };
}
