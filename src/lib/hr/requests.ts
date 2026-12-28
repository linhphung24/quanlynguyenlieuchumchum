/**
 * Đơn từ: nhân viên gửi trên app, quản lý (quyền Sửa `Menu_HR`) hoặc trưởng tổ (Công việc bếp, nếu bật) duyệt.
 * Duyệt xong: quên chấm → thêm lượt chấm bổ sung; đổi ca → xếp lại ca ngày đó; các loại khác bảng công tự đọc đơn đã duyệt.
 * Phép năm 12 ngày (BLLĐ 2019 Đ.113), +1 ngày mỗi 5 năm (Đ.114), năm đầu tính theo số tháng làm việc.
 */
import { executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getPermissionsByRole } from '@/services/permissionService';
import { ensureGroupSchema } from '@/lib/production/groups';
import { ensureHrSchema, parseJson } from './schema';
import { getEmployee, listShifts } from './config';
import { insertRequestPunch, shiftsForDate } from './punch';
import { saveSchedules, scheduledShifts } from './schedules';
import { assertNotLocked, getRules, listHolidays } from './settings';
import { addDays, isDateStr, isHhmm, vnDateStr } from './time';
import { notifyHrUsers } from './push';
import { notifyRequestToGroup } from './zaloGroup';

export const REQUEST_TYPES = {
  leave: 'Nghỉ phép năm',
  unpaid: 'Nghỉ không lương',
  late_early: 'Xin đi muộn / về sớm',
  missing_punch: 'Quên chấm công',
  shift_change: 'Đổi ca',
  overtime: 'Làm thêm giờ',
  business: 'Công tác',
} as const;
export type RequestType = keyof typeof REQUEST_TYPES;
/** Loại đơn tính theo khoảng ngày (trừ ngày công). */
export const DAY_TYPES: RequestType[] = ['leave', 'unpaid', 'business'];

export interface HrRequest {
  Id: number;
  UserId: number;
  UserName: string;
  Type: RequestType;
  TypeLabel: string;
  FromDate: string;
  ToDate: string;
  HalfDay: boolean;
  Days: number;
  PunchKind: 'in' | 'out' | null;
  PunchTime: string | null;
  ShiftId: number | null;
  ShiftName: string | null;
  Minutes: number | null;
  Reason: string;
  Status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  DecidedBy: string | null;
  DecidedAt: string | null;
  DecisionNote: string | null;
  CreatedAt: string;
  /** Ảnh đính kèm (URL `/api/chat/files/...`). */
  Attachments: string[];
  /** Người tạo hộ (null = tự tạo). */
  CreatedBy: string | null;
  /** Đơn làm thêm giờ: khoảng giờ + nghỉ giữa giờ (phút). */
  OtFrom: string | null;
  OtTo: string | null;
  BreakMinutes: number | null;
}

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const d10 = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : '');

function mapRequest(r: any): HrRequest {
  const type = (r.Type in REQUEST_TYPES ? r.Type : 'leave') as RequestType;
  return {
    Id: Number(r.Id),
    UserId: Number(r.UserId),
    UserName: r.UserName || '',
    Type: type,
    TypeLabel: REQUEST_TYPES[type],
    FromDate: d10(r.FromDate),
    ToDate: d10(r.ToDate),
    HalfDay: !!r.HalfDay,
    Days: Number(r.Days) || 0,
    PunchKind: r.PunchKind === 'in' || r.PunchKind === 'out' ? r.PunchKind : null,
    PunchTime: r.PunchTime ? String(r.PunchTime).trim() : null,
    ShiftId: r.ShiftId === null || r.ShiftId === undefined ? null : Number(r.ShiftId),
    ShiftName: r.ShiftName || null,
    Minutes: r.Minutes === null || r.Minutes === undefined ? null : Number(r.Minutes),
    Reason: r.Reason || '',
    Status: r.Status,
    DecidedBy: r.DecidedBy || null,
    DecidedAt: r.DecidedAt ? new Date(r.DecidedAt).toISOString() : null,
    DecisionNote: r.DecisionNote || null,
    CreatedAt: new Date(r.CreatedAt).toISOString(),
    Attachments: parseJson<string[]>(r.Attachments, []).filter((x) => typeof x === 'string'),
    CreatedBy: r.CreatedBy || null,
    OtFrom: r.OtFrom ? String(r.OtFrom).trim() : null,
    OtTo: r.OtTo ? String(r.OtTo).trim() : null,
    BreakMinutes: r.BreakMinutes === null || r.BreakMinutes === undefined ? null : Number(r.BreakMinutes),
  };
}

