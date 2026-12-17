/**
 * Xếp ca theo ngày (HrSchedules: người × ngày × ca). Ngày có xếp ca → chấm công chỉ gắn vào các ca đã xếp;
 * ngày không xếp → theo ca mặc định của nhân viên (HrEmployees.ShiftIds) như giai đoạn 1.
 * Ngày đã xếp mà không chấm, không có đơn / lễ → bảng công tính VẮNG.
 * ShiftId = 0 (DAY_OFF) = xếp NGÀY NGHỈ: không gắn ca, không tính vắng, không theo ca mặc định.
 */
import { executeQuery, executeNonQuery, getDbPool, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureHrSchema } from './schema';
import { assertNotLocked } from './settings';
import { addDays, isDateStr } from './time';
import { listShifts } from './config';
import { findOverlap, overlapMessage } from './shiftOverlap';

export const DAY_OFF = 0;

export interface ScheduleEntry {
  UserId: number;
  WorkDate: string;
  ShiftId: number;
}

export async function listSchedules(from: string, to: string, userId?: number | null): Promise<ScheduleEntry[]> {
  await ensureHrSchema();
  const rows = await executeQuery<any>(
    `SELECT UserId, WorkDate, ShiftId FROM HrSchedules WHERE WorkDate BETWEEN @F AND @T ${userId ? 'AND UserId = @U' : ''}
     ORDER BY WorkDate, UserId`,
    { F: { type: sql.Date, value: from }, T: { type: sql.Date, value: to }, U: { type: sql.Int, value: userId || 0 } }
  );
  return rows.map((r) => ({ UserId: Number(r.UserId), WorkDate: new Date(r.WorkDate).toISOString().slice(0, 10), ShiftId: Number(r.ShiftId) }));
}

/** Ca đã xếp của 1 người trong các ngày (để chấm công) — Map ngày → [ShiftId]. */
export async function scheduledShifts(userId: number, dates: string[]): Promise<Map<string, number[]>> {
  const ds = dates.filter(isDateStr).sort();
  const map = new Map<string, number[]>();
  if (!ds.length) return map;
  for (const e of await listSchedules(ds[0], ds[ds.length - 1], userId)) {
    if (!ds.includes(e.WorkDate)) continue;
    map.set(e.WorkDate, [...(map.get(e.WorkDate) || []), e.ShiftId]);
  }
  return map;
}

/**
 * Ghi lịch cho các ô (người, ngày): mỗi ô thay toàn bộ ca của ngày đó bằng `shiftIds`
 * (rỗng = bỏ xếp ca → theo ca mặc định; [0] = ngày nghỉ).
 */
export async function saveSchedules(cells: { userId: number; date: string; shiftIds: number[] }[], actor: string): Promise<number> {
  await ensureHrSchema();
  const valid = cells.filter((c) => Number(c.userId) > 0 && isDateStr(c.date)).slice(0, 2000);
  if (!valid.length) return 0;
  // 1 người không được có 2 ca trùng giờ trong cùng ngày
  if (valid.some((c) => (c.shiftIds || []).filter((n) => Number(n) > 0).length > 1)) {
    const all = await listShifts({ includeInactive: true });
    for (const c of valid) {
      const list = all.filter((s) => (c.shiftIds || []).map(Number).includes(s.Id));
      const p = findOverlap(list);
      if (p) throw Object.assign(new Error(`Ngày ${c.date}: ${overlapMessage(p)}`), { status: 400 });
    }
  }
  await assertNotLocked(valid.map((c) => c.date));
  const pool = await getDbPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const c of valid) {
      const req = new sql.Request(tx);
      req.input('U', sql.Int, Number(c.userId));
      req.input('D', sql.Date, c.date);
      req.input('By', sql.NVarChar(100), actor);
      let ids = Array.from(new Set((c.shiftIds || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0))).slice(0, 5);
      if (ids.some((n) => n > 0)) ids = ids.filter((n) => n > 0);
      else if (ids.length) ids = [DAY_OFF];
      await req.query(
        `DELETE FROM HrSchedules WHERE UserId = @U AND WorkDate = @D;
         ${ids.map((id) => `INSERT INTO HrSchedules (UserId, WorkDate, ShiftId, UpdatedBy) VALUES (@U, @D, ${id}, @By);`).join('\n')}`
      );
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback().catch(() => {});
    throw e;
  }
  const dates = valid.map((c) => c.date).sort();
  await logAudit(actor, actor, 'update', 'HrSchedule', `${dates[0]}..${dates[dates.length - 1]}`, `Xếp ca ${valid.length} ô`);
  return valid.length;
}

/** Sao chép lịch 7 ngày bắt đầu `fromMonday` sang tuần bắt đầu `toMonday` (ghi đè tuần đích). */
export async function copyWeek(fromMonday: string, toMonday: string, actor: string, userIds?: number[]): Promise<number> {
  if (!isDateStr(fromMonday) || !isDateStr(toMonday)) throw Object.assign(new Error('Ngày không hợp lệ'), { status: 400 });
  const src = await listSchedules(fromMonday, addDays(fromMonday, 6));
  const users = userIds?.length ? userIds : Array.from(new Set(src.map((e) => e.UserId)));
  const cells: { userId: number; date: string; shiftIds: number[] }[] = [];
  for (const u of users) {
    for (let i = 0; i < 7; i++) {
      const s = addDays(fromMonday, i);
      cells.push({ userId: u, date: addDays(toMonday, i), shiftIds: src.filter((e) => e.UserId === u && e.WorkDate === s).map((e) => e.ShiftId) });
    }
  }
  return saveSchedules(cells, actor);
}

export async function deleteSchedulesOfShift(shiftId: number): Promise<void> {
  await executeNonQuery('DELETE FROM HrSchedules WHERE ShiftId = @S AND WorkDate >= CAST(SYSUTCDATETIME() AS DATE)', {
    S: { type: sql.Int, value: shiftId },
  });
}
