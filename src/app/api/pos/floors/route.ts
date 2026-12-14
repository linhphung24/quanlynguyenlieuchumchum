import { NextRequest, NextResponse } from 'next/server';
import {
  getAllFloors,
  getFloorById,
  saveFloor,
  deleteFloor,
  toggleFloorActive,
} from '@/services/posTableService';
import { getCurrentUser, getSafeHeaderRole } from '@/lib/serverUtils';
import { resolveStoreId, storeErrorResponse } from '@/lib/stores';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const includeInactive = searchParams.get('includeInactive') !== 'false';
    // Tầng của cửa hàng đang chọn
    const floors = await getAllFloors(includeInactive, await resolveStoreId(req, { sales: true }));
    return NextResponse.json({ floors });
  } catch (error: any) {
    const se = storeErrorResponse(error);
    if (se) return se;
    console.error('Error fetching floors:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy danh sách tầng' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const userRole = getSafeHeaderRole(req, '');
    if (userRole === 'staff' || userRole === 'banhang') {
      return NextResponse.json(
        { error: 'Nhân viên bán hàng không có quyền tạo tầng/khu vực mới' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');
    const { floor } = body;

    if (!floor || !floor.Name) {
      return NextResponse.json({ error: 'Tên tầng không được để trống' }, { status: 400 });
    }

    // Tầng mới thuộc cửa hàng đang chọn
    const newId = await saveFloor({ ...floor, StoreId: await resolveStoreId(req, { sales: true }) }, currentUser);
    return NextResponse.json({ success: true, id: newId });
  } catch (error: any) {
    console.error('Error creating floor:', error);
    return NextResponse.json({ error: error.message || 'Lỗi thêm tầng mới' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const userRole = getSafeHeaderRole(req, '');
    if (userRole === 'staff' || userRole === 'banhang') {
      return NextResponse.json(
        { error: 'Nhân viên bán hàng không có quyền chỉnh sửa tầng/khu vực' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');

    // Quick toggle active
    if (body.toggleActive !== undefined && body.id) {
      await toggleFloorActive(Number(body.id), Boolean(body.isActive), currentUser);
      return NextResponse.json({ success: true });
    }

    const { floor } = body;
    if (!floor || !floor.Id) {
      return NextResponse.json({ error: 'Dữ liệu tầng không hợp lệ' }, { status: 400 });
    }

    const id = await saveFloor(floor, currentUser);
    return NextResponse.json({ success: true, id });
  } catch (error: any) {
    console.error('Error updating floor:', error);
    return NextResponse.json({ error: error.message || 'Lỗi cập nhật tầng' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userRole = getSafeHeaderRole(req, '');
    if (userRole === 'staff' || userRole === 'banhang') {
      return NextResponse.json(
        { error: 'Nhân viên bán hàng không có quyền xóa tầng/khu vực' },
        { status: 403 }
      );
    }

    const { searchParams } = req.nextUrl;
    let id = parseInt(searchParams.get('id') || '', 10);

    if (!id) {
      try {
        const body = await req.json();
        id = Number(body.id);
      } catch {}
    }

    if (!id) {
      return NextResponse.json({ error: 'Thiếu ID tầng cần xóa' }, { status: 400 });
    }

    const currentUser = getSafeHeaderUser(req, 'system');
    const result = await deleteFloor(id, currentUser);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error deleting floor:', error);
    return NextResponse.json({ error: error.message || 'Lỗi xóa tầng' }, { status: 500 });
  }
}

function getSafeHeaderUser(req: NextRequest, fallback: string): string {
  const raw = req.headers.get('x-user');
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
