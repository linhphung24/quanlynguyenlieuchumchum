/**
 * AI đọc tin xin phép trong nhóm Zalo (nhóm chọn ở Ca làm & Quy định → Quy định) → tạo đơn từ CHỜ DUYỆT.
 * Gọi từ `handleZcaMessage` (tin nhóm mới). Không chắc → trạng thái 'review' để quản lý xem ở trang Đơn từ.
 * Thiết kế: docs/superpowers/specs/2026-12-28-ai-doc-tin-nhom-zalo-tao-don-design.md
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { callAI, parseJsonLoose } from '@/lib/ai/client';
import { getAiSettings } from '@/lib/ai/settings';
import { maskPhones } from '@/lib/ai/chatAssist';
import { ensureHrSchema, parseJson } from './schema';
import { getEmployee, listEmployees } from './config';
import { approverIds, createRequest, getRequest, HrRequest, leaveBalance, RequestType, workingDates } from './requests';
import { notifyHrUsers } from './push';
import { getZaloGroupConfig, listZaloGroups } from './zaloGroup';
import { INTAKE_RULES, IntakeItem, IntakeParsed, mayBeRequest, normalizeParsed, reviewReason } from './zaloIntakeParse';
import { vnDateStr, vnTimeStr, weekdayOf } from './time';

export const INTAKE_ACTOR = 'AI đọc nhóm Zalo';

export interface IntakeConfig {
  enabled: boolean;
  /** ChatThreads.Id của nhóm cần đọc. */
  threadId: number | null;
  /** Trả lời "Đã ghi nhận..." vào nhóm sau khi tạo đơn. */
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
      IF OBJECT_ID('HrZaloMembers') IS NULL
        CREATE TABLE HrZaloMembers (
          AccountId INT NOT NULL,
          ZaloUid VARCHAR(50) NOT NULL,
          ZaloName NVARCHAR(200) NOT NULL,
          UserId INT NULL,
          Ignored BIT NOT NULL CONSTRAINT DF_HrZaloMembers_Ignored DEFAULT 0,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL,
          CONSTRAINT PK_HrZaloMembers PRIMARY KEY (AccountId, ZaloUid)
        );
      IF OBJECT_ID('HrZaloIntake') IS NULL
      BEGIN
        CREATE TABLE HrZaloIntake (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          MessageId BIGINT NOT NULL,
          ThreadId INT NOT NULL,
          AccountId INT NOT NULL,
          ZaloUid VARCHAR(50) NOT NULL,
          SenderName NVARCHAR(200) NOT NULL,
          Content NVARCHAR(2000) NOT NULL,
          SentAt DATETIME2 NOT NULL,
          Status VARCHAR(12) NOT NULL,
          Parsed NVARCHAR(MAX) NULL,
          Note NVARCHAR(500) NULL,
          RequestIds NVARCHAR(200) NULL,
          HandledBy NVARCHAR(100) NULL,
          HandledAt DATETIME2 NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrZaloIntake_At DEFAULT SYSUTCDATETIME()
        );
        CREATE UNIQUE INDEX UX_HrZaloIntake_Message ON HrZaloIntake (MessageId);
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

function normalizeConfig(raw: any): IntakeConfig {
  const tid = Number(raw?.threadId);
  return { enabled: !!raw?.enabled, threadId: Number.isInteger(tid) && tid > 0 ? tid : null, reply: raw?.reply === undefined ? true : !!raw.reply };
}

export async function getIntakeConfig(): Promise<IntakeConfig> {
  await ensureSchema();
  const rows = await executeQuery<any>("SELECT Value FROM HrSettings WHERE [Key] = 'zalo_intake'");
  return normalizeConfig(parseJson(rows[0]?.Value, null));
}

export async function saveIntakeConfig(input: any, actor: string): Promise<IntakeConfig> {
  await ensureSchema();
  const cfg = normalizeConfig(input);
  if (cfg.enabled && !cfg.threadId) throw httpError('Chọn nhóm Zalo cần đọc');
  if (cfg.threadId && !(await listZaloGroups()).some((g) => g.threadId === cfg.threadId)) throw httpError('Nhóm Zalo không còn trong Hộp thư — chọn lại');
  if (cfg.enabled) {
    const ai = await getAiSettings();
    if (!ai.enabled || !ai.apiKey) throw httpError('Trợ lý AI đang tắt hoặc chưa có khoá — bật ở Cài đặt kênh chat → Trợ lý AI trước');
  }
  await executeNonQuery(
    `UPDATE HrSettings SET Value = @V, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = 'zalo_intake';
     IF @@ROWCOUNT = 0 INSERT INTO HrSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('zalo_intake', @V, @By, SYSUTCDATETIME());`,
    { V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(cfg) }, By: nv(100, actor) }
  );
  await logAudit(actor, actor, 'update', 'HrZaloIntake', 'zalo_intake', JSON.stringify(cfg));
  return cfg;
}

