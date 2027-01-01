import { executeQuery, getDbPool, sql } from '@/lib/db';
import { AI_LIKE } from '@/lib/searchText';
import { Batch } from '@/types';

// ─── Tính lại toàn bộ lô FIFO ─────────────────────────────────────────────────
//
// Lô + phân bổ xuất (BatchDeductions) là dữ liệu DẪN XUẤT từ: khai báo tồn đầu kỳ + phiếu nhập
// + phiếu xuất đã duyệt. Mọi thao tác thay đổi chứng từ đều gọi rebuildAllFifoBatches().
//
// Bản cũ chạy hàng nghìn câu lệnh tuần tự (vài phút) và KHÔNG có khoá → 2 lần rebuild chạy chồng
// nhau trừ lô 2 lần (đã gặp: 344 dòng xuất bị trừ gấp đôi). Bản này:
//   1. Giữ khoá sp_getapplock trong 1 transaction + hàng đợi trong process → không bao giờ chạy song song
//   2. Đọc dữ liệu nguồn, mô phỏng FIFO trong bộ nhớ, ghi lại bằng vài câu lệnh gộp
//   3. Khớp với báo cáo NXT: kỳ khai báo tồn đầu kỳ gần nhất (≤ hôm nay) là điểm "chốt" —
//      bỏ qua phiếu và tồn đầu kỳ trước điểm đó, giống summaryReportService
//   4. Gom theo ProductId, không theo tên — dòng thiếu ProductId bị bỏ qua (xem Đối chiếu tồn kho)

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

interface PlanBatch {
  key: string;
  ProductId: number | null;
  ProductName: string;
  InvoiceId: number;
  InvoiceCode: string;
  InvoiceDate: Date;
  Quantity: number;
  Remaining: number;
  Price: number;
  Unit: string;
  MfgDate: Date | null;
  ExpDate: Date | null;
}

interface PlanDeduction {
  batchIdx: number;
  InvoiceId: number;
  QtyUsed: number;
}

export interface FifoRebuildPlan {
  batches: PlanBatch[];
  deductions: PlanDeduction[];
  priceUpdates: { DetailId: number; Price: number; Subtotal: number }[];
  shortages: { InvoiceCode: string; ProductName: string; Missing: number }[];
}

type Query = <T = any>(text: string) => Promise<T[]>;

