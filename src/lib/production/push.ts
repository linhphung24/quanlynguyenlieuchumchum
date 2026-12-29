/**
 * Thông báo đẩy cho app "Chum Chum Bếp" (FCM, cùng project Firebase + service account với app Chat).
 * Thiết bị lưu bảng RIÊNG ProductionPushDevices → app Bếp không nhận thông báo tin nhắn chat và ngược lại.
 *
 * Gửi khi: có việc mới (bánh đặt tự sinh / quản lý giao việc), việc được giao cho người khác, bình luận mới.
 * Thông báo gửi RIÊNG cho người / tổ còn được lưu vào chuông thông báo của từng người (inbox.ts) — kể cả khi chưa cấu hình FCM.
 * Việc có AssignedTo → chỉ gửi thiết bị của người đó; giao cho nhóm → các thành viên nhóm;
 * chưa giao ai → gửi mọi thiết bị (trừ người vừa tạo).
 */
import { helperNames } from './taskHelpers';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { isFcmConfigured, sendFcm, type AppPlatform } from '@/lib/chat/fcm';
import { fmtPickupTime } from '@/lib/chat/orderText';
import { groupMemberNames } from './groups';
import { recordNotifications } from './inbox';

let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = executeNonQuery(`
      IF OBJECT_ID('ProductionPushDevices') IS NULL
      BEGIN
        CREATE TABLE ProductionPushDevices (
          Id         INT IDENTITY(1,1) PRIMARY KEY,
          Token      NVARCHAR(700) NOT NULL,
          UserName   NVARCHAR(100) NOT NULL,
          Platform   VARCHAR(10)   NOT NULL,
          DeviceName NVARCHAR(300) NULL,
          CreatedAt  DATETIME2 NOT NULL CONSTRAINT DF_ProductionPushDevices_CreatedAt DEFAULT SYSUTCDATETIME(),
          LastSentAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_ProductionPushDevices_Token ON ProductionPushDevices(Token);
      END`)
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

export { isFcmConfigured };

export async function saveProductionDevice(token: string, platform: AppPlatform, userName: string, deviceName: string | null) {
  if (!token || token.length > 700) throw new Error('FCM token không hợp lệ');
  await ensureTable();
  await executeNonQuery(
    `UPDATE ProductionPushDevices SET UserName = @U, Platform = @Pl, DeviceName = @D WHERE Token = @T;
     IF @@ROWCOUNT = 0
       INSERT INTO ProductionPushDevices (Token, UserName, Platform, DeviceName) VALUES (@T, @U, @Pl, @D);`,
    {
      T: { type: sql.NVarChar(700), value: token },
      U: { type: sql.NVarChar(100), value: userName },
      Pl: { type: sql.VarChar(10), value: platform },
      D: { type: sql.NVarChar(300), value: deviceName ? deviceName.slice(0, 300) : null },
    }
  );
}

export async function deleteProductionDevice(token: string) {
  await ensureTable();
  await executeNonQuery('DELETE FROM ProductionPushDevices WHERE Token = @T', { T: { type: sql.NVarChar(700), value: token } });
}

interface DeviceRow {
  Id: number;
  Token: string;
  UserName: string;
}

async function sendToDevices(devices: DeviceRow[], title: string, body: string, tag: string, data: Record<string, string>) {
  if (!devices.length || !isFcmConfigured()) return 0;
  let sent = 0;
  await Promise.all(
    devices.map(async (d) => {
      const r = await sendFcm(d.Token, { title, body, tag, data });
      if (r === 'ok') {
        sent++;
        await executeNonQuery('UPDATE ProductionPushDevices SET LastSentAt = SYSUTCDATETIME() WHERE Id = @Id', {
          Id: { type: sql.Int, value: d.Id },
        }).catch(() => {});
      } else if (r === 'gone') {
        await executeNonQuery('DELETE FROM ProductionPushDevices WHERE Id = @Id', { Id: { type: sql.Int, value: d.Id } }).catch(() => {});
      }
    })
  );
  return sent;
}

export async function sendProductionTestPush(token: string) {
  await ensureTable();
  const rows = await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices WHERE Token = @T', {
    T: { type: sql.NVarChar(700), value: token },
  });
  if (!rows.length) throw new Error('Thiết bị này chưa được đăng ký nhận thông báo trên server — đăng xuất rồi đăng nhập lại app');
  if (!isFcmConfigured()) throw new Error('Server chưa cấu hình FCM (FCM_SERVICE_ACCOUNT_FILE)');
  return sendToDevices(rows, 'Chum Chum Bếp', 'Thông báo thử — thiết bị này đã nhận được thông báo việc mới.', 'test', { type: 'test' });
}

/**
 * Báo việc mới / việc vừa được giao. Không ném lỗi (gọi sau khi đã lưu việc).
 * @param exceptUser người thao tác — không tự báo cho chính mình (trừ khi giao cho chính mình)
 */
