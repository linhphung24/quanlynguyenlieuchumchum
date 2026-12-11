/**
 * Thông báo đẩy của phân hệ Nhân sự (đơn từ, phiếu lương, nhắc chấm công). Thiết bị lưu bảng RIÊNG HrPushDevices
 * (theo UserId) — người chỉ chấm công không nhận thông báo việc bếp / tin chat và ngược lại.
 * Data gửi kèm: `hr` = requests | approvals | payslip | attendance → app mở đúng màn.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { isFcmConfigured, sendFcm, type AppPlatform } from '@/lib/chat/fcm';
import { ensureHrSchema } from './schema';

export { isFcmConfigured };

export async function saveHrDevice(token: string, platform: AppPlatform, userId: number, deviceName: string | null) {
  if (!token || token.length > 700) throw new Error('FCM token không hợp lệ');
  await ensureHrSchema();
  await executeNonQuery(
    `UPDATE HrPushDevices SET UserId = @U, Platform = @Pl, DeviceName = @D WHERE Token = @T;
     IF @@ROWCOUNT = 0 INSERT INTO HrPushDevices (Token, UserId, Platform, DeviceName) VALUES (@T, @U, @Pl, @D);`,
    {
      T: { type: sql.NVarChar(700), value: token },
      U: { type: sql.Int, value: userId },
      Pl: { type: sql.VarChar(10), value: platform },
      D: { type: sql.NVarChar(300), value: deviceName ? deviceName.slice(0, 300) : null },
    }
  );
}

export async function deleteHrDevice(token: string) {
  await ensureHrSchema();
  await executeNonQuery('DELETE FROM HrPushDevices WHERE Token = @T', { T: { type: sql.NVarChar(700), value: token } });
}

/** Gửi cho danh sách người dùng. Không ném lỗi. Trả số thiết bị đã gửi. */
export async function notifyHrUsers(userIds: number[], title: string, body: string, data: Record<string, string> = {}): Promise<number> {
  try {
    const ids = Array.from(new Set(userIds.filter((n) => Number.isInteger(n) && n > 0)));
    if (!ids.length || !isFcmConfigured()) return 0;
    await ensureHrSchema();
    const devices = await executeQuery<any>(`SELECT Id, Token FROM HrPushDevices WHERE UserId IN (${ids.join(',')})`);
    let sent = 0;
    await Promise.all(
      devices.map(async (d) => {
        const r = await sendFcm(d.Token, { title, body, tag: data.tag || `hr-${data.hr || 'info'}`, data });
        if (r === 'ok') sent++;
        else if (r === 'gone') {
          await executeNonQuery('DELETE FROM HrPushDevices WHERE Id = @Id', { Id: { type: sql.Int, value: d.Id } }).catch(() => {});
        }
      })
    );
    return sent;
  } catch (e) {
    console.error('[hr-push]', e);
    return 0;
  }
}
