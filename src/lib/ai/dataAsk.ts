/**
 * Hỏi đáp số liệu bằng AI: AI KHÔNG viết SQL — chỉ được gọi một số hàm đọc báo cáo có sẵn (function calling),
 * tham số được kiểm tra trên server (ngày hợp lệ, khoảng ≤ 400 ngày, giới hạn số dòng).
 * Mọi hàm chỉ ĐỌC. Ai được hỏi: kiểm tra theo vai trò ở route (quản lý / kế toán / admin).
 */
import { executeQuery, sql } from '@/lib/db';
import { normalizeProductName } from '@/lib/productMatch';
import { AiError, AiMessage, AiTool, callAI } from './client';
import { getAiSettings } from './settings';
import { nowLine } from './chatAssist';

const MAX_ROUNDS = 6;
const MAX_RANGE_DAYS = 400;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function vnToday() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

class ToolArgError extends Error {}

/** from/to dạng YYYY-MM-DD (giờ VN). Thiếu → đầu tháng này … hôm nay. */
function range(a: any): { from: string; to: string } {
  const today = vnToday();
  const from = typeof a?.from === 'string' && DATE_RE.test(a.from) ? a.from : today.slice(0, 8) + '01';
  const to = typeof a?.to === 'string' && DATE_RE.test(a.to) ? a.to : today;
  if (from > to) throw new ToolArgError('from phải ≤ to');
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (days > MAX_RANGE_DAYS) throw new ToolArgError(`Khoảng ngày tối đa ${MAX_RANGE_DAYS} ngày`);
  return { from, to };
}
/** Khoảng UTC cho cột lưu UTC */
const utcRange = (r: { from: string; to: string }) => ({
  From: { type: sql.DateTime2, value: new Date(`${r.from}T00:00:00+07:00`) },
  To: { type: sql.DateTime2, value: new Date(new Date(`${r.to}T00:00:00+07:00`).getTime() + 86400000) },
});
/** Khoảng cho cột lưu giờ VN (GETDATE) */
const vnRange = (r: { from: string; to: string }) => ({
  D1: { type: sql.Date, value: r.from },
  D2: { type: sql.Date, value: r.to },
});
const storeParam = (a: any) => {
  const n = Number(a?.storeId);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const limitOf = (a: any, def = 20, max = 60) => Math.max(1, Math.min(max, Math.round(Number(a?.limit) || def)));
const num = (v: any) => Math.round((Number(v) || 0) * 100) / 100;

const PERIOD_PROPS = {
  from: { type: 'string', description: 'Ngày bắt đầu YYYY-MM-DD (giờ Việt Nam). Bỏ trống = đầu tháng này' },
  to: { type: 'string', description: 'Ngày kết thúc YYYY-MM-DD (tính cả ngày này). Bỏ trống = hôm nay' },
};
const STORE_PROP = { storeId: { type: 'integer', description: 'Id cửa hàng (xem danh sách cửa hàng). Bỏ trống = mọi cửa hàng' } };

export const DATA_TOOLS: AiTool[] = [
  {
    type: 'function',
    function: {
      name: 'pos_revenue',
      description: 'Doanh thu bán tại quầy (POS, đơn đã thanh toán) trong khoảng ngày, gom theo ngày / cửa hàng / hình thức thanh toán / tổng.',
      parameters: {
        type: 'object',
        properties: {
          ...PERIOD_PROPS,
          ...STORE_PROP,
          groupBy: { type: 'string', enum: ['total', 'day', 'store', 'payment', 'weekday'], description: 'Cách gom' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pos_top_items',
      description: 'Món bán chạy tại quầy (POS) trong khoảng ngày: số lượng + doanh thu theo món. Có thể lọc theo tên món.',
      parameters: {
        type: 'object',
        properties: {
          ...PERIOD_PROPS,
          ...STORE_PROP,
          orderBy: { type: 'string', enum: ['qty', 'amount'] },
          search: { type: 'string', description: 'Lọc tên món (không dấu cũng được)' },
          limit: { type: 'integer', description: 'Số dòng tối đa (≤ 60)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fg_waste',
      description: 'Hàng thành phẩm (bánh) bị hủy trong khoảng ngày: số lượng, giá vốn, gom theo món hoặc theo ngày.',
      parameters: {
        type: 'object',
        properties: { ...PERIOD_PROPS, ...STORE_PROP, groupBy: { type: 'string', enum: ['item', 'day'] }, limit: { type: 'integer' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fg_stock',
      description: 'Tồn kho thành phẩm (bánh đã làm) hiện tại theo món, kèm số đã hết hạn / sắp hết hạn.',
      parameters: { type: 'object', properties: { ...STORE_PROP, search: { type: 'string' }, limit: { type: 'integer' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'online_orders',
      description: 'Đơn đặt qua chat / website (đơn bánh đặt) tạo trong khoảng ngày: số đơn, tổng tiền, gom theo ngày / kênh / trạng thái.',
      parameters: {
        type: 'object',
        properties: { ...PERIOD_PROPS, groupBy: { type: 'string', enum: ['total', 'day', 'channel', 'status'] } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'material_stock',
      description: 'Tồn kho nguyên vật liệu hiện tại (theo phiếu nhập - xuất), lọc theo tên hoặc chỉ hàng dưới định mức.',
      parameters: {
        type: 'object',
        properties: {
          search: { type: 'string' },
          belowMin: { type: 'boolean', description: 'Chỉ hàng có tồn < định mức tối thiểu' },
          limit: { type: 'integer' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'material_purchases',
      description: 'Nhập nguyên vật liệu (phiếu nhập kho đã duyệt) trong khoảng ngày: tổng tiền theo nhà cung cấp hoặc theo mặt hàng.',
      parameters: {
        type: 'object',
        properties: { ...PERIOD_PROPS, groupBy: { type: 'string', enum: ['supplier', 'product'] }, search: { type: 'string' }, limit: { type: 'integer' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kitchen_tasks',
      description: 'Công việc bếp có hạn trong khoảng ngày: số việc theo loại và trạng thái, số việc đang trễ hạn.',
      parameters: { type: 'object', properties: { ...PERIOD_PROPS } },
    },
  },
];

const POS_WHERE = `o.OrderStatus = 'completed' AND o.PaymentStatus = 'paid' AND o.PaidAt >= @D1 AND o.PaidAt < DATEADD(DAY, 1, @D2)`;

async function runTool(name: string, a: any): Promise<unknown> {
  switch (name) {
    case 'pos_revenue': {
      const r = range(a);
      const st = storeParam(a);
      const group = ['day', 'store', 'payment', 'weekday'].includes(a?.groupBy) ? a.groupBy : 'total';
      const key =
        group === 'day'
          ? `CONVERT(VARCHAR(10), o.PaidAt, 23)`
          : group === 'store'
            ? `ISNULL(s.Name, N'Cửa hàng')`
            : group === 'payment'
              ? `ISNULL(o.PaymentMethod, '')`
              : group === 'weekday'
                ? `DATEPART(WEEKDAY, o.PaidAt)`
                : `'total'`;
      const rows = await executeQuery<any>(
        `SELECT ${key} AS K, COUNT(*) AS Orders, ISNULL(SUM(o.FinalAmount), 0) AS Revenue, ISNULL(SUM(o.DiscountAmount), 0) AS Discount
         FROM PosOrders o LEFT JOIN Stores s ON s.Id = o.StoreId
         WHERE ${POS_WHERE} ${st ? 'AND o.StoreId = @St' : ''}
         GROUP BY ${key} ORDER BY ${group === 'day' || group === 'weekday' ? 'K' : 'Revenue DESC'}`,
        { ...vnRange(r), ...(st ? { St: { type: sql.Int, value: st } } : {}) }
      ).catch(async () =>
        // Cột DiscountAmount / bảng Stores có thể chưa có ở CSDL cũ
        executeQuery<any>(
          `SELECT ${group === 'store' ? 'CAST(o.StoreId AS NVARCHAR(20))' : key} AS K, COUNT(*) AS Orders, ISNULL(SUM(o.FinalAmount), 0) AS Revenue
           FROM PosOrders o WHERE ${POS_WHERE} ${st ? 'AND o.StoreId = @St' : ''}
           GROUP BY ${group === 'store' ? 'o.StoreId' : key}`,
          { ...vnRange(r), ...(st ? { St: { type: sql.Int, value: st } } : {}) }
        )
      );
      const WD = ['', 'Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
      const PAY: Record<string, string> = { cash: 'Tiền mặt', qr_transfer: 'Chuyển khoản' };
      return {
        period: r,
        groupBy: group,
        rows: rows.map((x) => ({
          key: group === 'weekday' ? WD[Number(x.K)] || x.K : group === 'payment' ? PAY[x.K] || x.K || 'Khác' : x.K,
          orders: Number(x.Orders) || 0,
          revenue: num(x.Revenue),
          ...(x.Discount !== undefined ? { discount: num(x.Discount) } : {}),
        })),
        note: group === 'weekday' ? 'Cộng dồn theo thứ trong cả khoảng ngày' : undefined,
      };
    }
    case 'pos_top_items': {
      const r = range(a);
      const st = storeParam(a);
      const rows = await executeQuery<any>(
        `SELECT d.ProductName, SUM(d.Quantity) AS Qty, SUM(d.Subtotal) AS Amount, COUNT(DISTINCT o.Id) AS Orders
         FROM PosOrderDetails d JOIN PosOrders o ON o.Id = d.OrderId
         WHERE ${POS_WHERE} AND ISNULL(d.Status, '') <> 'cancelled' ${st ? 'AND o.StoreId = @St' : ''}
         GROUP BY d.ProductName ORDER BY ${a?.orderBy === 'amount' ? 'Amount' : 'Qty'} DESC`,
        { ...vnRange(r), ...(st ? { St: { type: sql.Int, value: st } } : {}) }
      );
      const q = normalizeProductName(String(a?.search || ''));
      const list = rows.filter((x) => !q || normalizeProductName(x.ProductName).includes(q));
      return {
        period: r,
        totalItems: list.length,
        rows: list.slice(0, limitOf(a)).map((x) => ({ item: x.ProductName, qty: num(x.Qty), amount: num(x.Amount), orders: Number(x.Orders) || 0 })),
      };
    }
    case 'fg_waste': {
      const r = range(a);
      const st = storeParam(a);
      const byDay = a?.groupBy === 'day';
      const key = byDay ? `CONVERT(VARCHAR(10), DATEADD(HOUR, 7, f.CreatedAt), 23)` : 'm.Name';
      const rows = await executeQuery<any>(
        `SELECT ${key} AS K, -SUM(f.Qty) AS Qty, -SUM(f.Qty * ISNULL(m.CostPrice, 0)) AS Cost,
                -SUM(CASE WHEN f.RefType = 'expired' OR f.Note LIKE N'%hết hạn%' OR f.Note LIKE N'%Hết hạn%' THEN f.Qty ELSE 0 END) AS ExpiredQty
         FROM FgMovements f JOIN PosMenuItems m ON m.Id = f.MenuItemId
         WHERE f.Kind = 'waste' AND f.CreatedAt >= @From AND f.CreatedAt < @To ${st ? 'AND f.StoreId = @St' : ''}
         GROUP BY ${key} ORDER BY ${byDay ? 'K' : 'Qty DESC'}`,
        { ...utcRange(r), ...(st ? { St: { type: sql.Int, value: st } } : {}) }
      );
      return {
        period: r,
        total: { qty: num(rows.reduce((s, x) => s + Number(x.Qty), 0)), cost: num(rows.reduce((s, x) => s + Number(x.Cost), 0)) },
        rows: rows.slice(0, limitOf(a, 30)).map((x) => ({ key: x.K, qty: num(x.Qty), cost: num(x.Cost), expiredQty: num(x.ExpiredQty) })),
      };
    }
    case 'fg_stock': {
      const { computeFgExpiry } = await import('@/lib/production/fgExpiry');
      const st = storeParam(a) || 1;
      const { items } = await computeFgExpiry(st);
      const q = normalizeProductName(String(a?.search || ''));
      const list = items
        .filter((i) => i.OnHand !== 0 && (!q || normalizeProductName(i.Name).includes(q)))
        .sort((x, y) => y.OnHand - x.OnHand);
      return {
        storeId: st,
        totalItems: list.length,
        totalQty: num(list.reduce((s, i) => s + i.OnHand, 0)),
        rows: list.slice(0, limitOf(a, 40)).map((i) => ({
          item: i.Name,
          category: i.Category,
          onHand: num(i.OnHand),
          expired: num(i.ExpiredQty),
          nearExpiry: num(i.NearQty),
          costValue: num(i.OnHand * i.CostPrice),
        })),
      };
    }
    case 'online_orders': {
      const r = range(a);
      const group = ['day', 'channel', 'status'].includes(a?.groupBy) ? a.groupBy : 'total';
      const key =
        group === 'day'
          ? `CONVERT(VARCHAR(10), DATEADD(HOUR, 7, CreatedAt), 23)`
          : group === 'channel'
            ? `ISNULL(Channel, '')`
            : group === 'status'
              ? 'Status'
              : `'total'`;
      const rows = await executeQuery<any>(
        `SELECT ${key} AS K, COUNT(*) AS Orders,
                ISNULL(SUM(CASE WHEN Status <> 'cancelled' THEN Total END), 0) AS Amount,
                SUM(CASE WHEN Status = 'cancelled' THEN 1 ELSE 0 END) AS Cancelled
         FROM ChatOrders WHERE CreatedAt >= @From AND CreatedAt < @To
         GROUP BY ${key} ORDER BY ${group === 'day' ? 'K' : 'Orders DESC'}`,
        utcRange(r)
      );
      return {
        period: r,
        groupBy: group,
        rows: rows.map((x) => ({ key: x.K, orders: Number(x.Orders) || 0, amountExclCancelled: num(x.Amount), cancelled: Number(x.Cancelled) || 0 })),
      };
    }
    case 'material_stock': {
      const { getAllProducts } = await import('@/lib/services/productService');
      const all: any[] = await getAllProducts('');
      const q = normalizeProductName(String(a?.search || ''));
      const list = all
        .filter((p) => (!q || normalizeProductName(p.Name).includes(q) || String(p.Code || '').toLowerCase().includes(q)))
        .filter((p) => !a?.belowMin || (Number(p.MinStock) > 0 && Number(p.StockQty) < Number(p.MinStock)));
      return {
        totalItems: list.length,
        rows: list.slice(0, limitOf(a, 40)).map((p) => ({
          code: p.Code,
          name: p.Name,
          category: p.Category,
          unit: p.Unit,
          stock: num(p.StockQty),
          minStock: num(p.MinStock),
          costPrice: num(p.CostPrice),
        })),
      };
    }
    case 'material_purchases': {
      const r = range(a);
      const byProduct = a?.groupBy === 'product';
      const q = normalizeProductName(String(a?.search || ''));
      const rows = byProduct
        ? await executeQuery<any>(
            `SELECT d.ProductName AS K, MAX(d.Unit) AS Unit, SUM(d.Amount) AS Qty, SUM(ISNULL(d.Subtotal, d.Amount * d.Price)) AS Money
             FROM InvoiceDetails d JOIN Invoices i ON i.Id = d.InvoiceId
             WHERE i.Type = 'in' AND ISNULL(i.ApprovalStatus, 'approved') = 'approved' AND i.InvDate >= @D1 AND i.InvDate < DATEADD(DAY, 1, @D2)
             GROUP BY d.ProductName ORDER BY Money DESC`,
            vnRange(r)
          )
        : await executeQuery<any>(
            `SELECT ISNULL(NULLIF(i.Partner, ''), N'(không ghi NCC)') AS K, COUNT(DISTINCT i.Id) AS Vouchers, SUM(ISNULL(d.Subtotal, d.Amount * d.Price)) AS Money
             FROM InvoiceDetails d JOIN Invoices i ON i.Id = d.InvoiceId
             WHERE i.Type = 'in' AND ISNULL(i.ApprovalStatus, 'approved') = 'approved' AND i.InvDate >= @D1 AND i.InvDate < DATEADD(DAY, 1, @D2)
             GROUP BY ISNULL(NULLIF(i.Partner, ''), N'(không ghi NCC)') ORDER BY Money DESC`,
            vnRange(r)
          );
      const list = rows.filter((x) => !q || normalizeProductName(String(x.K)).includes(q));
      return {
        period: r,
        groupBy: byProduct ? 'product' : 'supplier',
        total: num(list.reduce((s, x) => s + Number(x.Money), 0)),
        rows: list.slice(0, limitOf(a, 30)).map((x) =>
          byProduct ? { product: x.K, unit: x.Unit, qty: num(x.Qty), money: num(x.Money) } : { supplier: x.K, vouchers: Number(x.Vouchers) || 0, money: num(x.Money) }
        ),
      };
    }
    case 'kitchen_tasks': {
      const r = range(a);
      const rows = await executeQuery<any>(
        `SELECT Kind, Status, COUNT(*) AS N FROM ProductionTasks
         WHERE DueAt >= @From AND DueAt < @To GROUP BY Kind, Status`,
        utcRange(r)
      );
      const { listTasks } = await import('@/lib/production/tasks');
      const open: any[] = await listTasks({ status: 'active', limit: 500 });
      const now = Date.now();
      const overdue = open.filter((t) => !t.IsFinished && t.DueAt && new Date(t.DueAt).getTime() < now);
      return {
        period: r,
        byKindStatus: rows.map((x) => ({ kind: x.Kind, status: x.Status, count: Number(x.N) || 0 })),
        overdueNow: overdue.length,
        overdueSample: overdue.slice(0, 8).map((t) => ({ code: t.Code, title: t.Title, dueAt: t.DueAt, kind: t.Kind })),
        legend: { kind: 'order=bánh đặt, retail=bánh lẻ, wholesale=đơn sỉ, ready=bánh bán sẵn, waste=hủy hàng, material=gọi NVL, stocktake=kiểm kê, transfer=chuyển hàng', status: 'todo=chưa làm, doing=đang làm, done=đã xong, received=cửa hàng đã nhận, delivered=đã giao, cancelled=đã huỷ' },
      };
    }
    default:
      throw new ToolArgError('Không có hàm ' + name);
  }
}

const RULES = `Bạn là trợ lý số liệu cho chủ / quản lý một tiệm bánh. Trả lời câu hỏi về kinh doanh bằng cách GỌI CÁC HÀM được cung cấp để lấy số liệu thật.
Quy tắc:
- Chỉ dùng số liệu do hàm trả về. Không có hàm phù hợp hoặc thiếu dữ liệu → nói rõ là chưa xem được, KHÔNG đoán số.
- Tự quy đổi "hôm qua", "tuần này" (tuần bắt đầu Thứ 2), "tháng trước"... thành ngày cụ thể theo "Hôm nay". So sánh 2 kỳ → gọi hàm cho từng kỳ.
- Trả lời tiếng Việt, ngắn gọn, nêu rõ kỳ số liệu (dd/mm/yyyy). Tiền viết dạng 1.250.000đ. Có thể dùng gạch đầu dòng "-"; không dùng bảng markdown, không dùng **.
- Có thể kèm 1 câu nhận xét ngắn nếu số liệu cho thấy điều đáng chú ý.`;

export interface AskTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AskResult {
  answer: string;
  toolsUsed: { name: string; args: any; error?: string }[];
  costUsd: number;
}

export async function askData(question: string, history: AskTurn[], user: string): Promise<AskResult> {
  const q = String(question || '').trim();
  if (!q) throw new AiError('Nhập câu hỏi');
  if (q.length > 1000) throw new AiError('Câu hỏi quá dài (tối đa 1000 ký tự)');
  const s = await getAiSettings();
  if (!s.dataAsk) throw new AiError('Tính năng hỏi đáp số liệu đang tắt');

  const stores = await executeQuery<any>(`SELECT Id, Name FROM Stores WHERE ISNULL(IsActive, 1) = 1 ORDER BY Id`).catch(() => []);
  const messages: AiMessage[] = [
    {
      role: 'system',
      content:
        RULES +
        `\n\nHôm nay: ${nowLine()} (giờ Việt Nam).` +
        (stores.length ? `\nCửa hàng: ${stores.map((x) => `[id ${x.Id}] ${x.Name}`).join(', ')}` : ''),
    },
    ...history
      .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.trim())
      .slice(-10)
      .map((h) => ({ role: h.role, content: h.content.slice(0, 3000) }) as AiMessage),
    { role: 'user', content: q },
  ];

  const toolsUsed: AskResult['toolsUsed'] = [];
  let cost = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const last = round === MAX_ROUNDS - 1;
    const r = await callAI({
      feature: 'data_ask',
      user,
      messages,
      tools: last ? undefined : DATA_TOOLS,
      temperature: 0.2,
      maxTokens: 900,
      timeoutMs: 45000,
    });
    cost += r.costUsd;
    if (!r.toolCalls?.length) {
      return { answer: r.content.replace(/\*\*/g, ''), toolsUsed, costUsd: cost };
    }
    messages.push(r.message!);
    for (const call of r.toolCalls.slice(0, 6)) {
      let args: any = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        args = {};
      }
      let result: unknown;
      try {
        result = await runTool(call.function.name, args);
        toolsUsed.push({ name: call.function.name, args });
      } catch (e) {
        const msg = e instanceof ToolArgError ? e.message : 'Lỗi đọc số liệu: ' + (e as Error).message;
        if (!(e instanceof ToolArgError)) console.error('[ai-data-ask]', call.function.name, e);
        result = { error: msg };
        toolsUsed.push({ name: call.function.name, args, error: msg });
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result).slice(0, 12000) });
    }
  }
  throw new AiError('AI chưa trả lời được sau nhiều lần tra cứu — hỏi cụ thể hơn', 502);
}
