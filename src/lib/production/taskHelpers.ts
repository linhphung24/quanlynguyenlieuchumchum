/**
 * Người hỗ trợ việc: gọi thêm nhân sự (tổ / tầng bất kỳ) vào 1 việc lúc khẩn cấp.
 * Người làm chính (AssignedTo) + tổ chính GIỮ NGUYÊN; đây là danh sách thêm (bảng ProductionTaskHelpers, tự tạo ở ensureTaskSchema).
 * Khoá theo tên hiển thị (FullName || Username) như AssignedTo.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';

export const MAX_HELPERS = 20;

export const HELPER_SCHEMA = `
  IF OBJECT_ID('ProductionTaskHelpers') IS NULL
  BEGIN
    CREATE TABLE ProductionTaskHelpers (
      TaskId INT NOT NULL,
      UserName NVARCHAR(100) NOT NULL,
      AddedBy NVARCHAR(100) NOT NULL,
      AddedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionTaskHelpers_AddedAt DEFAULT SYSUTCDATETIME(),
      CONSTRAINT PK_ProductionTaskHelpers PRIMARY KEY (TaskId, UserName)
    );
    CREATE INDEX IX_ProductionTaskHelpers_User ON ProductionTaskHelpers (UserName);
  END`;

/** undefined = không đổi. Bỏ trùng, kiểm tra tài khoản tồn tại, trả tên hiển thị chuẩn. */
export async function parseHelpers(v: unknown): Promise<string[] | undefined> {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v)) throw new Error('Danh sách người hỗ trợ không hợp lệ');
  const names = Array.from(new Set(v.map((x) => String(x || '').trim()).filter(Boolean)));
  if (!names.length) return [];
  if (names.length > MAX_HELPERS) throw new Error(`Tối đa ${MAX_HELPERS} người hỗ trợ cho 1 việc`);
  const users = await executeQuery<any>('SELECT Username, FullName FROM Users');
  const out = new Set<string>();
  for (const n of names) {
    const u = users.find((x) => x.FullName === n) || users.find((x) => x.Username === n);
    if (!u) throw new Error(`Không tìm thấy nhân sự "${n}"`);
    out.add(String(u.FullName || u.Username).trim());
  }
  return Array.from(out);
}

/** Ghi danh sách mới, trả phần thêm / bớt. `names` đã qua parseHelpers. */
export async function saveHelpers(taskId: number, before: string[], names: string[], user: string) {
  const added = names.filter((n) => !before.includes(n));
  const removed = before.filter((n) => !names.includes(n));
  const T = { type: sql.Int, value: taskId };
  for (const n of removed) {
    await executeNonQuery('DELETE FROM ProductionTaskHelpers WHERE TaskId = @T AND UserName = @N', { T, N: { type: sql.NVarChar(100), value: n } });
  }
  for (const n of added) {
    await executeNonQuery(
      `IF NOT EXISTS (SELECT 1 FROM ProductionTaskHelpers WHERE TaskId = @T AND UserName = @N)
         INSERT INTO ProductionTaskHelpers (TaskId, UserName, AddedBy) VALUES (@T, @N, @U)`,
      { T, N: { type: sql.NVarChar(100), value: n }, U: { type: sql.NVarChar(100), value: user } }
    );
  }
  return { added, removed };
}

export async function helperNames(taskId: number): Promise<string[]> {
  const rows = await executeQuery<any>('SELECT UserName FROM ProductionTaskHelpers WHERE TaskId = @T ORDER BY AddedAt, UserName', {
    T: { type: sql.Int, value: taskId },
  });
  return rows.map((r) => String(r.UserName));
}