const SELECT = `SELECT r.*, s.Name + CASE WHEN s.StartTime IS NULL THEN '' ELSE ' (' + s.StartTime + '-' + s.EndTime + ')' END AS ShiftName
  FROM HrRequests r LEFT JOIN HrShifts s ON s.Id = r.ShiftId`;

// ───────────────────────── Ngày làm việc ─────────────────────────

/** Các ngày có ca (theo lịch xếp ca hoặc ca mặc định), bỏ ngày lễ — dùng tính số ngày nghỉ / công tác. */
export async function workingDates(userId: number, from: string, to: string): Promise<string[]> {
  const emp = await getEmployee(userId);
  if (!emp) return [];
  const dates: string[] = [];
  for (let d = from; d <= to && dates.length < 62; d = addDays(d, 1)) dates.push(d);
  const [shifts, sched, holidays] = await Promise.all([listShifts(), scheduledShifts(userId, dates), listHolidays(from, to)]);
  const hol = new Set(holidays.map((h) => h.Date));
  return dates.filter((d) => !hol.has(d) && shiftsForDate(shifts, emp.ShiftIds, sched, d).length > 0);
}

// ───────────────────────── Phép năm ─────────────────────────

export interface LeaveBalance {
  year: number;
  eligible: boolean;
  entitlement: number;
  used: number;
  pending: number;
  remaining: number;
  note: string;
}

export async function leaveBalance(userId: number, year: number): Promise<LeaveBalance> {
  await ensureHrSchema();
  const [emp, rules] = await Promise.all([getEmployee(userId), getRules()]);
  const out: LeaveBalance = { year, eligible: false, entitlement: 0, used: 0, pending: 0, remaining: 0, note: '' };
  if (!emp) return out;
  const rows = await executeQuery<any>(
    `SELECT Status, SUM(Days) AS D FROM HrRequests WHERE UserId = @U AND Type = 'leave' AND Status IN ('approved','pending')
       AND YEAR(FromDate) = @Y GROUP BY Status`,
    { U: { type: sql.Int, value: userId }, Y: { type: sql.Int, value: year } }
  );
  out.used = Number(rows.find((r) => r.Status === 'approved')?.D) || 0;
  out.pending = Number(rows.find((r) => r.Status === 'pending')?.D) || 0;
  if (!rules.leaveEmploymentTypes.includes(emp.EmploymentType)) {
    out.note = 'Loại hợp đồng này không có phép năm';
    out.remaining = -out.used - out.pending;
    return out;
  }
  out.eligible = true;
  let base = rules.annualLeaveDays;
  const notes: string[] = [`${rules.annualLeaveDays} ngày cơ bản`];
  if (emp.StartDate) {
    const [sy, sm] = emp.StartDate.split('-').map(Number);
    const years = year - sy;
    if (rules.leaveSeniorityYears > 0 && years >= rules.leaveSeniorityYears) {
      const extra = Math.floor(years / rules.leaveSeniorityYears);
      base += extra;
      notes.push(`+${extra} ngày thâm niên`);
    }
    if (sy === year) {
      const months = 12 - sm + 1;
      base = Math.round(((base * months) / 12) * 2) / 2;
      notes.push(`vào làm tháng ${sm} → tính ${months}/12 tháng`);
    } else if (sy > year) {
      base = 0;
      notes.push('chưa vào làm');
    }
  }
  out.entitlement = base;
  out.remaining = Math.round((base - out.used - out.pending) * 100) / 100;
  out.note = notes.join(', ');
  return out;
}

