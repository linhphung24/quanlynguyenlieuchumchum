import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { RolePermission } from '@/types';
import { logAudit } from '@/lib/audit';

export const SYSTEM_ROLE_FEATURES: {
  FeatureKey: string;
  FeatureName: string;
  defaults: Record<string, [number, number, number, number]>;
}[] = [
  // Phân hệ Kho & Nhập xuất
  {
    FeatureKey: 'Menu_Products',
    FeatureName: '📦 Danh mục Sản phẩm / Kho',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 0],
      thukho: [1, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_Invoices_Import',
    FeatureName: '📥 Hóa đơn Nhập kho',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 1],
      thukho: [1, 1, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_Invoices_Export',
    FeatureName: '📤 Hóa đơn Xuất kho',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 1],
      thukho: [1, 1, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_StockOpening',
    FeatureName: '📝 Tồn đầu kỳ / Kiểm kê',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 1],
      thukho: [1, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_Batches',
    FeatureName: '🏷️ Quản lý Lô hàng FIFO',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 1],
      thukho: [1, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_SummaryReport',
    FeatureName: '📊 Báo cáo Tổng hợp tồn kho',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 0],
      thukho: [1, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_Recipes',
    FeatureName: '🥖 Công thức Bánh & Định mức',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_Suppliers',
    FeatureName: '🏢 Danh sách Nhà cung cấp',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  // Kế toán & Tiền mặt
  {
    FeatureKey: 'Menu_Vouchers_Thu',
    FeatureName: '💵 Phiếu Thu tiền mặt',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 1],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_Vouchers_Chi',
    FeatureName: '💸 Phiếu Chi tiền mặt',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 1],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  // Bán hàng & POS
  {
    FeatureKey: 'Menu_POSTables',
    FeatureName: '🏪 Sơ đồ Bàn & Bán hàng POS',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [1, 1, 1, 1],
    },
  },
  {
    FeatureKey: 'Menu_POSTableSettings',
    FeatureName: '🪑 Cài đặt Tầng & Bàn POS',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_POSMenu',
    FeatureName: '🥐 Menu Bánh & Đồ uống',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [1, 0, 0, 0], // Nhân viên bán hàng CHỈ ĐƯỢC XEM
    },
  },
  {
    FeatureKey: 'Menu_POSShifts',
    FeatureName: '💰 Chốt ca & Doanh thu POS',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_POSReceiptTemplate',
    FeatureName: '🧾 Mẫu hóa đơn in nhiệt POS',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 0],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_POSPaymentSettings',
    FeatureName: '🏦 Cấu hình Ngân hàng QR POS',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 0],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  // Quản trị hệ thống
  {
    FeatureKey: 'Menu_Users',
    FeatureName: '🔐 Quản lý Tài khoản',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 0, 0, 0],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_RolePermissions',
    FeatureName: '🔑 Ma trận Phân quyền',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 0, 0, 0],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  {
    FeatureKey: 'Menu_ZaloNotification',
    FeatureName: '🔔 Cấu hình & Thông báo Zalo',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 0],
      ketoan: [1, 0, 0, 0],
      thukho: [1, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  // Chat đa kênh & CRM
  {
    FeatureKey: 'Menu_ChatInbox',
    FeatureName: '💬 Chat đa kênh & Khách hàng',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
      trucpage: [1, 1, 1, 0],
    },
  },
  {
    FeatureKey: 'Menu_ChatOrders',
    FeatureName: '🧾 Đơn hàng từ Chat (Trello)',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
      trucpage: [1, 1, 1, 0],
    },
  },
  {
    FeatureKey: 'Menu_ChatSettings',
    FeatureName: '🔌 Kết nối kênh Chat & Trello',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
  // Sản xuất (app điện thoại "Chum Chum Bếp")
  {
    FeatureKey: 'Menu_ProductionTasks',
    FeatureName: '👩‍🍳 Công việc sản xuất (bếp)',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [0, 0, 0, 0],
      thukho: [1, 0, 0, 0], // nhận + bàn giao phiếu Báo gọi nguyên liệu
      staff: [1, 0, 0, 0],
      trucpage: [1, 0, 0, 0],
      thobanh: [1, 0, 1, 0],
    },
  },
  {
    FeatureKey: 'Menu_FinishedGoods',
    FeatureName: '🎂 Kho thành phẩm',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 0, 0, 0],
      thukho: [1, 0, 1, 0],
      staff: [1, 0, 0, 0],
      trucpage: [1, 0, 0, 0],
      thobanh: [1, 0, 0, 0],
    },
  },
  // Hóa đơn điện tử bán hàng (MISA meInvoice): xem = danh sách + link PDF, thêm = lập / phát hành lại / thay thế, sửa = cấu hình
  {
    FeatureKey: 'Menu_EInvoices',
    FeatureName: '🧾 Hóa đơn điện tử (meInvoice)',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 0],
      thukho: [0, 0, 0, 0],
      staff: [1, 1, 0, 0],
      trucpage: [1, 1, 0, 0],
      thobanh: [0, 0, 0, 0],
    },
  },
  // Cửa hàng online (web khách): xem = trang cấu hình, sửa = cấu hình + ẩn/hiện món, ảnh
  {
    FeatureKey: 'Menu_OnlineShop',
    FeatureName: '🛍 Cửa hàng online',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 0],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
      trucpage: [0, 0, 0, 0],
      thobanh: [0, 0, 0, 0],
    },
  },
  // Nhân sự & chấm công: xem = nhật ký chấm công / bảng hôm nay, sửa = nhân viên, ca, địa điểm, huỷ lượt chấm.
  // Bản thân nhân viên chấm công trên app KHÔNG cần quyền này (chỉ cần được bật chấm công).
  {
    FeatureKey: 'Menu_HR',
    FeatureName: '👥 Nhân sự & Chấm công',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 0],
      ketoan: [1, 0, 0, 0],
    },
  },
  // Bảng lương: xem = bảng lương + lương từng người, thêm = thưởng/khấu trừ/tạm ứng + tính lương, sửa = công bố / chi lương / sửa mức lương.
  {
    FeatureKey: 'Menu_Payroll',
    FeatureName: '💰 Bảng lương',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 1],
      ketoan: [1, 1, 1, 0],
    },
  },
  // Quản trị
  {
    FeatureKey: 'Menu_Workflows',
    FeatureName: '🔀 Quy trình sản xuất',
    defaults: {
      admin: [1, 1, 1, 1],
      manager: [1, 1, 1, 0],
      ketoan: [0, 0, 0, 0],
      thukho: [0, 0, 0, 0],
      staff: [0, 0, 0, 0],
    },
  },
];

