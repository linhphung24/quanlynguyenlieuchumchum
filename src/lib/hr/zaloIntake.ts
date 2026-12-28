/**
 * Bot Zalo nhận đơn từ: nhân viên nhắc tên bot (@) trong nhóm Công & Lương → AI đọc → tạo đơn từ CHỜ DUYỆT.
 * Bot RIÊNG với bot cảnh báo tồn kho (mỗi bot chỉ có 1 webhook). Zalo chỉ gửi tin nhắc tên bot hoặc trả lời tin của bot.
 * Không chắc → trạng thái 'review' để quản lý xem ở trang Đơn từ.
 * Thiết kế: docs/superpowers/specs/2026-12-28-ai-doc-tin-nhom-zalo-tao-don-design.md
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { callAI, parseJsonLoose } from '@/lib/ai/client';
import { getAiSettings } from '@/lib/ai/settings';
import { maskPhones } from '@/lib/ai/chatAssist';
import { ensureHrSchema, parseJson } from './schema';
import { getEmployee, listEmployees } from './config';
import { approverIds, createRequest, getRequest, leaveBalance, workingDates } from './requests';
import type { HrRequest, RequestType } from './requestTypes';
import { notifyHrUsers } from './push';
import { INTAKE_RULES, IntakeItem, IntakeParsed, normalizeParsed, reviewReason, stripMention } from './zaloIntakeParse';
import { vnDateStr, vnTimeStr, weekdayOf } from './time';

export const INTAKE_ACTOR = 'Bot Zalo';

export interface IntakeConfig {
  enabled: boolean;
  /** `chat.id` của nhóm được nhận đơn (nhóm khác bị bỏ qua). */
  chatId: string;
  /** Bot trả lời vào nhóm. */
  reply: boolean;
}

export type IntakeStatus = 'processing' | 'created' | 'review' | 'ignored' | 'dismissed';

export interface IntakeRow {
  Id: number;
  SenderName: string;
  UserId: number | null;
  UserName: string | null;
  Content: string;
  SentAt: string;
  Status: IntakeStatus;
  Note: string;
  RequestIds: number[];
  /** Điền sẵn form tạo đơn hộ. */
  Preset: Record<string, unknown> | null;
  HandledBy: string | null;
}

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const int = (value: number | null) => ({ type: sql.Int, value });
const nv = (len: number, value: string | null) => ({ type: sql.NVarChar(len), value: value === null ? null : value.slice(0, len) });

let ready: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = ensureHrSchema()
      .then(() =>
        executeNonQuery(`
      IF OBJECT_ID('HrZaloBotMembers') IS NULL
        CREATE TABLE HrZaloBotMembers (
          ZaloUid VARCHAR(100) NOT NULL PRIMARY KEY,
          ZaloName NVARCHAR(200) NOT NULL,
          UserId INT NULL,
          Ignored BIT NOT NULL CONSTRAINT DF_HrZaloBotMembers_Ignored DEFAULT 0,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('HrZaloBotIntake') IS NULL
      BEGIN
        CREATE TABLE HrZaloBotIntake (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          MsgId VARCHAR(100) NOT NULL,
          ChatId VARCHAR(100) NOT NULL,
          ZaloUid VARCHAR(100) NOT NULL,
          SenderName NVARCHAR(200) NOT NULL,
          Content NVARCHAR(2000) NOT NULL,
          SentAt DATETIME2 NOT NULL,
          Status VARCHAR(12) NOT NULL,
          Parsed NVARCHAR(MAX) NULL,
          Note NVARCHAR(500) NULL,
          RequestIds NVARCHAR(200) NULL,
          Asked BIT NOT NULL CONSTRAINT DF_HrZaloBotIntake_Asked DEFAULT 0,
          HandledBy NVARCHAR(100) NULL,
          HandledAt DATETIME2 NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrZaloBotIntake_At DEFAULT SYSUTCDATETIME()
        );
        CREATE UNIQUE INDEX UX_HrZaloBotIntake_Msg ON HrZaloBotIntake (MsgId);
      END`)
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready as Promise<void>;
}

// ───────────────────────── Cấu hình ─────────────────────────

async function readKey<T>(key: string, fallback: T): Promise<T> {
  await ensureSchema();
  const rows = await executeQuery<any>('SELECT Value FROM HrSettings WHERE [Key] = @K', { K: { type: sql.VarChar(50), value: key } });
  return parseJson<T>(rows[0]?.Value, fallback);
}

