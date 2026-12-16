import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { hrError } from '@/lib/hr/apiUtil';
import {
  deleteHoliday, FIXED_VN_HOLIDAYS, getRules, listHolidays, lockedMonths, normalizeRules, saveHoliday, saveRules,
} from '@/lib/hr/settings';
import { samplePayslip } from '@/lib/hr/payroll';
import { vnDateStr } from '@/lib/hr/time';
import { getZaloGroupConfig, listZaloGroups, saveZaloGroupConfig, testZaloGroup } from '@/lib/hr/zaloGroup';

export const dynamic = 'force-dynamic';

/** Quy định + ngày lễ (?year=) + các tháng đã khoá bảng công. */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_HR', 'view');
  if (a instanceof NextResponse) return a;
  try {
    const year = Number(req.nextUrl.searchParams.get('year')) || new Date().getFullYear();
    const [rules, holidays, locks, zaloGroup, zaloGroups] = await Promise.all([
      getRules(),
      listHolidays(`${year}-01-01`, `${year}-12-31`),
      lockedMonths(),
      getZaloGroupConfig(),
      listZaloGroups(),
    ]);
    return NextResponse.json({ year, rules, holidays, locks, fixedHolidays: FIXED_VN_HOLIDAYS, zaloGroup, zaloGroups });
  } catch (e) {
    return hrError(e);
  }
}

/** { action: 'zalo_group', config } | { action: 'zalo_group_test', threadId } | { action: 'rules', rules } | { action: 'preview_payslip', rules } | { action: 'holiday', holiday } | { action: 'delete_holiday', id } | { action: 'add_fixed', year } */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  // Xem trước phiếu mẫu không ghi gì → chỉ cần quyền xem
  const a = await requirePermission(req, 'Menu_HR', body?.action === 'preview_payslip' ? 'view' : 'edit');
  if (a instanceof NextResponse) return a;
  try {
    switch (body?.action) {
      case 'preview_payslip':
        // Xem trước phiếu lương mẫu theo thiết lập đang sửa (chưa lưu)
        return NextResponse.json({ detail: samplePayslip(normalizeRules(body.rules), vnDateStr().slice(0, 7)) });
      case 'rules':
        return NextResponse.json({ rules: await saveRules(body.rules, a.user) });
      case 'zalo_group':
        return NextResponse.json({ zaloGroup: await saveZaloGroupConfig(body.config, a.user) });
      case 'zalo_group_test':
        await testZaloGroup(Number(body.threadId), a.user);
        return NextResponse.json({ ok: true });
      case 'holiday':
        await saveHoliday(body.holiday, a.user);
        return NextResponse.json({ ok: true });
      case 'delete_holiday':
        await deleteHoliday(Number(body.id), a.user);
        return NextResponse.json({ ok: true });
      case 'add_fixed': {
        const year = Number(body.year);
        if (!(year >= 2020 && year <= 2100)) return NextResponse.json({ error: 'Năm không hợp lệ' }, { status: 400 });
        const existing = new Set((await listHolidays(`${year}-01-01`, `${year}-12-31`)).map((h) => h.Date));
        let added = 0;
        for (const h of FIXED_VN_HOLIDAYS) {
          const date = `${year}-${h.md}`;
          if (existing.has(date)) continue;
          await saveHoliday({ Date: date, Name: h.name, Paid: true, Bonus: true }, a.user);
          added++;
        }
        return NextResponse.json({ ok: true, added });
      }
      default:
        return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }
  } catch (e) {
    return hrError(e);
  }
}
