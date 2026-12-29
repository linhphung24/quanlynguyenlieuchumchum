import { executeQuery, sql } from '@/lib/db';
import { getThreadContext, normalizePhone } from './store';

/**
 * Đơn hàng khách đã đặt, tìm theo SĐT của hội thoại (SĐT liên hệ + SĐT khách hàng đã gắn)
 * và theo chính hội thoại / liên hệ đó. Dùng cho khung hồ sơ khách trong Hộp thư.
 *
 * SĐT trong ChatOrders lưu thô (người nhập gõ sao lưu vậy) → so khớp 9 số cuối sau khi bỏ
 * dấu cách, chấm, gạch, ngoặc, dấu +  (0912 345 678 ≡ +84912345678 ≡ 0912.345.678).
 */

const PHONE_SQL = (col: string) =>
  `RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(ISNULL(${col}, ''), ' ', ''), '.', ''), '-', ''), '+', ''), '(', ''), ')', ''), 9)`;

function tail9(p: string | null | undefined): string | null {
  const n = normalizePhone(p);
  return n && n.length >= 9 ? n.slice(-9) : null;
}

export interface PhoneOrder {
  Source: 'chat' | 'pos';
  Id: number;
  OrderCode: string;
  Channel: string | null;
  CustomerName: string | null;
  Phone: string | null;
  Address: string | null;
  DeliveryMethod: string | null;
  DeliveryAt: string | null;
  Items: { name: string; qty: number; price?: number; unit?: string; discount?: number }[];
  Total: number;
  Deposit: number;
  /** Đã trả đủ tiền (chuyển khoản đủ / cọc đủ / hóa đơn quầy) */
  Paid: boolean;
  /** Lần gần nhất gửi hóa đơn cho khách trong chat (UTC) */
  InvoiceSentAt: string | null;
  InvoiceSentBy: string | null;
  Status: string;
  CakeMessage: string | null;
  Note: string | null;
  At: string;
  /** phone = khớp SĐT · thread = đơn tạo từ hội thoại / liên hệ này · customer = đơn của khách đã gắn */
  MatchedBy: 'phone' | 'thread' | 'customer';
  Task?: { id: number; code: string; status: string; step: string | null; progress: string | null; finished: boolean } | null;
}