/** Mô phỏng FIFO trong bộ nhớ, chỉ đọc. Export để kiểm thử (tests/stock.test.mjs). */
export async function computeFifoPlan(query: Query): Promise<FifoRebuildPlan> {
  // Chạy tuần tự: các request cùng 1 transaction không chạy song song được
  const products = await query<any>('SELECT Id, Name, Unit, CostPrice, IsActive FROM Products');
  const adjRows = await query<any>('SELECT ProductId, ProductName, Year, Month, AdjQty, CostPrice FROM StockOpeningAdj');
  const inLines = await query<any>(
    `SELECT d.Id AS DetailId, d.ProductId, d.ProductName, d.Amount, d.Price, d.Unit, d.MfgDate, d.ExpDate,
            i.Id AS InvoiceId, i.Code, i.InvDate
     FROM InvoiceDetails d INNER JOIN Invoices i ON d.InvoiceId = i.Id
     WHERE i.Type = 'in' AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
     ORDER BY i.InvDate ASC, i.Id ASC, d.Id ASC`
  );
  const outLines = await query<any>(
    `SELECT d.Id AS DetailId, d.ProductId, d.ProductName, d.Amount, d.Price, d.Subtotal,
            i.Id AS InvoiceId, i.Code, i.InvDate
     FROM InvoiceDetails d INNER JOIN Invoices i ON d.InvoiceId = i.Id
     WHERE i.Type = 'out' AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
     ORDER BY i.InvDate ASC, i.Id ASC, d.Id ASC`
  );

  // Khoá sản phẩm = ProductId. KHÔNG khớp theo tên: dòng không có ProductId (tên ngoài danh mục)
  // không tạo lô — phải gán lại sản phẩm ở báo cáo Đối chiếu tồn kho trước
  const byId = new Map<number, any>();
  for (const p of products) byId.set(Number(p.Id), p);
  const productOf = (pid: any) => (pid ? byId.get(Number(pid)) || null : null);
  const keyOf = (pid: any) => {
    const p = productOf(pid);
    return p ? `id:${p.Id}` : null;
  };

  // Điểm chốt tồn đầu kỳ: kỳ khai báo gần nhất có ngày ≤ hôm nay (kể cả AdjQty = 0, như báo cáo NXT)
  const now = new Date();
  const cutoff = new Map<string, { date: Date; row: any }>();
  for (const a of adjRows) {
    const date = new Date(Date.UTC(a.Year, a.Month - 1, 1));
    if (date > now) continue;
    const k = keyOf(a.ProductId);
    if (!k) continue;
    const cur = cutoff.get(k);
    if (!cur || date > cur.date) cutoff.set(k, { date, row: a });
  }
  const afterCutoff = (k: string, d: Date) => {
    const c = cutoff.get(k);
    return !c || d >= c.date;
  };

  const batches: PlanBatch[] = [];
  for (const [k, { date, row: a }] of Array.from(cutoff.entries())) {
    const qty = round2(a.AdjQty);
    if (qty <= 0) continue;
    const p = productOf(a.ProductId);
    const adjPrice = Number(a.CostPrice) || 0;
    batches.push({
      key: k,
      ProductId: Number(p.Id),
      ProductName: (p.Name || '').trim(),
      InvoiceId: 0,
      InvoiceCode: `TONDAU-${String(a.Month).padStart(2, '0')}/${a.Year}`,
      InvoiceDate: date,
      Quantity: qty,
      Remaining: qty,
      Price: adjPrice > 0 ? adjPrice : Number(p?.CostPrice) || 0,
      Unit: (p?.Unit || 'kg').slice(0, 20),
      MfgDate: null,
      ExpDate: null,
    });
  }
  for (const d of inLines) {
    const k = keyOf(d.ProductId);
    if (!k) continue;
    const date = new Date(d.InvDate);
    if (!afterCutoff(k, date)) continue;
    const qty = round2(d.Amount);
    if (qty <= 0) continue;
    const p = productOf(d.ProductId);
    batches.push({
      key: k,
      ProductId: Number(p.Id),
      ProductName: (p.Name || '').trim(),
      InvoiceId: Number(d.InvoiceId),
      InvoiceCode: d.Code || '',
      InvoiceDate: date,
      Quantity: qty,
      Remaining: qty,
      Price: Number(d.Price) || 0,
      Unit: (d.Unit || 'kg').slice(0, 20),
      MfgDate: d.MfgDate ? new Date(d.MfgDate) : null,
      ExpDate: d.ExpDate ? new Date(d.ExpDate) : null,
    });
  }

  // Lô của từng SP theo thứ tự FIFO: ngày nhập, rồi thứ tự tạo (tồn đầu kỳ trước, rồi theo phiếu)
  const lots = new Map<string, number[]>();
  batches.forEach((b, idx) => {
    if (!lots.has(b.key)) lots.set(b.key, []);
    lots.get(b.key)!.push(idx);
  });
  lots.forEach((list) =>
    list.sort((x, y) => batches[x].InvoiceDate.getTime() - batches[y].InvoiceDate.getTime() || x - y)
  );

  const deductions: PlanDeduction[] = [];
  const shortages: FifoRebuildPlan['shortages'] = [];
  // Giá vốn FIFO của TỪNG dòng xuất — 1 phiếu có thể có nhiều dòng cùng hàng, không gộp (thành tiền sẽ bị nhân lên)
  const cost = new Map<number, { qty: number; cost: number }>();

  for (const d of outLines) {
    const k = keyOf(d.ProductId);
    if (!k || !afterCutoff(k, new Date(d.InvDate))) continue;
    const c = { qty: 0, cost: 0 };
    cost.set(Number(d.DetailId), c);

    let need = round2(d.Amount);
    for (const idx of lots.get(k) || []) {
      if (need <= 0) break;
      const b = batches[idx];
      if (b.Remaining <= 0) continue;
      const take = round2(Math.min(need, b.Remaining));
      if (take <= 0) continue;
      b.Remaining = round2(b.Remaining - take);
      need = round2(need - take);
      deductions.push({ batchIdx: idx, InvoiceId: Number(d.InvoiceId), QtyUsed: take });
      c.qty += take;
      c.cost += take * b.Price;
    }
    if (need > 0) shortages.push({ InvoiceCode: d.Code || '', ProductName: (d.ProductName || '').trim(), Missing: need });
  }

  // Đơn giá dòng xuất = bình quân giá các lô dòng đó đã trừ; chỉ ghi các dòng thay đổi
  const current = new Map<number, { Price: number; Subtotal: number }>();
  for (const d of outLines) current.set(Number(d.DetailId), { Price: Number(d.Price) || 0, Subtotal: Number(d.Subtotal) || 0 });
  const priceUpdates: FifoRebuildPlan['priceUpdates'] = [];
  cost.forEach((c, id) => {
    if (c.qty <= 0) return;
    const price = round2(c.cost / c.qty);
    const subtotal = round2(c.cost);
    const cur = current.get(id)!;
    if (Math.abs(cur.Price - price) >= 0.01 || Math.abs(cur.Subtotal - subtotal) >= 0.01) {
      priceUpdates.push({ DetailId: id, Price: price, Subtotal: subtotal });
    }
  });

  return { batches, deductions, priceUpdates, shortages };
}

