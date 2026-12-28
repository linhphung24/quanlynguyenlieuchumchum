import { NextRequest, NextResponse } from 'next/server';
import { getRights } from '@/lib/serverAuth';
import { actorOf, hrError } from '@/lib/hr/apiUtil';
import { approverIds, createRequest, isApprover, leaveBalance, listRequests } from '@/lib/hr/requests';
import { REQUEST_TYPES } from '@/lib/hr/requestTypes';
import { saveUpload, MAX_FILE_BYTES } from '@/lib/chat/files';
import { getEmployee, listShifts } from '@/lib/hr/config';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/**
 * Đơn từ. ?scope=mine (mặc định — đơn của tôi + phép năm + ca để chọn) | approve (đơn tôi duyệt được: quản lý / trưởng tổ)
 * | all (quyền xem `Menu_HR`). Lọc thêm &status&from&to.
 */
export async function GET(req: NextRequest) {
  const actor = actorOf(req);
  if (!actor.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const q = req.nextUrl.searchParams;
    const scope = q.get('scope') || 'mine';
    const filters = { status: q.get('status'), from: q.get('from'), to: q.get('to') };
    const approver = await isApprover(actor);
    if (scope === 'approve') {
      if (!approver) return NextResponse.json({ error: 'Bạn không duyệt đơn của ai' }, { status: 403 });
      return NextResponse.json({ requests: await listRequests({ ...filters, approver: actor }), approver });
    }
    if (scope === 'all') {
      if (!(await getRights(req, 'Menu_HR')).view) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
      const requests = await listRequests({ ...filters, userId: Number(q.get('userId')) || null, limit: 500 });
      return NextResponse.json({ requests, approver, canEdit: (await getRights(req, 'Menu_HR')).edit });
    }
    const year = Number(q.get('year')) || Number(vnDateStr().slice(0, 4));
    const [requests, balance, emp, shifts, rights] = await Promise.all([
      listRequests({ ...filters, userId: actor.userId, limit: 200 }),
      leaveBalance(actor.userId, year),
      getEmployee(actor.userId),
      listShifts(),
      getRights(req, 'Menu_HR'),
    ]);
    return NextResponse.json({
      requests,
      balance,
      approver,
      // App: tab "Tất cả" (xem Menu_HR) + nút "Tạo đơn hộ" (sửa Menu_HR hoặc người duyệt — server kiểm tra từng nhân viên)
      canAll: rights.view,
      canCreateFor: rights.edit || approver,
      types: REQUEST_TYPES,
      shifts: shifts.map((s) => ({ Id: s.Id, Name: s.Name, Kind: s.Kind, StartTime: s.StartTime, EndTime: s.EndTime })),
      defaultShiftIds: emp?.ShiftIds || [],
    });
  } catch (e) {
    return hrError(e);
  }
}

/**
 * Gửi đơn (nhân viên đã thiết lập chấm công). JSON, hoặc multipart: field `data` (JSON) + ảnh đính kèm `photos` (≤ 5 ảnh, ≤ 10 MB / ảnh).
 * `forUserId` = tạo đơn hộ: quyền Sửa `Menu_HR` hoặc người duyệt đơn của nhân viên đó (trưởng tổ).
 */
export async function POST(req: NextRequest) {
  const actor = actorOf(req);
  if (!actor.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    let body: any;
    const files: File[] = [];
    if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
      const fd = await req.formData();
      body = JSON.parse(String(fd.get('data') || '{}'));
      for (const v of fd.getAll('photos')) if (typeof v !== 'string') files.push(v);
    } else {
      body = await req.json();
    }
    if (files.length > 5) return NextResponse.json({ error: 'Tối đa 5 ảnh đính kèm' }, { status: 400 });
    for (const f of files) {
      if (f.size > Math.min(MAX_FILE_BYTES, 10 * 1024 * 1024)) return NextResponse.json({ error: `Ảnh "${f.name}" quá 10 MB` }, { status: 400 });
      if (f.type && !f.type.startsWith('image/') && f.type !== 'application/pdf') {
        return NextResponse.json({ error: 'Chỉ đính kèm ảnh hoặc PDF' }, { status: 400 });
      }
    }

    let userId = actor.userId;
    let userName = actor.name;
    let createdBy: string | null = null;
    const forUserId = Number(body?.forUserId) || 0;
    if (forUserId && forUserId !== actor.userId) {
      const canEdit = (await getRights(req, 'Menu_HR')).edit;
      if (!canEdit && !(await approverIds(forUserId)).includes(actor.userId)) {
        return NextResponse.json({ error: 'Bạn không được tạo đơn hộ nhân viên này' }, { status: 403 });
      }
      const emp = await getEmployee(forUserId);
      if (!emp) return NextResponse.json({ error: 'Nhân viên chưa được thiết lập chấm công' }, { status: 400 });
      userId = forUserId;
      userName = emp.Name;
      createdBy = actor.name;
    }

    const attachments: string[] = [];
    for (const f of files) {
      const stored = await saveUpload(Buffer.from(await f.arrayBuffer()), f.name || 'anh.jpg', f.type);
      attachments.push(stored.path);
    }
    return NextResponse.json({ request: await createRequest(userId, userName, body, { createdBy, attachments }) });
  } catch (e) {
    return hrError(e);
  }
}
