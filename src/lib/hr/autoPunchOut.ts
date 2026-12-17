/**
 * Tự chấm RA khi hết ca mà nhân viên quên chấm (gọi mỗi phút từ zaloAlertScheduler + crontab `?cron=1`).
 *
 * Điều kiện (quy định `autoOutEnabled`):
 *  - Lượt chấm cuối của người đó là VÀO, chấm trên app (Source 'app') từ ĐIỆN THOẠI ĐÃ ĐƯỢC QUẢN LÝ XÁC MINH
 *    (HrMobileDevices.Status = 'approved', khớp UserId + DeviceId của lượt vào).
 *  - Lượt vào gắn ca cố định có giờ ra (không phải ca tính giờ / ca không cần chấm công).
 *  - CÓ BẰNG CHỨNG CÒN Ở CỬA HÀNG lúc hết ca (presence.ts): từ `autoOutCheckBeforeMin` phút trước giờ hết ca, server gửi
 *    thông báo ngầm 2 lần (lúc bắt đầu kiểm tra + đúng giờ hết ca), app tự đọc Wi-Fi (GPS nếu quy định cho phép) gửi về.
 * Làm nối ca (ca 5 + ca 6 xếp liền nhau) → giờ hết ca = giờ hết ca cuối của chuỗi.
 *
 * Quyết định lúc giờ hết ca + `autoOutDelayMin` (chưa quá 6 giờ):
 *  - Không có lần nào "ok" → KHÔNG tự chấm (trốn về sớm / máy không kiểm tra được) — để quản lý xử lý như quên chấm ra,
 *    báo nhân viên làm đơn quên chấm công.
 *  - Lần "ok" cuối không bị lần "away" nào sau đó → chấm ra đúng giờ hết ca.
 *  - Có lần "away" (đọc được Wi-Fi / GPS, không ở cửa hàng) sau lần "ok" cuối → chấm ra lúc lần "ok" cuối (tính về sớm).
 *
 * Lượt RA ghi Method/Source 'auto' + tên máy + kết quả kiểm tra. Ở lại làm thêm rồi chấm thật trong AUTO_OUT_REPLACE_HOURS giờ
 * → punch() huỷ lượt tự động, ghi lượt thật. Quản lý huỷ lượt tự động → không tự tạo lại.
 */
import { executeQuery, sql } from '@/lib/db';
import { listEmployees, listShifts } from './config';
import { earlyMinutesFor, shiftsForDate, slotOf, type ShiftSlot } from './punch';
import { scheduledShifts } from './schedules';
import { assertNotLocked, getRules } from './settings';
import { approvedDeviceMap } from './mobileDevices';
import { presenceChecks, requestPresence } from './presence';
import { notifyHrUsers } from './push';
import { ensureHrSchema } from './schema';
import { vnTimeStr } from './time';

/** Không tự chấm cho ca đã hết quá lâu (server tắt cả buổi rồi bật lại). */
const MAX_LATE_HOURS = 6;
/** Ca sau bắt đầu trong khoảng này quanh giờ hết ca trước → coi là làm nối ca. */
const CHAIN_GAP_MIN = 15;

/** "Giành" 1 mốc (gửi kiểm tra / báo kết quả) — dùng HrReminderLog, khoá (người, ngày, ca, loại). */
async function claim(userId: number, workDate: string, shiftId: number, kind: string): Promise<boolean> {
  const rows = await executeQuery<any>(
    `IF NOT EXISTS (SELECT 1 FROM HrReminderLog WHERE UserId = @U AND WorkDate = @D AND ShiftId = @S AND Kind = @K)
       INSERT INTO HrReminderLog (UserId, WorkDate, ShiftId, Kind) OUTPUT inserted.UserId VALUES (@U, @D, @S, @K)`,
    {
      U: { type: sql.Int, value: userId },
      D: { type: sql.Date, value: workDate },
      S: { type: sql.Int, value: shiftId },
      K: { type: sql.VarChar(5), value: kind },
    },
  ).catch(() => []);
  return rows.length > 0;
}