// ───────────────────────── Tạo đơn ─────────────────────────

/**
 * `opts.createdBy` = người tạo hộ (quản lý / trưởng tổ — route kiểm tra quyền); `opts.attachments` = URL ảnh đã lưu;
 * `opts.skipGroupNotice` = không báo "đơn mới" lên nhóm Zalo (nơi gọi đã tự trả lời trong nhóm đó).
 */
export async function createRequest(
  userId: number,
  userName: string,
  input: any,
  opts: { createdBy?: string | null; attachments?: string[]; skipGroupNotice?: boolean } = {}
): Promise<HrRequest> {
  await ensureHrSchema();
  const type = String(input?.Type || '') as RequestType;
  if (!(type in REQUEST_TYPES)) throw httpError('Chọn loại đơn');
  const emp = await getEmployee(userId);
  if (!emp?.Enabled) throw httpError('Bạn chưa được thiết lập chấm công — liên hệ quản lý', 403);
  const reason = String(input?.Reason || '').trim().slice(0, 500);
  if (!reason) throw httpError('Nhập lý do');
  const from = String(input?.FromDate || '');
  const to = DAY_TYPES.includes(type) ? String(input?.ToDate || from) : from;
  if (!isDateStr(from) || !isDateStr(to) || to < from) throw httpError('Ngày không hợp lệ');
  if (DAY_TYPES.includes(type) && addDays(from, 31) < to) throw httpError('Mỗi đơn tối đa 31 ngày — tách thành nhiều đơn');
  if (emp.EndDate && to > emp.EndDate) {
    throw httpError(`Nhân viên nghỉ việc từ sau ngày ${emp.EndDate.split('-').reverse().join('/')} — không tạo đơn cho ngày sau đó`);
  }
  await assertNotLocked([from, to]);

  let days = 0;
  let halfDay = false;
  let punchKind: string | null = null;
  let punchTime: string | null = null;
  let shiftId: number | null = null;
  let minutes: number | null = null;
  let otFrom: string | null = null;
  let otTo: string | null = null;
  let breakMinutes: number | null = null;
  const attachments = (opts.attachments || []).slice(0, 10);

  if (DAY_TYPES.includes(type)) {
    halfDay = !!input?.HalfDay && from === to;
    const wd = await workingDates(userId, from, to);
    if (!wd.length) throw httpError('Khoảng ngày này không có ngày làm việc (không có ca / trùng ngày lễ)');
    days = halfDay ? 0.5 : wd.length;
    const overlap = await executeQuery<any>(
      `SELECT TOP 1 Id, Type FROM HrRequests WHERE UserId = @U AND Status IN ('pending','approved')
         AND Type IN ('leave','unpaid','business') AND FromDate <= @T AND ToDate >= @F`,
      { U: { type: sql.Int, value: userId }, F: { type: sql.Date, value: from }, T: { type: sql.Date, value: to } }
    );
    if (overlap.length) throw httpError(`Trùng ngày với đơn #${overlap[0].Id} (${REQUEST_TYPES[overlap[0].Type as RequestType]})`);
    if (type === 'leave') {
      const bal = await leaveBalance(userId, Number(from.slice(0, 4)));
      if (!bal.eligible) throw httpError(bal.note || 'Bạn không có phép năm — chọn Nghỉ không lương');
      if (from.slice(0, 4) !== to.slice(0, 4)) throw httpError('Đơn nghỉ phép không được qua năm mới — tách 2 đơn');
      if (days > bal.remaining) throw httpError(`Còn ${bal.remaining} ngày phép (đã tính đơn đang chờ) — không đủ ${days} ngày`);
    }
  } else if (type === 'late_early') {
    punchKind = input?.PunchKind === 'out' ? 'out' : 'in';
    minutes = Math.max(0, Math.min(600, Math.round(Number(input?.Minutes) || 0))) || null;
  } else if (type === 'missing_punch') {
    punchKind = input?.PunchKind === 'out' ? 'out' : 'in';
    if (!isHhmm(input?.PunchTime)) throw httpError('Nhập giờ thực tế dạng HH:mm');
    punchTime = input.PunchTime;
    shiftId = Number(input?.ShiftId) || null;
    if (from > vnDateStr()) throw httpError('Không bổ sung giờ chấm cho ngày tương lai');
  } else if (type === 'shift_change') {
    shiftId = Number(input?.ShiftId) || null;
    if (!shiftId) throw httpError('Chọn ca muốn đổi sang');
    if (!(await listShifts()).some((s) => s.Id === shiftId)) throw httpError('Ca không tồn tại');
  } else if (type === 'overtime') {
    if (isHhmm(input?.OtFrom) && isHhmm(input?.OtTo)) {
      // Khoảng giờ làm thêm (qua nửa đêm → +24h) trừ nghỉ giữa giờ.
      const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
      let span = toMin(input.OtTo) - toMin(input.OtFrom);
      if (span <= 0) span += 24 * 60;
      otFrom = input.OtFrom;
      otTo = input.OtTo;
      breakMinutes = Math.max(0, Math.min(span, Math.round(Number(input?.BreakMinutes) || 0))) || null;
      input = { ...input, Minutes: span - (breakMinutes || 0) };
    }
    minutes = Math.round(Number(input?.Minutes) || 0);
    if (minutes < 15 || minutes > 720) throw httpError('Số phút làm thêm từ 15 đến 720');
  }

  const rows = await executeQuery<any>(
    `INSERT INTO HrRequests (UserId, UserName, Type, FromDate, ToDate, HalfDay, Days, PunchKind, PunchTime, ShiftId, Minutes, Reason,
                             Attachments, CreatedBy, OtFrom, OtTo, BreakMinutes)
     OUTPUT inserted.Id
     VALUES (@U, @N, @Type, @F, @T, @Half, @Days, @PK, @PT, @S, @M, @R, @Att, @By, @OF, @OT, @BM)`,
    {
      U: { type: sql.Int, value: userId },
      N: { type: sql.NVarChar(100), value: userName },
      Type: { type: sql.VarChar(20), value: type },
      F: { type: sql.Date, value: from },
      T: { type: sql.Date, value: to },
      Half: { type: sql.Bit, value: halfDay ? 1 : 0 },
      Days: { type: sql.Decimal(5, 2), value: days },
      PK: { type: sql.VarChar(5), value: punchKind },
      PT: { type: sql.Char(5), value: punchTime },
      S: { type: sql.Int, value: shiftId },
      M: { type: sql.Int, value: minutes },
      R: { type: sql.NVarChar(500), value: reason },
      Att: { type: sql.NVarChar(sql.MAX), value: attachments.length ? JSON.stringify(attachments) : null },
      By: { type: sql.NVarChar(100), value: opts.createdBy || null },
      OF: { type: sql.Char(5), value: otFrom },
      OT: { type: sql.Char(5), value: otTo },
      BM: { type: sql.Int, value: breakMinutes },
    }
  );
  const req = (await getRequest(Number(rows[0].Id)))!;
  const actor = opts.createdBy || userName;
  await logAudit(
    actor,
    actor,
    'create',
    'HrRequest',
    String(req.Id),
    `${req.TypeLabel} ${req.FromDate}${req.ToDate !== req.FromDate ? '→' + req.ToDate : ''}${opts.createdBy ? ` (tạo hộ ${userName})` : ''}`
  );
  const approvers = (await approverIds(userId)).filter((id) => id !== userId);
  void notifyHrUsers(approvers, `Đơn mới: ${req.TypeLabel}`, `${userName} · ${describe(req)}`, { hr: 'approvals', requestId: String(req.Id) });
  if (opts.createdBy) {
    void notifyHrUsers([userId], `Đơn tạo hộ: ${req.TypeLabel}`, `${opts.createdBy} tạo hộ bạn · ${describe(req)}`, { hr: 'requests', requestId: String(req.Id) });
  }
  // Báo lên nhóm Zalo chung (nếu bật ở Ca làm & Quy định → Quy định) — không chặn tạo đơn
  if (!opts.skipGroupNotice) void notifyRequestToGroup(req, 'created');
  return req;
}

