import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { publicOrigin } from '@/lib/chat/common';
import {
  advanceTask,
  cancelTask,
  deliverTask,
  editTask,
  getTask,
  receiveTask,
  resendCustomerPhotos,
  resolveTransferTask,
  retryMaterialInvoice,
  startTask,
  undoTaskStep,
  updateChecklist,
  updateTask,
} from '@/lib/production/tasks';
import { actorChecker, TASK_FEATURE } from '@/lib/production/actorRights';
import { listTaskUnits } from '@/lib/production/fgUnits';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = TASK_FEATURE;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  const task = await getTask(parseInt(params.id, 10)).catch(() => null);
  if (!task) return NextResponse.json({ error: 'Không tìm thấy công việc' }, { status: 404 });
  // Bánh chụp từng chiếc: ảnh + mã tem (U…) để dán tem đúng chiếc
  const units = await listTaskUnits(task.Id).catch(() => []);
  return NextResponse.json({ task, units });
}

/**
 * PATCH { action }
 *  - advance { stepKey?, note? } : qua bước tiếp theo của quy trình (bước không cần ảnh). Có ảnh → POST /advance
 *  - start / receive / deliver   : (API cũ) bước kế tiếp có trạng thái Đang làm / CH đã nhận / Đã giao khách
 *    → quyền theo nhóm người làm của bước: bếp = sửa, cửa hàng = xem, quản lý = thêm
 *  - update { assignedTo?, helpers?: string[], dueAt?, title?, detail?, priority? }  — cần quyền giao việc (create)
 *  - edit { workflowId?, items?, customerName?, phone?, address?, deliveryMethod?, dueAt?, title?, detail?, priority?, assignedTo?,
 *          bánh đặt: cakeMessage?, accessories?, shippingFee?, deposit?, items[].price } — quản lý sửa toàn bộ thông tin
 *          (bánh đặt sửa vào đơn chat), ghi nhật ký "cũ → mới" — quyền create
 *  - cancel                 : huỷ (bánh đặt huỷ theo đơn) — quyền create
 *  - resend                 : gửi lại ảnh bánh cho khách khi lần trước lỗi — quyền sửa
 *  - undo                   : quản lý lùi 1 bước (hoàn kho thành phẩm của bước đó) — quyền create
 *  - checklist { op: add|toggle|rename|remove, text?, itemId?, done? } — quyền sửa
 *  - resolve_discrepancy { shortage?: loss|return|found, surplus?: source|dest, note } : quản lý xử lý báo cáo lệch chuyển hàng — quyền create
 *  - material_invoice       : Gọi nguyên liệu — lập lại phiếu xuất kho NVL khi lần tự lập lỗi — quyền create
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = parseInt(params.id, 10);
    const body = await req.json().catch(() => ({}));
    const a = await requirePermission(req, FEATURE, 'view');
    if (a instanceof NextResponse) return a;
    const { rights, canActor } = await actorChecker(req);
    const need = (ok: boolean) => (ok ? null : NextResponse.json({ error: 'Tài khoản không có quyền thực hiện thao tác này' }, { status: 403 }));
    let task;
    switch (body.action) {
      case 'advance':
        task = (await advanceTask(id, { stepKey: body.stepKey, note: body.note, canActor }, a.user, publicOrigin(req))).task;
        break;
      case 'start':
        task = await startTask(id, a.user, canActor);
        break;
      case 'receive':
        task = await receiveTask(id, a.user, canActor);
        break;
      case 'deliver':
        task = await deliverTask(id, a.user, canActor);
        break;
      case 'undo': {
        const d = need(rights.create);
        if (d) return d;
        task = await undoTaskStep(id, a.user);
        break;
      }
      case 'checklist': {
        // Mục bắt buộc của bước quy trình: ai làm được bước (kể cả quầy chỉ có quyền xem) đều tích được — kiểm tra trong updateChecklist
        const d = need(rights.view);
        if (d) return d;
        task = await updateChecklist(id, body, a.user, { canEdit: rights.edit, canManage: rights.create });
        break;
      }
      case 'update': {
        // Đổi ưu tiên / người làm / hạn = việc của người giao việc, không phải thợ
        const d = need(rights.create);
        if (d) return d;
        task = await updateTask(id, body, a.user);
        break;
      }
      case 'edit': {
        // Sửa thông tin việc / đơn = việc của quản lý (quyền giao việc)
        const d = need(rights.create);
        if (d) return d;
        task = await editTask(id, body, a.user);
        break;
      }
      case 'cancel': {
        // Người gọi nguyên liệu tự huỷ phiếu gọi của mình (khi kho chưa bàn giao); việc khác cần quyền giao việc
        let ok = rights.create;
        if (!ok) {
          const t = await getTask(id);
          // Gọi NVL / chuyển hàng: người tạo tự huỷ được khi chưa làm bước nào (chuyển hàng: chưa xuất kho)
          ok = !!t && (t.Kind === 'material' || (t.Kind === 'transfer' && t.StepIndex < 0)) && t.CreatedBy === a.user;
        }
        const d = need(ok);
        if (d) return d;
        task = await cancelTask(id, a.user);
        break;
      }
      case 'resolve_discrepancy': {
        const d = need(rights.create);
        if (d) return d;
        task = await resolveTransferTask(id, { shortage: body.shortage, surplus: body.surplus, note: body.note }, a.user);
        break;
      }
      case 'resolve_stocktake': {
        // Kiểm kê lệch: quản lý chọn cách xử lý từng món { lines: [{ menuItemId, action }], note } → kho thành phẩm đổi theo
        const d = need(rights.create);
        if (d) return d;
        const { resolveStocktake } = await import('@/lib/production/stocktakeReview');
        const r = await resolveStocktake(id, { lines: body.lines, note: body.note }, a.user);
        return NextResponse.json({ success: true, task: r.task, warning: r.warning });
      }
      case 'material_invoice': {
        // Gọi nguyên liệu: lập lại phiếu xuất kho khi lần tự lập bị lỗi
        const d = need(rights.create);
        if (d) return d;
        task = await retryMaterialInvoice(id, a.user);
        break;
      }
      case 'resend': {
        const d = need(rights.edit);
        if (d) return d;
        task = await resendCustomerPhotos(id, a.user, publicOrigin(req));
        break;
      }
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
    return NextResponse.json({ success: true, task });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
