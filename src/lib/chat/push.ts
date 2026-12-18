/**
 * Thông báo đẩy (Web Push) cho tin nhắn chat mới — hiện trên điện thoại/máy tính kể cả khi đã đóng tab.
 * - Khoá VAPID: env VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, không có thì tự sinh 1 lần và lưu ChatSettings.
 * - Mỗi thiết bị (trình duyệt) đăng ký 1 dòng ChatPushSubscriptions, gắn với người dùng + chế độ nhận.
 * - Nghe bus chat (tin ĐẾN realtime, không tính đồng bộ lịch sử) → gửi đến mọi thiết bị đã đăng ký.
 * iPhone/iPad: chỉ nhận được khi đã "Thêm vào MH chính" (iOS 16.4+) và mở app từ biểu tượng đó.
 * App điện thoại (Flutter): đăng ký qua savePushDevice → dòng Platform 'android'|'ios', Endpoint = 'fcm:<token>', gửi qua lib/chat/fcm.
 */
import webpush from 'web-push';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { getSettings, setSettings, previewOf, CHANNEL_LABELS, ChatChannel, MsgType } from './store';
import { getChatBus, ChatEvent } from './bus';
import { isFcmConfigured, sendFcm, type AppPlatform } from './fcm';
import { canAccessAccount, getChatAccessByUserName } from './access';

export type PushMode = 'all' | 'mine';

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = executeNonQuery(`
      IF OBJECT_ID('ChatPushSubscriptions') IS NULL
      BEGIN
        CREATE TABLE ChatPushSubscriptions (
          Id         INT IDENTITY(1,1) PRIMARY KEY,
          Endpoint   NVARCHAR(800) NOT NULL,
          P256dh     NVARCHAR(200) NOT NULL,
          Auth       NVARCHAR(100) NOT NULL,
          UserName   NVARCHAR(100) NOT NULL,
          Mode       VARCHAR(10)   NOT NULL DEFAULT 'all',  -- all | mine (tôi phụ trách hoặc chưa ai nhận)
          UserAgent  NVARCHAR(300) NULL,
          CreatedAt  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
          LastSentAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_ChatPushSubscriptions_Endpoint ON ChatPushSubscriptions(Endpoint);
      END
      IF COL_LENGTH('ChatPushSubscriptions', 'Platform') IS NULL
        ALTER TABLE ChatPushSubscriptions ADD Platform VARCHAR(10) NOT NULL DEFAULT 'web'; -- web | android | ios`)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

let vapidPromise: Promise<{ publicKey: string }> | null = null;
/** Nạp (hoặc sinh) khoá VAPID và cấu hình web-push. Gọi nhiều lần chỉ chạy 1 lần. */
export function getVapid(): Promise<{ publicKey: string }> {
  if (!vapidPromise) {
    vapidPromise = (async () => {
      let publicKey = process.env.VAPID_PUBLIC_KEY || '';
      let privateKey = process.env.VAPID_PRIVATE_KEY || '';
      if (!publicKey || !privateKey) {
        const s = await getSettings(['vapid_public_key', 'vapid_private_key']);
        publicKey = s.vapid_public_key || '';
        privateKey = s.vapid_private_key || '';
        if (!publicKey || !privateKey) {
          const k = webpush.generateVAPIDKeys();
          await setSettings({ vapid_public_key: k.publicKey, vapid_private_key: k.privateKey }, 'system');
          publicKey = k.publicKey;
          privateKey = k.privateKey;
        }
      }
      const base = process.env.PUBLIC_BASE_URL || '';
      const subject = process.env.VAPID_SUBJECT || (base.startsWith('https://') ? base.replace(/\/$/, '') : 'mailto:admin@chumchum.vn');
      webpush.setVapidDetails(subject, publicKey, privateKey);
      return { publicKey };
    })().catch((err) => {
      vapidPromise = null;
      throw err;
    });
  }
  return vapidPromise;
}