export function describe(r: HrRequest): string {
  const date = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const range = r.FromDate === r.ToDate ? date(r.FromDate) : `${date(r.FromDate)}–${date(r.ToDate)}`;
  switch (r.Type) {
    case 'leave':
    case 'unpaid':
    case 'business':
      return `${range} · ${r.HalfDay ? 'nửa ngày' : `${r.Days} ngày`}`;
    case 'late_early':
      return `${range} · ${r.PunchKind === 'out' ? 'về sớm' : 'đi muộn'}${r.Minutes ? ` ${r.Minutes} phút` : ''}`;
    case 'missing_punch':
      return `${range} · chấm ${r.PunchKind === 'out' ? 'ra' : 'vào'} lúc ${r.PunchTime}`;
    case 'shift_change':
      return `${range} · sang ${r.ShiftName || 'ca #' + r.ShiftId}`;
    case 'overtime':
      return `${range} · ${r.Minutes} phút`;
  }
}

export async function getRequest(id: number): Promise<HrRequest | null> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(`${SELECT} WHERE r.Id = @Id`, { Id: { type: sql.Int, value: id } });
  return rows[0] ? mapRequest(rows[0]) : null;
}

// ───────────────────────── Người duyệt ─────────────────────────

async function hrEditorRoles(): Promise<string[]> {
  const roles = ['admin', 'manager', 'ketoan', 'thukho', 'staff', 'trucpage', 'thobanh'];
  const out: string[] = [];
  for (const r of roles) {
    if (r === 'admin' || (await getPermissionsByRole(r))['Menu_HR']?.canEdit) out.push(r);
  }
  return out;
}