// ───────────────────────── Thành viên nhóm ↔ nhân viên ─────────────────────────

export interface IntakeMember {
  ZaloUid: string;
  ZaloName: string;
  UserId: number | null;
  Ignored: boolean;
}

async function threadAccount(threadId: number): Promise<{ accountId: number; platformId: string }> {
  const rows = await executeQuery<any>(
    `SELECT t.AccountId, c.PlatformUserId FROM ChatThreads t JOIN ChatContacts c ON c.Id = t.ContactId WHERE t.Id = @T AND c.PlatformUserId LIKE 'g:%'`,
    { T: int(threadId) }
  );
  if (!rows[0]) throw httpError('Không tìm thấy nhóm Zalo', 404);
  return { accountId: Number(rows[0].AccountId), platformId: rows[0].PlatformUserId };
}

async function upsertMember(accountId: number, uid: string, name: string) {
  await executeNonQuery(
    `UPDATE HrZaloMembers SET ZaloName = CASE WHEN @N = '' THEN ZaloName ELSE @N END WHERE AccountId = @A AND ZaloUid = @Z;
     IF @@ROWCOUNT = 0 INSERT INTO HrZaloMembers (AccountId, ZaloUid, ZaloName) VALUES (@A, @Z, @N);`,
    { A: int(accountId), Z: { type: sql.VarChar(50), value: uid }, N: nv(200, name) }
  );
}

export async function listMembers(threadId: number): Promise<IntakeMember[]> {
  await ensureSchema();
  const { accountId } = await threadAccount(threadId);
  const rows = await executeQuery<any>('SELECT ZaloUid, ZaloName, UserId, Ignored FROM HrZaloMembers WHERE AccountId = @A ORDER BY ZaloName', { A: int(accountId) });
  return rows.map((r) => ({ ZaloUid: r.ZaloUid, ZaloName: r.ZaloName || r.ZaloUid, UserId: r.UserId ? Number(r.UserId) : null, Ignored: !!r.Ignored }));
}

/** Lấy thành viên hiện tại của nhóm từ Zalo. Trả số người. */
export async function syncMembers(threadId: number): Promise<number> {
  await ensureSchema();
  const { accountId, platformId } = await threadAccount(threadId);
  const { listZaloGroupMembers } = await import('@/lib/chat/zaloPersonal');
  const list = await listZaloGroupMembers(accountId, platformId);
  for (const m of list) await upsertMember(accountId, m.uid, m.name);
  return list.length;
}

