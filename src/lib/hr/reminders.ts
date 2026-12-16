/**
 * Nhắc chấm công qua thông báo đẩy (app), gọi mỗi phút từ zaloAlertScheduler:
 *  - VÀO: trong `remindBeforeMin` phút trước giờ vào ca cố định mà chưa chấm vào ca đó.
 *  - RA: sau giờ ra `remindAfterMin` phút (tối đa 3 giờ) mà vẫn đang trong ca (chưa chấm ra).
 * Bỏ qua ngày lễ, ngày nghỉ đã duyệt, ca tính giờ. Chống gửi trùng bằng khoá chính HrReminderLog (người, ngày, ca, loại).
 */
import { executeQuery, sql } from '@/lib/db';
import { listEmployees, listShifts } from './config';
import { listPunches, shiftsForDate } from './punch';
import { approvedRequests } from './requests';
import { listSchedules } from './schedules';
import { getRules, listHolidays } from './settings';
import { notifyHrUsers } from './push';
import { addDays, atVn, vnDateStr } from './time';

async function claim(userId: number, workDate: string, shiftId: number, kind: 'in' | 'out'): Promise<boolean> {
  const rows = await executeQuery<any>(
    `IF NOT EXISTS (SELECT 1 FROM HrReminderLog WHERE UserId = @U AND WorkDate = @D AND ShiftId = @S AND Kind = @K)
       INSERT INTO HrReminderLog (UserId, WorkDate, ShiftId, Kind) OUTPUT inserted.UserId VALUES (@U, @D, @S, @K)`,
    {
      U: { type: sql.Int, value: userId },
      D: { type: sql.Date, value: workDate },
      S: { type: sql.Int, value: shiftId },
      K: { type: sql.VarChar(5), value: kind },
    }
  ).catch(() => []);
  return rows.length > 0;
}

export async function runAttendanceReminders(): Promise<{ sent: number }> {
  const rules = await getRules();
  if (!rules.remindEnabled) return { sent: 0 };
  const now = new Date();
  const today = vnDateStr(now);
  const yesterday = addDays(today, -1);
  const employees = (await listEmployees()).filter((e) => e.Enabled && (!e.EndDate || e.EndDate >= today));
  if (!employees.length) return { sent: 0 };
  const [shifts, schedules, punches, requests, holidays] = await Promise.all([
    listShifts(),
    listSchedules(yesterday, today),
    listPunches({ from: yesterday, to: today }),
    approvedRequests(yesterday, today),
    listHolidays(yesterday, today),
  ]);
  const holiday = new Set(holidays.map((h) => h.Date));
  let sent = 0;
  const nowMs = now.getTime();

  for (const emp of employees) {
    const sched = new Map<string, number[]>();
    for (const s of schedules) if (s.UserId === emp.UserId) sched.set(s.WorkDate, [...(sched.get(s.WorkDate) || []), s.ShiftId]);
    const myPunches = punches.filter((p) => p.UserId === emp.UserId);
    const onLeave = (date: string) =>
      requests.some((r) => r.UserId === emp.UserId && ['leave', 'unpaid', 'business'].includes(r.Type) && !r.HalfDay && r.FromDate <= date && r.ToDate >= date);

    for (const date of [yesterday, today]) {
      if (holiday.has(date) || onLeave(date)) continue;
      for (const s of shiftsForDate(shifts, emp.ShiftIds, sched, date)) {
        if (s.Kind !== 'fixed' || s.NoPunch || !s.StartTime || !s.EndTime) continue;
        const start = atVn(date, s.StartTime).getTime();
        let end = atVn(date, s.EndTime).getTime();
        if (end <= start) end += 86_400_000;
        const list = myPunches.filter((p) => p.WorkDate === date && p.ShiftId === s.Id).sort((a, b) => a.PunchAt.localeCompare(b.PunchAt));

        // Nhắc vào ca
        if (date === today && nowMs >= start - rules.remindBeforeMin * 60_000 && nowMs < start && !list.some((p) => p.Kind === 'in')) {
          if (await claim(emp.UserId, date, s.Id, 'in')) {
            sent += await notifyHrUsers([emp.UserId], 'Sắp vào ca', `${s.Name} bắt đầu lúc ${s.StartTime} — nhớ chấm công vào`, { hr: 'attendance' });
          }
        }
        // Nhắc ra ca: lượt cuối của ca là VÀO
        const last = list[list.length - 1];
        const after = end + rules.remindAfterMin * 60_000;
        if (last?.Kind === 'in' && nowMs >= after && nowMs < after + 3 * 3_600_000) {
          if (await claim(emp.UserId, date, s.Id, 'out')) {
            sent += await notifyHrUsers([emp.UserId], 'Chưa chấm công ra', `${s.Name} đã kết thúc lúc ${s.EndTime} — nhớ chấm công ra`, { hr: 'attendance' });
          }
        }
      }
    }
  }
  return { sent };
}
