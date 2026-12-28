import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { ensureStoresTable, parseStoreAccess, serializeStoreAccess } from '@/lib/stores';
import {
  hashPassword,
  isHashedPassword,
  validateNewPassword,
  verifyPassword,
} from '@/lib/password';
import { User } from '@/types';
import { logAudit } from '@/lib/audit';
import { UNASSIGNED_ROLE, USER_ROLES } from '@/lib/constants';
import { ensureChatAccessColumn, parseChatAccess, serializeChatAccess } from '@/lib/chat/access';
import { ensureMobileTilesColumn, parseMobileTiles, serializeMobileTiles } from '@/services/mobileAuthService';
import { ensureProfileColumns } from '@/services/profileService';
import { revokeQuickLogins } from '@/services/quickLoginService';

let roleConstraintChecked = false;

/**
 * Bảng Users có CHECK (Role IN (...)) từ script cũ → thêm vai trò mới (vd 'trucpage') sẽ bị chặn.
 * Lần đầu lưu tài khoản: nếu ràng buộc chưa chứa đủ USER_ROLES thì xoá và tạo lại.
 */
async function ensureRoleConstraint(): Promise<void> {
  if (roleConstraintChecked) return;
  const rows = await executeQuery<{ Name: string; Definition: string }>(
    `SELECT cc.name AS Name, cc.definition AS Definition
     FROM sys.check_constraints cc
     JOIN sys.columns c ON c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id
     WHERE cc.parent_object_id = OBJECT_ID('Users') AND c.name = 'Role'`
  );
  const allowed = [...USER_ROLES, 'banhang', 'accountant'];
  const ok = rows.length === 0 || rows.every((r) => allowed.every((role) => (r.Definition || '').includes(`'${role}'`)));
  if (!ok) {
    for (const r of rows) {
      await executeNonQuery(`ALTER TABLE Users DROP CONSTRAINT [${r.Name.replace(/]/g, ']]')}]`);
    }
    await executeNonQuery(
      `ALTER TABLE Users ADD CONSTRAINT CK_Users_Role CHECK (Role IN (${allowed.map((r) => `'${r}'`).join(', ')}))`
    );
  }
  roleConstraintChecked = true;
}

/**
 * Lấy theo tên đăng nhập rồi kiểm tra mật khẩu trong code (lib/password: PBKDF2 hoặc mật khẩu cũ dạng thô).
 * Mật khẩu còn dạng thô → tự băm lại ngay khi đăng nhập đúng.
 */
export async function authenticate(username: string, password: string): Promise<User | null> {
  const rows = await executeQuery<any>('SELECT * FROM Users WHERE Username = @Username', {
    Username: { type: sql.NVarChar(50), value: username },
  });

  const r = rows.find((row) => verifyPassword(password, row.PasswordHash));
  if (r) {
    if (!isHashedPassword(r.PasswordHash)) {
      await executeNonQuery('UPDATE Users SET PasswordHash = @Pass WHERE Id = @Id', {
        Pass: { type: sql.NVarChar(255), value: hashPassword(password) },
        Id: { type: sql.Int, value: r.Id },
      }).catch((e) => console.error('[auth] nâng cấp mật khẩu băm lỗi', e?.message));
    }
    return {
      Id: Number(r.Id),
      Username: r.Username || '',
      FullName: r.FullName || '',
      Role: r.Role || 'staff',
      CreatedBy: r.CreatedBy || '',
      UpdatedBy: r.UpdatedBy || '',
      CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
      UpdatedAt: r.UpdatedAt ? new Date(r.UpdatedAt).toISOString() : undefined,
    };
  }
  return null;
}

