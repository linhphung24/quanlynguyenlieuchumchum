/**
 * Phiếu xuất kho thành phẩm (mẫu 02-VT) — TỰ SINH khi một công việc bếp hoàn thành BƯỚC CUỐI của quy trình.
 * Đây là "lịch sử nhập hàng bán": mỗi việc xong = 1 phiếu ghi bánh nào, bao nhiêu, giao cho ai (quầy bán / khách / khách sỉ).
 *
 * - 1 phiếu / việc (unique TaskId). Hoàn tác bước cuối → phiếu chuyển 'cancelled' (giữ lịch sử);
 *   xong lại → phiếu được dùng lại (cập nhật dòng hàng + ngày), giữ nguyên số phiếu.
 * - Việc Hủy hàng (kind 'waste') KHÔNG sinh phiếu (đã có sổ huỷ hàng).
 * - Đơn giá = giá vốn món (PosMenuItems.CostPrice) — phiếu kho ghi theo giá vốn. Món ngoài Menu bán vẫn ghi dòng (đơn giá 0).
 * - Chỉ là CHỨNG TỪ để in/lưu — không ghi FgMovements (kho thành phẩm đã tính theo bước quy trình).
 * Lỗi ở đây KHÔNG làm hỏng việc chuyển bước.
 */
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { AI_LIKE } from '@/lib/searchText';
import { logAudit } from '@/lib/audit';
import { resolveMenuItemIds } from '@/lib/production/finishedGoods';

export interface FgVoucherLine {
  menuItemId: number | null;
  code: string;
  name: string;
  unit: string;
  qty: number;
  price: number;
  amount: number;
  note?: string;
}

export interface FgVoucher {
  Id: number;
  Code: string;
  TaskId: number;
  TaskCode: string;
  TaskKind: string;
  WorkflowName: string | null;
  VoucherDate: string;
  Receiver: string;
  ReceiverAddress: string | null;
  Reason: string;
  OrderCode: string | null;
  Lines: FgVoucherLine[];
  TotalQty: number;
  TotalAmount: number;
  Status: 'active' | 'cancelled';
  CompletedBy: string | null;
  CreatedBy: string;
  CreatedAt: string;
  CancelledBy: string | null;
  CancelledAt: string | null;
}

