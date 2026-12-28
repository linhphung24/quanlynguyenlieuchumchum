import { NextRequest, NextResponse } from 'next/server';
import {
  getAllRolePermissions,
  saveRolePermissions,
} from '@/lib/services/permissionService';
import { requirePermission } from '@/lib/serverAuth';

export async function GET() {
  try {
    const permissions = await getAllRolePermissions();
    return NextResponse.json({ permissions });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requirePermission(req, 'Menu_RolePermissions', 'edit');
    if (auth instanceof NextResponse) return auth;
    const { permissions } = await req.json();

    await saveRolePermissions(permissions, auth.user);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
