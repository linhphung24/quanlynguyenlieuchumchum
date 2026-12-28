/**
 * Kiểm tra quyền phía server theo ma trận phân quyền (RolePermissions) — giống canAccess/hasPermission ở client.
 * Danh tính lấy từ header do src/middleware.ts ghi đè sau khi xác thực token, nên client không tự khai được.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSafeHeaderRole, getSafeHeaderUser } from '@/lib/serverUtils';
import { getPermissionsByRole } from '@/lib/services/permissionService';

export type PermAction = 'view' | 'create' | 'edit' | 'delete';

const FIELD: Record<PermAction, 'canView' | 'canCreate' | 'canEdit' | 'canDelete'> = {
  view: 'canView',
  create: 'canCreate',
  edit: 'canEdit',
  delete: 'canDelete',
};

export interface AuthedUser {
  user: string;
  role: string;
  userId: number;
}

export function authedUser(req: NextRequest): AuthedUser {
  return {
    user: getSafeHeaderUser(req, 'system'),
    role: getSafeHeaderRole(req, 'staff'),
    userId: Number(req.headers.get('x-user-id')) || 0,
  };
}

export interface Rights {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
}

/** Quyền của người gọi trên 1 chức năng (admin luôn đủ quyền). Dùng khi quyền cần tuỳ dữ liệu (vd bước quy trình). */
export async function getRights(req: NextRequest, featureKey: string): Promise<Rights> {
  const a = authedUser(req);
  if (!a.userId) return { view: false, create: false, edit: false, delete: false };
  if (a.role === 'admin') return { view: true, create: true, edit: true, delete: true };
  const p = (await getPermissionsByRole(a.role))[featureKey];
  return { view: !!p?.canView, create: !!p?.canCreate, edit: !!p?.canEdit, delete: !!p?.canDelete };
}

/** Trả AuthedUser nếu được phép, ngược lại NextResponse 401/403 để route trả về luôn. */
export async function requirePermission(req: NextRequest, featureKey: string, action: PermAction): Promise<AuthedUser | NextResponse> {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  if (a.role === 'admin') return a;
  const perms = await getPermissionsByRole(a.role);
  if (perms[featureKey]?.[FIELD[action]]) return a;
  return NextResponse.json({ error: 'Tài khoản không có quyền thực hiện thao tác này' }, { status: 403 });
}
