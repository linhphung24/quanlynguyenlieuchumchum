/**
 * Bản tin sáng gửi nhóm Zalo chung: số liệu HÔM QUA (giờ VN) + việc cần chú ý hôm nay.
 * Số liệu do server tự tính (luôn đúng); AI chỉ viết 2–4 câu tóm tắt ở đầu tin.
 * AI lỗi / hết hạn mức / đang tắt → vẫn gửi phần số liệu.
 * Lịch: `runScheduledMorningBrief` gọi mỗi phút (zaloAlertScheduler + crontab ?cron=1),
 * trễ ≤ 30 phút mới gửi, "giành" mốc ngày ở khoá `brief_last` → 1 lần / ngày.
 */
import { executeQuery, sql } from '@/lib/db';
import { callAI } from './client';
import { claimAiKey, getAiSettings, readAiKey, writeAiKey } from './settings';
import { fmtVnd } from '@/lib/utils';

const SENDER = 'Bản tin sáng (AI)';
const money = (n: number) => fmtVnd(n) + 'đ';

function vnNow() {
  return new Date(Date.now() + 7 * 3600 * 1000);
}
/** YYYY-MM-DD theo giờ VN, lùi `daysAgo` ngày */
function vnDate(daysAgo = 0) {
  return new Date(vnNow().getTime() - daysAgo * 86400000).toISOString().slice(0, 10);
}
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** Đầu ngày VN `d` (YYYY-MM-DD) dạng UTC — cho các cột lưu UTC */
const utcStartOf = (d: string) => new Date(`${d}T00:00:00+07:00`);

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.error('[morning-brief] lỗi đọc số liệu:', (e as Error).message);
    return fallback;
  }
}

export interface BriefData {
  day: string;
  pos: { store: string; orders: number; revenue: number; cash: number; transfer: number }[];
  posTotal: { orders: number; revenue: number };
  posLastWeek: number | null;
  shifts: { code: string; cashier: string; cashDiff: number | null; transferDiff: number | null }[];
  online: { total: number; web: number; amount: number; cancelled: number };
  waste: { qty: number; cost: number; top: { name: string; qty: number }[] };
  tasks: { overdue: number; overdueTop: string[]; dueToday: number };
  pending: { einvoice: number; expense: number };
}

async function posByStore(day: string) {
  const params = { D: { type: sql.Date, value: day } };
  const where = `o.OrderStatus = 'completed' AND o.PaymentStatus = 'paid' AND o.PaidAt >= @D AND o.PaidAt < DATEADD(DAY, 1, @D)`;
  const cols = `COUNT(*) AS Orders, ISNULL(SUM(o.FinalAmount), 0) AS Revenue,
      ISNULL(SUM(CASE WHEN o.PaymentMethod = 'cash' THEN o.FinalAmount END), 0) AS Cash,
      ISNULL(SUM(CASE WHEN o.PaymentMethod = 'qr_transfer' THEN o.FinalAmount END), 0) AS Transfer`;
  const rows = await executeQuery<any>(
    `SELECT ISNULL(s.Name, N'Cửa hàng') AS Store, ${cols}
     FROM PosOrders o LEFT JOIN Stores s ON s.Id = o.StoreId
     WHERE ${where} GROUP BY s.Name ORDER BY Revenue DESC`,
    params
  ).catch(() => executeQuery<any>(`SELECT N'Cửa hàng' AS Store, ${cols} FROM PosOrders o WHERE ${where}`, params));
  return rows
    .map((r) => ({
      store: String(r.Store),
      orders: Number(r.Orders) || 0,
      revenue: Number(r.Revenue) || 0,
      cash: Number(r.Cash) || 0,
      transfer: Number(r.Transfer) || 0,
    }))
    .filter((r) => r.orders > 0);
}

async function posTotalOn(day: string): Promise<number> {
  const rows = await executeQuery<any>(
    `SELECT ISNULL(SUM(FinalAmount), 0) AS Revenue FROM PosOrders
     WHERE OrderStatus = 'completed' AND PaymentStatus = 'paid' AND PaidAt >= @D AND PaidAt < DATEADD(DAY, 1, @D)`,
    { D: { type: sql.Date, value: day } }
  );
  return Number(rows[0]?.Revenue) || 0;
}