async function writeKey(key: string, value: unknown, by: string) {
  await executeNonQuery(
    `UPDATE HrSettings SET Value = @V, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = @K;
     IF @@ROWCOUNT = 0 INSERT INTO HrSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES (@K, @V, @By, SYSUTCDATETIME());`,
    { K: { type: sql.VarChar(50), value: key }, V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(value) }, By: nv(100, by) }
  );
}

export async function getIntakeConfig(): Promise<IntakeConfig> {
  const r = await readKey<any>('zalo_intake', null);
  return { enabled: !!r?.enabled, chatId: String(r?.chatId || ''), reply: r?.reply === undefined ? true : !!r.reply };
}

export async function saveIntakeConfig(input: any, actor: string): Promise<IntakeConfig> {
  const cfg: IntakeConfig = { enabled: !!input?.enabled, chatId: String(input?.chatId || '').slice(0, 100), reply: !!input?.reply };
  if (cfg.chatId && !(await seenGroups()).some((x) => x.chatId === cfg.chatId)) throw httpError('Nhóm không có trong danh sách — tải lại trang rồi chọn lại');
  if (cfg.enabled) {
    if (!(await getBot())) throw httpError('Kết nối bot trước');
    if (!cfg.chatId) throw httpError('Chọn nhóm nhận đơn');
    const ai = await getAiSettings();
    if (!ai.enabled || !ai.apiKey) throw httpError('Trợ lý AI đang tắt hoặc chưa có khoá — bật ở Cài đặt kênh chat → Trợ lý AI trước');
  }
  await writeKey('zalo_intake', cfg, actor);
  await logAudit(actor, actor, 'update', 'HrZaloBotIntake', 'zalo_intake', JSON.stringify(cfg));
  return cfg;
}

// ───────────────────────── Bot ─────────────────────────

interface BotInfo {
  token: string;
  /** Zalo gửi kèm ở header `X-Bot-Api-Secret-Token`. */
  secret: string;
  id: string;
  name: string;
  connectedAt: string;
  webhook: { ok: boolean; message: string };
}

const getBot = () => readKey<BotInfo | null>('zalo_intake_bot', null);

/** Thông tin bot cho giao diện (không có token / khoá). */
export async function publicBot() {
  const b = await getBot();
  return b ? { name: b.name, connectedAt: b.connectedAt, webhook: b.webhook } : null;
}

async function botApi(token: string, method: string, body: Record<string, unknown> = {}): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${process.env.ZALO_BOT_API || 'https://bot-api.zaloplatforms.com'}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    });
  } catch {
    // Không đưa lỗi gốc ra ngoài: có thể chứa URL kèm token
    throw httpError('Không kết nối được máy chủ Zalo Bot', 502);
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw httpError(`Zalo Bot báo lỗi: ${data?.description || data?.message || `HTTP ${res.status}`}`, 502);
  return data.result;
}

/** Kiểm tra token rồi đăng ký webhook. `baseUrl` = địa chỉ công khai của server này. */
export async function connectBot(tokenInput: string, baseUrl: string, actor: string) {
  await ensureSchema();
  const token = String(tokenInput || '').trim();
  if (!/^\d+:[\w-]{10,}$/.test(token)) throw httpError('Bot Token không đúng dạng (VD 123456789:abcXYZ...)');
  const alert = await executeQuery<any>('SELECT BotToken FROM ZaloNotificationConfigs').catch(() => [] as any[]);
  if (alert.some((r) => String(r.BotToken || '').trim() === token)) {
    throw httpError('Đây là bot đang gửi cảnh báo tồn kho. Tạo 1 bot khác, vì mỗi bot chỉ nhận tin về 1 nơi');
  }
  const me = await botApi(token, 'getMe');
  if (me?.can_join_groups === false) throw httpError('Zalo chưa cho bot này vào nhóm');
  const prev = await getBot();
  const bot: BotInfo = {
    token,
    secret: randomBytes(32).toString('hex'),
    id: String(me?.id || ''),
    name: String(me?.display_name || me?.account_name || 'Bot'),
    connectedAt: new Date().toISOString(),
    webhook: { ok: false, message: '' },
  };
  // Lưu khoá trước: Zalo gọi thử webhook ngay trong lúc đăng ký
  await writeKey('zalo_intake_bot', bot, actor);
  try {
    const r = await botApi(token, 'setWebhook', { url: `${baseUrl.replace(/\/+$/, '')}/api/hr/zalo-bot/webhook`, secret_token: bot.secret });
    const v = r?.verification;
    bot.webhook = { ok: v ? !!v.ok : true, message: v && !v.ok ? String(v.hint || v.outcome || 'Zalo không gọi được server') : '' };
  } catch (e) {
    await writeKey('zalo_intake_bot', prev, actor);
    throw e;
  }
  await writeKey('zalo_intake_bot', bot, actor);
  // Bot khác → mã nhóm / mã người dùng cũng khác
  if (prev && prev.id !== bot.id) {
    await writeKey('zalo_intake_groups', [], actor);
    await writeKey('zalo_intake', { ...(await getIntakeConfig()), enabled: false, chatId: '' }, actor);
    await executeNonQuery('DELETE FROM HrZaloBotMembers');
  }
  await logAudit(actor, actor, 'update', 'HrZaloBotIntake', 'bot', `Kết nối ${bot.name}`);
  return publicBot();
}