export async function getThreadPhoneOrders(threadId: number, limit = 30) {
  const t = await getThreadContext(threadId);
  if (!t) return null;

  let customerPhone: string | null = null;
  if (t.CustomerId) {
    const r = await executeQuery<{ Phone: string | null }>('SELECT Phone FROM Customers WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.CustomerId },
    });
    customerPhone = r[0]?.Phone || null;
  }
  const phones = Array.from(new Set([tail9(t.ContactPhone), tail9(customerPhone)].filter(Boolean) as string[]));

  const p: Record<string, { type: any; value: any }> = {
    L: { type: sql.Int, value: limit },
    Th: { type: sql.Int, value: threadId },
    Ct: { type: sql.Int, value: t.ContactId || 0 },
    Cu: { type: sql.Int, value: t.CustomerId || 0 },
  };
  const phoneConds = phones.map((ph, i) => {
    p[`P${i}`] = { type: sql.VarChar(9), value: ph };
    return `${PHONE_SQL('o.Phone')} = @P${i}`;
  });
  const phoneExpr = phoneConds.length ? `(${phoneConds.join(' OR ')})` : '1=0';

  // Các cột thanh toán + gửi hóa đơn được tự thêm (CSDL cũ chưa có)
  const [{ ensureOrderColumns }, { ensurePaymentColumns }] = await Promise.all([import('./orders'), import('@/lib/shop/payment')]);
  await ensureOrderColumns();
  await ensurePaymentColumns();

  const chatRows = await executeQuery<any>(
    `SELECT TOP (@L) o.Id, o.OrderCode, o.Channel, o.CustomerName, o.Phone, o.Address, o.DeliveryMethod, o.DeliveryAt,
            o.Items, o.Total, o.Deposit, o.Status, o.CakeMessage, o.Note, o.CreatedAt AS At,
            o.PaidAt, o.InvoiceSentAt, o.InvoiceSentBy,
            CASE WHEN ${phoneExpr} THEN 'phone'
                 WHEN o.ThreadId = @Th OR (@Ct > 0 AND o.ContactId = @Ct) THEN 'thread'
                 ELSE 'customer' END AS MatchedBy
     FROM ChatOrders o
     WHERE ${phoneExpr} OR o.ThreadId = @Th OR (@Ct > 0 AND o.ContactId = @Ct) OR (@Cu > 0 AND o.CustomerId = @Cu)
     ORDER BY o.Id DESC`,
    p
  );

  // Hóa đơn tại quầy của khách hàng có SĐT trùng (PosOrders không lưu SĐT, chỉ CustomerId)
  let posRows: any[] = [];
  if (phones.length || t.CustomerId) {
    const custConds = phones.map((_, i) => `${PHONE_SQL('cu.Phone')} = @P${i}`);
    if (t.CustomerId) custConds.push('cu.Id = @Cu');
    posRows = await executeQuery<any>(
      `SELECT TOP (@L) po.Id, po.OrderCode, po.FinalAmount AS Total, po.PaymentStatus AS Status, DATEADD(HOUR, -7, COALESCE(po.PaidAt, po.CreatedAt)) AS At, -- giờ VN (GETDATE) → UTC như ChatOrders
              cu.Name AS CustomerName, cu.Phone
       FROM PosOrders po JOIN Customers cu ON cu.Id = po.CustomerId
       WHERE (${custConds.join(' OR ')}) AND po.PaymentStatus = 'paid'
       ORDER BY po.Id DESC`,
      p
    );
  }

  const orders: PhoneOrder[] = chatRows.map((o) => {
    let items: any[] = [];
    try {
      items = JSON.parse(o.Items || '[]');
    } catch {
      items = [];
    }
    return {
      Source: 'chat',
      Id: o.Id,
      OrderCode: o.OrderCode,
      Channel: o.Channel,
      CustomerName: o.CustomerName,
      Phone: o.Phone,
      Address: o.Address,
      DeliveryMethod: o.DeliveryMethod,
      DeliveryAt: o.DeliveryAt,
      Items: Array.isArray(items) ? items : [],
      Total: Number(o.Total) || 0,
      Deposit: Number(o.Deposit) || 0,
      Paid: !!o.PaidAt || (Number(o.Total) > 0 && Number(o.Deposit) >= Number(o.Total)),
      InvoiceSentAt: o.InvoiceSentAt || null,
      InvoiceSentBy: o.InvoiceSentBy || null,
      Status: o.Status,
      CakeMessage: o.CakeMessage || null,
      Note: o.Note || null,
      At: o.At,
      MatchedBy: o.MatchedBy,
      Task: null,
    };
  });

  // Tiến độ làm bánh của các đơn còn mở
  const openIds = orders.filter((o) => o.Status !== 'done' && o.Status !== 'cancelled').map((o) => o.Id).slice(0, 15);
  if (openIds.length) {
    try {
      const { getTask } = await import('@/lib/production/tasks');
      const rows = await executeQuery<{ Id: number; ChatOrderId: number }>(
        `SELECT Id, ChatOrderId FROM ProductionTasks WHERE ChatOrderId IN (${openIds.map((_, i) => `@O${i}`).join(',')})`,
        Object.fromEntries(openIds.map((id, i) => [`O${i}`, { type: sql.Int, value: id }]))
      );
      const tasks = await Promise.all(rows.map((r) => getTask(r.Id).then((tk) => ({ orderId: r.ChatOrderId, tk }))));
      for (const { orderId, tk } of tasks) {
        const o = orders.find((x) => x.Id === orderId);
        if (!o || !tk) continue;
        const steps = tk.Steps || [];
        const idx = tk.StepIndex;
        o.Task = {
          id: tk.Id,
          code: tk.Code,
          status: tk.Status,
          step: tk.NextSteps?.[0]?.label || null,
          progress: steps.length ? `${Math.max(0, idx + 1)}/${steps.length}` : null,
          finished: !!tk.IsFinished,
        };
      }
    } catch (e) {
      console.warn('[chat] phone orders: không đọc được việc bếp', (e as Error).message);
    }
  }

  for (const o of posRows) {
    orders.push({
      Source: 'pos',
      Id: o.Id,
      OrderCode: o.OrderCode,
      Channel: 'pos',
      CustomerName: o.CustomerName,
      Phone: o.Phone,
      Address: null,
      DeliveryMethod: null,
      DeliveryAt: null,
      Items: [],
      Total: Number(o.Total) || 0,
      Deposit: 0,
      Paid: true,
      InvoiceSentAt: null,
      InvoiceSentBy: null,
      Status: o.Status,
      CakeMessage: null,
      Note: null,
      At: o.At,
      MatchedBy: 'customer',
      Task: null,
    });
  }
  orders.sort((a, b) => new Date(b.At).getTime() - new Date(a.At).getTime());

  return { phones: [t.ContactPhone, customerPhone].filter(Boolean), orders: orders.slice(0, limit) };
}