export async function getAllUsers(): Promise<User[]> {
  await ensureChatAccessColumn();
  await ensureMobileTilesColumn();
  await ensureProfileColumns();
  await ensureStoresTable();
  const rows = await executeQuery<any>('SELECT * FROM Users ORDER BY Id');
  return rows.map((r) => ({
    Id: Number(r.Id),
    Username: r.Username || '',
    FullName: r.FullName || '',
    Role: r.Role || 'staff',
    ChatAccountIds: parseChatAccess(r.ChatAccountIds),
    MobileModules: parseMobileTiles(r.MobileModules),
    StoreIds: parseStoreAccess(r.StoreIds),
    Position: r.Position || '',
    Phone: r.Phone || '',
    Email: r.Email || '',
    AvatarUrl: r.AvatarUrl || '',
    CreatedBy: r.CreatedBy || '',
    UpdatedBy: r.UpdatedBy || '',
    CreatedAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : undefined,
    UpdatedAt: r.UpdatedAt ? new Date(r.UpdatedAt).toISOString() : undefined,
  }));
}

export async function saveUser(
  user: Partial<User>,
  plainPassword: string = '',
  currentUser: string = 'system'
): Promise<void> {
  if (user.Role && ![...USER_ROLES, 'banhang', 'accountant'].includes(user.Role)) {
    throw Object.assign(new Error(`Vai trò không hợp lệ: ${user.Role}`), { status: 400 });
  }
  await ensureRoleConstraint();
  if (!user.Id || user.Id === 0) {
    validateNewPassword(plainPassword);
    const sqlInsert = `
      INSERT INTO Users (Username, PasswordHash, FullName, Role, CreatedBy, CreatedAt)
      VALUES (@User, @Pass, @FullName, @Role, @CreatedBy, GETDATE())
    `;

    await executeNonQuery(sqlInsert, {
      User: { type: sql.NVarChar(50), value: user.Username || '' },
      Pass: { type: sql.NVarChar(255), value: hashPassword(plainPassword) },
      FullName: { type: sql.NVarChar(255), value: user.FullName || '' },
      Role: { type: sql.NVarChar(20), value: user.Role || UNASSIGNED_ROLE },
      CreatedBy: { type: sql.NVarChar(100), value: currentUser },
    });

    await logAudit(currentUser, currentUser, 'CREATE', 'User', user.Username || '', `Thêm tài khoản: ${user.Username}`);
  } else {
    if (!plainPassword) {
      const sqlUpdate = `
        UPDATE Users SET Username = @User, FullName = @FullName, Role = @Role, UpdatedBy = @UpdatedBy, UpdatedAt = GETDATE()
        WHERE Id = @Id
      `;

      await executeNonQuery(sqlUpdate, {
        User: { type: sql.NVarChar(50), value: user.Username || '' },
        FullName: { type: sql.NVarChar(255), value: user.FullName || '' },
        Role: { type: sql.NVarChar(20), value: user.Role || 'staff' },
        UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
        Id: { type: sql.Int, value: user.Id },
      });
    } else {
      validateNewPassword(plainPassword);
      const sqlUpdate = `
        UPDATE Users SET Username = @User, PasswordHash = @Pass, FullName = @FullName, Role = @Role, UpdatedBy = @UpdatedBy, UpdatedAt = GETDATE()
        WHERE Id = @Id
      `;

      await executeNonQuery(sqlUpdate, {
        User: { type: sql.NVarChar(50), value: user.Username || '' },
        Pass: { type: sql.NVarChar(255), value: hashPassword(plainPassword) },
        FullName: { type: sql.NVarChar(255), value: user.FullName || '' },
        Role: { type: sql.NVarChar(20), value: user.Role || 'staff' },
        UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
        Id: { type: sql.Int, value: user.Id },
      });
      // Quản trị đặt lại mật khẩu → các máy đã ghi nhớ (đăng nhập PIN) phải đăng nhập lại
      await revokeQuickLogins(Number(user.Id)).catch(() => {});
    }

    await logAudit(currentUser, currentUser, 'UPDATE', 'User', String(user.Id), `Sửa tài khoản: ${user.Username}`);
  }

  // Chức vụ: chỉ ghi khi client gửi field (undefined = giữ nguyên)
  if (user.Position !== undefined) {
    await ensureProfileColumns();
    const where = user.Id ? 'Id = @Id' : 'Username = @User';
    await executeNonQuery(`UPDATE Users SET Position = @P WHERE ${where}`, {
      P: { type: sql.NVarChar(100), value: String(user.Position || '').trim().slice(0, 100) || null },
      Id: { type: sql.Int, value: user.Id || 0 },
      User: { type: sql.NVarChar(50), value: user.Username || '' },
    });
  }

  // Ô Dashboard app điện thoại: chỉ ghi khi client gửi field (undefined = giữ nguyên)
  if (user.MobileModules !== undefined) {
    await ensureMobileTilesColumn();
    const tiles = user.MobileModules === null ? null : parseMobileTiles(user.MobileModules) || [];
    const where = user.Id ? 'Id = @Id' : 'Username = @User';
    await executeNonQuery(`UPDATE Users SET MobileModules = @M WHERE ${where}`, {
      M: { type: sql.NVarChar(200), value: serializeMobileTiles(tiles) },
      Id: { type: sql.Int, value: user.Id || 0 },
      User: { type: sql.NVarChar(50), value: user.Username || '' },
    });
    await logAudit(
      currentUser,
      currentUser,
      'UPDATE',
      'User',
      String(user.Id || user.Username),
      `Ô app điện thoại của ${user.Username}: ${tiles === null ? 'theo vai trò' : tiles.length ? tiles.join(', ') : 'không có'}`
    );
  }

  // Cửa hàng được làm việc: chỉ ghi khi client gửi field (undefined = giữ nguyên; null = mọi cửa hàng)
  if (user.StoreIds !== undefined) {
    await ensureStoresTable();
    const access = user.StoreIds === null ? null : parseStoreAccess(user.StoreIds) || [];
    const where = user.Id ? 'Id = @Id' : 'Username = @User';
    await executeNonQuery(`UPDATE Users SET StoreIds = @S WHERE ${where}`, {
      S: { type: sql.NVarChar(200), value: serializeStoreAccess(access) },
      Id: { type: sql.Int, value: user.Id || 0 },
      User: { type: sql.NVarChar(50), value: user.Username || '' },
    });
    await logAudit(
      currentUser,
      currentUser,
      'UPDATE',
      'User',
      String(user.Id || user.Username),
      `Cửa hàng được làm việc của ${user.Username}: ${access === null ? 'tất cả' : access.length ? access.join(', ') : 'không có'}`
    );
  }

  // Phân quyền tài khoản chat: chỉ ghi khi client gửi field (undefined = giữ nguyên)
  if (user.ChatAccountIds !== undefined) {
    await ensureChatAccessColumn();
    const access = user.ChatAccountIds === null ? null : parseChatAccess(user.ChatAccountIds) || [];
    const where = user.Id ? 'Id = @Id' : 'Username = @User';
    await executeNonQuery(`UPDATE Users SET ChatAccountIds = @Acc WHERE ${where}`, {
      Acc: { type: sql.NVarChar(sql.MAX), value: serializeChatAccess(access) },
      Id: { type: sql.Int, value: user.Id || 0 },
      User: { type: sql.NVarChar(50), value: user.Username || '' },
    });
    await logAudit(
      currentUser,
      currentUser,
      'UPDATE',
      'User',
      String(user.Id || user.Username),
      `Phân quyền tài khoản chat của ${user.Username}: ${access === null ? 'tất cả' : access.length ? access.join(', ') : 'không có'}`
    );
  }
}

export async function deleteUser(id: number, currentUser: string = 'system'): Promise<void> {
  await executeNonQuery('DELETE FROM Users WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
  });

  await logAudit(currentUser, currentUser, 'DELETE', 'User', String(id), `Xóa tài khoản ID: ${id}`);
}
