/**
 * Nhóm nhân sự để giao việc theo nhóm (vd "Bếp gato", "Bếp bánh lẻ", "Quầy CS1").
 * Thành viên = tài khoản (Users). Tên hiển thị = FullName || Username — trùng với tên ghi vào AssignedTo / đăng nhập app.
 * Việc giao cho nhóm (ProductionTasks.AssignedGroupId): mọi thành viên thấy ở "Việc của tôi" + nhận thông báo.
 * Quản lý ở web: Quản trị → App Bếp: tab & nhóm.
 */
import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';

export interface GroupMember {
  userId: number;
  username: string;
  name: string;
  role: string;
  isLeader: boolean;
}
export interface ProductionGroup {
  Id: number;
  Name: string;
  Description: string;
  Color: string;
  IsActive: boolean;
  Members: GroupMember[];
  TaskCount: number;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

export const GROUP_COLORS = ['orange', 'green', 'blue', 'red', 'amber', 'teal', 'pink', 'slate'] as const;

let ready: Promise<void> | null = null;
export function ensureGroupSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('ProductionGroups') IS NULL
        CREATE TABLE ProductionGroups (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Name NVARCHAR(100) NOT NULL,
          Description NVARCHAR(500) NULL,
          Color VARCHAR(20) NULL,
          IsActive BIT NOT NULL CONSTRAINT DF_ProductionGroups_Active DEFAULT 1,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionGroups_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('ProductionGroupMembers') IS NULL
        CREATE TABLE ProductionGroupMembers (
          GroupId INT NOT NULL,
          UserId INT NOT NULL,
          IsLeader BIT NOT NULL CONSTRAINT DF_ProductionGroupMembers_Leader DEFAULT 0,
          AddedBy NVARCHAR(100) NULL,
          AddedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionGroupMembers_AddedAt DEFAULT SYSUTCDATETIME(),
          CONSTRAINT PK_ProductionGroupMembers PRIMARY KEY (GroupId, UserId)
        );
      IF OBJECT_ID('ProductionTasks') IS NOT NULL AND COL_LENGTH('ProductionTasks', 'AssignedGroupId') IS NULL
        ALTER TABLE ProductionTasks ADD AssignedGroupId INT NULL;`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

const displayName = (u: any) => String(u.FullName || u.Username || '').trim();

export async function listGroups(opts: { includeInactive?: boolean } = {}): Promise<ProductionGroup[]> {
  await ensureGroupSchema();
  const groups = await executeQuery<any>(
    `SELECT g.*, (SELECT COUNT(*) FROM ProductionTasks t WHERE t.AssignedGroupId = g.Id AND t.Status IN ('todo','doing')) AS TaskCount
     FROM ProductionGroups g ${opts.includeInactive ? '' : 'WHERE g.IsActive = 1'} ORDER BY g.IsActive DESC, g.Name`
  );
  const members = await executeQuery<any>(
    `SELECT m.GroupId, m.UserId, m.IsLeader, u.Username, u.FullName, u.Role
     FROM ProductionGroupMembers m JOIN Users u ON u.Id = m.UserId
     ORDER BY m.IsLeader DESC, u.FullName, u.Username`
  );
  return groups.map((g) => ({
    Id: Number(g.Id),
    Name: g.Name,
    Description: g.Description || '',
    Color: g.Color || 'orange',
    IsActive: !!g.IsActive,
    TaskCount: Number(g.TaskCount) || 0,
    UpdatedBy: g.UpdatedBy || g.CreatedBy || null,
    UpdatedAt: g.UpdatedAt || g.CreatedAt || null,
    Members: members
      .filter((m) => Number(m.GroupId) === Number(g.Id))
      .map((m) => ({
        userId: Number(m.UserId),
        username: m.Username || '',
        name: displayName(m),
        role: String(m.Role || ''),
        isLeader: !!m.IsLeader,
      })),
  }));
}

export async function getGroup(id: number) {
  return (await listGroups({ includeInactive: true })).find((g) => g.Id === id) || null;
}

/** Tên hiển thị các thành viên của nhóm (để lọc "việc của tôi" + gửi thông báo). */
export async function groupMemberNames(groupId: number): Promise<string[]> {
  await ensureGroupSchema();
  const rows = await executeQuery<any>(
    `SELECT u.Username, u.FullName FROM ProductionGroupMembers m JOIN Users u ON u.Id = m.UserId WHERE m.GroupId = @G`,
    { G: { type: sql.Int, value: groupId } }
  );
  return rows.map(displayName).filter(Boolean);
}

/** Id các nhóm (đang dùng) mà người này là thành viên — theo tên hiển thị hoặc tên đăng nhập. */
export async function groupIdsOfUser(userName: string): Promise<number[]> {
  await ensureGroupSchema();
  const rows = await executeQuery<any>(
    `SELECT DISTINCT m.GroupId FROM ProductionGroupMembers m
     JOIN Users u ON u.Id = m.UserId JOIN ProductionGroups g ON g.Id = m.GroupId AND g.IsActive = 1
     WHERE u.Username = @N OR u.FullName = @N`,
    { N: { type: sql.NVarChar(255), value: userName } }
  );
  return rows.map((r) => Number(r.GroupId));
}

/** Nhóm đang dùng → tên (dùng khi gán việc). Ném lỗi nếu không có / đã ngừng. */
export async function requireActiveGroup(id: number) {
  await ensureGroupSchema();
  const rows = await executeQuery<any>('SELECT Id, Name, IsActive FROM ProductionGroups WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });
  if (!rows[0]) throw new Error('Không tìm thấy nhóm');
  if (!rows[0].IsActive) throw new Error(`Nhóm "${rows[0].Name}" đã ngừng dùng`);
  return { Id: Number(rows[0].Id), Name: String(rows[0].Name) };
}

export interface SaveGroupInput {
  name?: string;
  description?: string;
  color?: string;
  isActive?: boolean;
  /** Danh sách thành viên (thay toàn bộ). Không gửi = giữ nguyên. */
  members?: { userId: number; isLeader?: boolean }[];
}

async function userNames(ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const rows = await executeQuery<any>(
    `SELECT Id, Username, FullName FROM Users WHERE Id IN (${ids.map((_, i) => '@U' + i).join(',')})`,
    Object.fromEntries(ids.map((id, i) => ['U' + i, { type: sql.Int, value: id }]))
  );
  return new Map(rows.map((r) => [Number(r.Id), displayName(r)]));
}

export async function saveGroup(id: number | null, input: SaveGroupInput, user: string) {
  await ensureGroupSchema();
  const old = id ? await getGroup(id) : null;
  if (id && !old) throw new Error('Không tìm thấy nhóm');
  const name = input.name !== undefined ? String(input.name).trim().slice(0, 100) : old?.Name || '';
  if (!name) throw new Error('Nhập tên nhóm');
  const dup = await executeScalar<number>(
    'SELECT COUNT(*) FROM ProductionGroups WHERE Name = @N AND IsActive = 1 AND Id <> @Id',
    { N: { type: sql.NVarChar(100), value: name }, Id: { type: sql.Int, value: id || 0 } }
  );
  if (dup) throw new Error(`Đã có nhóm tên "${name}"`);
  const description = input.description !== undefined ? String(input.description).trim().slice(0, 500) : old?.Description || '';
  const color = GROUP_COLORS.includes(input.color as any) ? String(input.color) : old?.Color || 'orange';
  const isActive = input.isActive !== undefined ? !!input.isActive : old ? old.IsActive : true;

  const changes: string[] = [];
  let groupId = id;
  if (!groupId) {
    groupId = await executeScalar<number>(
      `INSERT INTO ProductionGroups (Name, Description, Color, IsActive, CreatedBy) OUTPUT INSERTED.Id VALUES (@N, @D, @C, 1, @U)`,
      {
        N: { type: sql.NVarChar(100), value: name },
        D: { type: sql.NVarChar(500), value: description || null },
        C: { type: sql.VarChar(20), value: color },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
    if (!groupId) throw new Error('Không tạo được nhóm');
  } else {
    if (old!.Name !== name) changes.push(`tên: ${old!.Name} → ${name}`);
    if (old!.Description !== description) changes.push('sửa mô tả');
    if (old!.IsActive !== isActive) changes.push(isActive ? 'dùng lại' : 'ngừng dùng');
    await executeNonQuery(
      `UPDATE ProductionGroups SET Name = @N, Description = @D, Color = @C, IsActive = @A, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
      {
        Id: { type: sql.Int, value: groupId },
        N: { type: sql.NVarChar(100), value: name },
        D: { type: sql.NVarChar(500), value: description || null },
        C: { type: sql.VarChar(20), value: color },
        A: { type: sql.Bit, value: isActive },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
  }

  if (input.members !== undefined) {
    const wanted = new Map<number, boolean>();
    for (const m of input.members || []) {
      const uid = Number(m?.userId);
      if (uid > 0) wanted.set(uid, !!m?.isLeader);
    }
    const names = await userNames(Array.from(wanted.keys()));
    for (const uid of Array.from(wanted.keys())) if (!names.has(uid)) wanted.delete(uid); // tài khoản đã xoá
    const before = new Map((old?.Members || []).map((m) => [m.userId, m]));
    const added = Array.from(wanted.keys()).filter((u) => !before.has(u));
    const removed = Array.from(before.keys()).filter((u) => !wanted.has(u));
    const leaderChanged = Array.from(wanted.entries()).filter(([u, l]) => before.has(u) && before.get(u)!.isLeader !== l);
    if (added.length) changes.push(`thêm ${added.map((u) => names.get(u)).join(', ')}`);
    if (removed.length) changes.push(`bỏ ${removed.map((u) => before.get(u)!.name).join(', ')}`);
    for (const [u, l] of leaderChanged) changes.push(`${names.get(u)} ${l ? 'làm trưởng nhóm' : 'thôi trưởng nhóm'}`);
    if (added.length || removed.length || leaderChanged.length) {
      await executeNonQuery('DELETE FROM ProductionGroupMembers WHERE GroupId = @G', { G: { type: sql.Int, value: groupId } });
      for (const [uid, leader] of Array.from(wanted.entries())) {
        await executeNonQuery(
          'INSERT INTO ProductionGroupMembers (GroupId, UserId, IsLeader, AddedBy) VALUES (@G, @U, @L, @By)',
          {
            G: { type: sql.Int, value: groupId },
            U: { type: sql.Int, value: uid },
            L: { type: sql.Bit, value: leader },
            By: { type: sql.NVarChar(100), value: user },
          }
        );
      }
    }
  }

  if (!id) {
    await logAudit(user, user, 'CREATE', 'ProductionGroups', String(groupId), `Tạo nhóm "${name}"${changes.length ? ': ' + changes.join('; ') : ''}`);
  } else if (changes.length) {
    await logAudit(user, user, 'UPDATE', 'ProductionGroups', String(groupId), `Sửa nhóm "${name}": ${changes.join('; ')}`.slice(0, 4000));
  }
  return getGroup(groupId);
}

/** Xoá nhóm: còn việc đang giao cho nhóm → chỉ ngừng dùng (giữ lịch sử). */
export async function deleteGroup(id: number, user: string) {
  const g = await getGroup(id);
  if (!g) throw new Error('Không tìm thấy nhóm');
  const used = await executeScalar<number>('SELECT COUNT(*) FROM ProductionTasks WHERE AssignedGroupId = @Id', {
    Id: { type: sql.Int, value: id },
  });
  if (used) {
    await executeNonQuery(`UPDATE ProductionGroups SET IsActive = 0, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
      Id: { type: sql.Int, value: id },
      U: { type: sql.NVarChar(100), value: user },
    });
    await logAudit(user, user, 'UPDATE', 'ProductionGroups', String(id), `Ngừng dùng nhóm "${g.Name}" (đã có ${used} việc)`);
    return { deleted: false, deactivated: true };
  }
  await executeNonQuery('DELETE FROM ProductionGroupMembers WHERE GroupId = @Id; DELETE FROM ProductionGroups WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });
  await logAudit(user, user, 'DELETE', 'ProductionGroups', String(id), `Xoá nhóm "${g.Name}"`);
  return { deleted: true, deactivated: false };
}

/** Tài khoản chọn được làm thành viên nhóm. */
export async function listCandidateUsers() {
  const rows = await executeQuery<any>('SELECT Id, Username, FullName, Role FROM Users ORDER BY FullName, Username');
  return rows.map((r) => ({ id: Number(r.Id), username: r.Username || '', name: displayName(r), role: String(r.Role || '') }));
}
