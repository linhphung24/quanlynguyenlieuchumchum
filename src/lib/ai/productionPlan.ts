/**
 * Gợi ý số bánh bán sẵn nên làm cho 1 ngày (hôm nay / ngày mai) theo từng món đang theo dõi tồn kho thành phẩm.
 * Phần TÍNH là thống kê thường (không AI):
 *   - Bán / ngày = −SUM(Qty) các dòng FgMovements Kind 'pos_sale' + 'task_out' (đơn web / đơn đặt lấy hàng có sẵn), theo ngày VN
 *   - Dự báo = 0,6 × TB các ngày CÙNG THỨ (4 tuần gần nhất) + 0,4 × TB 7 ngày gần nhất (không có ngày cùng thứ → TB 7 ngày)
 *   - Tỉ lệ hủy 14 ngày cao → giảm dự báo tối đa 15%
 *   - Còn dùng được trong ngày đó = các lô có ngày bán cuối ≥ ngày đó; làm cho NGÀY MAI thì trừ phần ước bán nốt hôm nay
 *   - Nên làm = làm tròn lên (dự báo − còn dùng được), không âm
 * AI (tuỳ chọn) chỉ viết vài dòng giải thích / cảnh báo.
 */
import { executeQuery, sql } from '@/lib/db';
import { callAI } from './client';
import { getAiSettings } from './settings';

const HISTORY_DAYS = 28;
const OPEN_HOUR = 7;
const CLOSE_HOUR = 21;

function vnNow() {
  return new Date(Date.now() + 7 * 3600 * 1000);
}
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000));
const weekday = (day: string) => new Date(day + 'T00:00:00Z').getUTCDay();

export interface PlanRow {
  menuItemId: number;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  sameWeekdayAvg: number | null;
  sameWeekdayDays: number;
  recentAvg: number;
  wasteRate: number;
  onHand: number;
  usable: number;
  forecast: number;
  suggest: number;
  soldDays: number;
}

