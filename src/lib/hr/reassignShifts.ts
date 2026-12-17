/**
 * Gắn lại ca cho các lượt chấm đã có theo cấu hình ca HIỆN TẠI (ca mặc định trong hồ sơ + lịch xếp ca).
 * Dùng khi gán / sửa ca sau khi nhân viên đã chấm (lượt chấm lưu ca + phút muộn / sớm ngay lúc chấm).
 * Giữ nguyên giờ chấm và loại VÀO / RA; chỉ tính lại ca, ngày công, phút đi muộn / về sớm, "ngoài ca".
 * Tháng đã khoá bảng công → bỏ qua. Lượt từ đơn quên chấm công đã chọn ca → giữ nguyên.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureHrSchema } from './schema';
import { HrShift, listEmployees, listShifts } from './config';
import { classifyPunch, ClassifyContext, Punch } from './punch';
import { getRules, isMonthLocked } from './settings';
import { scheduledShifts } from './schedules';
import { addDays, atVn, isDateStr } from './time';

const OPEN_WINDOW_MS = 20 * 3600_000;
const MAX_DAYS = 62;

/** Ghi chú do hệ thống tự sinh khi gắn ca — bỏ đi trước khi ghi ghi chú mới. */
const AUTO_NOTE = [
  /^Vào lại sau nghỉ giữa ca$/,
  /^Chấm vào ngoài giờ ca$/,
  /^Lượt vào trước \(.*\) chưa chấm ra$/,
  /^Làm nối sang /,
  /^Ra nghỉ giữa ca$/,
  /^Không có giờ vào$/,
];

const shiftLabel = (s: HrShift | null) => (s ? `${s.Name}${s.StartTime ? ` (${s.StartTime}-${s.EndTime})` : ''}` : null);

export interface ReassignUserSummary {
  userId: number;
  name: string;
  code: string | null;
  punches: number;
  changed: number;
  noShiftBefore: number;
  noShiftAfter: number;
  lateBefore: number;
  lateAfter: number;
  earlyBefore: number;
  earlyAfter: number;
}

export interface ReassignResult {
  from: string;
  to: string;
  dryRun: boolean;
  punches: number;
  changed: number;
  skippedLocked: number;
  lockedMonths: string[];
  users: ReassignUserSummary[];
}

const count = (n: number) => (n > 0 ? 1 : 0);

