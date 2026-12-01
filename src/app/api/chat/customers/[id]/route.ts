import { NextRequest, NextResponse } from 'next/server';
import { getCrmCustomer, updateCrmCustomer } from '@/lib/chat/customers';
import { requestUser, isManagerRole } from '@/lib/chat/common';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const data = await getCrmCustomer(parseInt(params.id, 10));
    if (!data) return NextResponse.json({ error: 'Không tìm thấy khách hàng' }, { status: 404 });
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PUT { name, phone, email, address, birthday, tags, notes, rank? } — đổi hạng thủ công chỉ quản lý/admin */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    const { user, role } = requestUser(req);
    const body = await req.json();
    if (body.rank !== undefined && !isManagerRole(role)) delete body.rank;
    await updateCrmCustomer(id, body, user);
    await logAudit(user, user, 'UPDATE', 'Customers', String(id), 'Cập nhật thông tin khách từ phân hệ Chat');
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