// Gộp nhiều dòng VALUES vào 1 câu lệnh, không vượt giới hạn 2100 tham số của SQL Server
async function runChunked<T>(
  newRequest: () => sql.Request,
  rows: T[],
  perRow: number,
  bind: (req: sql.Request, row: T, i: number) => string,
  statement: (values: string) => string,
  onResult?: (recordset: any[]) => void
) {
  const size = Math.floor(2000 / perRow);
  for (let s = 0; s < rows.length; s += size) {
    const req = newRequest();
    const values = rows
      .slice(s, s + size)
      .map((r, i) => bind(req, r, s + i))
      .join(',');
    const res = await req.query(statement(values));
    onResult?.(res.recordset || []);
  }
}

async function writePlan(tx: sql.Transaction, plan: FifoRebuildPlan) {
  const req = () => new sql.Request(tx);

  await req().query(`
    IF NOT EXISTS (SELECT 1 FROM Invoices WHERE Id = 0)
    BEGIN
      SET IDENTITY_INSERT Invoices ON;
      INSERT INTO Invoices (Id, Type, InvDate, Code, Partner, CreatedBy, ApprovalStatus)
      VALUES (0, 'in', '2000-01-01', 'TONDAU_DUMMY', 'System', 'System', 'approved');
      SET IDENTITY_INSERT Invoices OFF;
    END;
    DELETE FROM BatchDeductions;
    DELETE FROM Batches;`);

  // MERGE ... OUTPUT lấy được cột nguồn (Idx) → biết Id mới của từng lô để ghi phần phân bổ
  const batchIds: number[] = new Array(plan.batches.length);
  await runChunked(
    req,
    plan.batches,
    12,
    (r, b, i) => {
      r.input(`x${i}`, sql.Int, i)
        .input(`pid${i}`, sql.Int, b.ProductId)
        .input(`pn${i}`, sql.NVarChar(255), b.ProductName)
        .input(`iid${i}`, sql.Int, b.InvoiceId)
        .input(`ic${i}`, sql.NVarChar(50), b.InvoiceCode)
        .input(`id${i}`, sql.Date, b.InvoiceDate)
        .input(`q${i}`, sql.Decimal(18, 2), b.Quantity)
        .input(`rq${i}`, sql.Decimal(18, 2), b.Remaining)
        .input(`p${i}`, sql.Decimal(18, 2), b.Price)
        .input(`u${i}`, sql.NVarChar(20), b.Unit)
        .input(`mf${i}`, sql.Date, b.MfgDate)
        .input(`ex${i}`, sql.Date, b.ExpDate);
      return `(@x${i},@pid${i},@pn${i},@iid${i},@ic${i},@id${i},@q${i},@rq${i},@p${i},@u${i},@mf${i},@ex${i})`;
    },
    (values) => `
      MERGE INTO Batches AS t
      USING (VALUES ${values}) AS s(Idx, ProductId, ProductName, InvoiceId, InvoiceCode, InvoiceDate, Quantity, RemainingQty, Price, Unit, MfgDate, ExpDate)
      ON 1 = 0
      WHEN NOT MATCHED THEN
        INSERT (ProductId, ProductName, InvoiceId, InvoiceCode, InvoiceDate, Quantity, RemainingQty, Price, Unit, MfgDate, ExpDate)
        VALUES (s.ProductId, s.ProductName, s.InvoiceId, s.InvoiceCode, s.InvoiceDate, s.Quantity, s.RemainingQty, s.Price, s.Unit, s.MfgDate, s.ExpDate)
      OUTPUT s.Idx, inserted.Id;`,
    (rs) => rs.forEach((r) => (batchIds[r.Idx] = r.Id))
  );

  await runChunked(
    req,
    plan.deductions,
    7,
    (r, d, i) => {
      const b = plan.batches[d.batchIdx];
      r.input(`b${i}`, sql.Int, batchIds[d.batchIdx])
        .input(`i${i}`, sql.Int, d.InvoiceId)
        .input(`q${i}`, sql.Decimal(18, 2), d.QtyUsed)
        .input(`c${i}`, sql.NVarChar(50), b.InvoiceCode)
        .input(`d${i}`, sql.Date, b.InvoiceDate)
        .input(`p${i}`, sql.Decimal(18, 2), b.Price)
        .input(`u${i}`, sql.NVarChar(20), b.Unit);
      return `(@b${i},@i${i},@q${i},@c${i},@d${i},@p${i},@u${i})`;
    },
    (values) =>
      `INSERT INTO BatchDeductions (BatchId, InvoiceId, QtyUsed, BatchInvCode, BatchInvDate, BatchPrice, BatchUnit) VALUES ${values}`
  );

  await runChunked(
    req,
    plan.priceUpdates,
    3,
    (r, u, i) => {
      r.input(`d${i}`, sql.Int, u.DetailId)
        .input(`p${i}`, sql.Decimal(18, 2), u.Price)
        .input(`s${i}`, sql.Decimal(18, 2), u.Subtotal);
      return `(@d${i},@p${i},@s${i})`;
    },
    (values) => `
      UPDATE d SET Price = v.Price, Subtotal = v.Subtotal
      FROM InvoiceDetails d INNER JOIN (VALUES ${values}) AS v(Id, Price, Subtotal) ON d.Id = v.Id`
  );
}