export async function verifyBotSecret(header: string | null): Promise<boolean> {
  const secret = (await getBot())?.secret;
  if (!secret || !header) return false;
  const h = (x: string) => createHash('sha256').update(x).digest();
  return timingSafeEqual(h(secret), h(header));
}

// ───────────────────────── Nhóm + thành viên ─────────────────────────

/** Zalo không cho biết tên nhóm → nhận diện bằng tin gần nhất. */
export interface SeenGroup {
  chatId: string;
  lastSender: string;
  lastText: string;
  at: string;
}

export const seenGroups = () => readKey<SeenGroup[]>('zalo_intake_groups', []);

async function rememberGroup(m: BotMessage) {
  const rest = (await seenGroups()).filter((x) => x.chatId !== m.chatId);
  await writeKey('zalo_intake_groups', [{ chatId: m.chatId, lastSender: m.senderName, lastText: m.content.slice(0, 80), at: m.sentAt.toISOString() }, ...rest].slice(0, 20), INTAKE_ACTOR);
}

export interface IntakeMember {
  ZaloUid: string;
  ZaloName: string;
  UserId: number | null;
  Ignored: boolean;
}

const uidParam = (v: string) => ({ type: sql.VarChar(100), value: v.slice(0, 100) });

async function upsertMember(uid: string, name: string) {
  await executeNonQuery(
    `UPDATE HrZaloBotMembers SET ZaloName = CASE WHEN @N = '' THEN ZaloName ELSE @N END WHERE ZaloUid = @Z;
     IF @@ROWCOUNT = 0 INSERT INTO HrZaloBotMembers (ZaloUid, ZaloName) VALUES (@Z, @N);`,
    { Z: uidParam(uid), N: nv(200, name) }
  );
}

export async function listMembers(): Promise<IntakeMember[]> {
  await ensureSchema();
  const rows = await executeQuery<any>('SELECT ZaloUid, ZaloName, UserId, Ignored FROM HrZaloBotMembers ORDER BY ZaloName');
  return rows.map((r) => ({ ZaloUid: r.ZaloUid, ZaloName: r.ZaloName || r.ZaloUid, UserId: r.UserId ? Number(r.UserId) : null, Ignored: !!r.Ignored }));
}