export async function collectBriefData(day = vnDate(1)): Promise<BriefData> {
  const from = utcStartOf(day);
  const to = new Date(from.getTime() + 86400000);
  const utc = { From: { type: sql.DateTime2, value: from }, To: { type: sql.DateTime2, value: to } };

  const [pos, posLastWeek, shifts, online, waste, tasks, pending] = await Promise.all([
    safe(() => posByStore(day), []),
    safe(() => posTotalOn(vnDateFrom(day, 7)), null),
    safe(async () => {
      const rows = await executeQuery<any>(
        `SELECT ShiftCode, CashierName, CashDifference, TransferDifference FROM PosShifts
         WHERE Status = 'closed' AND ClosedAt >= @D AND ClosedAt < DATEADD(DAY, 1, @D)
           AND (ABS(ISNULL(CashDifference, 0)) >= 1000 OR ABS(ISNULL(TransferDifference, 0)) >= 1000 OR TransferDifference IS NULL)`,
        { D: { type: sql.Date, value: day } }
      );
      return rows.map((r) => ({
        code: String(r.ShiftCode || ''),
        cashier: String(r.CashierName || ''),
        cashDiff: r.CashDifference === null ? null : Number(r.CashDifference),
        transferDiff: r.TransferDifference === null ? null : Number(r.TransferDifference),
      }));
    }, []),
    safe(async () => {
      const r = (
        await executeQuery<any>(
          `SELECT COUNT(*) AS Total,
                  SUM(CASE WHEN Channel = 'web' THEN 1 ELSE 0 END) AS Web,
                  ISNULL(SUM(CASE WHEN Status <> 'cancelled' THEN Total END), 0) AS Amount,
                  SUM(CASE WHEN Status = 'cancelled' THEN 1 ELSE 0 END) AS Cancelled
           FROM ChatOrders WHERE CreatedAt >= @From AND CreatedAt < @To`,
          utc
        )
      )[0];
      return { total: Number(r?.Total) || 0, web: Number(r?.Web) || 0, amount: Number(r?.Amount) || 0, cancelled: Number(r?.Cancelled) || 0 };
    }, { total: 0, web: 0, amount: 0, cancelled: 0 }),
    safe(async () => {
      const rows = await executeQuery<any>(
        `SELECT m.Name, -SUM(f.Qty) AS Qty, -SUM(f.Qty * ISNULL(m.CostPrice, 0)) AS Cost
         FROM FgMovements f JOIN PosMenuItems m ON m.Id = f.MenuItemId
         WHERE f.Kind = 'waste' AND f.CreatedAt >= @From AND f.CreatedAt < @To
         GROUP BY m.Name ORDER BY Qty DESC`,
        utc
      );
      return {
        qty: rows.reduce((a, r) => a + (Number(r.Qty) || 0), 0),
        cost: rows.reduce((a, r) => a + (Number(r.Cost) || 0), 0),
        top: rows.slice(0, 5).map((r) => ({ name: String(r.Name), qty: Number(r.Qty) || 0 })),
      };
    }, { qty: 0, cost: 0, top: [] }),
    safe(async () => {
      const { listTasks } = await import('@/lib/production/tasks');
      const list: any[] = await listTasks({ status: 'active', limit: 500 });
      const now = Date.now();
      const todayEnd = utcStartOf(vnDate(0)).getTime() + 86400000;
      const open = list.filter((t) => !t.IsFinished && t.Status !== 'cancelled' && t.DueAt && t.Kind !== 'stocktake');
      const overdue = open.filter((t) => new Date(t.DueAt).getTime() < now).sort((a, b) => +new Date(a.DueAt) - +new Date(b.DueAt));
      return {
        overdue: overdue.length,
        overdueTop: overdue.slice(0, 5).map((t) => `${t.Code ? t.Code + ' ' : ''}${t.Title}`.slice(0, 80)),
        dueToday: open.filter((t) => {
          const d = new Date(t.DueAt).getTime();
          return d >= now && d < todayEnd;
        }).length,
      };
    }, { overdue: 0, overdueTop: [], dueToday: 0 }),
    safe(async () => {
      const [einvoice, expense] = await Promise.all([
        import('@/lib/einvoice/review').then((m) => m.countAwaiting(7)).catch(() => 0),
        executeQuery<any>(`SELECT COUNT(*) AS N FROM PosExpenseVouchers WHERE Status = 'pending'`)
          .then((r) => Number(r[0]?.N) || 0)
          .catch(() => 0),
      ]);
      return { einvoice, expense };
    }, { einvoice: 0, expense: 0 }),
  ]);

  return {
    day,
    pos,
    posTotal: { orders: pos.reduce((a, r) => a + r.orders, 0), revenue: pos.reduce((a, r) => a + r.revenue, 0) },
    posLastWeek,
    shifts,
    online,
    waste,
    tasks,
    pending,
  };
}