async function runRebuild(dryRun: boolean): Promise<FifoRebuildPlan> {
  const pool = await getDbPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    // Khoá theo DB: chặn cả rebuild từ process khác; tự nhả khi commit/rollback
    const lock = await new sql.Request(tx).query(
      `DECLARE @r INT;
       EXEC @r = sp_getapplock @Resource = 'fifo_rebuild', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 120000;
       SELECT @r AS r;`
    );
    if (lock.recordset[0].r < 0) throw new Error('Đang có tiến trình tính lại lô FIFO khác — thử lại sau');

    const plan = await computeFifoPlan(async (text) => (await new sql.Request(tx).query(text)).recordset);
    if (dryRun) {
      await tx.rollback();
      return plan;
    }
    await writePlan(tx, plan);
    await tx.commit();
    return plan;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {}
    throw err;
  }
}

// Hàng đợi trong process: đang chạy mà có yêu cầu mới → gộp thành ĐÚNG 1 lần chạy tiếp theo
let running: Promise<FifoRebuildPlan> | null = null;
let queued: Promise<FifoRebuildPlan> | null = null;

export function rebuildAllFifoBatches(): Promise<FifoRebuildPlan> {
  if (!running) {
    running = runRebuild(false).finally(() => {
      running = null;
    });
    return running;
  }
  if (!queued) {
    queued = running
      .catch(() => undefined)
      .then(() => {
        queued = null;
        return rebuildAllFifoBatches();
      });
  }
  return queued;
}

// Chỉ tính, không ghi — để xem trước kết quả trước khi chạy thật
export function previewFifoRebuild(): Promise<FifoRebuildPlan> {
  return runRebuild(true);
}