export async function savePushSubscription(sub: PushSubscriptionInput, userName: string, mode: PushMode, userAgent: string | null) {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Thiếu thông tin đăng ký thông báo');
  if (sub.endpoint.length > 800 || !/^https:\/\//.test(sub.endpoint)) throw new Error('Endpoint thông báo không hợp lệ');
  await ensureTable();
  await executeNonQuery(
    `UPDATE ChatPushSubscriptions SET P256dh = @P, Auth = @A, UserName = @U, Mode = @M, UserAgent = @UA WHERE Endpoint = @E;
     IF @@ROWCOUNT = 0
       INSERT INTO ChatPushSubscriptions (Endpoint, P256dh, Auth, UserName, Mode, UserAgent) VALUES (@E, @P, @A, @U, @M, @UA);`,
    {
      E: { type: sql.NVarChar(800), value: sub.endpoint },
      P: { type: sql.NVarChar(200), value: sub.keys.p256dh },
      A: { type: sql.NVarChar(100), value: sub.keys.auth },
      U: { type: sql.NVarChar(100), value: userName },
      M: { type: sql.VarChar(10), value: mode },
      UA: { type: sql.NVarChar(300), value: userAgent ? userAgent.slice(0, 300) : null },
    }
  );
}

const FCM_PREFIX = 'fcm:';
export const fcmEndpoint = (token: string) => FCM_PREFIX + token;

/** Đăng ký thiết bị app điện thoại (FCM token). */
export async function savePushDevice(token: string, platform: AppPlatform, userName: string, mode: PushMode, deviceName: string | null) {
  if (!token || token.length > 700) throw new Error('FCM token không hợp lệ');
  await ensureTable();
  await executeNonQuery(
    `UPDATE ChatPushSubscriptions SET UserName = @U, Mode = @M, Platform = @Pl, UserAgent = @UA WHERE Endpoint = @E;
     IF @@ROWCOUNT = 0
       INSERT INTO ChatPushSubscriptions (Endpoint, P256dh, Auth, UserName, Mode, UserAgent, Platform) VALUES (@E, '', '', @U, @M, @UA, @Pl);`,
    {
      E: { type: sql.NVarChar(800), value: fcmEndpoint(token) },
      U: { type: sql.NVarChar(100), value: userName },
      M: { type: sql.VarChar(10), value: mode },
      Pl: { type: sql.VarChar(10), value: platform },
      UA: { type: sql.NVarChar(300), value: deviceName ? deviceName.slice(0, 300) : null },
    }
  );
}

export async function deletePushSubscription(endpoint: string) {
  await ensureTable();
  await executeNonQuery('DELETE FROM ChatPushSubscriptions WHERE Endpoint = @E', {
    E: { type: sql.NVarChar(800), value: endpoint },
  });
}

export async function getPushSubscription(endpoint: string): Promise<{ UserName: string; Mode: PushMode } | null> {
  await ensureTable();
  const rows = await executeQuery<{ UserName: string; Mode: PushMode }>(
    'SELECT UserName, Mode FROM ChatPushSubscriptions WHERE Endpoint = @E',
    { E: { type: sql.NVarChar(800), value: endpoint } }
  );
  return rows[0] || null;
}

interface SubRow {
  Id: number;
  Endpoint: string;
  P256dh: string;
  Auth: string;
  UserName: string;
  Mode: PushMode;
  Platform: string;
}

export interface PushPayload {
  title: string;
  body: string;
  /** Cùng tag → thông báo mới thay thông báo cũ của cùng hội thoại */
  tag: string;
  url: string;
  threadId?: number;
  icon?: string | null;
}

/** Gửi tới danh sách thiết bị; tự xoá thiết bị đã huỷ đăng ký (404/410). */
async function sendTo(subs: SubRow[], payload: PushPayload) {
  if (!subs.length) return { sent: 0, removed: 0, errors: [] as { status: number | null; body: string }[] };
  if (subs.some((s) => s.Platform === 'web' || !s.Platform)) await getVapid();
  const body = JSON.stringify(payload);
  let sent = 0;
  const errors: { status: number | null; body: string }[] = [];
  const dead: number[] = [];
  const ok: number[] = [];
  await Promise.all(
    subs.map(async (s) => {
      if (s.Endpoint.startsWith(FCM_PREFIX)) {
        const r = await sendFcm(s.Endpoint.slice(FCM_PREFIX.length), {
          title: payload.title,
          body: payload.body,
          tag: payload.tag,
          data: { threadId: String(payload.threadId ?? ''), url: payload.url, tag: payload.tag },
        });
        if (r === 'ok') {
          sent++;
          ok.push(s.Id);
        } else if (r === 'gone') dead.push(s.Id);
        return;
      }
      try {
        await webpush.sendNotification({ endpoint: s.Endpoint, keys: { p256dh: s.P256dh, auth: s.Auth } }, body, {
          TTL: 60 * 60,
          urgency: 'high',
          // KHÔNG gửi header Topic: Apple (web.push.apple.com) trả 400 BadWebPushTopic.
          // Thông báo mới thay cũ đã nhờ `tag` trong service worker.
        });
        sent++;
        ok.push(s.Id);
      } catch (e: any) {
        const status: number | null = e?.statusCode ?? null;
        const errBody = String(e?.body || e?.message || '').slice(0, 300);
        errors.push({ status, body: errBody });
        if (status === 404 || status === 410) dead.push(s.Id);
        else console.error('[chat-push] send failed', status || '', errBody, s.Endpoint.slice(0, 60));
      }
    })
  );
  if (dead.length) {
    await executeNonQuery(`DELETE FROM ChatPushSubscriptions WHERE Id IN (${dead.map(Number).join(',')})`).catch(() => {});
  }
  if (ok.length) {
    await executeNonQuery(
      `UPDATE ChatPushSubscriptions SET LastSentAt = SYSUTCDATETIME() WHERE Id IN (${ok.map(Number).join(',')})`
    ).catch(() => {});
  }
  return { sent, removed: dead.length, errors };
}

/** Diễn giải lỗi của máy chủ push (Apple / Google / Mozilla) thành câu dễ hiểu. */
export function describePushError(err: { status: number | null; body: string } | undefined): string {
  if (!err) return 'Không gửi được thông báo';
  const { status, body } = err;
  const code = `${status ?? '?'}${body ? ' ' + body : ''}`;
  if (status === 404 || status === 410)
    return `Đăng ký thông báo của thiết bị đã hết hạn (${code}). Tắt rồi bật lại "Nhận thông báo" trong app để đăng ký mới.`;
  if (status === 403 || /BadJwtToken|VapidPkHashMismatch/i.test(body))
    return `Máy chủ thông báo từ chối khoá VAPID của server (${code}). Kiểm tra VAPID_SUBJECT (phải là mailto:email-thật hoặc https://tên-miền) rồi tắt/bật lại thông báo.`;
  if (status === 400) return `Máy chủ thông báo báo yêu cầu không hợp lệ (${code}).`;
  if (status === 413) return `Nội dung thông báo quá lớn (${code}).`;
  if (status === 429) return `Gửi quá nhiều, thử lại sau ít phút (${code}).`;
  return `Không gửi được thông báo (${code}).`;
}

/** Thông báo thử tới đúng 1 thiết bị. */
export async function sendTestPush(endpoint: string) {
  await ensureTable();
  const subs = await executeQuery<SubRow>('SELECT * FROM ChatPushSubscriptions WHERE Endpoint = @E', {
    E: { type: sql.NVarChar(800), value: endpoint },
  });
  if (!subs.length) throw new Error('Thiết bị này chưa được đăng ký nhận thông báo trên server — đăng xuất rồi đăng nhập lại app');
  if (subs.some((s) => s.Endpoint.startsWith(FCM_PREFIX)) && !isFcmConfigured()) throw new Error('Server chưa cấu hình FCM (FCM_SERVICE_ACCOUNT_FILE)');
  return sendTo(subs, {
    title: 'Chum Chum — thông báo thử',
    body: 'Thiết bị này sẽ nhận thông báo khi có tin nhắn mới.',
    tag: 'chat-test',
    url: '/?tab=chat-inbox',
  });
}

/** Gửi thông báo cho 1 tin nhắn ĐẾN mới. */
export async function notifyIncomingMessage(messageId: number) {
  await ensureTable();
  const rows = await executeQuery<any>(
    `SELECT m.MsgType, m.Content, m.SenderName, t.PlatformThreadId, t.Id AS ThreadId, t.AccountId, t.AssignedTo, t.Channel,
            a.Name AS AccountName, c.DisplayName, c.AvatarUrl, cu.Name AS CustomerName
     FROM ChatMessages m
     JOIN ChatThreads t ON t.Id = m.ThreadId
     JOIN ChatAccounts a ON a.Id = t.AccountId
     LEFT JOIN ChatContacts c ON c.Id = t.ContactId
     LEFT JOIN Customers cu ON cu.Id = c.CustomerId
     WHERE m.Id = @Id`,
    { Id: { type: sql.BigInt, value: messageId } }
  );
  const r = rows[0];
  // Cuộc gọi chỉ hiện trong hộp thư, không báo đẩy
  if (!r || r.MsgType === 'call') return;
  const accessByUser = await getChatAccessByUserName();
  const subs = (await executeQuery<SubRow>('SELECT * FROM ChatPushSubscriptions')).filter(
    (s) =>
      // Chỉ báo người được phân quyền tài khoản chat nhận tin (người đã bị xoá khỏi Users → không báo)
      accessByUser.has(s.UserName) &&
      canAccessAccount(accessByUser.get(s.UserName)!, r.AccountId) &&
      (s.Mode !== 'mine' || !r.AssignedTo || r.AssignedTo === s.UserName)
  );
  if (!subs.length) return;
  // Nhóm Zalo (PlatformThreadId 'g:…'): tiêu đề = tên nhóm, nội dung ghi kèm người gửi
  const isGroup = String(r.PlatformThreadId || '').startsWith('g:');
  const who = isGroup ? r.DisplayName || 'Nhóm Zalo' : r.CustomerName || r.DisplayName || 'Khách hàng';
  const via = r.AccountName || CHANNEL_LABELS[r.Channel as ChatChannel] || '';
  const preview = previewOf(r.MsgType as MsgType, r.Content);
  await sendTo(subs, {
    title: via ? `${who} → ${via}` : who,
    body: (isGroup && r.SenderName ? `${r.SenderName}: ${preview}` : preview).slice(0, 180),
    tag: `chat-thread-${r.ThreadId}`,
    url: `/?tab=chat-inbox&thread=${r.ThreadId}`,
    threadId: r.ThreadId,
    icon: r.AvatarUrl || null,
  });
}

const g = globalThis as unknown as { __chatPushListener?: boolean };

/** Gắn listener bus 1 lần / tiến trình (gọi lúc server khởi động). */
export function startPushListener() {
  if (g.__chatPushListener) return;
  g.__chatPushListener = true;
  getChatBus().on('chat', (evt: ChatEvent) => {
    if (evt.type !== 'message' || evt.direction !== 'in' || evt.msgType === 'call') return;
    notifyIncomingMessage(evt.messageId).catch((e) => console.error('[chat-push] notify', e?.message || e));
  });
}