function vnDateFrom(day: string, daysBack: number) {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() - daysBack * 86400000).toISOString().slice(0, 10);
}

/** Phần số liệu (không cần AI). */
export function briefFacts(d: BriefData): string {
  const lines: string[] = [];
  if (d.posTotal.orders) {
    let l = `• Bán tại quầy: ${money(d.posTotal.revenue)} (${d.posTotal.orders} đơn)`;
    if (d.posLastWeek) {
      const pct = Math.round(((d.posTotal.revenue - d.posLastWeek) / d.posLastWeek) * 100);
      l += ` · ${pct >= 0 ? '+' : ''}${pct}% so với cùng thứ tuần trước`;
    }
    lines.push(l);
    for (const s of d.pos) {
      lines.push(`   - ${d.pos.length > 1 ? s.store + ': ' : ''}tiền mặt ${money(s.cash)} · chuyển khoản ${money(s.transfer)}${d.pos.length > 1 ? ` · ${s.orders} đơn` : ''}`);
    }
  } else lines.push('• Bán tại quầy: không có đơn');
  if (d.online.total) {
    lines.push(
      `• Đơn online / chat mới: ${d.online.total}${d.online.web ? ` (web ${d.online.web})` : ''} · ${money(d.online.amount)}` +
        (d.online.cancelled ? ` · ${d.online.cancelled} đơn huỷ` : '')
    );
  }
  if (d.waste.qty > 0) {
    lines.push(
      `• Hủy hàng: ${Math.round(d.waste.qty)} cái, giá vốn ${money(d.waste.cost)}` +
        (d.waste.top.length ? ` (${d.waste.top.map((t) => `${t.name} ${Math.round(t.qty)}`).join(', ')})` : '')
    );
  }
  for (const s of d.shifts) {
    const parts: string[] = [];
    if (s.cashDiff !== null && Math.abs(s.cashDiff) >= 1000) parts.push(`két ${s.cashDiff > 0 ? '+' : '-'}${money(Math.abs(s.cashDiff))}`);
    if (s.transferDiff === null) parts.push('chưa đối soát chuyển khoản');
    else if (Math.abs(s.transferDiff) >= 1000) parts.push(`chuyển khoản ${s.transferDiff > 0 ? '+' : '-'}${money(Math.abs(s.transferDiff))}`);
    if (parts.length) lines.push(`• Ca ${s.code}${s.cashier ? ` (${s.cashier})` : ''}: ${parts.join(', ')}`);
  }
  if (d.tasks.overdue) {
    lines.push(`• Việc bếp trễ hạn: ${d.tasks.overdue}${d.tasks.overdueTop.length ? ` — ${d.tasks.overdueTop.slice(0, 3).join('; ')}` : ''}`);
  }
  if (d.tasks.dueToday) lines.push(`• Việc cần xong hôm nay: ${d.tasks.dueToday}`);
  const wait: string[] = [];
  if (d.pending.einvoice) wait.push(`${d.pending.einvoice} hóa đơn công ty chờ duyệt`);
  if (d.pending.expense) wait.push(`${d.pending.expense} phiếu chi chờ duyệt`);
  if (wait.length) lines.push(`• Chờ xử lý: ${wait.join(', ')}`);
  return lines.join('\n');
}