// Vai trò không có trong `defaults` của 1 chức năng → mặc định không có quyền.
let initialized = false;

export async function ensureRolePermissionsInitialized(): Promise<void> {
  if (initialized) return;
  try {
    const roles = ['admin', 'manager', 'ketoan', 'thukho', 'staff', 'trucpage', 'thobanh'];
    for (const role of roles) {
      for (const feat of SYSTEM_ROLE_FEATURES) {
        const rows = await executeQuery<any>(
          'SELECT Id FROM RolePermissions WHERE Role = @Role AND FeatureKey = @Key',
          {
            Role: { type: sql.NVarChar(20), value: role },
            Key: { type: sql.NVarChar(50), value: feat.FeatureKey },
          }
        );
        if (rows.length === 0) {
          const perm = feat.defaults[role] || [0, 0, 0, 0];
          await executeNonQuery(
            `INSERT INTO RolePermissions (Role, FeatureKey, FeatureName, CanView, CanCreate, CanEdit, CanDelete)
             VALUES (@Role, @Key, @Name, @V, @C, @E, @D)`,
            {
              Role: { type: sql.NVarChar(20), value: role },
              Key: { type: sql.NVarChar(50), value: feat.FeatureKey },
              Name: { type: sql.NVarChar(100), value: feat.FeatureName },
              V: { type: sql.Bit, value: perm[0] },
              C: { type: sql.Bit, value: perm[1] },
              E: { type: sql.Bit, value: perm[2] },
              D: { type: sql.Bit, value: perm[3] },
            }
          );
        }
      }
    }
    initialized = true;
  } catch (err) {
    console.error('Error initializing RolePermissions:', err);
  }
}

export async function getAllRolePermissions(): Promise<RolePermission[]> {
  await ensureRolePermissionsInitialized();
  const rows = await executeQuery<any>(
    'SELECT * FROM RolePermissions ORDER BY Role, FeatureKey'
  );

  return rows.map((r) => ({
    Id: Number(r.Id),
    Role: r.Role || '',
    FeatureKey: r.FeatureKey || '',
    FeatureName: r.FeatureName || '',
    CanView: Boolean(r.CanView),
    CanCreate: Boolean(r.CanCreate),
    CanEdit: Boolean(r.CanEdit),
    CanDelete: Boolean(r.CanDelete),
  }));
}

export async function getPermissionsByRole(role: string): Promise<Record<string, { canView: boolean; canCreate: boolean; canEdit: boolean; canDelete: boolean }>> {
  await ensureRolePermissionsInitialized();
  const targetRole = role === 'banhang' ? 'staff' : role;
  const rows = await executeQuery<any>(
    'SELECT * FROM RolePermissions WHERE Role = @Role',
    { Role: { type: sql.NVarChar(20), value: targetRole } }
  );

  const result: Record<string, { canView: boolean; canCreate: boolean; canEdit: boolean; canDelete: boolean }> = {};
  for (const r of rows) {
    result[r.FeatureKey] = {
      canView: Boolean(r.CanView),
      canCreate: Boolean(r.CanCreate),
      canEdit: Boolean(r.CanEdit),
      canDelete: Boolean(r.CanDelete),
    };
  }
  return result;
}

export async function saveRolePermissions(
  permissions: RolePermission[],
  currentUser: string = 'system'
): Promise<void> {
  const sqlUpdate = `
    UPDATE RolePermissions
    SET CanView = @CanView, CanCreate = @CanCreate, CanEdit = @CanEdit, CanDelete = @CanDelete
    WHERE Id = @Id
  `;

  for (const p of permissions) {
    await executeNonQuery(sqlUpdate, {
      CanView: { type: sql.Bit, value: p.CanView ? 1 : 0 },
      CanCreate: { type: sql.Bit, value: p.CanCreate ? 1 : 0 },
      CanEdit: { type: sql.Bit, value: p.CanEdit ? 1 : 0 },
      CanDelete: { type: sql.Bit, value: p.CanDelete ? 1 : 0 },
      Id: { type: sql.Int, value: p.Id },
    });
  }

  await logAudit(
    currentUser,
    currentUser,
    'UPDATE_PERMISSIONS',
    'RolePermissions',
    'matrix',
    'Cập nhật ma trận phân quyền hệ thống'
  );
}
