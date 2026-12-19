/**
 * Vi phạm theo công việc được giao (app Bếp → menu "+" → Vi phạm; chi tiết việc → "Ghi vi phạm").
 *
 * Luồng:
 *  1. Quản lý (quyền Thêm Công việc) ghi vi phạm trên 1 việc → MẶC ĐỊNH lỗi thuộc TỔ của việc
 *     (tổ được giao → tổ của bước đang chờ → tổ của người được giao). Sửa được tổ lúc ghi.
 *  2. Ai xem được Công việc đều bấm "Phản ánh" → bình luận + chỉ ra tổ / nhân sự khác chịu lỗi (tuỳ chọn).
 *     Bình luận đầu tiên chuyển vi phạm sang "Đang phản ánh".
 *  3. Quản lý "Chốt lỗi": chọn tổ HOẶC nhân sự chịu trách nhiệm (+ số tiền phạt, ghi chú) → khoá bình luận.
 *     Quản lý mở lại được (về "Đang phản ánh") hoặc huỷ vi phạm ghi nhầm.
 * Bảng ProductionViolations + ProductionViolationComments tự tạo. CHƯA tự trừ vào bảng lương.
 */
import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getTask, logTaskEvent } from './tasks';
import { ensureGroupSchema, groupMemberNames, listGroups } from './groups';
import { notifyUsers } from './push';
import { ceilMoney } from '@/lib/utils';

export const VIOLATION_STATUSES = ['open', 'disputed', 'final', 'cancelled'] as const;
export type ViolationStatus = (typeof VIOLATION_STATUSES)[number];
export const VIOLATION_STATUS_LABELS: Record<ViolationStatus, string> = {
  open: 'Chờ xác nhận',
  disputed: 'Đang phản ánh',
  final: 'Đã chốt',
  cancelled: 'Đã huỷ',
};

