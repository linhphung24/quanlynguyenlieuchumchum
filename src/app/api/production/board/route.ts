import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { BOARD_ICONS, BOARD_STATUSES, DEFAULT_BOARD, getBoardConfig, resetBoardConfig, saveBoardConfig } from '@/lib/production/board';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET — cấu hình tab app Bếp (ai xem được Công việc đều đọc được). */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_ProductionTasks', 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({
      board: await getBoardConfig(),
      defaults: DEFAULT_BOARD,
      icons: BOARD_ICONS,
      statuses: BOARD_STATUSES,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** PUT { mode, groupStatuses, unassignedTab, tabs, initialTab } — Quản trị (quyền sửa Quy trình sản xuất). */
export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Workflows', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const board = await saveBoardConfig(await req.json(), a.user);
    await logAudit(
      a.user,
      a.user,
      'UPDATE',
      'ProductionSettings',
      'board',
      board.mode === 'group'
        ? `Sửa tab app Bếp: mỗi tab 1 tổ (${(board.groupStatuses || []).join(', ')}${board.unassignedTab === false ? '' : ', có tab Chưa giao tổ'})`
        : `Sửa tab app Bếp: ${board.tabs
            .filter((t) => !t.hidden)
            .map((t) => t.label)
            .join(' · ')}`
    );
    return NextResponse.json({ success: true, board });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** DELETE — về 7 tab mặc định. */
export async function DELETE(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Workflows', 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const board = await resetBoardConfig();
    await logAudit(a.user, a.user, 'UPDATE', 'ProductionSettings', 'board', 'Đặt lại tab app Bếp về mặc định');
    return NextResponse.json({ success: true, board });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