export async function mapMember(uid: string, userId: number | null, ignored: boolean, actor: string) {
  await ensureSchema();
  if (userId && !(await getEmployee(userId))?.Enabled) throw httpError('Nhân viên chưa được bật chấm công');
  const rows = await executeQuery<any>(
    `UPDATE HrZaloBotMembers SET UserId = @U, Ignored = @I, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() OUTPUT inserted.ZaloName WHERE ZaloUid = @Z`,
    { U: int(ignored ? null : userId), I: { type: sql.Bit, value: ignored }, By: nv(100, actor), Z: uidParam(uid) }
  );
  if (!rows[0]) throw httpError('Không tìm thấy thành viên', 404);
  await logAudit(actor, actor, 'update', 'HrZaloMember', uid, `${rows[0].ZaloName} → ${ignored ? 'bỏ qua' : userId ? `nhân viên #${userId}` : 'chưa gắn'}`);
}

// ───────────────────────── AI đọc tin ─────────────────────────

const WEEKDAYS = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

async function readMessage(content: string, sentAt: Date, user: string): Promise<IntakeParsed> {
  const mask = (await getAiSettings()).maskPhone ? maskPhones : (x: string) => x;
  const date = vnDateStr(sentAt);
  const r = await callAI({
    feature: 'hr_zalo_intake',
    user,
    json: true,
    temperature: 0.1,
    maxTokens: 700,
    messages: [
      { role: 'system', content: INTAKE_RULES },
      {
        role: 'user',
        content:
          `Lúc gửi tin: ${WEEKDAYS[weekdayOf(date)]}, ${date} ${vnTimeStr(sentAt)} (giờ Việt Nam)\n\n` +
          `Tin của người gửi:\n"""\n${mask(content.slice(0, 2000))}\n"""`,
      },
    ],
  });
  const j = parseJsonLoose<any>(r.content);
  if (!j || typeof j !== 'object') throw new Error('AI trả về dữ liệu không đọc được');
  return normalizeParsed(j);
}

/** Thử đọc 1 câu, không ghi gì. */
export async function testRead(text: string, actor: string) {
  const content = String(text || '').trim();
  if (!content) throw httpError('Nhập nội dung tin cần thử');
  const parsed = await readMessage(content, new Date(), actor);
  return { parsed, review: parsed.isRequest ? reviewReason(parsed, vnDateStr())?.why || null : null };
}

// ───────────────────────── Tạo đơn ─────────────────────────

const NO_REASON = 'Xin nghỉ qua nhóm Zalo';

function toInput(i: IntakeItem, content: string): Record<string, unknown> & { Type: RequestType } {
  const quote = `(tin nhóm Zalo: "${content.replace(/\s+/g, ' ').slice(0, 250)}")`;
  const base = { FromDate: i.from, ToDate: i.to, Reason: `${i.reason || (i.kind === 'day_off' ? NO_REASON : 'Báo qua nhóm Zalo')} ${quote}` };
  switch (i.kind) {
    case 'business':
      return { ...base, Type: 'business', HalfDay: i.halfDay };
    case 'late':
    case 'early':
      return { ...base, Type: 'late_early', PunchKind: i.kind === 'early' ? 'out' : 'in', Minutes: i.minutes };
    case 'missing_in':
    case 'missing_out':
      return { ...base, Type: 'missing_punch', PunchKind: i.kind === 'missing_out' ? 'out' : 'in', PunchTime: i.time };
    case 'overtime':
      return { ...base, Type: 'overtime', OtFrom: i.otFrom, OtTo: i.otTo };
    case 'shift_change':
      return { ...base, Type: 'shift_change' };
    default:
      return { ...base, Type: i.unpaid ? 'unpaid' : 'leave', HalfDay: i.halfDay };
  }
}

/** Đủ phép năm thì giữ "Nghỉ phép năm", không thì "Nghỉ không lương". */
async function pickLeaveType(userId: number, input: { Type: RequestType } & Record<string, any>) {
  if (input.Type !== 'leave') return;
  const from = input.FromDate as string;
  const bal = await leaveBalance(userId, Number(from.slice(0, 4)));
  const days = input.HalfDay && from === input.ToDate ? 0.5 : (await workingDates(userId, from, input.ToDate)).length;
  if (!bal.eligible || days > bal.remaining) input.Type = 'unpaid';
}

/** `createRequest` chỉ chặn trùng đơn theo ngày; đi muộn / quên chấm / làm thêm giờ kiểm tra ở đây. */
async function assertNoSame(userId: number, input: Record<string, any>) {
  if (!['late_early', 'missing_punch', 'overtime'].includes(input.Type)) return;
  const rows = await executeQuery<any>(
    `SELECT TOP 1 Id FROM HrRequests WHERE UserId = @U AND Type = @Ty AND FromDate = @F AND ISNULL(PunchKind, '') = @K AND Status IN ('pending','approved')`,
    { U: int(userId), Ty: { type: sql.VarChar(20), value: input.Type }, F: { type: sql.Date, value: input.FromDate }, K: { type: sql.VarChar(5), value: input.PunchKind || '' } }
  );
  if (rows[0]) throw httpError(`Đã có đơn cùng loại ngày này (#${rows[0].Id})`);
}

async function finish(id: number, status: IntakeStatus, note: string, parsed: IntakeParsed | null, requestIds: number[] = []) {
  await executeNonQuery('UPDATE HrZaloBotIntake SET Status = @S, Note = @N, Parsed = @P, RequestIds = @R WHERE Id = @Id', {
    S: { type: sql.VarChar(12), value: status },
    N: nv(500, note),
    P: { type: sql.NVarChar(sql.MAX), value: parsed ? JSON.stringify(parsed) : null },
    R: nv(200, requestIds.length ? JSON.stringify(requestIds) : null),
    Id: int(id),
  });
}

const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function replyText(list: HrRequest[]): string {
  const lines = list.map((r) => {
    const range = r.FromDate === r.ToDate ? dmy(r.FromDate) : `${dmy(r.FromDate)} - ${dmy(r.ToDate)}`;
    const extra = r.HalfDay ? ' (nửa ngày)' : '';
    return `${r.TypeLabel} ngày ${range}${extra}`;
  });
  return `Đã ghi nhận đơn của ${list[0].UserName}: ${lines.join('; ')}. Đơn đang chờ duyệt.`;
}

export interface BotMessage {
  msgId: string;
  chatId: string;
  zaloUid: string;
  senderName: string;
  /** Đã bỏ "@Tên bot". */
  content: string;
  mentioned: boolean;
  sentAt: Date;
  /** Zalo không đưa nội dung (tin thoại, tài khoản đặc biệt) → quản lý tự xem trong nhóm. */
  unreadable: boolean;
}

const HELP = 'Mình nhận tin xin nghỉ, đi muộn, về sớm, quên chấm công, làm thêm giờ, đi công tác. VD: "mai em xin nghỉ, nhà có việc".';

async function processMessage(m: BotMessage) {
  await rememberGroup(m);
  const cfg = await getIntakeConfig();
  if (!cfg.enabled || cfg.chatId !== m.chatId) return;
  await upsertMember(m.zaloUid, m.senderName);
  const mem = (await executeQuery<any>('SELECT UserId, Ignored FROM HrZaloBotMembers WHERE ZaloUid = @Z', { Z: uidParam(m.zaloUid) }))[0];
  if (mem?.Ignored) return;

  // Giành tin: unique MsgId → Zalo gửi lại cũng chỉ xử lý 1 lần
  const claimed = await executeQuery<any>(
    `INSERT INTO HrZaloBotIntake (MsgId, ChatId, ZaloUid, SenderName, Content, SentAt, Status)
     OUTPUT inserted.Id
     SELECT @M, @C, @Z, @N, @T, @S, 'processing' WHERE NOT EXISTS (SELECT 1 FROM HrZaloBotIntake WHERE MsgId = @M)`,
    { M: uidParam(m.msgId), C: uidParam(m.chatId), Z: uidParam(m.zaloUid), N: nv(200, m.senderName), T: nv(2000, m.content), S: { type: sql.DateTime2, value: m.sentAt } }
  );
  if (!claimed[0]) return;
  const id = Number(claimed[0].Id);

  let parsed: IntakeParsed | null = null;
  const created: HrRequest[] = [];
  let answer = '';
  const review = async (note: string, ask?: string) => {
    answer = ask
      ? `${m.senderName} ơi, bạn cho mình biết thêm ${ask} nhé. Nhắc tên mình và nhắn lại cả câu.`
      : `Đã nhận tin của ${m.senderName}. Quản lý sẽ xem lại rồi tạo đơn.`;
    await finish(id, 'review', note, parsed, created.map((r) => r.Id));
    if (ask) await executeNonQuery('UPDATE HrZaloBotIntake SET Asked = 1 WHERE Id = @Id', { Id: int(id) });
    void approverIds(0)
      .then((ids) => notifyHrUsers(ids, 'Tin xin phép trong nhóm Zalo cần xem', `${m.senderName}: ${m.content.slice(0, 120)}`, { hr: 'approvals' }))
      .catch(() => {});
  };

  try {
    if (m.unreadable) await review('Zalo không gửi nội dung tin này cho bot — mở nhóm để xem');
    else {
      parsed = await readMessage(m.content, m.sentAt, INTAKE_ACTOR);
      const why = parsed.isRequest ? reviewReason(parsed, vnDateStr(m.sentAt)) : null;
      const emp = mem?.UserId ? await getEmployee(Number(mem.UserId)) : null;
      if (!parsed.isRequest) {
        await finish(id, 'ignored', parsed.note, parsed);
        // Trả lời tin của bot kiểu "ok cảm ơn" thì im lặng
        if (m.mentioned) answer = HELP;
      } else if (why) await review(why.why, why.ask);
      else if (!emp) await review('Chưa gắn người này với nhân viên nào');
      else {
        const errors: string[] = [];
        for (const item of parsed.items) {
          try {
            const input = toInput(item, m.content);
            await pickLeaveType(emp.UserId, input);
            await assertNoSame(emp.UserId, input);
            created.push(await createRequest(emp.UserId, emp.Name, input, { createdBy: INTAKE_ACTOR }));
          } catch (e) {
            errors.push(`${dmy(item.from)}: ${(e as Error).message}`);
          }
        }
        if (errors.length) await review(errors.join('; '));
        else {
          await finish(id, 'created', '', parsed, created.map((r) => r.Id));
          // Bot đã hỏi lại và người này vừa nhắn đủ → tin thiếu trước đó không cần quản lý xem nữa
          await executeNonQuery(
            `UPDATE HrZaloBotIntake SET Status = 'dismissed', HandledBy = @By, HandledAt = SYSUTCDATETIME()
             WHERE ZaloUid = @Z AND Status = 'review' AND Asked = 1 AND Id < @Id AND SentAt >= DATEADD(HOUR, -12, @S)`,
            { By: nv(100, INTAKE_ACTOR), Z: uidParam(m.zaloUid), Id: int(id), S: { type: sql.DateTime2, value: m.sentAt } }
          );
        }
        if (created.length) answer = replyText(created) + (errors.length ? ' Phần còn lại quản lý sẽ xem.' : '');
      }
    }
  } catch (e) {
    console.error('[hr-zalo-bot] process', e);
    await review(`Lỗi khi AI đọc tin: ${(e as Error).message}`);
  }

  if (answer && cfg.reply) {
    try {
      const bot = await getBot();
      if (bot) await botApi(bot.token, 'sendMessage', { chat_id: m.chatId, text: answer.slice(0, 2000) });
    } catch (e) {
      // Tin đã xử lý xong — chỉ ghi lại việc không trả lời được
      console.error('[hr-zalo-bot] reply', (e as Error).message);
      await executeNonQuery("UPDATE HrZaloBotIntake SET Note = LEFT(ISNULL(Note, '') + @N, 500) WHERE Id = @Id", {
        N: nv(300, ` Bot không trả lời được vào nhóm: ${(e as Error).message}`),
        Id: int(id),
      });
    }
  }
}

const g = globalThis as unknown as { __hrZaloBotQueue?: Promise<void> };

/** Sự kiện webhook của Zalo Bot (đã kiểm tra khoá). Xử lý tuần tự, không ném lỗi. */
export function onBotUpdate(body: any): Promise<void> {
  const event = String(body?.result?.event_name || body?.event_name || '');
  const msg = body?.result?.message || body?.message;
  const run = (g.__hrZaloBotQueue || Promise.resolve())
    .then(async () => {
      if (msg?.chat?.chat_type !== 'GROUP' || !msg.chat.id || !msg.message_id || !msg.from?.id || msg.from.is_bot) return;
      const { content, mentioned } = stripMention(String(msg.text || msg.caption || ''), (await getBot())?.name || '');
      const unreadable = !content && /unsupported|voice/.test(event);
      if (!content && !unreadable) return;
      const at = new Date(Number(msg.date));
      await processMessage({
        msgId: String(msg.message_id),
        chatId: String(msg.chat.id),
        zaloUid: String(msg.from.id),
        senderName: String(msg.from.display_name || 'Thành viên').slice(0, 200),
        content: content || '(Tin không đọc được nội dung)',
        mentioned,
        sentAt: isNaN(at.getTime()) ? new Date() : at,
        unreadable,
      });
    })
    .catch((e) => console.error('[hr-zalo-bot]', e));
  g.__hrZaloBotQueue = run;
  return run;
}

// ───────────────────────── Tin cần xem ─────────────────────────

/** Tin đang xử lý mà server khởi động lại → quá 5 phút coi như cần xem. */
const NEED_REVIEW = "(i.Status = 'review' OR (i.Status = 'processing' AND i.CreatedAt < DATEADD(MINUTE, -5, SYSUTCDATETIME())))";

export async function countIntakeReview(): Promise<number> {
  await ensureSchema();
  return Number((await executeQuery<any>(`SELECT COUNT(*) AS N FROM HrZaloBotIntake i WHERE ${NEED_REVIEW}`))[0]?.N) || 0;
}

export async function listIntake(onlyReview: boolean): Promise<IntakeRow[]> {
  await ensureSchema();
  const rows = await executeQuery<any>(
    `SELECT TOP 200 i.*, m.UserId, COALESCE(NULLIF(u.FullName, ''), u.Username) AS UserName, CASE WHEN ${NEED_REVIEW} THEN 1 ELSE 0 END AS NeedReview
     FROM HrZaloBotIntake i
     LEFT JOIN HrZaloBotMembers m ON m.ZaloUid = i.ZaloUid
     LEFT JOIN Users u ON u.Id = m.UserId
     ${onlyReview ? `WHERE ${NEED_REVIEW}` : ''} ORDER BY i.SentAt DESC`
  );
  return rows.map((r) => {
    const parsed = parseJson<IntakeParsed | null>(r.Parsed, null);
    const item = parsed?.items?.[0];
    const date = vnDateStr(new Date(r.SentAt));
    const usable = item && item.kind !== 'cancel' ? toInput({ ...item, from: item.from || date, to: item.to || item.from || date }, r.Content) : null;
    return {
      Id: Number(r.Id),
      SenderName: r.SenderName,
      UserId: r.UserId ? Number(r.UserId) : null,
      UserName: r.UserName || null,
      Content: r.Content,
      SentAt: new Date(r.SentAt).toISOString(),
      Status: r.NeedReview ? 'review' : r.Status,
      Note: r.Note || (r.Status === 'processing' ? 'Chưa đọc xong (server khởi động lại)' : ''),
      RequestIds: parseJson<number[]>(r.RequestIds, []),
      Preset: usable || { Type: 'leave', FromDate: date, ToDate: date, Reason: `${NO_REASON} (tin nhóm Zalo: "${String(r.Content).slice(0, 250)}")` },
      HandledBy: r.HandledBy || null,
    };
  });
}

/** Quản lý xử lý xong 1 tin: đã tạo đơn (`requestId`) hoặc bỏ qua (null). */
export async function resolveIntake(id: number, requestId: number | null, actor: string) {
  await ensureSchema();
  const req = requestId ? await getRequest(requestId) : null;
  if (requestId && !req) throw httpError('Không tìm thấy đơn', 404);
  const cur = (await executeQuery<any>('SELECT RequestIds, ZaloUid, Parsed FROM HrZaloBotIntake WHERE Id = @Id', { Id: int(id) }))[0];
  if (!cur) throw httpError('Không tìm thấy tin', 404);
  const ids = parseJson<number[]>(cur.RequestIds, []);
  if (requestId) ids.push(requestId);
  const rows = await executeQuery<any>(
    `UPDATE HrZaloBotIntake SET Status = @S, RequestIds = @R, HandledBy = @By, HandledAt = SYSUTCDATETIME() OUTPUT inserted.Id
     WHERE Id = @Id AND Status IN ('review', 'processing')`,
    { S: { type: sql.VarChar(12), value: requestId ? 'created' : 'dismissed' }, R: nv(200, ids.length ? JSON.stringify(ids) : null), By: nv(100, actor), Id: int(id) }
  );
  if (!rows[0]) throw httpError('Tin này đã được xử lý', 409);
  // Người này chưa gắn nhân viên → nhớ luôn theo đơn vừa tạo (trừ tin xin hộ người khác)
  if (req && !parseJson<IntakeParsed | null>(cur.Parsed, null)?.forOther) {
    const mem = (await listMembers()).find((x) => x.ZaloUid === cur.ZaloUid);
    if (mem && !mem.UserId && !mem.Ignored) await mapMember(mem.ZaloUid, req.UserId, false, actor);
  }
  await logAudit(actor, actor, 'update', 'HrZaloBotIntake', String(id), requestId ? `Tạo đơn #${requestId}` : 'Bỏ qua');
}

/** Nhân viên để gắn (đang bật chấm công, chưa nghỉ việc). */
export async function intakeStaff(): Promise<{ UserId: number; Name: string; EmployeeCode: string }[]> {
  const today = vnDateStr();
  return (await listEmployees())
    .filter((e) => e.Enabled && !e.NotStaff && (!e.EndDate || e.EndDate >= today))
    .map((e) => ({ UserId: e.UserId, Name: e.Name, EmployeeCode: e.EmployeeCode }));
}
