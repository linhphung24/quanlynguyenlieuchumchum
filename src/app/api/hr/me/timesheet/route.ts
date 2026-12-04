import { NextRequest, NextResponse } from 'next/server';
import { getRights } from '@/lib/serverAuth';
import { actorOf, hrError } from '@/lib/hr/apiUtil';
import { computeTimesheet } from '@/lib/hr/timesheet';
import { listPunches } from '@/lib/hr/punch';
import { listRequests } from '@/lib/hr/requests';
import { vnDateStr } from '@/lib/hr/time';

export const dynamic = 'force-dynamic';

/**
 * Bảng công 1 người (app — màn Bảng công): ?month=YYYY-MM&userId= (người khác: quyền xem `Menu_HR`).
 * Trả ngày công (TsDay), tổng, công chuẩn, lượt chấm (giờ vào/ra) và đơn từ trong tháng (mọi trạng thái).
 */
export async function GET(req: NextRequest) {
  const a = actorOf(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  try {
    const q = req.nextUrl.searchParams;
    const month = q.get('month') || vnDateStr().slice(0, 7);
    const target = Number(q.get('userId')) || a.userId;
    const canBoard = (await getRights(req, 'Menu_HR')).view;
    if (target !== a.userId && !canBoard) {
      return NextResponse.json({ error: 'Không có quyền xem bảng công người khác' }, { status: 403 });
    }
    const ts = await computeTimesheet(month, { userId: target });
    const row = ts.rows[0] || null;
    const [punches, requests] = await Promise.all([
      listPunches({ from: ts.from, to: ts.to, userId: target }),
      listRequests({ userId: target, from: ts.from, to: ts.to, limit: 300 }),
    ]);
    return NextResponse.json({
      month: ts.month,
      from: ts.from,
      to: ts.to,
      locked: ts.locked,
      standardDays: ts.rules.standardDays,
      canBoard,
      row,
      punches: punches
        .slice()
        .reverse()
        .map((p) => ({
          Id: p.Id,
          WorkDate: p.WorkDate,
          PunchAt: p.PunchAt,
          Kind: p.Kind,
          ShiftName: p.ShiftName,
          LocationName: p.LocationName,
          Method: p.Method,
          LateMinutes: p.LateMinutes,
          EarlyMinutes: p.EarlyMinutes,
          SelfieUrl: p.SelfieUrl,
          Note: p.Note,
        })),
      requests,
    });
  } catch (e) {
    return hrError(e);
  }
}