/** Trưởng tổ của các tổ có `userId`. */
async function leaderIdsOf(userId: number): Promise<number[]> {
  await ensureGroupSchema();
  const rows = await executeQuery<any>(
    `SELECT DISTINCT l.UserId FROM ProductionGroupMembers m
       JOIN ProductionGroupMembers l ON l.GroupId = m.GroupId AND l.IsLeader = 1
       JOIN ProductionGroups g ON g.Id = m.GroupId AND g.IsActive = 1
     WHERE m.UserId = @U AND l.UserId <> @U`,
    { U: { type: sql.Int, value: userId } }
  );
  return rows.map((r) => Number(r.UserId));
}

/** Người được duyệt đơn của `userId` (để báo đơn mới). */
export async function approverIds(userId: number): Promise<number[]> {
  const roles = await hrEditorRoles();
  const managers = roles.length
    ? await executeQuery<any>(`SELECT Id FROM Users WHERE Role IN (${roles.map((r) => `'${r}'`).join(',')})`)
    : [];
  const rules = await getRules();
  const leaders = rules.leaderApproves ? await leaderIdsOf(userId) : [];
  return Array.from(new Set([...managers.map((m) => Number(m.Id)), ...leaders]));
}

export interface Actor {
  userId: number;
  name: string;
  role: string;
}

async function isHrEditor(a: Actor) {
  return a.role === 'admin' || !!(await getPermissionsByRole(a.role))['Menu_HR']?.canEdit;
}

/** Thành viên các tổ mà `a` làm trưởng (null = quản lý, duyệt được mọi người). */
async function scopeOf(a: Actor): Promise<number[] | null> {
  if (await isHrEditor(a)) return null;
  if (!(await getRules()).leaderApproves) return [];
  await ensureGroupSchema();
  const rows = await executeQuery<any>(
    `SELECT DISTINCT m.UserId FROM ProductionGroupMembers l
       JOIN ProductionGroupMembers m ON m.GroupId = l.GroupId
       JOIN ProductionGroups g ON g.Id = l.GroupId AND g.IsActive = 1
     WHERE l.UserId = @U AND l.IsLeader = 1 AND m.UserId <> @U`,
    { U: { type: sql.Int, value: a.userId } }
  );
  return rows.map((r) => Number(r.UserId));
}