export async function reassignPunchShifts(opts: {
  from: string;
  to: string;
  userIds?: number[] | null;
  dryRun: boolean;
  actor: string;
}): Promise<ReassignResult> {
  await ensureHrSchema();
  const { from, to } = opts;
  if (!isDateStr(from) || !isDateStr(to) || from > to) throw Object.assign(new Error('Khoảng ngày không hợp lệ'), { status: 400 });
  const days = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000) + 1;
  if (days > MAX_DAYS) throw Object.assign(new Error(`Tối đa ${MAX_DAYS} ngày / lần`), { status: 400 });

  const wanted = opts.userIds?.length ? new Set(opts.userIds.map(Number)) : null;
  const employees = (await listEmployees()).filter((e) => e.Configured && !e.NotStaff && (!wanted || wanted.has(e.UserId)));
  const [allShifts, allShiftsInclInactive, rules] = await Promise.all([listShifts(), listShifts({ includeInactive: true }), getRules()]);

  // Tháng đã khoá trong khoảng (kể cả tháng liền kề cho ca qua đêm)
  const months = new Set<string>();
  for (let d = addDays(from, -1); d <= addDays(to, 1); d = addDays(d, 1)) months.add(d.slice(0, 7));
  const locked = new Set<string>();
  for (const m of Array.from(months)) if (await isMonthLocked(m)) locked.add(m);

  // Nạp lượt chấm: từ đầu ngày trước `from` (làm lượt trước) tới trưa ngày sau `to` (lượt ra ca qua đêm)
  const startAt = atVn(addDays(from, -1), '00:00');
  const endAt = atVn(addDays(to, 1), '12:00');
  const result: ReassignResult = { from, to, dryRun: opts.dryRun, punches: 0, changed: 0, skippedLocked: 0, lockedMonths: Array.from(locked).sort(), users: [] };
  if (!employees.length) return result;

  const rows = await executeQuery<any>(
    `SELECT Id, UserId, PunchAt, WorkDate, Kind, ShiftId, LateMinutes, EarlyMinutes, OffShift, Source, Note
       FROM HrPunches
      WHERE IsVoid = 0 AND PunchAt >= @A AND PunchAt < @B
      ORDER BY UserId, PunchAt, Id`,
    { A: { type: sql.DateTime2, value: startAt }, B: { type: sql.DateTime2, value: endAt } }
  );
  const byUser = new Map<number, any[]>();
  for (const r of rows) {
    const u = Number(r.UserId);
    if (!byUser.has(u)) byUser.set(u, []);
    byUser.get(u)!.push(r);
  }

  const schedDates: string[] = [];
  for (let d = addDays(from, -2); d <= addDays(to, 1); d = addDays(d, 1)) schedDates.push(d);

  for (const emp of employees) {
    const list = byUser.get(emp.UserId) || [];
    if (!list.length) continue;
    const ctx: ClassifyContext = { allShifts, allShiftsInclInactive, rules, sched: await scheduledShifts(emp.UserId, schedDates) };
    const sum: ReassignUserSummary = {
      userId: emp.UserId, name: emp.Name || emp.FullName || emp.Username, code: emp.EmployeeCode || null,
      punches: 0, changed: 0, noShiftBefore: 0, noShiftAfter: 0, lateBefore: 0, lateAfter: 0, earlyBefore: 0, earlyAfter: 0,
    };
    let prev: Punch | null = null;
    for (const r of list) {
      const at = new Date(r.PunchAt);
      const oldWd = new Date(r.WorkDate).toISOString().slice(0, 10);
      const cur: Punch = {
        Id: Number(r.Id), UserId: emp.UserId, UserName: '', PunchAt: at.toISOString(), WorkDate: oldWd,
        Kind: r.Kind === 'out' ? 'out' : 'in', ShiftId: r.ShiftId === null ? null : Number(r.ShiftId), ShiftName: null,
        LocationId: null, LocationName: null, Method: 'manual', DistanceM: null, AccuracyM: null, WifiSsid: null, SelfieUrl: null,
        DeviceName: null, LateMinutes: Number(r.LateMinutes) || 0, EarlyMinutes: Number(r.EarlyMinutes) || 0, OffShift: !!r.OffShift,
        Source: r.Source || 'app', Note: r.Note || null, IsVoid: false, VoidBy: null, VoidReason: null, CreatedBy: '',
      };
      const p: Punch | null = prev && at.getTime() - new Date(prev.PunchAt).getTime() < OPEN_WINDOW_MS ? prev : null;
      const keep = cur.Source === 'request' && cur.ShiftId !== null;
      let next = cur;
      if (!keep) {
        const open = p?.Kind === 'in' ? p : null;
        const c = await classifyPunch(emp.UserId, emp.ShiftIds, cur.Kind, at, open, null, p, ctx);
        const kept = String(cur.Note || '')
          .split(' · ')
          .map((x) => x.trim())
          .filter((x) => x && !AUTO_NOTE.some((re) => re.test(x)));
        next = {
          ...cur,
          WorkDate: c.workDate,
          ShiftId: c.shift?.Id ?? null,
          ShiftName: shiftLabel(c.shift),
          LateMinutes: c.late,
          EarlyMinutes: c.early,
          OffShift: c.offShift,
          Note: [...kept, ...c.notes].join(' · ').slice(0, 500) || null,
        };
      }
      prev = next;

      const inRange = (d: string) => d >= from && d <= to;
      if (!inRange(oldWd) && !inRange(next.WorkDate)) continue;
      if (locked.has(oldWd.slice(0, 7)) || locked.has(next.WorkDate.slice(0, 7))) {
        result.skippedLocked++;
        continue;
      }
      sum.punches++;
      sum.noShiftBefore += cur.ShiftId === null ? 1 : 0;
      sum.noShiftAfter += next.ShiftId === null ? 1 : 0;
      sum.lateBefore += count(cur.LateMinutes);
      sum.lateAfter += count(next.LateMinutes);
      sum.earlyBefore += count(cur.EarlyMinutes);
      sum.earlyAfter += count(next.EarlyMinutes);
      const changed =
        next.ShiftId !== cur.ShiftId ||
        next.WorkDate !== cur.WorkDate ||
        next.LateMinutes !== cur.LateMinutes ||
        next.EarlyMinutes !== cur.EarlyMinutes ||
        next.OffShift !== cur.OffShift;
      if (!changed) continue;
      sum.changed++;
      if (opts.dryRun) continue;
      await executeNonQuery(
        `UPDATE HrPunches SET WorkDate = @WD, ShiftId = @S, ShiftName = @SN, LateMinutes = @L, EarlyMinutes = @E, OffShift = @O, Note = @N
          WHERE Id = @Id AND IsVoid = 0`,
        {
          Id: { type: sql.Int, value: cur.Id },
          WD: { type: sql.Date, value: next.WorkDate },
          S: { type: sql.Int, value: next.ShiftId },
          SN: { type: sql.NVarChar(100), value: next.ShiftName },
          L: { type: sql.Int, value: next.LateMinutes },
          E: { type: sql.Int, value: next.EarlyMinutes },
          O: { type: sql.Bit, value: next.OffShift ? 1 : 0 },
          N: { type: sql.NVarChar(500), value: next.Note },
        }
      );
    }
    if (sum.punches) {
      result.users.push(sum);
      result.punches += sum.punches;
      result.changed += sum.changed;
    }
  }
  result.users.sort((a, b) => b.changed - a.changed || a.name.localeCompare(b.name, 'vi'));

  if (!opts.dryRun && result.changed) {
    await logAudit(
      opts.actor, opts.actor, 'update', 'HrPunch', 'reassign',
      `Gắn lại ca cho lượt chấm ${from} → ${to}: đổi ${result.changed}/${result.punches} lượt, ${result.users.filter((u) => u.changed).length} nhân viên` +
        (result.skippedLocked ? `, bỏ qua ${result.skippedLocked} lượt tháng đã khoá` : '')
    );
  }
  return result;
}
