import { executeQuery, executeNonQuery, executeScalar, sql } from '@/lib/db';
import { emitChat } from './bus';

export type ChatChannel = 'facebook' | 'zalo_oa' | 'zalo_personal';
/** `call` = nhật ký cuộc gọi (gọi nhỡ / gọi thoại / video): chỉ hiển thị, KHÔNG gửi thông báo đẩy */
export type MsgType = 'text' | 'image' | 'sticker' | 'file' | 'call' | 'other';

export const CHANNEL_LABELS: Record<ChatChannel, string> = {
  facebook: 'Messenger',
  zalo_oa: 'Zalo OA',
  zalo_personal: 'Zalo cá nhân',
};

function isUniqueViolation(err: any) {
  const n = err?.number ?? err?.originalError?.info?.number;
  return n === 2601 || n === 2627;
}

// ───────────────────────── Settings (key-value) ─────────────────────────

export async function getSettings(keys?: string[]): Promise<Record<string, string>> {
  const rows = await executeQuery<{ Key: string; Value: string | null }>(
    'SELECT [Key], [Value] FROM ChatSettings'
  );
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (!keys || keys.includes(r.Key)) out[r.Key] = r.Value ?? '';
  }
  return out;
}

export async function getSetting(key: string): Promise<string> {
  const v = await executeScalar<string>('SELECT [Value] FROM ChatSettings WHERE [Key] = @K', {
    K: { type: sql.NVarChar(100), value: key },
  });
  return v ?? '';
}