/** Có được duyệt đơn không: quản lý, hoặc trưởng tổ của người gửi. Không tự duyệt đơn của mình (trừ admin). */
export async function canApprove(a: Actor, r: HrRequest): Promise<boolean> {
  if (r.UserId === a.userId && a.role !== 'admin') return false;
  const scope = await scopeOf(a);
  return scope === null || scope.includes(r.UserId);
}

/** Người này có duyệt được đơn của ai không (app hiện tab Duyệt). */
export async function isApprover(a: Actor): Promise<boolean> {
  const scope = await scopeOf(a);
  return scope === null || scope.length > 0;
}

// ───────────────────────── Danh sách ─────────────────────────

export async function listRequests(opts: {
  userId?: number | null;
  status?: string | null;
  from?: string | null;
  to?: string | null;
  approver?: Actor | null;
  limit?: number;
}): Promise<HrRequest[]> {
  await ensureHrSchema();
  const where: string[] = ['1=1'];
  if (opts.userId) where.push('r.UserId = @U');
  if (opts.status && ['pending', 'approved', 'rejected', 'cancelled'].includes(opts.status)) where.push('r.Status = @S');
  if (opts.from && isDateStr(opts.from)) where.push('r.ToDate >= @F');
  if (opts.to && isDateStr(opts.to)) where.push('r.FromDate <= @T');
  if (opts.approver) {
    const scope = await scopeOf(opts.approver);
    if (scope !== null) where.push(scope.length ? `r.UserId IN (${scope.join(',')})` : '1=0');
  }
  const rows = await executeQuery<any>(
    `${SELECT.replace('SELECT', `SELECT TOP ${Math.min(5000, opts.limit || 300)}`)} WHERE ${where.join(' AND ')}
     ORDER BY CASE WHEN r.Status = 'pending' THEN 0 ELSE 1 END, r.CreatedAt DESC`,
    {
      U: { type: sql.Int, value: opts.userId || 0 },
      S: { type: sql.VarChar(10), value: opts.status || '' },
      F: { type: sql.Date, value: opts.from && isDateStr(opts.from) ? opts.from : '2000-01-01' },
      T: { type: sql.Date, value: opts.to && isDateStr(opts.to) ? opts.to : '2100-01-01' },
    }
  );
  return rows.map(mapRequest);
}

/** Số đơn đang chờ mà `a` duyệt được (ô Chấm công trên Dashboard app). */
export async function countPendingApprovals(a: Actor): Promise<number> {
  if (!(await isApprover(a))) return 0;
  return (await listRequests({ status: 'pending', approver: a, limit: 500 })).filter((r) => r.UserId !== a.userId || a.role === 'admin').length;
}

/** Đơn đã duyệt giao với khoảng ngày (cho bảng công). */
export async function approvedRequests(from: string, to: string, userId?: number | null): Promise<HrRequest[]> {
  return listRequests({ status: 'approved', from, to, userId, limit: 5000 });
}

// ───────────────────────── Duyệt / từ chối / huỷ ─────────────────────────