let ready: Promise<void> | null = null;
export function ensureViolationSchema(): Promise<void> {
  if (!ready) {
    ready = ensureGroupSchema()
      .then(() =>
        executeNonQuery(`
      IF OBJECT_ID('ProductionViolations') IS NULL
        CREATE TABLE ProductionViolations (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          TaskId INT NOT NULL,
          Content NVARCHAR(1000) NOT NULL,
          Penalty DECIMAL(18,0) NULL,
          GroupId INT NULL,
          Status VARCHAR(15) NOT NULL CONSTRAINT DF_ProductionViolations_Status DEFAULT 'open',
          ResponsibleType VARCHAR(10) NULL,
          ResponsibleGroupId INT NULL,
          ResponsibleUser NVARCHAR(100) NULL,
          ResolveNote NVARCHAR(1000) NULL,
          ResolvedBy NVARCHAR(100) NULL,
          ResolvedAt DATETIME2 NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionViolations_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedAt DATETIME2 NULL
        );
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ProductionViolations_Task')
        CREATE INDEX IX_ProductionViolations_Task ON ProductionViolations (TaskId);
      IF OBJECT_ID('ProductionViolationComments') IS NULL
        CREATE TABLE ProductionViolationComments (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          ViolationId INT NOT NULL,
          UserName NVARCHAR(100) NOT NULL,
          Body NVARCHAR(2000) NOT NULL,
          SuggestType VARCHAR(10) NULL,
          SuggestGroupId INT NULL,
          SuggestUser NVARCHAR(100) NULL,
          IsSystem BIT NOT NULL CONSTRAINT DF_ProductionViolationComments_Sys DEFAULT 0,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionViolationComments_CreatedAt DEFAULT SYSUTCDATETIME()
        );
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ProductionViolationComments_V')
        CREATE INDEX IX_ProductionViolationComments_V ON ProductionViolationComments (ViolationId);`)
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

const SELECT_VIOLATION = `
  SELECT v.*, t.Code AS TaskCode, t.Title AS TaskTitle, t.Kind AS TaskKind, t.Status AS TaskStatus, t.AssignedTo AS TaskAssignedTo,
         g.Name AS GroupName, rg.Name AS ResponsibleGroupName,
         (SELECT COUNT(*) FROM ProductionViolationComments c WHERE c.ViolationId = v.Id AND c.IsSystem = 0) AS CommentCount
  FROM ProductionViolations v
  LEFT JOIN ProductionTasks t ON t.Id = v.TaskId
  LEFT JOIN ProductionGroups g ON g.Id = v.GroupId
  LEFT JOIN ProductionGroups rg ON rg.Id = v.ResponsibleGroupId`;

function mapViolation(r: any) {
  return {
    Id: Number(r.Id),
    TaskId: Number(r.TaskId),
    TaskCode: (r.TaskCode as string) || '',
    TaskTitle: (r.TaskTitle as string) || '(việc đã xoá)',
    TaskKind: (r.TaskKind as string) || '',
    TaskStatus: (r.TaskStatus as string) || '',
    TaskAssignedTo: (r.TaskAssignedTo as string) || null,
    Content: r.Content as string,
    Penalty: r.Penalty != null ? Number(r.Penalty) : null,
    /** Tổ chịu lỗi MẶC ĐỊNH (lúc ghi) */
    GroupId: r.GroupId != null ? Number(r.GroupId) : null,
    GroupName: (r.GroupName as string) || null,
    Status: r.Status as ViolationStatus,
    StatusLabel: VIOLATION_STATUS_LABELS[r.Status as ViolationStatus] || r.Status,
    /** Kết quả chốt: 'group' | 'user' */
    ResponsibleType: (r.ResponsibleType as 'group' | 'user' | null) || null,
    ResponsibleGroupId: r.ResponsibleGroupId != null ? Number(r.ResponsibleGroupId) : null,
    ResponsibleGroupName: (r.ResponsibleGroupName as string) || null,
    ResponsibleUser: (r.ResponsibleUser as string) || null,
    ResolveNote: (r.ResolveNote as string) || null,
    ResolvedBy: (r.ResolvedBy as string) || null,
    ResolvedAt: r.ResolvedAt || null,
    CreatedBy: r.CreatedBy as string,
    CreatedAt: r.CreatedAt,
    UpdatedAt: r.UpdatedAt || null,
    CommentCount: Number(r.CommentCount) || 0,
  };
}
export type ProductionViolation = ReturnType<typeof mapViolation>;

export interface ViolationComment {
  Id: number;
  UserName: string;
  Body: string;
  SuggestType: 'group' | 'user' | null;
  SuggestGroupId: number | null;
  SuggestGroupName: string | null;
  SuggestUser: string | null;
  IsSystem: boolean;
  CreatedAt: string;
}

export async function getViolation(id: number): Promise<ProductionViolation | null> {
  await ensureViolationSchema();
  const rows = await executeQuery<any>(`${SELECT_VIOLATION} WHERE v.Id = @Id`, { Id: { type: sql.Int, value: id } });
  return rows[0] ? mapViolation(rows[0]) : null;
}

export async function listViolationComments(id: number): Promise<ViolationComment[]> {
  await ensureViolationSchema();
  const rows = await executeQuery<any>(
    `SELECT c.*, g.Name AS SuggestGroupName FROM ProductionViolationComments c
     LEFT JOIN ProductionGroups g ON g.Id = c.SuggestGroupId
     WHERE c.ViolationId = @Id ORDER BY c.CreatedAt, c.Id`,
    { Id: { type: sql.Int, value: id } }
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    UserName: r.UserName,
    Body: r.Body,
    SuggestType: (r.SuggestType as 'group' | 'user' | null) || null,
    SuggestGroupId: r.SuggestGroupId != null ? Number(r.SuggestGroupId) : null,
    SuggestGroupName: r.SuggestGroupName || null,
    SuggestUser: r.SuggestUser || null,
    IsSystem: !!r.IsSystem,
    CreatedAt: r.CreatedAt,
  }));
}

export interface ListViolationFilter {
  /** active = chờ xác nhận + đang phản ánh; final; all (trừ đã huỷ); cancelled */
  status?: 'active' | 'final' | 'all' | 'cancelled';
  taskId?: number;
  /** Chỉ vi phạm liên quan người này: tổ mặc định / tổ chịu lỗi là tổ của họ, hoặc họ chịu lỗi / bị chỉ ra / đã bình luận */
  relatedTo?: string;
  days?: number;
}

export async function listViolations(f: ListViolationFilter = {}): Promise<ProductionViolation[]> {
  await ensureViolationSchema();
  const where: string[] = [];
  const p: Record<string, { type: any; value: any }> = {};
  if (f.status === 'active') where.push(`v.Status IN ('open','disputed')`);
  else if (f.status === 'final') where.push(`v.Status = 'final'`);
  else if (f.status === 'cancelled') where.push(`v.Status = 'cancelled'`);
  else where.push(`v.Status <> 'cancelled'`);
  if (f.taskId) {
    where.push('v.TaskId = @T');
    p.T = { type: sql.Int, value: f.taskId };
  }
  if (f.days && !f.taskId && f.status !== 'active') {
    where.push('v.CreatedAt >= DATEADD(DAY, -@D, SYSUTCDATETIME())');
    p.D = { type: sql.Int, value: Math.min(Math.max(1, f.days), 366) };
  }
  if (f.relatedTo) {
    p.U = { type: sql.NVarChar(100), value: f.relatedTo };
    where.push(`(
      v.ResponsibleUser = @U OR v.CreatedBy = @U OR t.AssignedTo = @U
      OR EXISTS (SELECT 1 FROM ProductionViolationComments c WHERE c.ViolationId = v.Id AND (c.UserName = @U OR c.SuggestUser = @U))
      OR EXISTS (SELECT 1 FROM ProductionGroupMembers m JOIN Users u ON u.Id = m.UserId
                 WHERE (u.Username = @U OR u.FullName = @U) AND m.GroupId IN (v.GroupId, v.ResponsibleGroupId)))`);
  }
  const rows = await executeQuery<any>(
    `${SELECT_VIOLATION} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY CASE WHEN v.Status IN ('open','disputed') THEN 0 ELSE 1 END, ISNULL(v.UpdatedAt, v.CreatedAt) DESC, v.Id DESC`,
    p
  );
  return rows.map(mapViolation);
}

/** Tổ mặc định của việc: tổ được giao → tổ của bước đang chờ → tổ đầu tiên của người được giao. */
async function defaultGroupOfTask(t: { AssignedGroupId: number | null; StepGroupId: number | null; AssignedTo: string | null }) {
  if (t.AssignedGroupId) return t.AssignedGroupId;
  if (t.StepGroupId) return t.StepGroupId;
  if (t.AssignedTo) {
    const g = (await listGroups()).find((x) => x.Members.some((m) => m.name === t.AssignedTo));
    if (g) return g.Id;
  }
  return null;
}

async function requireGroupName(id: number) {
  const name = await executeScalar<string>('SELECT Name FROM ProductionGroups WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  if (!name) throw new Error('Không tìm thấy tổ');
  return name;
}

async function requireUserName(name: string) {
  const n = name.trim();
  if (!n) throw new Error('Chọn nhân sự');
  const ok = await executeScalar<number>('SELECT TOP 1 1 FROM Users WHERE FullName = @N OR Username = @N', {
    N: { type: sql.NVarChar(255), value: n },
  });
  if (!ok) throw new Error(`Không tìm thấy nhân sự "${n}"`);
  return n.slice(0, 100);
}

function normalizePenalty(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0) throw new Error('Số tiền phạt không hợp lệ');
  if (n > 100_000_000) throw new Error('Số tiền phạt quá lớn');
  return n;
}

const fmtVnd = (n: number | null) => (n ? `${ceilMoney(n).toLocaleString('vi-VN')}đ` : '');

/** Người cần báo khi có thay đổi: thành viên các tổ liên quan + người làm việc + người ghi + người đã bình luận. */
async function stakeholders(v: ProductionViolation, extraGroups: (number | null)[] = [], extraUsers: (string | null)[] = []) {
  const users = new Set<string>();
  for (const g of new Set([v.GroupId, v.ResponsibleGroupId, ...extraGroups].filter((x): x is number => !!x))) {
    for (const n of await groupMemberNames(g).catch(() => [])) users.add(n);
  }
  const commenters = await executeQuery<any>(
    `SELECT DISTINCT UserName, SuggestUser FROM ProductionViolationComments WHERE ViolationId = @Id`,
    { Id: { type: sql.Int, value: v.Id } }
  );
  for (const c of commenters) {
    if (c.UserName) users.add(c.UserName);
    if (c.SuggestUser) users.add(c.SuggestUser);
  }
  for (const u of [v.CreatedBy, v.TaskAssignedTo, v.ResponsibleUser, ...extraUsers]) if (u) users.add(u);
  return users;
}

async function notify(v: ProductionViolation, except: string, title: string, body: string, extraGroups: (number | null)[] = [], extraUsers: (string | null)[] = []) {
  try {
    const users = Array.from(await stakeholders(v, extraGroups, extraUsers)).filter((u) => u !== except && u !== 'system');
    if (users.length) await notifyUsers(v.TaskId, users, title, body);
  } catch (e) {
    console.error('[violations] lỗi gửi thông báo', (e as Error).message);
  }
}

async function addSystemComment(id: number, user: string, body: string) {
  await executeNonQuery(
    `INSERT INTO ProductionViolationComments (ViolationId, UserName, Body, IsSystem) VALUES (@V, @U, @B, 1)`,
    {
      V: { type: sql.Int, value: id },
      U: { type: sql.NVarChar(100), value: user },
      B: { type: sql.NVarChar(2000), value: body.slice(0, 2000) },
    }
  );
}

export interface CreateViolationInput {
  taskId: number;
  content: string;
  penalty?: number | string | null;
  /** Tổ chịu lỗi mặc định — không gửi = tổ của việc */
  groupId?: number | null;
}

export async function createViolation(input: CreateViolationInput, user: string) {
  await ensureViolationSchema();
  const content = String(input.content || '').trim().slice(0, 1000);
  if (!content) throw new Error('Nhập nội dung vi phạm');
  const t = await getTask(Number(input.taskId));
  if (!t) throw new Error('Không tìm thấy công việc');
  const penalty = normalizePenalty(input.penalty);
  let groupId = Number(input.groupId) || null;
  if (groupId) await requireGroupName(groupId);
  else groupId = await defaultGroupOfTask(t);
  const id = Number(
    await executeScalar<number>(
      `INSERT INTO ProductionViolations (TaskId, Content, Penalty, GroupId, Status, CreatedBy)
       OUTPUT INSERTED.Id VALUES (@T, @C, @P, @G, 'open', @U)`,
      {
        T: { type: sql.Int, value: t.Id },
        C: { type: sql.NVarChar(1000), value: content },
        P: { type: sql.Decimal(18, 0), value: penalty },
        G: { type: sql.Int, value: groupId },
        U: { type: sql.NVarChar(100), value: user },
      }
    )
  );
  const v = (await getViolation(id))!;
  const who = v.GroupName ? `tổ ${v.GroupName}` : 'chưa gắn tổ';
  await logTaskEvent(t.Id, user, `ghi vi phạm (${who}${penalty ? ', phạt ' + fmtVnd(penalty) : ''}): ${content}`);
  await logAudit(user, user, 'CREATE', 'ProductionViolations', String(id), `Vi phạm việc ${t.Code} — ${who}: ${content}`);
  await notify(v, user, `Vi phạm: ${t.Title}`, `${v.GroupName ? 'Tổ ' + v.GroupName + ' · ' : ''}${content}`);
  return v;
}

export interface ViolationSuggest {
  type?: 'group' | 'user' | null;
  groupId?: number | null;
  user?: string | null;
}

/** Phản ánh: bình luận + (tuỳ chọn) chỉ ra tổ / nhân sự chịu lỗi. Vi phạm đã chốt / đã huỷ không bình luận được. */
export async function addViolationComment(id: number, body: string, suggest: ViolationSuggest, user: string) {
  await ensureViolationSchema();
  const v = await getViolation(id);
  if (!v) throw new Error('Không tìm thấy vi phạm');
  if (v.Status === 'final') throw new Error('Vi phạm đã chốt — không phản ánh được nữa (nhờ quản lý mở lại)');
  if (v.Status === 'cancelled') throw new Error('Vi phạm đã huỷ');
  const text = String(body || '').trim().slice(0, 2000);
  if (!text) throw new Error('Nhập nội dung phản ánh');
  let sType: 'group' | 'user' | null = null;
  let sGroup: number | null = null;
  let sUser: string | null = null;
  let sLabel = '';
  if (suggest?.type === 'group' && Number(suggest.groupId)) {
    sType = 'group';
    sGroup = Number(suggest.groupId);
    sLabel = 'tổ ' + (await requireGroupName(sGroup));
  } else if (suggest?.type === 'user' && suggest.user) {
    sType = 'user';
    sUser = await requireUserName(String(suggest.user));
    sLabel = sUser;
  }
  await executeNonQuery(
    `INSERT INTO ProductionViolationComments (ViolationId, UserName, Body, SuggestType, SuggestGroupId, SuggestUser)
     VALUES (@V, @U, @B, @ST, @SG, @SU);
     UPDATE ProductionViolations SET Status = CASE WHEN Status = 'open' THEN 'disputed' ELSE Status END, UpdatedAt = SYSUTCDATETIME()
     WHERE Id = @V;`,
    {
      V: { type: sql.Int, value: id },
      U: { type: sql.NVarChar(100), value: user },
      B: { type: sql.NVarChar(2000), value: text },
      ST: { type: sql.VarChar(10), value: sType },
      SG: { type: sql.Int, value: sGroup },
      SU: { type: sql.NVarChar(100), value: sUser },
    }
  );
  await notify(
    v,
    user,
    `${user} phản ánh vi phạm: ${v.TaskTitle}`,
    `${sLabel ? 'Chỉ ra lỗi thuộc ' + sLabel + ' · ' : ''}${text}`,
    [sGroup],
    [sUser]
  );
  return getViolation(id);
}

export interface ResolveViolationInput {
  type: 'group' | 'user';
  groupId?: number | null;
  user?: string | null;
  penalty?: number | string | null;
  note?: string;
}

/** Quản lý chốt lỗi: tổ hoặc nhân sự chịu trách nhiệm. Khoá phản ánh. */
export async function resolveViolation(id: number, input: ResolveViolationInput, user: string) {
  await ensureViolationSchema();
  const v = await getViolation(id);
  if (!v) throw new Error('Không tìm thấy vi phạm');
  if (v.Status === 'final') throw new Error('Vi phạm đã chốt');
  if (v.Status === 'cancelled') throw new Error('Vi phạm đã huỷ');
  let groupId: number | null = null;
  let who = '';
  let respUser: string | null = null;
  if (input.type === 'user') {
    respUser = await requireUserName(String(input.user || ''));
    who = respUser;
  } else {
    groupId = Number(input.groupId) || null;
    if (!groupId) throw new Error('Chọn tổ chịu trách nhiệm');
    who = 'tổ ' + (await requireGroupName(groupId));
  }
  const penalty = input.penalty === undefined ? v.Penalty : normalizePenalty(input.penalty);
  const note = String(input.note || '').trim().slice(0, 1000) || null;
  const n = await executeNonQuery(
    `UPDATE ProductionViolations SET Status = 'final', ResponsibleType = @RT, ResponsibleGroupId = @RG, ResponsibleUser = @RU,
       Penalty = @P, ResolveNote = @N, ResolvedBy = @U, ResolvedAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME()
     WHERE Id = @Id AND Status IN ('open','disputed')`,
    {
      Id: { type: sql.Int, value: id },
      RT: { type: sql.VarChar(10), value: input.type === 'user' ? 'user' : 'group' },
      RG: { type: sql.Int, value: groupId },
      RU: { type: sql.NVarChar(100), value: respUser },
      P: { type: sql.Decimal(18, 0), value: penalty },
      N: { type: sql.NVarChar(1000), value: note },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  if (!n) throw new Error('Vi phạm vừa được người khác xử lý — tải lại');
  const text = `Chốt lỗi: ${who}${penalty ? ' · phạt ' + fmtVnd(penalty) : ''}${note ? ' · ' + note : ''}`;
  await addSystemComment(id, user, text);
  await logTaskEvent(v.TaskId, user, `chốt vi phạm "${v.Content.slice(0, 80)}" → ${who}${penalty ? ' (phạt ' + fmtVnd(penalty) + ')' : ''}`);
  await logAudit(user, user, 'UPDATE', 'ProductionViolations', String(id), `${text} (việc ${v.TaskCode})`);
  const updated = (await getViolation(id))!;
  await notify(updated, user, `Đã chốt vi phạm: ${v.TaskTitle}`, text, [groupId], [respUser]);
  return updated;
}

/** Quản lý: mở lại vi phạm đã chốt (cho phản ánh tiếp) hoặc huỷ vi phạm ghi nhầm. */
export async function changeViolationStatus(id: number, action: 'reopen' | 'cancel', reason: string, user: string) {
  await ensureViolationSchema();
  const v = await getViolation(id);
  if (!v) throw new Error('Không tìm thấy vi phạm');
  const why = String(reason || '').trim().slice(0, 500);
  if (action === 'reopen') {
    if (v.Status !== 'final' && v.Status !== 'cancelled') throw new Error('Vi phạm đang mở');
    await executeNonQuery(
      `UPDATE ProductionViolations SET Status = 'disputed', ResponsibleType = NULL, ResponsibleGroupId = NULL, ResponsibleUser = NULL,
         ResolveNote = NULL, ResolvedBy = NULL, ResolvedAt = NULL, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
      { Id: { type: sql.Int, value: id } }
    );
    await addSystemComment(id, user, `Mở lại để phản ánh tiếp${why ? ': ' + why : ''}`);
  } else {
    if (v.Status === 'cancelled') throw new Error('Vi phạm đã huỷ');
    if (!why) throw new Error('Nhập lý do huỷ vi phạm');
    await executeNonQuery(`UPDATE ProductionViolations SET Status = 'cancelled', UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
      Id: { type: sql.Int, value: id },
    });
    await addSystemComment(id, user, `Huỷ vi phạm: ${why}`);
    await logTaskEvent(v.TaskId, user, `huỷ vi phạm "${v.Content.slice(0, 80)}": ${why}`);
  }
  await logAudit(user, user, 'UPDATE', 'ProductionViolations', String(id), `${action === 'reopen' ? 'Mở lại' : 'Huỷ'} vi phạm việc ${v.TaskCode}${why ? ': ' + why : ''}`);
  return getViolation(id);
}