export async function notifyTask(taskId: number, reason: 'new' | 'assigned' | 'urgent' | 'changed', exceptUser?: string) {
  try {
    await ensureTable();
    const rows = await executeQuery<any>(
      `SELECT t.Id, t.Code, t.Kind, t.Title, t.DueAt, t.AssignedTo, t.Items, t.Status, t.Priority, t.AssignedGroupId, t.Steps, t.StepIndex,
              (SELECT Name FROM ProductionGroups g WHERE g.Id = t.AssignedGroupId) AS GroupName
       FROM ProductionTasks t WHERE t.Id = @Id`,
      { Id: { type: sql.Int, value: taskId } }
    );
    const t = rows[0];
    if (!t || (t.Status !== 'todo' && t.Status !== 'doing')) return;

    // Tổ phụ trách bước đang chờ làm (quy trình có gắn tổ)
    let stepGroupId = 0;
    try {
      const steps = JSON.parse(t.Steps || '[]') as { groupId?: number | null }[];
      stepGroupId = Number(steps[(t.StepIndex != null ? Number(t.StepIndex) : -1) + 1]?.groupId) || 0;
    } catch {}
    let devices: DeviceRow[];
    /** Người nhận cá nhân (lưu vào chuông thông báo); việc chưa giao ai báo mọi máy → không lưu. */
    let personal: string[] = [];
    if (t.AssignedTo) {
      devices = await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices WHERE UserName = @U', {
        U: { type: sql.NVarChar(100), value: t.AssignedTo },
      });
      if (t.AssignedTo !== exceptUser) personal = [t.AssignedTo];
    } else if (t.AssignedGroupId || stepGroupId) {
      const members = new Set(await groupMemberNames(Number(t.AssignedGroupId) || stepGroupId));
      devices = (await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices')).filter(
        (d) => members.has(d.UserName) && d.UserName !== exceptUser
      );
      personal = Array.from(members).filter((m) => m !== exceptUser);
    } else {
      devices = await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices');
      if (exceptUser) devices = devices.filter((d) => d.UserName !== exceptUser);
    }
    // Người hỗ trợ: việc đổi nội dung / chuyển GẤP cũng cần biết (lúc được gọi có thông báo riêng — notifyHelpers)
    if (reason === 'urgent' || reason === 'changed') {
      const extra = new Set((await helperNames(taskId)).filter((n) => n !== exceptUser && !personal.includes(n)));
      if (extra.size) {
        const have = new Set(devices.map((d) => d.Id));
        const more = await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices');
        devices = [...devices, ...more.filter((d) => extra.has(d.UserName) && !have.has(d.Id))];
        personal = [...personal, ...Array.from(extra)];
      }
    }
    if (!devices.length && !personal.length) return;

    let items = '';
    try {
      items = (JSON.parse(t.Items || '[]') as { name: string; qty: number; unit?: string }[])
        .map((i) => `${i.qty}${i.unit ? ' ' + i.unit : ''} ${i.name}`)
        .join(', ');
    } catch {}
    const due = t.DueAt ? fmtPickupTime(new Date(t.DueAt)) : '';
    const kind = t.Kind === 'order' ? 'Bánh đặt' : t.Kind === 'wholesale' ? 'Đơn sỉ' : t.Kind === 'ready' ? 'Bánh bán sẵn' : t.Kind === 'waste' ? 'Hủy hàng' : t.Kind === 'material' ? 'Gọi nguyên liệu' : t.Kind === 'stocktake' ? 'Kiểm kê' : 'Bánh lẻ';
    const urgent = Number(t.Priority) >= 3 ? '🔴 GẤP · ' : Number(t.Priority) === 2 ? 'Ưu tiên cao · ' : '';
    const title =
      urgent +
      (reason === 'assigned'
        ? !t.AssignedTo && t.GroupName
          ? `Nhóm ${t.GroupName} được giao việc: ${t.Title}`
          : `Bạn được giao việc: ${t.Title}`
        : reason === 'urgent'
        ? `Chuyển sang GẤP: ${t.Title}`
        : reason === 'changed'
        ? `Việc thay đổi: ${t.Title}`
        : `${kind} mới: ${t.Title}`);
    const body = [due ? `Hạn ${due}` : '', items].filter(Boolean).join(' · ').slice(0, 200) || t.Code;
    await recordNotifications(personal, { kind: reason === 'new' ? 'task_new' : `task_${reason}`, title, body, taskId: Number(t.Id) });
    await sendToDevices(devices, title, body, `task-${t.Id}`, { type: 'task', taskId: String(t.Id) });
  } catch (e) {
    console.error('[production-push] lỗi gửi thông báo', (e as Error).message);
  }
}

/**
 * Việc chuyển tới bước do 1 TỔ phụ trách (WorkflowStep.groupId) → báo các thành viên tổ (trừ người vừa bấm).
 * Không ném lỗi.
 */