export async function decideRequest(id: number, action: 'approve' | 'reject' | 'cancel', a: Actor, note?: string): Promise<HrRequest> {
  await ensureHrSchema();
  const r = await getRequest(id);
  if (!r) throw httpError('Không tìm thấy đơn', 404);
  const memo = String(note || '').trim().slice(0, 300) || null;

  if (action === 'cancel') {
    const own = r.UserId === a.userId;
    if (r.Status === 'pending' && !own && !(await canApprove(a, r))) throw httpError('Không có quyền huỷ đơn này', 403);
    if (r.Status === 'approved' && !(await isHrEditor(a))) throw httpError('Đơn đã duyệt — chỉ quản lý được huỷ', 403);
    if (r.Status !== 'pending' && r.Status !== 'approved') throw httpError('Đơn đã kết thúc');
    await assertNotLocked([r.FromDate, r.ToDate]);
    if (r.Status === 'approved' && r.Type === 'missing_punch') {
      await executeQuery(
        `UPDATE HrPunches SET IsVoid = 1, VoidBy = @By, VoidReason = N'Huỷ đơn quên chấm công' WHERE Id = (SELECT PunchId FROM HrRequests WHERE Id = @Id)`,
        { Id: { type: sql.Int, value: id }, By: { type: sql.NVarChar(100), value: a.name } }
      );
    }
    await setStatus(id, r.Status, 'cancelled', a.name, memo);
  } else {
    if (r.Status !== 'pending') throw httpError('Đơn đã được xử lý');
    if (!(await canApprove(a, r))) throw httpError('Bạn không có quyền duyệt đơn này', 403);
    await assertNotLocked([r.FromDate, r.ToDate]);
    if (action === 'reject' && !memo) throw httpError('Nhập lý do từ chối');
    // Giành đơn trước rồi mới ghi tác động → 2 người duyệt cùng lúc không tạo 2 lượt chấm
    await setStatus(id, 'pending', action === 'approve' ? 'approved' : 'rejected', a.name, memo);
    if (action === 'approve') {
      try {
        if (r.Type === 'missing_punch') {
          const punchId = await insertRequestPunch({
            userId: r.UserId,
            userName: r.UserName,
            workDate: r.FromDate,
            kind: r.PunchKind || 'in',
            time: r.PunchTime || '08:00',
            shiftId: r.ShiftId,
            note: `Bổ sung theo đơn #${r.Id}: ${r.Reason}`,
            actor: a.name,
          });
          await executeQuery('UPDATE HrRequests SET PunchId = @P WHERE Id = @Id', {
            P: { type: sql.BigInt, value: punchId },
            Id: { type: sql.Int, value: id },
          });
        } else if (r.Type === 'shift_change' && r.ShiftId) {
          await saveSchedules([{ userId: r.UserId, date: r.FromDate, shiftIds: [r.ShiftId] }], a.name);
        }
      } catch (e) {
        // Ghi tác động lỗi → trả đơn về chờ duyệt
        await setStatus(id, 'approved', 'pending', a.name, null).catch(() => {});
        throw e;
      }
    }
  }
  const after = (await getRequest(id))!;
  await logAudit(a.name, a.name, action === 'approve' ? 'approve' : action === 'reject' ? 'reject' : 'cancel', 'HrRequest', String(id), `${after.UserName} · ${after.TypeLabel} ${describe(after)}${memo ? ' — ' + memo : ''}`);
  void notifyRequestToGroup(after, action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled', a.name, memo);
  if (r.UserId !== a.userId) {
    const verb = action === 'approve' ? 'đã được duyệt' : action === 'reject' ? 'bị từ chối' : 'đã bị huỷ';
    void notifyHrUsers([r.UserId], `Đơn ${after.TypeLabel} ${verb}`, `${describe(after)}${memo ? ' · ' + memo : ''} (${a.name})`, {
      hr: 'requests',
      requestId: String(id),
    });
  }
  return after;
}

async function setStatus(id: number, from: string, to: string, by: string, note: string | null) {
  const rows = await executeQuery<any>(
    `UPDATE HrRequests SET Status = @To, DecidedBy = @By, DecidedAt = SYSUTCDATETIME(), DecisionNote = @N
     OUTPUT inserted.Id WHERE Id = @Id AND Status = @From`,
    {
      Id: { type: sql.Int, value: id },
      From: { type: sql.VarChar(10), value: from },
      To: { type: sql.VarChar(10), value: to },
      By: { type: sql.NVarChar(100), value: to === 'pending' ? null : by },
      N: { type: sql.NVarChar(300), value: note },
    }
  );
  if (!rows.length) throw httpError('Đơn vừa được người khác xử lý — tải lại', 409);
}
