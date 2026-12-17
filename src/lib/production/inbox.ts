/**
 * Hộp thông báo cá nhân (chuông trên app) — lưu các thông báo việc bếp gửi RIÊNG cho từng người:
 * được giao việc, tổ của mình tới lượt làm bước, bình luận trên việc mình liên quan, vi phạm...
 * Thông báo "việc mới chưa giao ai" (gửi mọi máy) KHÔNG lưu ở đây (không phải việc của cá nhân).
 * Khoá theo tên người dùng (FullName || Username — cùng cách lưu AssignedTo / ProductionPushDevices.UserName).
 * Bảng UserNotifications tự tạo; tự xoá thông báo cũ hơn 60 ngày.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';

let ready: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('UserNotifications') IS NULL
      BEGIN
        CREATE TABLE UserNotifications (
          Id        BIGINT IDENTITY(1,1) PRIMARY KEY,
          UserName  NVARCHAR(100) NOT NULL,
          Kind      VARCHAR(20) NOT NULL,
          Title     NVARCHAR(300) NOT NULL,
          Body      NVARCHAR(500) NULL,
          TaskId    INT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_UserNotifications_At DEFAULT SYSUTCDATETIME(),
          ReadAt    DATETIME2 NULL
        );
        CREATE INDEX IX_UserNotifications_User ON UserNotifications (UserName, CreatedAt DESC);
      END`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

export interface UserNotification {
  Id: number;
  Kind: string;
  Title: string;
  Body: string | null;
  TaskId: number | null;
  CreatedAt: string;
  ReadAt: string | null;
}

let lastCleanup = 0;

/** Ghi 1 thông báo cho mỗi người trong `users`. Không ném lỗi. */
export async function recordNotifications(
  users: Iterable<string | null | undefined>,
  n: {
    kind: string;
    title: string;
    body?: string | null;
    taskId?: number | null;
  },
): Promise<void> {
  try {
    const list = Array.from(
      new Set(
        Array.from(users)
          .map((u) => String(u || '').trim())
          .filter((u) => u && u !== 'system'),
      ),
    ).slice(0, 200);
    if (!list.length) return;
    await ensureTable();
    const params: Record<string, any> = {
      K: { type: sql.VarChar(20), value: n.kind.slice(0, 20) },
      T: { type: sql.NVarChar(300), value: n.title.slice(0, 300) },
      B: {
        type: sql.NVarChar(500),
        value: n.body ? n.body.slice(0, 500) : null,
      },
      Task: { type: sql.Int, value: n.taskId ?? null },
    };
    const values = list.map((u, i) => {
      params[`U${i}`] = { type: sql.NVarChar(100), value: u.slice(0, 100) };
      return `(@U${i}, @K, @T, @B, @Task)`;
    });
    await executeNonQuery(`INSERT INTO UserNotifications (UserName, Kind, Title, Body, TaskId) VALUES ${values.join(',')}`, params);
    if (Date.now() - lastCleanup > 6 * 3_600_000) {
      lastCleanup = Date.now();
      await executeNonQuery(`DELETE FROM UserNotifications WHERE CreatedAt < DATEADD(DAY, -60, SYSUTCDATETIME())`).catch(() => {});
    }
  } catch (e) {
    console.error('[notif-inbox]', (e as Error).message);
  }
}

export async function listMyNotifications(userName: string, limit = 50): Promise<{ items: UserNotification[]; unread: number }> {
  await ensureTable();
  const U = { type: sql.NVarChar(100), value: userName };
  const [rows, cnt] = await Promise.all([
    executeQuery<any>(
      `SELECT TOP (${Math.min(200, Math.max(1, limit))}) * FROM UserNotifications WHERE UserName = @U ORDER BY CreatedAt DESC, Id DESC`,
      { U },
    ),
    executeQuery<any>(`SELECT COUNT(*) AS n FROM UserNotifications WHERE UserName = @U AND ReadAt IS NULL`, { U }),
  ]);
  return {
    items: rows.map((r) => ({
      Id: Number(r.Id),
      Kind: r.Kind,
      Title: r.Title,
      Body: r.Body || null,
      TaskId: r.TaskId === null ? null : Number(r.TaskId),
      CreatedAt: new Date(r.CreatedAt).toISOString(),
      ReadAt: r.ReadAt ? new Date(r.ReadAt).toISOString() : null,
    })),
    unread: Number(cnt[0]?.n) || 0,
  };
}

export async function countUnread(userName: string): Promise<number> {
  await ensureTable();
  const rows = await executeQuery<any>(`SELECT COUNT(*) AS n FROM UserNotifications WHERE UserName = @U AND ReadAt IS NULL`, {
    U: { type: sql.NVarChar(100), value: userName },
  });
  return Number(rows[0]?.n) || 0;
}

/** Đánh dấu đã đọc: `ids` cụ thể, `taskId` (mọi thông báo của việc đó) hoặc tất cả. */
export async function markRead(userName: string, opts: { ids?: number[]; taskId?: number | null; all?: boolean }): Promise<void> {
  await ensureTable();
  const ids = (opts.ids || [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 500);
  const where = opts.all ? '' : ids.length ? `AND Id IN (${ids.join(',')})` : opts.taskId ? 'AND TaskId = @Task' : null;
  if (where === null) return;
  await executeNonQuery(`UPDATE UserNotifications SET ReadAt = SYSUTCDATETIME() WHERE UserName = @U AND ReadAt IS NULL ${where}`, {
    U: { type: sql.NVarChar(100), value: userName },
    Task: { type: sql.Int, value: opts.taskId ?? null },
  });
}