export async function mapMember(threadId: number, uid: string, userId: number | null, ignored: boolean, actor: string) {
  await ensureSchema();
  const { accountId } = await threadAccount(threadId);
  if (userId && !(await getEmployee(userId))?.Enabled) throw httpError('Nhân viên chưa được bật chấm công');
  const rows = await executeQuery<any>(
    `UPDATE HrZaloMembers SET UserId = @U, Ignored = @I, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() OUTPUT inserted.ZaloName
     WHERE AccountId = @A AND ZaloUid = @Z`,
    { U: int(ignored ? null : userId), I: { type: sql.Bit, value: ignored }, By: nv(100, actor), A: int(accountId), Z: { type: sql.VarChar(50), value: uid } }
  );
  if (!rows[0]) throw httpError('Không tìm thấy thành viên', 404);
  await logAudit(actor, actor, 'update', 'HrZaloMember', uid, `${rows[0].ZaloName} → ${ignored ? 'bỏ qua' : userId ? `nhân viên #${userId}` : 'chưa gắn'}`);
}

// ───────────────────────── AI đọc tin ─────────────────────────

const WEEKDAYS = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

async function readMessage(content: string, sentAt: Date, context: string[], user: string): Promise<IntakeParsed> {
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
          `Tin trước đó (cũ → mới):\n${context.length ? context.map(mask).join('\n') : '(không có)'}\n\n` +
          `Tin cần xét của Người gửi:\n"""\n${mask(content.slice(0, 2000))}\n"""`,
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
  const parsed = await readMessage(content, new Date(), [], actor);
  return {
    keyword: mayBeRequest(content),
    parsed,
    review: parsed.isRequest ? reviewReason(parsed, vnDateStr()) : null,
  };
}

/** Tin trước đó trong nhóm (3 giờ, tối đa 5), không gửi tên người cho AI. */
async function contextOf(threadId: number, messageId: number, senderName: string, sentAt: Date): Promise<string[]> {
  const rows = await executeQuery<any>(
    `SELECT TOP 5 SenderName, Direction, Content FROM ChatMessages
     WHERE ThreadId = @T AND Id <> @M AND Content IS NOT NULL AND SentAt <= @S AND SentAt >= DATEADD(HOUR, -3, @S) ORDER BY SentAt DESC`,
    { T: int(threadId), M: { type: sql.BigInt, value: messageId }, S: { type: sql.DateTime2, value: sentAt } }
  );
  return rows
    .reverse()
    .map((r) => `${r.Direction === 'out' ? 'Quản lý' : r.SenderName === senderName ? 'Người gửi' : 'Người khác'}: ${String(r.Content).slice(0, 300)}`);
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
  await executeNonQuery('UPDATE HrZaloIntake SET Status = @S, Note = @N, Parsed = @P, RequestIds = @R WHERE Id = @Id', {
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

export interface GroupMessage {
  accountId: number;
  threadId: number;
  messageId: number;
  zaloUid: string;
  senderName: string;
  content: string;
  sentAt: Date;
}

async function processMessage(m: GroupMessage) {
  const cfg = await getIntakeConfig();
  if (!cfg.enabled || cfg.threadId !== m.threadId || !m.zaloUid) return;
  await upsertMember(m.accountId, m.zaloUid, m.senderName);
  if (!mayBeRequest(m.content)) return;

  const mem = (
    await executeQuery<any>('SELECT UserId, Ignored FROM HrZaloMembers WHERE AccountId = @A AND ZaloUid = @Z', {
      A: int(m.accountId),
      Z: { type: sql.VarChar(50), value: m.zaloUid },
    })
  )[0];
  if (mem?.Ignored) return;

  // Giành tin: unique MessageId → 1 tin chỉ xử lý 1 lần
  const claimed = await executeQuery<any>(
    `INSERT INTO HrZaloIntake (MessageId, ThreadId, AccountId, ZaloUid, SenderName, Content, SentAt, Status)
     OUTPUT inserted.Id
     SELECT @M, @T, @A, @Z, @N, @C, @S, 'processing' WHERE NOT EXISTS (SELECT 1 FROM HrZaloIntake WHERE MessageId = @M)`,
    {
      M: { type: sql.BigInt, value: m.messageId },
      T: int(m.threadId),
      A: int(m.accountId),
      Z: { type: sql.VarChar(50), value: m.zaloUid },
      N: nv(200, m.senderName),
      C: nv(2000, m.content),
      S: { type: sql.DateTime2, value: m.sentAt },
    }
  );
  if (!claimed[0]) return;
  const id = Number(claimed[0].Id);

  let parsed: IntakeParsed | null = null;
  const created: HrRequest[] = [];
  const review = async (note: string) => {
    await finish(id, 'review', note, parsed, created.map((r) => r.Id));
    void approverIds(0)
      .then((ids) => notifyHrUsers(ids, 'Tin xin phép trong nhóm Zalo cần xem', `${m.senderName}: ${m.content.slice(0, 120)}`, { hr: 'approvals' }))
      .catch(() => {});
  };

  try {
    parsed = await readMessage(m.content, m.sentAt, await contextOf(m.threadId, m.messageId, m.senderName, m.sentAt), INTAKE_ACTOR);
    if (!parsed.isRequest) return await finish(id, 'ignored', parsed.note, parsed);
    const why = reviewReason(parsed, vnDateStr(m.sentAt));
    if (why) return await review(why);
    const emp = mem?.UserId ? await getEmployee(Number(mem.UserId)) : null;
    if (!emp) return await review('Chưa gắn người này với nhân viên nào');

    const errors: string[] = [];
    for (const item of parsed.items) {
      try {
        const input = toInput(item, m.content);
        await pickLeaveType(emp.UserId, input);
        await assertNoSame(emp.UserId, input);
        const g = await getZaloGroupConfig();
        created.push(
          await createRequest(emp.UserId, emp.Name, input, {
            createdBy: INTAKE_ACTOR,
            skipGroupNotice: cfg.reply && g.threadId === m.threadId,
          })
        );
      } catch (e) {
        errors.push(`${dmy(item.from)}: ${(e as Error).message}`);
      }
    }
    if (errors.length) await review(errors.join('; '));
    else await finish(id, 'created', '', parsed, created.map((r) => r.Id));
  } catch (e) {
    console.error('[hr-zalo-intake] process', e);
    await review(`Lỗi khi AI đọc tin: ${(e as Error).message}`);
  }

  if (created.length && cfg.reply) {
    try {
      const { sendTextToThread } = await import('@/lib/chat/send');
      await sendTextToThread(m.threadId, replyText(created), 'Nhân sự (tự động)');
    } catch (e) {
      // Đơn đã tạo — chỉ ghi lại việc không trả lời được
      console.error('[hr-zalo-intake] reply', e);
      await executeNonQuery("UPDATE HrZaloIntake SET Note = LEFT(ISNULL(Note, '') + @N, 500) WHERE Id = @Id", {
        N: nv(300, ` Không trả lời được vào nhóm: ${(e as Error).message}`),
        Id: int(id),
      });
    }
  }
}

const g = globalThis as unknown as { __hrZaloIntakeQueue?: Promise<void> };

/** Nhận tin nhóm mới. Xử lý tuần tự, không ném lỗi. */
export function onZaloGroupMessage(m: GroupMessage): Promise<void> {
  const run = (g.__hrZaloIntakeQueue || Promise.resolve()).then(() => processMessage(m)).catch((e) => console.error('[hr-zalo-intake]', e));
  g.__hrZaloIntakeQueue = run;
  return run;
}

// ───────────────────────── Tin cần xem ─────────────────────────

/** Tin đang xử lý mà server khởi động lại → quá 5 phút coi như cần xem. */
const NEED_REVIEW = "(i.Status = 'review' OR (i.Status = 'processing' AND i.CreatedAt < DATEADD(MINUTE, -5, SYSUTCDATETIME())))";

export async function countIntakeReview(): Promise<number> {
  await ensureSchema();
  return Number((await executeQuery<any>(`SELECT COUNT(*) AS N FROM HrZaloIntake i WHERE ${NEED_REVIEW}`))[0]?.N) || 0;
}

export async function listIntake(onlyReview: boolean): Promise<IntakeRow[]> {
  await ensureSchema();
  const rows = await executeQuery<any>(
    `SELECT TOP 200 i.*, m.UserId, COALESCE(NULLIF(u.FullName, ''), u.Username) AS UserName, CASE WHEN ${NEED_REVIEW} THEN 1 ELSE 0 END AS NeedReview
     FROM HrZaloIntake i
     LEFT JOIN HrZaloMembers m ON m.AccountId = i.AccountId AND m.ZaloUid = i.ZaloUid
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
  if (requestId && !(await getRequest(requestId))) throw httpError('Không tìm thấy đơn', 404);
  const cur = (await executeQuery<any>('SELECT RequestIds FROM HrZaloIntake WHERE Id = @Id', { Id: int(id) }))[0];
  if (!cur) throw httpError('Không tìm thấy tin', 404);
  const ids = parseJson<number[]>(cur.RequestIds, []);
  if (requestId) ids.push(requestId);
  const rows = await executeQuery<any>(
    `UPDATE HrZaloIntake SET Status = @S, RequestIds = @R, HandledBy = @By, HandledAt = SYSUTCDATETIME() OUTPUT inserted.Id
     WHERE Id = @Id AND Status IN ('review', 'processing')`,
    { S: { type: sql.VarChar(12), value: requestId ? 'created' : 'dismissed' }, R: nv(200, ids.length ? JSON.stringify(ids) : null), By: nv(100, actor), Id: int(id) }
  );
  if (!rows[0]) throw httpError('Tin này đã được xử lý', 409);
  await logAudit(actor, actor, 'update', 'HrZaloIntake', String(id), requestId ? `Tạo đơn #${requestId}` : 'Bỏ qua');
}

/** Nhân viên để gắn (đang bật chấm công, chưa nghỉ việc). */
export async function intakeStaff(): Promise<{ UserId: number; Name: string; EmployeeCode: string }[]> {
  const today = vnDateStr();
  return (await listEmployees())
    .filter((e) => e.Enabled && !e.NotStaff && (!e.EndDate || e.EndDate >= today))
    .map((e) => ({ UserId: e.UserId, Name: e.Name, EmployeeCode: e.EmployeeCode }));
}
