/**
 * Nhắc nhở công việc bếp vào NHÓM ZALO CHUNG (Quản trị → App Bếp: tab & nhóm → "Nhắc nhở nhóm Zalo").
 *  1. Đơn đi ship: từ `remindBeforeMin` phút (mặc định 120) trước giờ khách nhận, cứ `repeatMin` phút (mặc định 30)
 *     nhắc lại 1 lần cho tới khi việc xong quy trình / đã giao / tài xế đã lấy hàng / tới giờ nhận.
 *  2. Trễ hạn: tới giờ hạn (DueAt) mà việc chưa xong quy trình → báo 1 lần, nêu tổ đang giữ bước chờ làm
 *     (tổ của bước quy trình, không có thì tổ được giao). Phạm vi: chỉ đơn ship hoặc mọi việc có hạn.
 * Gửi bằng tài khoản Zalo cá nhân đã kết nối ở Chat (nhóm = hội thoại có liên hệ `g:<groupId>`), tin lưu vào Hộp thư.
 * Cấu hình: ProductionSettings key `group_alerts`, trạng thái lần gửi gần nhất `group_alerts_status`.
 * Chống gửi trùng: bảng ProductionGroupAlerts (TaskId, Kind, Slot) — "giành" mốc bằng INSERT (khoá chính).
 * Chạy mỗi phút từ zaloAlertScheduler (+ crontab ?cron=1). Không bao giờ ném lỗi ra ngoài.
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { fmtPickupTime } from '@/lib/chat/orderText';
import { ensureSettingsTable } from './board';
import { listGroups } from './groups';
import { listOpenTasksDueBetween, type ProductionTask } from './tasks';

export interface GroupAlertConfig {
  enabled: boolean;
  /** ChatThreads.Id của nhóm Zalo chung. */
  threadId: number | null;
  /** Nhắc đơn đi ship trước giờ khách nhận. */
  shipReminder: boolean;
  remindBeforeMin: number;
  repeatMin: number;
  /** Báo trễ hạn. */
  overdue: boolean;
  overdueScope: 'delivery' | 'all';
}

export interface GroupAlertStatus {
  at: string;
  ok: boolean;
  message: string;
}

export const DEFAULT_GROUP_ALERTS: GroupAlertConfig = {
  enabled: false,
  threadId: null,
  shipReminder: true,
  remindBeforeMin: 120,
  repeatMin: 30,
  overdue: true,
  overdueScope: 'delivery',
};

const CFG_KEY = 'group_alerts';
const STATUS_KEY = 'group_alerts_status';
/** Việc trễ hạn lâu hơn mức này lúc bật tính năng / server khởi động lại thì không báo (tránh dồn tin cũ). */
const OVERDUE_MAX_LATE_MIN = 180;
const SENDER = 'Công việc bếp (tự động)';

const clampInt = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export function normalizeGroupAlerts(raw: any): GroupAlertConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  const tid = Number(r.threadId);
  return {
    enabled: !!r.enabled,
    threadId: Number.isInteger(tid) && tid > 0 ? tid : null,
    shipReminder: r.shipReminder === undefined ? DEFAULT_GROUP_ALERTS.shipReminder : !!r.shipReminder,
    remindBeforeMin: clampInt(r.remindBeforeMin, 15, 24 * 60, DEFAULT_GROUP_ALERTS.remindBeforeMin),
    repeatMin: clampInt(r.repeatMin, 10, 24 * 60, DEFAULT_GROUP_ALERTS.repeatMin),
    overdue: r.overdue === undefined ? DEFAULT_GROUP_ALERTS.overdue : !!r.overdue,
    overdueScope: r.overdueScope === 'all' ? 'all' : 'delivery',
  };
}