export async function setSettings(values: Record<string, string>, user: string) {
  for (const [k, v] of Object.entries(values)) {
    await executeNonQuery(
      `UPDATE ChatSettings SET [Value] = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = @K;
       IF @@ROWCOUNT = 0 INSERT INTO ChatSettings ([Key], [Value], UpdatedBy) VALUES (@K, @V, @U);`,
      {
        K: { type: sql.NVarChar(100), value: k },
        V: { type: sql.NVarChar(sql.MAX), value: v ?? '' },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
  }
}

// ───────────────────────── Accounts ─────────────────────────

export interface ChatAccountRow {
  Id: number;
  Channel: ChatChannel;
  ExternalId: string;
  Name: string | null;
  AvatarUrl: string | null;
  AccessToken: string | null;
  RefreshToken: string | null;
  TokenExpiresAt: Date | null;
  SessionData: string | null;
  Status: string;
  LastError: string | null;
  LastSyncAt: Date | null;
  IsActive: boolean;
}

export async function getAccount(id: number): Promise<ChatAccountRow | null> {
  const rows = await executeQuery<ChatAccountRow>('SELECT * FROM ChatAccounts WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });
  return rows[0] || null;
}

export async function getAccountByExternal(channel: ChatChannel, externalId: string) {
  const rows = await executeQuery<ChatAccountRow>(
    'SELECT * FROM ChatAccounts WHERE Channel = @C AND ExternalId = @E',
    { C: { type: sql.VarChar(20), value: channel }, E: { type: sql.NVarChar(100), value: externalId } }
  );
  return rows[0] || null;
}

export async function listAccounts(channel?: ChatChannel): Promise<ChatAccountRow[]> {
  return executeQuery<ChatAccountRow>(
    `SELECT * FROM ChatAccounts WHERE IsActive = 1 ${channel ? 'AND Channel = @C' : ''} ORDER BY Channel, Id`,
    channel ? { C: { type: sql.VarChar(20), value: channel } } : undefined
  );
}

export async function upsertAccount(a: {
  channel: ChatChannel;
  externalId: string;
  name?: string | null;
  avatarUrl?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: Date | null;
  sessionData?: string | null;
  createdBy?: string;
}): Promise<number> {
  const params = {
    C: { type: sql.VarChar(20), value: a.channel },
    E: { type: sql.NVarChar(100), value: a.externalId },
    N: { type: sql.NVarChar(255), value: a.name ?? null },
    Av: { type: sql.NVarChar(1000), value: a.avatarUrl ?? null },
    AT: { type: sql.NVarChar(sql.MAX), value: a.accessToken ?? null },
    RT: { type: sql.NVarChar(sql.MAX), value: a.refreshToken ?? null },
    TE: { type: sql.DateTime2, value: a.tokenExpiresAt ?? null },
    SD: { type: sql.NVarChar(sql.MAX), value: a.sessionData ?? null },
    CB: { type: sql.NVarChar(100), value: a.createdBy ?? 'system' },
  };
  const id = await executeScalar<number>(
    `UPDATE ChatAccounts SET
       Name = COALESCE(@N, Name), AvatarUrl = COALESCE(@Av, AvatarUrl),
       AccessToken = COALESCE(@AT, AccessToken), RefreshToken = COALESCE(@RT, RefreshToken),
       TokenExpiresAt = COALESCE(@TE, TokenExpiresAt), SessionData = COALESCE(@SD, SessionData),
       Status = 'connected', LastError = NULL, IsActive = 1, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.Id
     WHERE Channel = @C AND ExternalId = @E;`,
    params
  );
  if (id) return id;
  const newId = await executeScalar<number>(
    `INSERT INTO ChatAccounts (Channel, ExternalId, Name, AvatarUrl, AccessToken, RefreshToken, TokenExpiresAt, SessionData, Status, CreatedBy)
     OUTPUT INSERTED.Id
     VALUES (@C, @E, @N, @Av, @AT, @RT, @TE, @SD, 'connected', @CB)`,
    params
  );
  return newId as number;
}

export async function updateAccountStatus(id: number, status: string, lastError: string | null = null) {
  await executeNonQuery(
    'UPDATE ChatAccounts SET Status = @S, LastError = @L, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
    {
      Id: { type: sql.Int, value: id },
      S: { type: sql.VarChar(20), value: status },
      L: { type: sql.NVarChar(1000), value: lastError ? lastError.slice(0, 1000) : null },
    }
  );
  emitChat({ type: 'account', accountId: id, status });
}

export async function updateAccountTokens(id: number, accessToken: string, refreshToken: string | null, expiresAt: Date | null) {
  await executeNonQuery(
    `UPDATE ChatAccounts SET AccessToken = @AT, RefreshToken = COALESCE(@RT, RefreshToken),
       TokenExpiresAt = @TE, Status = 'connected', LastError = NULL, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: id },
      AT: { type: sql.NVarChar(sql.MAX), value: accessToken },
      RT: { type: sql.NVarChar(sql.MAX), value: refreshToken },
      TE: { type: sql.DateTime2, value: expiresAt },
    }
  );
}

export async function updateAccountSession(id: number, sessionData: string) {
  await executeNonQuery('UPDATE ChatAccounts SET SessionData = @SD, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
    SD: { type: sql.NVarChar(sql.MAX), value: sessionData },
  });
}

export async function markAccountSynced(id: number) {
  await executeNonQuery('UPDATE ChatAccounts SET LastSyncAt = SYSUTCDATETIME() WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });
}

/** Ngắt kết nối: xoá token/phiên nhưng GIỮ lịch sử tin nhắn & danh bạ. */
export async function disconnectAccount(id: number) {
  await executeNonQuery(
    `UPDATE ChatAccounts SET IsActive = 0, Status = 'disconnected', AccessToken = NULL, RefreshToken = NULL,
       SessionData = NULL, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
    { Id: { type: sql.Int, value: id } }
  );
  emitChat({ type: 'account', accountId: id, status: 'disconnected' });
}

/**
 * Xoá lịch sử tin nhắn + hội thoại + danh bạ của 1 tài khoản (dùng khi ngắt kết nối).
 * Đơn chat (ChatOrders) được GIỮ, chỉ bỏ liên kết ThreadId/ContactId.
 */
export async function purgeAccountData(id: number): Promise<{ threads: number; contacts: number }> {
  const rows = await executeQuery<{ Threads: number; Contacts: number }>(
    `SET XACT_ABORT ON;
     BEGIN TRAN;
       UPDATE o SET ThreadId = NULL FROM ChatOrders o JOIN ChatThreads t ON t.Id = o.ThreadId WHERE t.AccountId = @Id;
       UPDATE o SET ContactId = NULL FROM ChatOrders o JOIN ChatContacts c ON c.Id = o.ContactId WHERE c.AccountId = @Id;
       DELETE FROM ChatThreads WHERE AccountId = @Id; -- ChatMessages xoá theo CASCADE
       DECLARE @Th INT = @@ROWCOUNT;
       DELETE FROM ChatContacts WHERE AccountId = @Id;
       DECLARE @Ct INT = @@ROWCOUNT;
     COMMIT;
     SELECT @Th AS Threads, @Ct AS Contacts;`,
    { Id: { type: sql.Int, value: id } }
  );
  emitChat({ type: 'account', accountId: id, status: 'disconnected' });
  return { threads: rows[0]?.Threads ?? 0, contacts: rows[0]?.Contacts ?? 0 };
}

// ───────────────────────── Contacts ─────────────────────────

export interface ContactInput {
  accountId: number;
  channel: ChatChannel;
  platformUserId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  phone?: string | null;
  isFriend?: boolean;
}

export function normalizePhone(p?: string | null): string | null {
  if (!p) return null;
  let s = String(p).replace(/[^\d+]/g, '');
  if (s.startsWith('+84')) s = '0' + s.slice(3);
  else if (s.startsWith('84') && s.length === 11) s = '0' + s.slice(2);
  return s.length >= 9 ? s : null;
}

export async function upsertContact(c: ContactInput): Promise<number> {
  const phone = normalizePhone(c.phone);
  const params = {
    A: { type: sql.Int, value: c.accountId },
    C: { type: sql.VarChar(20), value: c.channel },
    P: { type: sql.NVarChar(100), value: c.platformUserId },
    N: { type: sql.NVarChar(255), value: c.displayName || null },
    Av: { type: sql.NVarChar(1000), value: c.avatarUrl || null },
    Ph: { type: sql.NVarChar(20), value: phone },
    F: { type: sql.Bit, value: c.isFriend === undefined ? null : c.isFriend },
  };
  const upd = async () =>
    executeScalar<number>(
      `UPDATE ChatContacts SET
         DisplayName = COALESCE(@N, DisplayName), AvatarUrl = COALESCE(@Av, AvatarUrl),
         Phone = COALESCE(@Ph, Phone), IsFriend = COALESCE(@F, IsFriend), UpdatedAt = SYSUTCDATETIME()
       OUTPUT INSERTED.Id
       WHERE AccountId = @A AND PlatformUserId = @P`,
      params
    );
  let id = await upd();
  if (!id) {
    try {
      id = await executeScalar<number>(
        `INSERT INTO ChatContacts (AccountId, Channel, PlatformUserId, DisplayName, AvatarUrl, Phone, IsFriend)
         OUTPUT INSERTED.Id VALUES (@A, @C, @P, @N, @Av, @Ph, COALESCE(@F, 0))`,
        params
      );
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      id = await upd();
    }
  }
  // Tự liên kết khách hàng theo SĐT nếu chưa liên kết
  if (id && phone) {
    await executeNonQuery(
      `UPDATE ChatContacts SET CustomerId = (SELECT TOP 1 Id FROM Customers WHERE Phone = @Ph)
       WHERE Id = @Id AND CustomerId IS NULL`,
      { Id: { type: sql.Int, value: id }, Ph: { type: sql.NVarChar(20), value: phone } }
    );
  }
  return id as number;
}

// ───────────────────────── Threads & Messages ─────────────────────────

async function ensureThread(accountId: number, channel: ChatChannel, platformThreadId: string, contactId: number) {
  const params = {
    A: { type: sql.Int, value: accountId },
    C: { type: sql.VarChar(20), value: channel },
    P: { type: sql.NVarChar(100), value: platformThreadId },
    Ct: { type: sql.Int, value: contactId },
  };
  const find = () =>
    executeScalar<number>('SELECT Id FROM ChatThreads WHERE AccountId = @A AND PlatformThreadId = @P', params);
  let id = await find();
  if (id) return id;
  try {
    id = await executeScalar<number>(
      `INSERT INTO ChatThreads (AccountId, ContactId, Channel, PlatformThreadId) OUTPUT INSERTED.Id VALUES (@A, @Ct, @C, @P)`,
      params
    );
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    id = await find();
  }
  return id as number;
}

export function previewOf(msgType: MsgType, content?: string | null) {
  if (content && content.trim()) return content.trim().slice(0, 480);
  switch (msgType) {
    case 'image':
      return '[Hình ảnh]';
    case 'sticker':
      return '[Sticker]';
    case 'file':
      return '[Tệp đính kèm]';
    case 'call':
      return '[Cuộc gọi]';
    default:
      return '[Tin nhắn]';
  }
}

export interface Attachment {
  type: 'image' | 'file' | 'sticker' | 'video' | 'audio' | 'link';
  url: string;
  name?: string;
  thumb?: string;
}

export interface SaveMessageInput {
  accountId: number;
  channel: ChatChannel;
  /** ID người dùng phía nền tảng (khách) = ID cuộc hội thoại 1-1 */
  platformUserId: string;
  contactName?: string | null;
  contactAvatar?: string | null;
  platformMsgId?: string | null;
  direction: 'in' | 'out';
  msgType?: MsgType;
  content?: string | null;
  attachments?: Attachment[] | null;
  senderName?: string | null;
  sentBy?: string | null;
  sentAt?: Date;
  /** true khi đồng bộ lịch sử: không tăng số chưa đọc */
  historical?: boolean;
}

export async function saveMessage(m: SaveMessageInput): Promise<{ threadId: number; messageId: number; inserted: boolean }> {
  const contactId = await upsertContact({
    accountId: m.accountId,
    channel: m.channel,
    platformUserId: m.platformUserId,
    displayName: m.contactName,
    avatarUrl: m.contactAvatar,
  });
  const threadId = await ensureThread(m.accountId, m.channel, m.platformUserId, contactId);
  const msgType: MsgType = m.msgType || 'text';
  const sentAt = m.sentAt && !isNaN(m.sentAt.getTime()) ? m.sentAt : new Date();
  const params = {
    T: { type: sql.Int, value: threadId },
    PM: { type: sql.NVarChar(200), value: m.platformMsgId || null },
    D: { type: sql.VarChar(5), value: m.direction },
    MT: { type: sql.VarChar(20), value: msgType },
    Co: { type: sql.NVarChar(sql.MAX), value: m.content ?? null },
    At: { type: sql.NVarChar(sql.MAX), value: m.attachments && m.attachments.length ? JSON.stringify(m.attachments) : null },
    SN: { type: sql.NVarChar(255), value: m.senderName || null },
    SB: { type: sql.NVarChar(100), value: m.sentBy || null },
    SA: { type: sql.DateTime2, value: sentAt },
  };

  let messageId: number | null = null;
  let inserted = false;
  try {
    messageId = await executeScalar<number>(
      `INSERT INTO ChatMessages (ThreadId, PlatformMsgId, Direction, MsgType, Content, Attachments, SenderName, SentBy, SentAt)
       OUTPUT INSERTED.Id VALUES (@T, @PM, @D, @MT, @Co, @At, @SN, @SB, @SA)`,
      params
    );
    inserted = true;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Tin đã có (webhook echo đến trước/sau) → chỉ bổ sung người gửi
    messageId = await executeScalar<number>(
      `UPDATE ChatMessages SET SentBy = COALESCE(@SB, SentBy) OUTPUT INSERTED.Id
       WHERE ThreadId = @T AND PlatformMsgId = @PM`,
      params
    );
  }

  if (inserted) {
    await executeNonQuery(
      `UPDATE ChatThreads SET
         LastMessage    = CASE WHEN LastMessageAt IS NULL OR @SA >= LastMessageAt THEN @Pv ELSE LastMessage END,
         LastDirection  = CASE WHEN LastMessageAt IS NULL OR @SA >= LastMessageAt THEN @D ELSE LastDirection END,
         LastMessageAt  = CASE WHEN LastMessageAt IS NULL OR @SA >= LastMessageAt THEN @SA ELSE LastMessageAt END,
         UnreadCount    = CASE WHEN @Unread = 1 THEN UnreadCount + 1 WHEN @D = 'out' AND @Hist = 0 THEN 0 ELSE UnreadCount END,
         Status         = CASE WHEN @Unread = 1 THEN 'open' ELSE Status END,
         UpdatedAt      = SYSUTCDATETIME()
       WHERE Id = @T`,
      {
        T: { type: sql.Int, value: threadId },
        SA: { type: sql.DateTime2, value: sentAt },
        D: { type: sql.VarChar(5), value: m.direction },
        Pv: { type: sql.NVarChar(500), value: previewOf(msgType, m.content) },
        Unread: { type: sql.Bit, value: m.direction === 'in' && !m.historical },
        Hist: { type: sql.Bit, value: !!m.historical },
      }
    );
    if (!m.historical) {
      emitChat({ type: 'message', threadId, messageId: Number(messageId), direction: m.direction, msgType });
    }
  }
  return { threadId, messageId: Number(messageId), inserted };
}

export async function getThreadContext(threadId: number) {
  const rows = await executeQuery<any>(
    `SELECT t.*, c.PlatformUserId, c.DisplayName, c.AvatarUrl AS ContactAvatar, c.Phone AS ContactPhone, c.CustomerId,
            a.Channel AS AccountChannel, a.ExternalId AS AccountExternalId, a.Name AS AccountName, a.AvatarUrl AS AccountAvatar
     FROM ChatThreads t
     JOIN ChatAccounts a ON a.Id = t.AccountId
     LEFT JOIN ChatContacts c ON c.Id = t.ContactId
     WHERE t.Id = @Id`,
    { Id: { type: sql.Int, value: threadId } }
  );
  return rows[0] || null;
}

/** Mở (hoặc tạo) hội thoại cho 1 liên hệ trong danh bạ — dùng để nhắn chủ động. */
export async function openThreadForContact(contactId: number): Promise<number> {
  const rows = await executeQuery<any>('SELECT Id, AccountId, Channel, PlatformUserId FROM ChatContacts WHERE Id = @Id', {
    Id: { type: sql.Int, value: contactId },
  });
  const c = rows[0];
  if (!c) throw new Error('Không tìm thấy liên hệ');
  return ensureThread(c.AccountId, c.Channel, c.PlatformUserId, c.Id);
}