export interface ProductionPlan {
  storeId: number;
  targetDate: string;
  today: string;
  rows: PlanRow[];
  insight: string | null;
  insightError?: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export async function buildProductionPlan(storeId: number, target: 'today' | 'tomorrow', user: string, withAi = true): Promise<ProductionPlan> {
  const now = vnNow();
  const today = ymd(now);
  const targetDate = target === 'today' ? today : addDays(today, 1);
  const histFrom = addDays(today, -HISTORY_DAYS);

  const [tracked, daily, { computeFgExpiry }] = await Promise.all([
    executeQuery<any>(
      `SELECT m.Id, m.Name, m.Category, m.Unit, ISNULL(m.CostPrice, 0) AS CostPrice
       FROM PosMenuItems m
       WHERE m.IsActive = 1 AND EXISTS (SELECT 1 FROM FgMovements f WHERE f.MenuItemId = m.Id AND f.StoreId = @St AND f.Qty > 0)`,
      { St: { type: sql.Int, value: storeId } }
    ),
    executeQuery<any>(
      `SELECT MenuItemId, CONVERT(VARCHAR(10), DATEADD(HOUR, 7, CreatedAt), 23) AS D,
              -SUM(CASE WHEN Kind IN ('pos_sale', 'task_out') THEN Qty ELSE 0 END) AS Sold,
              -SUM(CASE WHEN Kind = 'waste' THEN Qty ELSE 0 END) AS Waste
       FROM FgMovements
       WHERE StoreId = @St AND CreatedAt >= @From AND Kind IN ('pos_sale', 'task_out', 'waste')
       GROUP BY MenuItemId, CONVERT(VARCHAR(10), DATEADD(HOUR, 7, CreatedAt), 23)`,
      { St: { type: sql.Int, value: storeId }, From: { type: sql.DateTime2, value: new Date(`${histFrom}T00:00:00+07:00`) } }
    ),
    import('@/lib/production/fgExpiry'),
  ]);
  const { lots, items } = await computeFgExpiry(storeId);
  const onHandById = new Map(items.map((i) => [i.MenuItemId, i.OnHand]));

  const byItem = new Map<number, Map<string, { sold: number; waste: number }>>();
  for (const r of daily) {
    const id = Number(r.MenuItemId);
    if (!byItem.has(id)) byItem.set(id, new Map());
    byItem.get(id)!.set(String(r.D), { sold: Math.max(0, Number(r.Sold) || 0), waste: Math.max(0, Number(r.Waste) || 0) });
  }

  // Phần ngày hôm nay còn lại (để ước bán nốt hôm nay khi lập cho ngày mai)
  const hourNow = now.getUTCHours() + now.getUTCMinutes() / 60;
  const restToday = Math.max(0, Math.min(1, (CLOSE_HOUR - hourNow) / (CLOSE_HOUR - OPEN_HOUR)));
  const wdTarget = weekday(targetDate);
  const wdToday = weekday(today);

  const rows: PlanRow[] = tracked.map((m) => {
    const id = Number(m.Id);
    const days = byItem.get(id) || new Map();
    // 7 ngày gần nhất đã qua (không tính hôm nay — chưa hết ngày)
    let recentSum = 0;
    for (let i = 1; i <= 7; i++) recentSum += days.get(addDays(today, -i))?.sold || 0;
    const recentAvg = recentSum / 7;
    const avgSame = (wd: number) => {
      const vals: number[] = [];
      for (let i = 1; i <= HISTORY_DAYS; i++) {
        const d = addDays(today, -i);
        if (weekday(d) === wd) vals.push(days.get(d)?.sold || 0);
      }
      const withData = vals.filter((v) => v > 0).length;
      return { avg: withData ? vals.reduce((a, b) => a + b, 0) / vals.length : null, n: withData };
    };
    const same = avgSame(wdTarget);
    let sold14 = 0;
    let waste14 = 0;
    for (let i = 1; i <= 14; i++) {
      const d = days.get(addDays(today, -i));
      sold14 += d?.sold || 0;
      waste14 += d?.waste || 0;
    }
    const wasteRate = sold14 + waste14 > 0 ? waste14 / (sold14 + waste14) : 0;
    let forecast = same.avg === null ? recentAvg : 0.6 * same.avg + 0.4 * recentAvg;
    forecast *= 1 - Math.min(0.15, wasteRate / 2);

    // Lô còn dùng được trong ngày đích
    let usable = lots.filter((l) => l.MenuItemId === id && l.LastDay >= targetDate).reduce((s, l) => s + l.Qty, 0);
    if (target === 'tomorrow' && restToday > 0) {
      const todaySame = avgSame(wdToday);
      const todayForecast = todaySame.avg === null ? recentAvg : 0.6 * todaySame.avg + 0.4 * recentAvg;
      usable = Math.max(0, usable - todayForecast * restToday);
    }
    const soldDays = Array.from(days.values()).filter((d) => d.sold > 0).length;
    return {
      menuItemId: id,
      name: m.Name,
      category: m.Category || '',
      unit: m.Unit || '',
      costPrice: Number(m.CostPrice) || 0,
      sameWeekdayAvg: same.avg === null ? null : r1(same.avg),
      sameWeekdayDays: same.n,
      recentAvg: r1(recentAvg),
      wasteRate: Math.round(wasteRate * 100) / 100,
      onHand: r1(onHandById.get(id) || 0),
      usable: r1(usable),
      forecast: r1(forecast),
      suggest: Math.max(0, Math.ceil(forecast - usable - 0.25)),
      soldDays,
    };
  });
  rows.sort((a, b) => b.suggest - a.suggest || b.forecast - a.forecast || a.name.localeCompare(b.name, 'vi'));

  let insight: string | null = null;
  let insightError: string | undefined;
  const s = await getAiSettings();
  if (withAi && s.enabled && s.apiKey && s.productionPlan && rows.some((r) => r.soldDays > 0)) {
    try {
      const top = rows.filter((r) => r.soldDays > 0 || r.onHand > 0).slice(0, 40);
      const res = await callAI({
        feature: 'production_plan',
        user,
        temperature: 0.3,
        maxTokens: 400,
        messages: [
          {
            role: 'system',
            content: `Bạn hỗ trợ tổ trưởng bếp tiệm bánh quyết định số bánh bán sẵn cần làm. Số "nên làm" đã được tính sẵn bằng thống kê — KHÔNG tính lại, không đổi số.
Viết 3–5 gạch đầu dòng "-" tiếng Việt ngắn: món cần chú ý (tỉ lệ hủy cao → nên làm ít hơn, bán tăng rõ so với tuần trước, ít dữ liệu nên tự cân nhắc, tồn còn nhiều không cần làm). Không markdown khác, không chào hỏi.`,
          },
          {
            role: 'user',
            content:
              `Lập cho ngày ${targetDate} (thứ ${wdTarget === 0 ? 'CN' : wdTarget + 1}). Cột: món | TB cùng thứ (số ngày có bán) | TB 7 ngày | tỉ lệ hủy 14 ngày | tồn | còn dùng được | dự báo | nên làm\n` +
              top
                .map(
                  (r) =>
                    `${r.name} | ${r.sameWeekdayAvg ?? '—'} (${r.sameWeekdayDays}) | ${r.recentAvg} | ${Math.round(r.wasteRate * 100)}% | ${r.onHand} | ${r.usable} | ${r.forecast} | ${r.suggest}`
                )
                .join('\n'),
          },
        ],
      });
      insight = res.content.replace(/\*\*/g, '').trim();
    } catch (e) {
      insightError = (e as Error).message;
    }
  }
  return { storeId, targetDate, today, rows, insight, insightError };
}
