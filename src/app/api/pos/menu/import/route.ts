import { NextRequest, NextResponse } from 'next/server';
import { importMenuItems } from '@/services/menuService';
import { getCurrentUser, getSafeHeaderRole } from '@/lib/serverUtils';

export async function POST(req: NextRequest) {
  try {
    const userRole = getSafeHeaderRole(req, '');
    if (userRole === 'staff' || userRole === 'banhang') {
      return NextResponse.json(
        { error: 'Nhân viên bán hàng không có quyền nhập menu.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');
    const { items = [], overwrite = false } = body;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Danh sách món cần nhập không được để trống.' }, { status: 400 });
    }

    const result = await importMenuItems(items, Boolean(overwrite), currentUser);
    return NextResponse.json({
      success: true,
      message: `Đã nhập thành công ${result.inserted} món mới, cập nhật ${result.updated} món.`,
      ...result,
    });
  } catch (err: any) {
    console.error('Error importing menu items:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