let schemaReady: Promise<void> | null = null;
export function ensureVoucherSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('FgVouchers') IS NULL
      BEGIN
        CREATE TABLE FgVouchers (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Code VARCHAR(30) NOT NULL,
          TaskId INT NOT NULL,
          TaskCode NVARCHAR(50) NOT NULL,
          TaskKind VARCHAR(20) NOT NULL,
          WorkflowName NVARCHAR(200) NULL,
          VoucherDate DATETIME2 NOT NULL,
          Receiver NVARCHAR(255) NOT NULL,
          ReceiverAddress NVARCHAR(500) NULL,
          Reason NVARCHAR(500) NOT NULL,
          OrderCode NVARCHAR(50) NULL,
          Lines NVARCHAR(MAX) NOT NULL,
          TotalQty DECIMAL(18,3) NOT NULL,
          TotalAmount DECIMAL(18,2) NOT NULL,
          Status VARCHAR(20) NOT NULL CONSTRAINT DF_FgVouchers_Status DEFAULT 'active',
          CompletedBy NVARCHAR(100) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_FgVouchers_CreatedAt DEFAULT GETDATE(),
          CancelledBy NVARCHAR(100) NULL,
          CancelledAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_FgVouchers_Task ON FgVouchers (TaskId);
        CREATE UNIQUE INDEX UX_FgVouchers_Code ON FgVouchers (Code);
        CREATE INDEX IX_FgVouchers_Date ON FgVouchers (VoucherDate);
      END`)
      .then(() => undefined)
      .catch((e) => {
        schemaReady = null;
        throw e;
      });
  }
  return schemaReady;
}

/** Thông tin việc cần để lập phiếu (lấy từ ProductionTask). */
export interface VoucherTaskInput {
  Id: number;
  Code: string;
  Kind: string;
  WorkflowName: string | null;
  Title?: string;
  Items: { name: string; qty: number; unit?: string; note?: string; menuItemId?: number | null }[];
  CustomerName: string | null;
  Phone: string | null;
  Address: string | null;
  DeliveryMethod: 'pickup' | 'delivery';
  OrderCode: string | null;
}

function receiverOf(t: VoucherTaskInput) {
  const cust = [t.CustomerName, t.Phone].filter(Boolean).join(' - ');
  switch (t.Kind) {
    case 'order':
      return {
        receiver: cust || 'Khách đặt bánh',
        address: t.Address || null,
        reason: `Xuất giao khách theo đơn đặt ${t.OrderCode || t.Code}${t.DeliveryMethod === 'delivery' ? ' (giao hàng)' : ' (nhận tại cửa hàng)'}`,
      };
    case 'wholesale':
      return { receiver: cust || 'Khách sỉ', address: t.Address || null, reason: `Xuất bán sỉ theo việc ${t.Code}` };
    default:
      return { receiver: 'Quầy bán hàng', address: null, reason: `Xuất thành phẩm từ bếp lên quầy bán hàng (việc ${t.Code})` };
  }
}

async function nextVoucherCode(): Promise<string> {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const prefix = `PXTP-${vn.toISOString().slice(2, 10).replace(/-/g, '')}-`;
  const max = await executeScalar<number>(
    `SELECT MAX(TRY_CAST(RIGHT(Code, LEN(Code) - LEN(@P)) AS INT)) FROM FgVouchers WHERE Code LIKE @P + '%'`,
    { P: { type: sql.VarChar(30), value: prefix } }
  );
  return prefix + String((Number(max) || 0) + 1).padStart(3, '0');
}

async function buildLines(t: VoucherTaskInput): Promise<FgVoucherLine[]> {
  const items = await resolveMenuItemIds(t.Items.filter((i) => Number(i.qty) > 0).map((i) => ({ ...i })));
  const ids = items.map((i) => i.menuItemId).filter((x): x is number => !!x);
  // Không dùng STRING_SPLIT (DB mức tương thích cũ) — tham số hoá từng Id (số món / việc nhỏ)
  const params: Record<string, { type: any; value: any }> = {};
  ids.forEach((id, i) => (params[`I${i}`] = { type: sql.Int, value: id }));
  const menu = ids.length
    ? await executeQuery<any>(
        `SELECT Id, Code, Name, Unit, CostPrice FROM PosMenuItems WHERE Id IN (${ids.map((_, i) => `@I${i}`).join(',')})`,
        params
      )
    : [];
  const byId = new Map(menu.map((m) => [Number(m.Id), m]));
  return items.map((i) => {
    const m = i.menuItemId ? byId.get(i.menuItemId) : null;
    const qty = Number(i.qty) || 0;
    const price = Number(m?.CostPrice) || 0;
    return {
      menuItemId: i.menuItemId ?? null,
      code: m?.Code || '',
      name: m?.Name || i.name,
      unit: i.unit || m?.Unit || 'cái',
      qty,
      price,
      amount: Math.round(qty * price),
      ...(i.note ? { note: i.note } : {}),
    };
  });
}

/** Việc xong bước cuối → lập phiếu (hoặc dùng lại phiếu đã huỷ của việc này). Không ném lỗi. */
export async function createVoucherForTask(t: VoucherTaskInput, completedBy: string): Promise<string | null> {
  if (t.Kind === 'waste' || t.Kind === 'material' || t.Kind === 'stocktake') return null; // gọi NVL → phiếu xuất kho NVL riêng
  try {
    await ensureVoucherSchema();
    const lines = await buildLines(t);
    if (!lines.length) return null;
    const { receiver, address, reason } = receiverOf(t);
    const totalQty = lines.reduce((s, l) => s + l.qty, 0);
    const totalAmount = lines.reduce((s, l) => s + l.amount, 0);
    const P = {
      TaskId: { type: sql.Int, value: t.Id },
      TaskCode: { type: sql.NVarChar(50), value: t.Code },
      Kind: { type: sql.VarChar(20), value: t.Kind },
      Wf: { type: sql.NVarChar(200), value: t.WorkflowName },
      Receiver: { type: sql.NVarChar(255), value: receiver.slice(0, 255) },
      Addr: { type: sql.NVarChar(500), value: address ? address.slice(0, 500) : null },
      Reason: { type: sql.NVarChar(500), value: reason.slice(0, 500) },
      OrderCode: { type: sql.NVarChar(50), value: t.OrderCode },
      Lines: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(lines) },
      TQ: { type: sql.Decimal(18, 3), value: totalQty },
      TA: { type: sql.Decimal(18, 2), value: totalAmount },
      U: { type: sql.NVarChar(100), value: completedBy.slice(0, 100) },
    };
    // Đã có phiếu (bị huỷ do hoàn tác) → kích hoạt lại, giữ số phiếu
    const reused = await executeQuery<any>(
      `UPDATE FgVouchers SET Status = 'active', VoucherDate = GETDATE(), Receiver = @Receiver, ReceiverAddress = @Addr,
         Reason = @Reason, OrderCode = @OrderCode, Lines = @Lines, TotalQty = @TQ, TotalAmount = @TA, WorkflowName = @Wf,
         CompletedBy = @U, CancelledBy = NULL, CancelledAt = NULL
       OUTPUT INSERTED.Code WHERE TaskId = @TaskId AND Status = 'cancelled'`,
      P
    );
    if (reused.length) return reused[0].Code;
    const exists = await executeScalar<string>('SELECT Code FROM FgVouchers WHERE TaskId = @TaskId', { TaskId: P.TaskId });
    if (exists) return exists;

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = await nextVoucherCode();
      try {
        await executeNonQuery(
          `INSERT INTO FgVouchers (Code, TaskId, TaskCode, TaskKind, WorkflowName, VoucherDate, Receiver, ReceiverAddress, Reason,
             OrderCode, Lines, TotalQty, TotalAmount, Status, CompletedBy, CreatedBy)
           VALUES (@Code, @TaskId, @TaskCode, @Kind, @Wf, GETDATE(), @Receiver, @Addr, @Reason,
             @OrderCode, @Lines, @TQ, @TA, 'active', @U, @U)`,
          { ...P, Code: { type: sql.VarChar(30), value: code } }
        );
        return code;
      } catch (e: any) {
        const n = e?.number ?? e?.originalError?.info?.number;
        if (n !== 2601 && n !== 2627) throw e;
        // trùng TaskId (máy khác vừa lập) → xong; trùng Code → thử số kế
        const again = await executeScalar<string>('SELECT Code FROM FgVouchers WHERE TaskId = @TaskId', { TaskId: P.TaskId });
        if (again) return again;
      }
    }
    return null;
  } catch (e) {
    console.error(`[fg-voucher] lập phiếu xuất thành phẩm cho việc #${t.Id} lỗi`, e);
    return null;
  }
}