export async function runAutoPunchOut(): Promise<{ punched: number; checks: number }> {
  const rules = await getRules();
  if (!rules.autoOutEnabled) return { punched: 0, checks: 0 };
  await ensureHrSchema();

  // Lượt chấm cuối (trong 20 giờ) của mỗi người là VÀO trên app có mã máy
  const opens = await executeQuery<any>(
    `SELECT * FROM (
       SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.UserId ORDER BY p.PunchAt DESC, p.Id DESC) AS rn
       FROM HrPunches p WHERE p.IsVoid = 0 AND p.PunchAt > DATEADD(HOUR, -20, SYSUTCDATETIME())
     ) x WHERE x.rn = 1 AND x.Kind = 'in' AND x.Source = 'app' AND x.DeviceId IS NOT NULL AND x.ShiftId IS NOT NULL`,
  );
  if (!opens.length) return { punched: 0, checks: 0 };

  const devices = await approvedDeviceMap();
  const candidates = opens.filter((o) => devices.has(`${o.UserId}|${o.DeviceId}`));
  if (!candidates.length) return { punched: 0, checks: 0 };

  const [employees, allShifts] = await Promise.all([listEmployees(), listShifts({ includeInactive: true })]);
  const activeShifts = allShifts.filter((s) => s.IsActive);
  const now = Date.now();
  let punched = 0;
  let checks = 0;

  for (const o of candidates) {
    try {
      const userId = Number(o.UserId);
      const punchId = Number(o.Id);
      const emp = employees.find((e) => e.UserId === userId);
      if (!emp?.Enabled) continue;
      const shift = allShifts.find((s) => s.Id === Number(o.ShiftId));
      if (!shift || shift.Kind !== 'fixed' || shift.NoPunch || !shift.EndTime) continue;
      const workDate = new Date(o.WorkDate).toISOString().slice(0, 10);
      const openAt = new Date(o.PunchAt);

      // Chuỗi ca nối nhau trong ngày (ca 5 hết 14:30 → ca 6 bắt đầu 14:30)
      const sched = await scheduledShifts(userId, [workDate]);
      const daySlots = shiftsForDate(activeShifts, emp.ShiftIds, sched, workDate)
        .filter((s) => s.Kind === 'fixed' && !s.NoPunch)
        .map((s) => slotOf(s, workDate))
        .filter((s) => s.start && s.end);
      let target: ShiftSlot = slotOf(shift, workDate);
      if (!target.end) continue;
      for (let guard = 0; guard < 5; guard++) {
        const end = target.end!.getTime();
        const next = daySlots.find(
          (s) => s.shift.Id !== target.shift.Id && Math.abs(s.start!.getTime() - end) <= CHAIN_GAP_MIN * 60_000 && s.end!.getTime() > end,
        );
        if (!next) break;
        target = next;
      }
      const endAt = target.end!;
      if (openAt >= endAt) continue;
      const checkFrom = new Date(Math.max(endAt.getTime() - rules.autoOutCheckBeforeMin * 60_000, openAt.getTime()));
      const decideAt = endAt.getTime() + rules.autoOutDelayMin * 60_000;
      if (now < checkFrom.getTime() || now > endAt.getTime() + MAX_LATE_HOURS * 3_600_000) continue;
      const tokenExpiry = new Date(decideAt + 30 * 60_000);

      // 1. Gửi kiểm tra còn ở cửa hàng: lúc bắt đầu kiểm tra + đúng giờ hết ca
      if (now < decideAt) {
        if (await claim(userId, workDate, shift.Id, 'pc1')) checks += await requestPresence(userId, punchId, tokenExpiry);
        if (now >= endAt.getTime() && (await claim(userId, workDate, shift.Id, 'pc2'))) {
          checks += await requestPresence(userId, punchId, tokenExpiry);
        }
        continue;
      }

      // 2. Quyết định (1 lần / lượt vào)
      if (!(await claim(userId, workDate, shift.Id, 'pcd'))) continue;
      const list = await presenceChecks(punchId, new Date(checkFrom.getTime() - 60_000), new Date(decideAt));
      const oks = list.filter((c) => c.Status === 'ok');
      const lastOk = oks[oks.length - 1];
      if (!lastOk) {
        const away = list.find((c) => c.Status === 'away');
        await notifyHrUsers(
          [userId],
          'Chưa chấm công ra',
          away
            ? `Hết ${target.shift.Name} lúc ${vnTimeStr(endAt)} nhưng điện thoại không ở cửa hàng — hệ thống KHÔNG tự chấm ra. Làm đơn quên chấm công nếu bạn vẫn làm đủ ca.`
            : `Hết ${target.shift.Name} lúc ${vnTimeStr(endAt)} — không kiểm tra được bạn còn ở cửa hàng (bật Wi-Fi + cho app dùng vị trí mọi lúc). Hãy chấm công ra hoặc làm đơn quên chấm công.`,
          { hr: 'attendance' },
        );
        continue;
      }
      const leftAfter = list.some((c) => c.Status === 'away' && c.CheckedAt > lastOk.CheckedAt);
      const outAt = leftAfter ? new Date(Math.min(new Date(lastOk.CheckedAt).getTime(), endAt.getTime())) : endAt;
      try {
        await assertNotLocked([workDate]);
      } catch {
        continue;
      }
      const early = earlyMinutesFor(target, outAt);

      const dev = devices.get(`${userId}|${o.DeviceId}`)!;
      const shiftName = `${shift.Name}${shift.StartTime ? ` (${shift.StartTime}-${shift.EndTime})` : ''}`;
      const where = `${lastOk.Method === 'wifi' ? `Wi-Fi ${lastOk.WifiSsid || ''}`.trim() : `GPS ${lastOk.DistanceM ?? ''} m`} lúc ${vnTimeStr(new Date(lastOk.CheckedAt))}`;
      const note = [
        leftAfter
          ? `Tự chấm ra theo lần cuối còn ở cửa hàng (${where}) — sau đó máy đã rời cửa hàng`
          : `Tự chấm ra lúc hết ${target.shift.Name} (quên chấm) · còn ở cửa hàng: ${where}`,
        target.shift.Id !== shift.Id ? `Làm nối sang ${target.shift.Name}` : '',
        `máy đã xác minh: ${dev.DeviceName || dev.DeviceId}`,
      ]
        .filter(Boolean)
        .join(' · ');
      const rows = await executeQuery<any>(
        `INSERT INTO HrPunches (UserId, UserName, PunchAt, WorkDate, Kind, ShiftId, ShiftName, LocationId, LocationName, Method,
           DeviceId, DeviceName, LateMinutes, EarlyMinutes, OffShift, Source, Note, CreatedBy)
         OUTPUT inserted.Id
         SELECT @U, @Name, @At, @WD, 'out', @ShiftId, @ShiftName, @LocId, @LocName, 'auto',
           @DevId, @DevName, 0, @Early, 0, 'auto', @Note, N'Hệ thống'
         WHERE NOT EXISTS (SELECT 1 FROM HrPunches WHERE UserId = @U AND IsVoid = 0 AND PunchAt > @OpenAt)
           AND NOT EXISTS (SELECT 1 FROM HrPunches WHERE UserId = @U AND Source = 'auto' AND PunchAt = @At)`,
        {
          U: { type: sql.Int, value: userId },
          Name: { type: sql.NVarChar(100), value: o.UserName || emp.Name },
          At: { type: sql.DateTime2, value: outAt },
          OpenAt: { type: sql.DateTime2, value: openAt },
          WD: { type: sql.Date, value: workDate },
          ShiftId: { type: sql.Int, value: shift.Id },
          ShiftName: { type: sql.NVarChar(100), value: shiftName },
          LocId: { type: sql.Int, value: o.LocationId ?? null },
          LocName: { type: sql.NVarChar(100), value: o.LocationName ?? null },
          DevId: { type: sql.VarChar(64), value: String(o.DeviceId).slice(0, 64) },
          DevName: { type: sql.NVarChar(200), value: (dev.DeviceName || '').slice(0, 200) || null },
          Early: { type: sql.Int, value: early },
          Note: { type: sql.NVarChar(500), value: note.slice(0, 500) },
        },
      );
      if (!rows.length) continue;
      punched++;
      await notifyHrUsers(
        [userId],
        'Đã tự chấm công ra',
        leftAfter
          ? `Chấm ra lúc ${vnTimeStr(outAt)} (lần cuối máy còn ở cửa hàng)${early ? ` · về sớm ${early} phút` : ''}.`
          : `${target.shift.Name} hết lúc ${vnTimeStr(endAt)} — hệ thống đã chấm ra giúp bạn. Còn đang làm thì bấm Chấm công lại khi về.`,
        { hr: 'attendance' },
      );
    } catch (e) {
      console.error('[hr-auto-out]', (e as Error).message);
    }
  }
  return { punched, checks };
}