export async function notifyStepGroup(taskId: number, groupId: number, stepLabel: string, exceptUser?: string) {
  try {
    await ensureTable();
    const rows = await executeQuery<any>(
      `SELECT t.Id, t.Code, t.Title, t.DueAt, t.Priority, (SELECT Name FROM ProductionGroups g WHERE g.Id = @G) AS GroupName
       FROM ProductionTasks t WHERE t.Id = @Id`,
      { Id: { type: sql.Int, value: taskId }, G: { type: sql.Int, value: groupId } }
    );
    const t = rows[0];
    if (!t) return;
    const members = new Set(await groupMemberNames(groupId));
    const devices = (await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices')).filter(
      (d) => members.has(d.UserName) && d.UserName !== exceptUser
    );
    const due = t.DueAt ? fmtPickupTime(new Date(t.DueAt)) : '';
    const urgent = Number(t.Priority) >= 3 ? '🔴 GẤP · ' : '';
    const title = `${urgent}${t.GroupName ? t.GroupName + ' · ' : ''}tới lượt "${stepLabel}": ${t.Title}`;
    const body = [due ? `Hạn ${due}` : '', t.Code].filter(Boolean).join(' · ');
    await recordNotifications(
      Array.from(members).filter((m) => m !== exceptUser),
      { kind: 'task_step', title, body, taskId: Number(t.Id) }
    );
    await sendToDevices(devices, title, body, `task-${t.Id}`, { type: 'task', taskId: String(t.Id) });
  } catch (e) {
    console.error('[production-push] lỗi gửi thông báo tổ', (e as Error).message);
  }
}

/** Vừa được gọi vào hỗ trợ 1 việc. Không ném lỗi. */
export async function notifyHelpers(taskId: number, names: string[], byUser: string) {
  try {
    const [t] = await executeQuery<any>(
      `SELECT t.Title, t.Code, t.DueAt, t.Priority, t.AssignedTo, (SELECT Name FROM ProductionGroups g WHERE g.Id = t.AssignedGroupId) AS GroupName
       FROM ProductionTasks t WHERE t.Id = @Id`,
      { Id: { type: sql.Int, value: taskId } }
    );
    if (!t) return;
    const main = t.AssignedTo || (t.GroupName ? `tổ ${t.GroupName}` : '');
    const body = [t.DueAt ? `Hạn ${fmtPickupTime(new Date(t.DueAt))}` : '', main ? `Làm cùng ${main}` : '', `${byUser} gọi`].filter(Boolean).join(' · ');
    await notifyUsers(
      taskId,
      names.filter((n) => n !== byUser),
      `${Number(t.Priority) >= 3 ? 'GẤP · ' : ''}Bạn được gọi hỗ trợ: ${t.Title}`,
      body
    );
  } catch (e) {
    console.error('[production-push] lỗi báo người hỗ trợ', (e as Error).message);
  }
}

/** Báo cho vài người cụ thể (theo tên đăng nhập / họ tên lưu trên thiết bị). Không ném lỗi. */
export async function notifyUsers(taskId: number, users: string[], title: string, body: string) {
  try {
    if (!users.length) return;
    await ensureTable();
    const set = new Set(users.filter(Boolean));
    await recordNotifications(set, { kind: 'task_info', title, body: body.slice(0, 200), taskId });
    const devices = (await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices')).filter((d) => set.has(d.UserName));
    await sendToDevices(devices, title, body.slice(0, 200), `task-${taskId}`, { type: 'task', taskId: String(taskId) });
  } catch (e) {
    console.error('[production-push] lỗi gửi thông báo', (e as Error).message);
  }
}

/**
 * Báo bình luận mới: người được giao, người tạo, người đã làm và những ai từng bình luận việc này (trừ người viết).
 * Không ném lỗi.
 */
export async function notifyComment(taskId: number, author: string, text: string) {
  try {
    await ensureTable();
    const rows = await executeQuery<any>(
      `SELECT Id, Title, AssignedTo, CreatedBy, StartedBy, CompletedBy FROM ProductionTasks WHERE Id = @Id`,
      { Id: { type: sql.Int, value: taskId } }
    );
    const t = rows[0];
    if (!t) return;
    const commenters = await executeQuery<{ UserName: string }>(
      `SELECT DISTINCT UserName FROM ProductionTaskComments WHERE TaskId = @Id AND Kind = 'comment'`,
      { Id: { type: sql.Int, value: taskId } }
    );
    const users = new Set<string>(
      [t.AssignedTo, t.CreatedBy, t.StartedBy, t.CompletedBy, ...(await helperNames(taskId)), ...commenters.map((c) => c.UserName)].filter(
        (u): u is string => !!u && u !== author && u !== 'system'
      )
    );
    if (!users.size) return;
    await recordNotifications(users, { kind: 'task_comment', title: `${author} bình luận: ${t.Title}`, body: text.slice(0, 200), taskId: Number(t.Id) });
    const devices = (await executeQuery<DeviceRow>('SELECT Id, Token, UserName FROM ProductionPushDevices')).filter((d) =>
      users.has(d.UserName)
    );
    await sendToDevices(devices, `${author} bình luận: ${t.Title}`, text.slice(0, 200), `comment-${t.Id}`, {
      type: 'task',
      taskId: String(t.Id),
    });
  } catch (e) {
    console.error('[production-push] lỗi gửi thông báo bình luận', (e as Error).message);
  }
}