/** Hoàn tác bước cuối / huỷ việc → huỷ phiếu (giữ lịch sử). Không ném lỗi. */
export async function cancelVoucherForTask(taskId: number, user: string): Promise<string | null> {
  try {
    await ensureVoucherSchema();
    const r = await executeQuery<any>(
      `UPDATE FgVouchers SET Status = 'cancelled', CancelledBy = @U, CancelledAt = GETDATE()
       OUTPUT INSERTED.Code WHERE TaskId = @T AND Status = 'active'`,
      { T: { type: sql.Int, value: taskId }, U: { type: sql.NVarChar(100), value: user.slice(0, 100) } }
    );
    return r[0]?.Code ?? null;
  } catch (e) {
    console.error(`[fg-voucher] huỷ phiếu của việc #${taskId} lỗi`, e);
    return null;
  }
}

function mapVoucher(r: any): FgVoucher {
  let lines: FgVoucherLine[] = [];
  try {
    lines = JSON.parse(r.Lines || '[]');
  } catch {}
  return {
    Id: Number(r.Id),
    Code: r.Code,
    TaskId: Number(r.TaskId),
    TaskCode: r.TaskCode,
    TaskKind: r.TaskKind,
    WorkflowName: r.WorkflowName || null,
    VoucherDate: r.VoucherDate,
    Receiver: r.Receiver,
    ReceiverAddress: r.ReceiverAddress || null,
    Reason: r.Reason,
    OrderCode: r.OrderCode || null,
    Lines: lines,
    TotalQty: Number(r.TotalQty) || 0,
    TotalAmount: Number(r.TotalAmount) || 0,
    Status: r.Status,
    CompletedBy: r.CompletedBy || null,
    CreatedBy: r.CreatedBy,
    CreatedAt: r.CreatedAt,
    CancelledBy: r.CancelledBy || null,
    CancelledAt: r.CancelledAt || null,
  };
}