export async function getAllBatches(
  search: string = '',
  statusFilter: string = 'active'
): Promise<Batch[]> {
  let queryText = `
    SELECT b.*, p.Code as ProductCode
    FROM Batches b
    LEFT JOIN Products p ON b.ProductId = p.Id
    WHERE (b.ProductName ${AI_LIKE} @Search OR b.InvoiceCode ${AI_LIKE} @Search OR p.Code ${AI_LIKE} @Search)
  `;

  if (statusFilter === 'active') {
    queryText += ` AND b.RemainingQty > 0.001`;
  } else if (statusFilter === 'empty') {
    queryText += ` AND b.RemainingQty <= 0.001`;
  }

  queryText += ` ORDER BY b.InvoiceDate DESC, b.Id DESC`;

  const rows = await executeQuery<any>(queryText, {
    Search: { type: sql.NVarChar(255), value: `%${search.trim()}%` },
  });

  return rows.map((r) => ({
    Id: Number(r.Id),
    ProductCode: r.ProductCode || '',
    ProductName: r.ProductName || '',
    InvoiceId: Number(r.InvoiceId),
    InvoiceCode: r.InvoiceCode || '',
    InvoiceDate: r.InvoiceDate ? new Date(r.InvoiceDate).toISOString() : '',
    Quantity: Number(r.Quantity) || 0,
    RemainingQty: Number(r.RemainingQty) || 0,
    Price: Number(r.Price) || 0,
    Unit: r.Unit || 'kg',
    MfgDate: r.MfgDate ? new Date(r.MfgDate).toISOString() : null,
    ExpDate: r.ExpDate ? new Date(r.ExpDate).toISOString() : null,
  }));
}

export interface FifoPriceResult {
  price: number;
  batchCode?: string;
  batchDate?: string;
  remainingQty?: number;
  unit?: string;
  hasBatch: boolean;
  batchesUsed?: Array<{
    batchCode: string;
    qty: number;
    price: number;
  }>;
}

export async function getFifoPriceForProduct(
  productName: string,
  qty: number = 0,
  fallbackPrice: number = 0
): Promise<FifoPriceResult> {
  // Tên chỉ dùng để tìm ra sản phẩm; lô lấy theo ProductId
  const pName = productName.trim();
  const batches = await executeQuery<any>(
    `SELECT b.Id, b.InvoiceCode, b.InvoiceDate, b.RemainingQty, b.Price, b.Unit
     FROM Batches b
     WHERE b.ProductId = (SELECT TOP 1 Id FROM Products
                          WHERE LOWER(LTRIM(RTRIM(Name))) = LOWER(LTRIM(RTRIM(@ProductName)))
                          ORDER BY IsActive DESC, Id DESC)
       AND b.RemainingQty > 0
     ORDER BY b.InvoiceDate ASC, b.Id ASC`,
    {
      ProductName: { type: sql.NVarChar(255), value: pName },
    }
  );

  if (!batches || batches.length === 0) {
    return {
      price: fallbackPrice,
      hasBatch: false,
    };
  }

  const oldest = batches[0];

  // Nếu số lượng <= 0, trả về giá của lô cũ nhất
  if (qty <= 0) {
    return {
      price: Number(oldest.Price) || fallbackPrice,
      batchCode: oldest.InvoiceCode || '',
      batchDate: oldest.InvoiceDate ? new Date(oldest.InvoiceDate).toISOString() : '',
      remainingQty: Number(oldest.RemainingQty) || 0,
      unit: oldest.Unit || 'kg',
      hasBatch: true,
    };
  }

  // Nếu có số lượng xuất cụ thể, tính bình quân FIFO theo các lô sẽ trừ
  let rem = qty;
  let totalCost = 0;
  let totalDeducted = 0;
  const batchesUsed: Array<{ batchCode: string; qty: number; price: number }> = [];

  for (const b of batches) {
    if (rem <= 0) break;
    const bQty = Number(b.RemainingQty);
    const bPrice = Number(b.Price) || 0;
    const take = Math.min(rem, bQty);

    totalCost += take * bPrice;
    totalDeducted += take;
    rem -= take;

    batchesUsed.push({
      batchCode: b.InvoiceCode || '',
      qty: take,
      price: bPrice,
    });
  }

  const calculatedPrice = totalDeducted > 0 ? totalCost / totalDeducted : (Number(oldest.Price) || fallbackPrice);

  return {
    price: calculatedPrice,
    batchCode: oldest.InvoiceCode || '',
    batchDate: oldest.InvoiceDate ? new Date(oldest.InvoiceDate).toISOString() : '',
    remainingQty: Number(oldest.RemainingQty) || 0,
    unit: oldest.Unit || 'kg',
    hasBatch: true,
    batchesUsed,
  };
}

export async function getOldestBatchPrice(
  productName: string,
  fallbackPrice: number
): Promise<number> {
  const res = await getFifoPriceForProduct(productName, 0, fallbackPrice);
  return res.price;
}
