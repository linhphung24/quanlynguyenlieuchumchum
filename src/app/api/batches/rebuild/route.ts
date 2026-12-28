import { NextRequest, NextResponse } from 'next/server';
import { rebuildAllFifoBatches, previewFifoRebuild, FifoRebuildPlan } from '@/lib/services/fifoBatchService';
import { getInventorySummary } from '@/lib/services/summaryReportService';
import { executeQuery } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getCurrentUser } from '@/lib/serverUtils';

function summarize(plan: FifoRebuildPlan) {
  const remainingValue = plan.batches.reduce((s, b) => s + b.Remaining * b.Price, 0);
  return {
    batches: plan.batches.length,
    deductions: plan.deductions.length,
    remainingValue: Math.round(remainingValue),
    priceUpdates: plan.priceUpdates.length,
    shortages: plan.shortages.length,
  };
}

// GET = xem trước (không ghi): so kết quả tính lại với lô hiện tại và với tồn cuối tháng của báo cáo NXT
export async function GET() {
  try {
    const now = new Date();
    const [plan, ledger, current] = await Promise.all([
      previewFifoRebuild(),
      getInventorySummary(now.getFullYear(), now.getMonth() + 1),
      executeQuery<any>('SELECT COUNT(*) AS Cnt, ISNULL(SUM(RemainingQty * Price), 0) AS Val FROM Batches'),
    ]);

    const planQty = new Map<number, number>();
    for (const b of plan.batches) {
      const k = Number(b.ProductId);
      planQty.set(k, (planQty.get(k) || 0) + b.Remaining);
    }
    let mismatchAfter = 0;
    for (const r of ledger) {
      const k = Number(r.ProductId);
      if (Math.abs((planQty.get(k) || 0) - Math.max(0, r.TonCuoi)) >= 0.01) mismatchAfter++;
    }

    return NextResponse.json({
      current: { batches: Number(current[0].Cnt), remainingValue: Math.round(Number(current[0].Val)) },
      after: summarize(plan),
      ledgerValue: Math.round(ledger.reduce((s, r) => s + r.TienCuoi, 0)),
      mismatchAfter,
      shortages: plan.shortages.slice(0, 200),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = getCurrentUser(req, undefined, 'system');
    const plan = await rebuildAllFifoBatches();
    const s = summarize(plan);
    await logAudit(
      currentUser,
      currentUser,
      'REBUILD_FIFO',
      'Batches',
      'all',
      `Tính toán lại toàn bộ lô FIFO: ${s.batches} lô, ${s.deductions} phân bổ xuất, ${s.shortages} dòng xuất thiếu lô`
    );
    return NextResponse.json({ success: true, message: 'Đã rebuild toàn bộ lô hàng FIFO thành công!', ...s });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
