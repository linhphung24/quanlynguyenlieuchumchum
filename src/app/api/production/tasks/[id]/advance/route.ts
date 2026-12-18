import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { publicOrigin } from '@/lib/chat/common';
import { advanceTask } from '@/lib/production/tasks';
import { readPhotoForm } from '@/lib/production/upload';
import { actorChecker, TASK_FEATURE } from '@/lib/production/actorRights';
import { listTaskUnits } from '@/lib/production/fgUnits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Chuyển việc sang bước tiếp theo của quy trình.
 * multipart/form-data (có ảnh: field `photos`) hoặc JSON: { stepKey?, note?, partial? }.
 * partial=1 ở bước chụp từng chiếc: ảnh ít hơn số bánh → bàn giao trước, phần còn lại tách thành việc mới.
 * Quyền theo nhóm người làm của bước: bếp = SỬA, cửa hàng = XEM, quản lý = THÊM (Menu_ProductionTasks).
 * Response: { task, notifyError, stockWarnings, split: { id, code, units } | null }
 */
/** Gọi nguyên liệu: `receivedQty` / Kiểm kê: `countedQty` = JSON mảng số lượng theo thứ tự dòng hàng */
function parseReceived(v: unknown): number[] | null {
  if (v === undefined || v === null || v === '') return null;
  try {
    const arr = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(arr) ? arr.map((x) => Number(x)) : null;
  } catch {
    return null;
  }
}

/** Kiểm kê: giữ null (= chưa kiểm) để server báo đúng món còn thiếu */
function parseCounted(v: unknown): (number | null)[] | null {
  if (v === undefined || v === null || v === '') return null;
  try {
    const arr = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(arr) ? arr.map((x) => (x === null || x === '' ? null : Number(x))) : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, TASK_FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const { canActor } = await actorChecker(req);
    const { photos, fields } = await readPhotoForm(req, false);
    const r = await advanceTask(
      parseInt(params.id, 10),
      {
        stepKey: fields.stepKey ? String(fields.stepKey) : undefined,
        note: fields.note ? String(fields.note) : undefined,
        partial: fields.partial === '1' || fields.partial === 'true' || fields.partial === true,
        receivedQty: parseReceived(fields.receivedQty),
        countedQty: parseCounted(fields.countedQty),
        photos,
        canActor,
      },
      a.user,
      publicOrigin(req)
    );
    // Vừa chụp từng chiếc → trả luôn ảnh + mã tem để app mở màn dán tem
    const units = photos.length ? await listTaskUnits(parseInt(params.id, 10)).catch(() => []) : [];
    return NextResponse.json({ success: true, ...r, units });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