export async function listVouchers(f: { from?: string; to?: string; kind?: string; status?: string; search?: string } = {}) {
  await ensureVoucherSchema();
  const where: string[] = [];
  const params: Record<string, { type: any; value: any }> = {};
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (f.from && ymd.test(f.from)) {
    where.push('VoucherDate >= @From');
    params.From = { type: sql.Date, value: f.from };
  }
  if (f.to && ymd.test(f.to)) {
    where.push('VoucherDate < DATEADD(DAY, 1, CAST(@To AS DATETIME))');
    params.To = { type: sql.Date, value: f.to };
  }
  if (f.kind) {
    where.push('TaskKind = @Kind');
    params.Kind = { type: sql.VarChar(20), value: f.kind };
  }
  if (f.status === 'active' || f.status === 'cancelled') {
    where.push('Status = @St');
    params.St = { type: sql.VarChar(20), value: f.status };
  }
  if (f.search?.trim()) {
    where.push(`(Code ${AI_LIKE} @Q OR TaskCode ${AI_LIKE} @Q OR Receiver ${AI_LIKE} @Q OR OrderCode ${AI_LIKE} @Q OR Lines ${AI_LIKE} @Q)`);
    params.Q = { type: sql.NVarChar(200), value: `%${f.search.trim().slice(0, 100)}%` };
  }
  const rows = await executeQuery<any>(
    `SELECT TOP 1000 * FROM FgVouchers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY VoucherDate DESC, Id DESC`,
    params
  );
  return rows.map(mapVoucher);
}

export async function getVoucher(id: number) {
  await ensureVoucherSchema();
  const [r] = await executeQuery<any>('SELECT * FROM FgVouchers WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return r ? mapVoucher(r) : null;
}

/**
 * Lập phiếu còn thiếu cho các việc đã HOÀN THÀNH quy trình trong kỳ (việc xong trước khi có tính năng này).
 * Ngày phiếu = lúc việc xong bước cuối (lấy theo DeliveredAt / ReceivedAt / CompletedAt / UpdatedAt).
 */
export async function backfillVouchers(from: string, to: string, user: string) {
  await ensureVoucherSchema();
  const { getTask } = await import('@/lib/production/tasks');
  const rows = await executeQuery<any>(
    `SELECT TOP 500 t.Id, COALESCE(t.DeliveredAt, t.ReceivedAt, t.CompletedAt, t.UpdatedAt) AS DoneAt
     FROM ProductionTasks t
     WHERE t.Status IN ('done', 'received', 'delivered') AND t.Kind NOT IN ('waste', 'material', 'stocktake')
       AND NOT EXISTS (SELECT 1 FROM FgVouchers v WHERE v.TaskId = t.Id)
       AND DATEADD(HOUR, 7, COALESCE(t.DeliveredAt, t.ReceivedAt, t.CompletedAt, t.UpdatedAt)) >= @From
       AND DATEADD(HOUR, 7, COALESCE(t.DeliveredAt, t.ReceivedAt, t.CompletedAt, t.UpdatedAt)) < DATEADD(DAY, 1, CAST(@To AS DATETIME))
     ORDER BY DoneAt`,
    { From: { type: sql.Date, value: from }, To: { type: sql.Date, value: to } }
  );
  let created = 0;
  for (const r of rows) {
    const t = await getTask(Number(r.Id));
    if (!t || !t.IsFinished || t.Status === 'cancelled') continue;
    const code = await createVoucherForTask(t, t.DeliveredBy || t.ReceivedBy || t.CompletedBy || user);
    if (!code) continue;
    created++;
    // Ngày phiếu = lúc việc xong (các cột thời gian việc lưu UTC → đổi sang giờ VN như GETDATE())
    await executeNonQuery(`UPDATE FgVouchers SET VoucherDate = DATEADD(HOUR, 7, @D), CreatedBy = @U WHERE Code = @C`, {
      D: { type: sql.DateTime2, value: new Date(r.DoneAt) },
      U: { type: sql.NVarChar(100), value: user.slice(0, 100) },
      C: { type: sql.VarChar(30), value: code },
    }).catch(() => {});
  }
  if (created) await logAudit(user, user, 'CREATE', 'FgVouchers', 'backfill', `Lập bổ sung ${created} phiếu xuất thành phẩm (${from} → ${to})`);
  return { created, scanned: rows.length };
}
