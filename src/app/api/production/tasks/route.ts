import { NextRequest, NextResponse } from 'next/server';
import { getRights, requirePermission } from '@/lib/serverAuth';
import { createManualTasks, listTasks, TASK_KINDS, TaskKind, TaskStatus } from '@/lib/production/tasks';
import { assignBoardTabs, assignFlowTabs, assignGroupTabs, getBoardConfig, isShipTab, SHIP_GROUP_TAB } from '@/lib/production/board';
import { listGroups } from '@/lib/production/groups';
import { canUseStore, requestedStoreId, resolveStoreId, storeErrorResponse } from '@/lib/stores';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_ProductionTasks';

/**
 * GET ?channel=web (chỉ đơn đặt trên web) | online (web + đơn chat) &fulfillment=pickup|delivery
 *     ?status=finished&days=3 (việc đã xong bước cuối quy trình trong N ngày, mới xong trước)
 *     ?status=open|board|todo|doing|done|received|delivered|cancelled|all &kind=order|retail|wholesale|ready &mine=1 &q=<tìm theo tên/nội dung/bình luận/món/loại> &from=YYYY-MM-DD &to=YYYY-MM-DD
 * Trả kèm `rights` (view/create/edit) để app biết nút bước nào bấm được.
 * status=board: thêm `board` {mode, tabs, initialTab} (cấu hình ở Quản trị → App Bếp) + mỗi việc có `BoardTab` (id tab, '_other' = Khác).
 *   mode status: tab theo bộ lọc; mode group: mỗi tab là 1 tổ. Việc đã xếp sẵn theo compareBoardTasks.
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    const q = req.nextUrl.searchParams;
    const kind = q.get('kind');
    const tasks = await listTasks({
      status: (q.get('status') as TaskStatus | 'open' | 'active' | 'board' | 'finished' | 'all') || 'open',
      days: Number(q.get('days')) || undefined,
      kind: TASK_KINDS.includes(kind as TaskKind) ? (kind as TaskKind) : undefined,
      assignedTo: q.get('mine') === '1' ? a.user : undefined,
      from: q.get('from') || undefined,
      to: q.get('to') || undefined,
      limit: Number(q.get('limit')) || undefined,
      q: q.get('q') || undefined,
      channel: q.get('channel') === 'web' || q.get('channel') === 'online' ? (q.get('channel') as string) : undefined,
      fulfillment: q.get('fulfillment') === 'pickup' || q.get('fulfillment') === 'delivery' ? (q.get('fulfillment') as 'pickup' | 'delivery') : undefined,
      // ?store=1 → chỉ việc của cửa hàng đang chọn (chuyển hàng: kho đi hoặc kho đến). Không gửi = mọi cửa hàng
      storeId: q.get('store') === '1' && requestedStoreId(req) ? await resolveStoreId(req) : undefined,
    });
    const r = await getRights(req, FEATURE);
    const rights = { view: r.view, create: r.create, edit: r.edit };
    if (q.get('status') === 'board') {
      const cfg = await getBoardConfig();
      if (cfg.mode === 'flow') {
        // Đang làm · Chờ nhận việc · Dự kiến theo tổ của người xem; trong tab chia phần theo ưu tiên (sections: 'priority')
        const f = assignFlowTabs(tasks, await listGroups(), a.user);
        return NextResponse.json({
          tasks: f.tasks,
          rights,
          board: { mode: 'flow', sections: 'priority', tabs: f.tabs, initialTab: f.initialTab },
        });
      }
      if (cfg.mode === 'group') {
        // Mỗi tab là 1 tổ; tab mở sẵn = tổ của người đang xem
        const g = assignGroupTabs(tasks, cfg, await listGroups(), a.user);
        return NextResponse.json({
          tasks: g.tasks,
          rights,
          board: { mode: 'group', tabs: g.tabs.map((t) => ({ ...t, ship: t.id === SHIP_GROUP_TAB })), initialTab: g.initialTab },
        });
      }
      const board = {
        // finishedOnly = tab chỉ việc đã giao → app bỏ (việc xong nằm ở màn "Đã hoàn thành")
        // ship = tab giao hàng (hàng ship đã làm xong) → app chia "Dự kiến" / "Sẵn sàng đi giao", ưu tiên địa chỉ
        tabs: cfg.tabs.filter((t) => !t.hidden).map((t) => ({ id: t.id, label: t.label, icon: t.icon, ship: isShipTab(t), finishedOnly: t.statuses.every((x) => x === 'delivered') })),
        initialTab: cfg.initialTab,
      };
      return NextResponse.json({
        tasks: assignBoardTabs(tasks, cfg),
        rights,
        board,
      });
    }
    return NextResponse.json({ tasks, rights });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/**
 * POST { kind: 'order'|'retail'|'wholesale'|'ready'|'waste' (hủy hàng hỏng: items + detail = lý do, quyền Xem là đủ), workflowId (quy trình — không gửi = mặc định của loại), deliveryMethod?: 'pickup'|'delivery', title?, detail?, items?: [{name, qty, unit?, note?}], dueAt?, assignedTo?, priority?: 0..3,
 *        customerName?, phone?, address? (đơn sỉ: bắt buộc customerName + items + dueAt),
 *        bánh đặt: + cakeMessage?, accessories?, shippingFee?, deposit?, items[].price → tạo đơn chat + thẻ Trello }
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  // Hủy hàng hỏng: nhân viên quầy (quyền Xem công việc) cũng lập được; loại khác cần quyền Thêm (quản lý)
  const a = await requirePermission(
    req,
    FEATURE,
    body?.kind === 'waste' || body?.kind === 'material' || body?.kind === 'transfer' ? 'view' : 'create'
  );
  if (a instanceof NextResponse) return a;
  try {
    // Cửa hàng của việc: gửi kèm storeId, không thì cửa hàng đang chọn (cookie / x-store-id)
    if (body.kind === 'transfer') {
      if (!Number(body.storeId)) return NextResponse.json({ error: 'Chọn cửa hàng nhận hàng' }, { status: 400 });
    } else if (!body.storeId) body.storeId = await resolveStoreId(req);
    else if (!(await canUseStore(req, Number(body.storeId)))) {
      return NextResponse.json({ error: 'Tài khoản không được làm việc với cửa hàng này' }, { status: 403 });
    }
    if (body.kind === 'transfer') {
      // Chuyển hàng: người tạo phải được làm việc với kho đi HOẶC kho đến
      const from = Number(body.fromStoreId) || 0;
      if (!from) return NextResponse.json({ error: 'Chọn kho chuyển đi' }, { status: 400 });
      if (!(await canUseStore(req, from)) && !(await canUseStore(req, Number(body.storeId)))) {
        return NextResponse.json({ error: 'Tài khoản không được làm việc với kho này' }, { status: 403 });
      }
    }
    // Bánh lẻ / bán sẵn: mỗi món 1 việc → có thể trả nhiều việc (`task` = việc đầu, giữ cho app cũ)
    const tasks = await createManualTasks(body, a.user);
    return NextResponse.json({ success: true, task: tasks[0], tasks });
  } catch (e: any) {
    const se = storeErrorResponse(e);
    if (se) return se;
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