const BRIEF_RULES = `Bạn viết bản tin sáng cho chủ và quản lý một tiệm bánh, gửi vào nhóm Zalo nội bộ.
Dựa ĐÚNG số liệu được cung cấp, viết 2–4 câu tiếng Việt ngắn gọn: nhận xét chính về ngày hôm qua (doanh thu tăng/giảm, điểm bất thường) và nhắc 1–2 việc cần ưu tiên sáng nay.
- KHÔNG bịa số, không suy đoán nguyên nhân khi dữ liệu không nói.
- Không lặp lại toàn bộ danh sách số liệu (đã có bên dưới tin).
- Không chào hỏi dài dòng, không dùng biểu tượng cảm xúc, không markdown (không dấu *, #).`;

export interface BriefResult {
  text: string;
  aiOk: boolean;
  aiError?: string;
}

export async function buildMorningBrief(user = SENDER): Promise<BriefResult> {
  const today = vnDate(0);
  const data = await collectBriefData(vnDate(1));
  const facts = briefFacts(data);
  const header = `BẢN TIN SÁNG ${dm(today)} — số liệu ngày ${dm(data.day)}`;
  let summary = '';
  let aiError: string | undefined;
  try {
    const r = await callAI({
      feature: 'morning_brief',
      user,
      maxTokens: 300,
      temperature: 0.3,
      messages: [
        { role: 'system', content: BRIEF_RULES },
        { role: 'user', content: `Hôm nay: ${dm(today)}. Số liệu:\n${facts}\n\nDữ liệu chi tiết (JSON): ${JSON.stringify(data)}` },
      ],
    });
    summary = r.content.replace(/[*#]+/g, '').trim();
  } catch (e) {
    aiError = (e as Error).message;
  }
  const text = [header, summary, summary ? '—' : '', facts].filter(Boolean).join('\n').slice(0, 3500);
  return { text, aiOk: !!summary, aiError };
}

export interface BriefStatus {
  at: string;
  ok: boolean;
  message: string;
}

async function setStatus(ok: boolean, message: string) {
  await writeAiKey('brief_status', JSON.stringify({ at: new Date().toISOString(), ok, message } satisfies BriefStatus)).catch(() => {});
}

export async function getBriefStatus(): Promise<BriefStatus | null> {
  const v = await readAiKey('brief_status').catch(() => null);
  try {
    return v ? (JSON.parse(v) as BriefStatus) : null;
  } catch {
    return null;
  }
}

/** Dựng + gửi vào nhóm. Ném lỗi khi gửi Zalo lỗi. */
export async function sendMorningBrief(threadId: number, user = SENDER): Promise<BriefResult> {
  const { listZaloGroups } = await import('@/lib/hr/zaloGroup');
  if (!(await listZaloGroups()).some((g) => g.threadId === threadId)) throw new Error('Nhóm Zalo không còn trong Hộp thư — chọn lại');
  const r = await buildMorningBrief(user);
  const { sendTextToThread } = await import('@/lib/chat/send');
  try {
    await sendTextToThread(threadId, r.text, SENDER);
  } catch (e) {
    await setStatus(false, `Gửi Zalo lỗi: ${(e as Error).message}`);
    throw e;
  }
  await setStatus(true, r.aiOk ? 'Đã gửi bản tin' : `Đã gửi phần số liệu (AI: ${r.aiError || 'không dùng được'})`);
  return r;
}

/** Gọi mỗi phút: tới giờ (trễ ≤ 30') + chưa gửi hôm nay → gửi. */
export async function runScheduledMorningBrief(): Promise<{ skipped: boolean; message: string }> {
  const s = await getAiSettings();
  if (!s.briefEnabled || !s.briefThreadId) return { skipped: true, message: 'Bản tin sáng đang tắt' };
  const now = vnNow();
  const [h, m] = (s.briefTime || '07:30').split(':').map(Number);
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const target = h * 60 + m;
  if (mins < target || mins > target + 30) return { skipped: true, message: 'Chưa tới giờ' };
  const today = vnDate(0);
  if (!(await claimAiKey('brief_last', today))) return { skipped: true, message: 'Đã gửi hôm nay' };
  try {
    const r = await sendMorningBrief(s.briefThreadId);
    return { skipped: false, message: r.aiOk ? 'Đã gửi bản tin sáng' : 'Đã gửi bản tin (không có tóm tắt AI)' };
  } catch (e) {
    return { skipped: false, message: 'Lỗi gửi bản tin: ' + (e as Error).message };
  }
}