let ready: Promise<void> | null = null;
function ensureAlertSchema(): Promise<void> {
  if (!ready) {
    ready = ensureSettingsTable()
      .then(() =>
        executeNonQuery(`
          IF OBJECT_ID('ProductionGroupAlerts') IS NULL
            CREATE TABLE ProductionGroupAlerts (
              TaskId INT NOT NULL,
              Kind VARCHAR(20) NOT NULL,
              Slot VARCHAR(40) NOT NULL,
              SentAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionGroupAlerts_SentAt DEFAULT SYSUTCDATETIME(),
              CONSTRAINT PK_ProductionGroupAlerts PRIMARY KEY (TaskId, Kind, Slot)
            );`)
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

async function readKey(key: string): Promise<any> {
  const rows = await executeQuery<any>('SELECT Value FROM ProductionSettings WHERE [Key] = @K', {
    K: { type: sql.VarChar(50), value: key },
  });
  try {
    return rows[0]?.Value ? JSON.parse(rows[0].Value) : null;
  } catch {
    return null;
  }
}

async function writeKey(key: string, value: unknown, by: string) {
  await executeNonQuery(
    `MERGE ProductionSettings AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES (@K, @V, @By, SYSUTCDATETIME());`,
    {
      K: { type: sql.VarChar(50), value: key },
      V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(value) },
      By: { type: sql.NVarChar(100), value: by },
    }
  );
}

async function setStatus(ok: boolean, message: string) {
  await writeKey(STATUS_KEY, { at: new Date().toISOString(), ok, message } satisfies GroupAlertStatus, 'system').catch(() => {});
}

export async function getGroupAlertConfig(): Promise<GroupAlertConfig & { status: GroupAlertStatus | null }> {
  await ensureAlertSchema();
  const [cfg, status] = await Promise.all([readKey(CFG_KEY), readKey(STATUS_KEY)]);
  return { ...normalizeGroupAlerts(cfg), status: (status as GroupAlertStatus) || null };
}

async function isZaloGroupThread(threadId: number) {
  const { listZaloGroups } = await import('@/lib/hr/zaloGroup');
  return (await listZaloGroups()).some((g) => g.threadId === threadId);
}

export async function saveGroupAlertConfig(input: any, actor: string): Promise<GroupAlertConfig> {
  await ensureAlertSchema();
  const cfg = normalizeGroupAlerts(input);
  if (cfg.enabled && !cfg.threadId) throw new Error('Chọn nhóm Zalo chung để gửi nhắc nhở');
  if (cfg.enabled && !cfg.shipReminder && !cfg.overdue) throw new Error('Bật ít nhất 1 loại nhắc nhở');
  if (cfg.threadId && !(await isZaloGroupThread(cfg.threadId))) throw new Error('Nhóm Zalo không còn trong Hộp thư — chọn lại');
  await writeKey(CFG_KEY, cfg, actor);
  await logAudit(
    actor,
    actor,
    'UPDATE',
    'ProductionSettings',
    CFG_KEY,
    `Nhắc nhở nhóm Zalo: ${cfg.enabled ? 'bật' : 'tắt'}` +
      (cfg.shipReminder ? ` · đơn ship trước ${cfg.remindBeforeMin}', lặp ${cfg.repeatMin}'` : ' · không nhắc đơn ship') +
      (cfg.overdue ? ` · báo trễ hạn (${cfg.overdueScope === 'all' ? 'mọi việc' : 'đơn ship'})` : ' · không báo trễ hạn')
  );
  return cfg;
}

async function sendToGroup(threadId: number, text: string) {
  const { sendTextToThread } = await import('@/lib/chat/send');
  await sendTextToThread(threadId, text, SENDER);
}

export async function testGroupAlert(threadId: number, actor: string) {
  if (!(await isZaloGroupThread(threadId))) throw new Error('Chọn nhóm Zalo trước');
  try {
    await sendToGroup(threadId, `[Thử] Nhắc giờ giao đơn ship và báo trễ hạn công việc bếp sẽ được gửi vào nhóm này. (${actor})`);
    await setStatus(true, 'Gửi thử thành công');
  } catch (e) {
    await setStatus(false, `Gửi thử lỗi: ${(e as Error).message}`);
    throw new Error(`Không gửi được: ${(e as Error).message}`);
  }
}

// ── Quét & gửi ──

/** "Giành" mốc gửi. false = đã có người gửi mốc này. */
async function claim(taskId: number, kind: string, slot: string): Promise<boolean> {
  try {
    await executeNonQuery('INSERT INTO ProductionGroupAlerts (TaskId, Kind, Slot) VALUES (@T, @K, @S)', {
      T: { type: sql.Int, value: taskId },
      K: { type: sql.VarChar(20), value: kind },
      S: { type: sql.VarChar(40), value: slot },
    });
    return true;
  } catch (e: any) {
    if (e?.number === 2627 || e?.number === 2601 || /PRIMARY KEY|duplicate/i.test(String(e?.message))) return false;
    throw e;
  }
}

async function release(claims: { taskId: number; kind: string; slot: string }[]) {
  for (const c of claims) {
    await executeNonQuery('DELETE FROM ProductionGroupAlerts WHERE TaskId = @T AND Kind = @K AND Slot = @S', {
      T: { type: sql.Int, value: c.taskId },
      K: { type: sql.VarChar(20), value: c.kind },
      S: { type: sql.VarChar(40), value: c.slot },
    }).catch(() => {});
  }
}

const fmtMin = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h} giờ${mm ? ` ${mm} phút` : ''}` : `${mm} phút`;
};

function pendingStep(t: ProductionTask) {
  return t.NextSteps?.[0]?.label || null;
}

function responsibleGroupId(t: ProductionTask) {
  return t.StepGroupId ?? t.AssignedGroupId ?? null;
}

function taskLine(t: ProductionTask, groupName: (id: number | null) => string | null) {
  const items = (t.Items || []).map((i) => `${i.qty}${i.unit ? ' ' + i.unit : ''} ${i.name}`).join(', ');
  const who = [t.CustomerName, t.Phone].filter(Boolean).join(' - ');
  const step = pendingStep(t);
  const grp = groupName(responsibleGroupId(t)) || t.AssignedTo || 'chưa giao tổ';
  return [
    `• ${t.OrderCode || t.Code}${who ? ` · ${who}` : ''}`,
    items ? `  Hàng: ${items}` : '',
    t.DeliveryMethod === 'delivery' && t.Address ? `  Địa chỉ: ${t.Address}` : '',
    `  Đang chờ: ${step || 'hoàn tất'} (${grp})`,
  ]
    .filter(Boolean)
    .join('\n');
}

const g = globalThis as typeof globalThis & { __groupAlertRunning?: boolean };

/** Chạy 1 lượt quét (mỗi phút). Trả số tin đã gửi. */
export async function runGroupAlerts(): Promise<{ skipped: boolean; sent: number; message: string }> {
  if (g.__groupAlertRunning) return { skipped: true, sent: 0, message: 'đang chạy' };
  g.__groupAlertRunning = true;
  try {
    const cfg = await getGroupAlertConfig();
    if (!cfg.enabled || !cfg.threadId || (!cfg.shipReminder && !cfg.overdue)) return { skipped: true, sent: 0, message: 'tắt' };

    const now = Date.now();
    const from = new Date(now - OVERDUE_MAX_LATE_MIN * 60_000);
    const to = new Date(now + (cfg.shipReminder ? cfg.remindBeforeMin : 0) * 60_000);
    const tasks = await listOpenTasksDueBetween(from, to);
    if (!tasks.length) return { skipped: true, sent: 0, message: 'không có việc' };

    const groups = new Map((await listGroups({ includeInactive: true })).map((x) => [x.Id, x.Name]));
    const groupName = (id: number | null) => (id ? groups.get(id) || null : null);

    const remind: { t: ProductionTask; left: number }[] = [];
    const late: { t: ProductionTask; late: number }[] = [];
    const claims: { taskId: number; kind: string; slot: string }[] = [];

    for (const t of tasks) {
      if (t.IsFinished || !t.DueAt) continue;
      const due = new Date(t.DueAt).getTime();
      const dueKey = new Date(due).toISOString().slice(0, 16); // đổi giờ hẹn → bắt đầu nhắc lại từ đầu
      const isShip = t.DeliveryMethod === 'delivery';
      // Tài xế đã lấy hàng / đã giao → không nhắc nữa
      const carrierGone = !!t.Ship && ['picked_up', 'completed'].includes(t.Ship.Status);

      if (cfg.shipReminder && isShip && !carrierGone && now < due && now >= due - cfg.remindBeforeMin * 60_000) {
        const slot = Math.floor((now - (due - cfg.remindBeforeMin * 60_000)) / (cfg.repeatMin * 60_000));
        const key = `${dueKey}#${slot}`;
        if (await claim(t.Id, 'ship', key)) {
          claims.push({ taskId: t.Id, kind: 'ship', slot: key });
          remind.push({ t, left: Math.max(1, Math.round((due - now) / 60_000)) });
        }
      }

      if (cfg.overdue && now >= due && (cfg.overdueScope === 'all' || isShip) && !carrierGone) {
        if (await claim(t.Id, 'overdue', dueKey)) {
          claims.push({ taskId: t.Id, kind: 'overdue', slot: dueKey });
          late.push({ t, late: Math.round((now - due) / 60_000) });
        }
      }
    }

    const messages: string[] = [];
    if (remind.length) {
      messages.push(
        [
          `[NHẮC GIAO HÀNG] ${remind.length} đơn ship sắp tới giờ khách nhận`,
          ...remind.map(({ t, left }) => `${fmtPickupTime(new Date(t.DueAt!))} (còn ${fmtMin(left)})\n${taskLine(t, groupName)}`),
        ].join('\n\n')
      );
    }
    if (late.length) {
      // Gom theo tổ chịu trách nhiệm
      const byGroup = new Map<string, typeof late>();
      for (const x of late) {
        const name = groupName(responsibleGroupId(x.t)) || 'Chưa giao tổ';
        byGroup.set(name, [...(byGroup.get(name) || []), x]);
      }
      messages.push(
        [
          `[TRỄ HẠN] ${late.length} việc chưa hoàn thành đúng giờ`,
          ...Array.from(byGroup.entries()).map(
            ([name, list]) =>
              `Tổ ${name}:\n` +
              list
                .map(({ t, late: m }) => `Hạn ${fmtPickupTime(new Date(t.DueAt!))}${m ? `, trễ ${fmtMin(m)}` : ''}\n${taskLine(t, groupName)}`)
                .join('\n')
          ),
        ].join('\n\n')
      );
    }
    if (!messages.length) return { skipped: true, sent: 0, message: 'không có mốc mới' };

    try {
      for (const m of messages) await sendToGroup(cfg.threadId, m.slice(0, 3500));
    } catch (e) {
      // Trả mốc → phút sau thử lại (trong khoảng mốc còn hiệu lực)
      await release(claims);
      await setStatus(false, `Không gửi được: ${(e as Error).message}`);
      return { skipped: false, sent: 0, message: (e as Error).message };
    }
    const summary = [remind.length ? `nhắc ${remind.length} đơn ship` : '', late.length ? `báo ${late.length} việc trễ hạn` : '']
      .filter(Boolean)
      .join(', ');
    await setStatus(true, `Đã ${summary}`);
    return { skipped: false, sent: messages.length, message: summary };
  } catch (e) {
    console.error('[group-alerts] error', e);
    return { skipped: false, sent: 0, message: (e as Error).message };
  } finally {
    g.__groupAlertRunning = false;
  }
}
