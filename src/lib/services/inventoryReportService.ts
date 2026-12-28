import { executeQuery } from '@/lib/db';
import { getInventorySummary } from '@/lib/services/summaryReportService';
import { suggestProducts } from '@/lib/productMatch';
import { getAllProducts } from '@/lib/services/productService';

// Bỏ sai số dấu phẩy động (xem bài học toFixed trong CLAUDE.md)
const eff = (qty: number) => parseFloat((Number(qty) || 0).toFixed(2));

const DAY_MS = 86400000;

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

// ─── 1. Tổng hợp tồn kho theo nhóm (Danh mục / ĐVT / NCC) ─────────────────────

export interface StockGroupRow {
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  Supplier: string;
  DonGia: number;
  TonDau: number;
  Nhap: number;
  Xuat: number;
  TonCuoi: number;
  TienCuoi: number;
}

export async function getStockByGroup(year: number, month: number): Promise<StockGroupRow[]> {
  const [summary, products] = await Promise.all([
    getInventorySummary(year, month),
    executeQuery<any>('SELECT Id, Supplier FROM Products WHERE IsActive = 1'),
  ]);

  const supplierById = new Map<number, string>();
  for (const p of products) supplierById.set(Number(p.Id), (p.Supplier || '').trim());

  return summary.map((r) => ({
    Code: r.Code,
    Name: r.Name,
    Category: r.Category || 'Khác',
    Unit: r.Unit || '',
    Supplier: supplierById.get(Number(r.ProductId)) || '',
    DonGia: r.DonGia,
    TonDau: r.TonDau,
    Nhap: r.Nhap,
    Xuat: r.Xuat,
    TonCuoi: r.TonCuoi,
    TienCuoi: r.TienCuoi,
  }));
}

// ─── Lô còn tồn (dùng chung cho báo cáo HSD + tuổi tồn) ───────────────────────

interface OpenBatch {
  Id: number;
  ProductId: number | null;
  ProductName: string;
  ProductCode: string;
  Category: string;
  InvoiceCode: string;
  InvoiceDate: Date | null;
  RemainingQty: number;
  Price: number;
  Unit: string;
  MfgDate: Date | null;
  ExpDate: Date | null;
}

async function getOpenBatches(): Promise<OpenBatch[]> {
  const rows = await executeQuery<any>(`
    SELECT b.Id, b.ProductId, ISNULL(p.Name, b.ProductName) AS ProductName, b.InvoiceCode, b.InvoiceDate,
           b.RemainingQty, b.Price, b.Unit, b.MfgDate, b.ExpDate, p.Code AS ProductCode, p.Category
    FROM Batches b
    LEFT JOIN Products p ON b.ProductId = p.Id
    WHERE b.RemainingQty > 0.001
  `);

  return rows
    .map((r) => ({
      Id: Number(r.Id),
      ProductId: r.ProductId ? Number(r.ProductId) : null,
      ProductName: (r.ProductName || '').trim(),
      ProductCode: r.ProductCode || '',
      Category: r.Category || 'Khác',
      InvoiceCode: r.InvoiceCode || '',
      InvoiceDate: r.InvoiceDate ? new Date(r.InvoiceDate) : null,
      RemainingQty: eff(r.RemainingQty),
      Price: Number(r.Price) || 0,
      Unit: r.Unit || 'kg',
      MfgDate: r.MfgDate ? new Date(r.MfgDate) : null,
      ExpDate: r.ExpDate ? new Date(r.ExpDate) : null,
    }))
    .filter((b) => b.RemainingQty > 0);
}

const toDateStr = (d: Date | null) => (d ? d.toISOString().split('T')[0] : null);

// ─── 2. Tồn kho theo lô & hạn sử dụng ─────────────────────────────────────────

export type ExpiryStatus = 'expired' | 'near' | 'ok' | 'none';

export interface ExpiryRow {
  BatchId: number;
  ProductCode: string;
  ProductName: string;
  Category: string;
  InvoiceCode: string;
  InvoiceDate: string | null;
  MfgDate: string | null;
  ExpDate: string | null;
  DaysLeft: number | null;
  Status: ExpiryStatus;
  RemainingQty: number;
  Unit: string;
  Price: number;
  Value: number;
}

export async function getStockByExpiry(nearDays: number): Promise<ExpiryRow[]> {
  const today = startOfToday();
  const batches = await getOpenBatches();

  const rows: ExpiryRow[] = batches.map((b) => {
    let daysLeft: number | null = null;
    let status: ExpiryStatus = 'none';
    if (b.ExpDate) {
      const exp = new Date(b.ExpDate);
      exp.setHours(0, 0, 0, 0);
      daysLeft = Math.round((exp.getTime() - today.getTime()) / DAY_MS);
      status = daysLeft < 0 ? 'expired' : daysLeft <= nearDays ? 'near' : 'ok';
    }
    return {
      BatchId: b.Id,
      ProductCode: b.ProductCode,
      ProductName: b.ProductName,
      Category: b.Category,
      InvoiceCode: b.InvoiceCode,
      InvoiceDate: toDateStr(b.InvoiceDate),
      MfgDate: toDateStr(b.MfgDate),
      ExpDate: toDateStr(b.ExpDate),
      DaysLeft: daysLeft,
      Status: status,
      RemainingQty: b.RemainingQty,
      Unit: b.Unit,
      Price: b.Price,
      Value: b.RemainingQty * b.Price,
    };
  });

  // Hết hạn / gần hết hạn lên đầu (FEFO), lô không có HSD xuống cuối
  rows.sort((a, b) => {
    if (a.DaysLeft === null && b.DaysLeft === null) return a.ProductName.localeCompare(b.ProductName);
    if (a.DaysLeft === null) return 1;
    if (b.DaysLeft === null) return -1;
    return a.DaysLeft - b.DaysLeft;
  });
  return rows;
}

// ─── 3. Tuổi tồn kho (aging) ──────────────────────────────────────────────────

export const AGING_BUCKETS = [
  { key: 'b30', label: '0–30 ngày', max: 30 },
  { key: 'b60', label: '31–60 ngày', max: 60 },
  { key: 'b90', label: '61–90 ngày', max: 90 },
  { key: 'b180', label: '91–180 ngày', max: 180 },
  { key: 'bOver', label: 'Trên 180 ngày', max: Infinity },
] as const;

export type AgingBucketKey = (typeof AGING_BUCKETS)[number]['key'];

export interface AgingRow {
  ProductCode: string;
  ProductName: string;
  Category: string;
  Unit: string;
  TotalQty: number;
  TotalValue: number;
  OldestDate: string | null;
  MaxAgeDays: number;
  Qty: Record<AgingBucketKey, number>;
  Value: Record<AgingBucketKey, number>;
}

const emptyBuckets = (): Record<AgingBucketKey, number> => ({ b30: 0, b60: 0, b90: 0, b180: 0, bOver: 0 });

export async function getStockAging(): Promise<AgingRow[]> {
  const today = startOfToday();
  const batches = await getOpenBatches();
  const byProduct = new Map<string, AgingRow>();

  for (const b of batches) {
    const key = b.ProductId ? `id:${b.ProductId}` : `n:${b.ProductName.toLowerCase()}`;
    let row = byProduct.get(key);
    if (!row) {
      row = {
        ProductCode: b.ProductCode,
        ProductName: b.ProductName,
        Category: b.Category,
        Unit: b.Unit,
        TotalQty: 0,
        TotalValue: 0,
        OldestDate: null,
        MaxAgeDays: 0,
        Qty: emptyBuckets(),
        Value: emptyBuckets(),
      };
      byProduct.set(key, row);
    }

    const age = b.InvoiceDate ? Math.max(0, Math.floor((today.getTime() - b.InvoiceDate.getTime()) / DAY_MS)) : 0;
    const bucket = AGING_BUCKETS.find((x) => age <= x.max)!.key;
    const value = b.RemainingQty * b.Price;

    row.Qty[bucket] += b.RemainingQty;
    row.Value[bucket] += value;
    row.TotalQty += b.RemainingQty;
    row.TotalValue += value;
    if (age >= row.MaxAgeDays) {
      row.MaxAgeDays = age;
      row.OldestDate = toDateStr(b.InvoiceDate);
    }
  }

  return Array.from(byProduct.values()).sort((a, b) => b.MaxAgeDays - a.MaxAgeDays);
}

// ─── 4. Đối chiếu tồn kho (lô FIFO vs phiếu NXT vs danh mục SP) ───────────────

export type ReconcileIssue = 'qty_mismatch' | 'price_outlier' | 'orphan_batch' | 'negative' | 'product_stale';

export interface ReconcileRow {
  ProductId: number | null;
  Code: string;
  Name: string;
  Unit: string;
  CostPrice: number;
  BatchQty: number;
  BatchValue: number;
  LedgerQty: number;
  LedgerValue: number;
  ProductQty: number;
  ProductValue: number;
  // Lô có đơn giá lệch nhiều nhất so với giá vốn
  WorstBatchPrice: number | null;
  WorstBatchInvoice: string | null;
  Issues: ReconcileIssue[];
  // Chỉ có ở dòng 'orphan_batch': SL/tiền trên tồn đầu kỳ + chứng từ chưa gắn sản phẩm (không được tính tồn)
  OrphanQty?: number;
  OrphanValue?: number;
  // Chỉ có ở dòng 'orphan_batch': sản phẩm gần giống để gán lại
  Suggestions?: { Id: number; Code: string; Name: string; Unit: string; Score: number }[];
}

// Đơn giá lô gấp/kém giá vốn quá ngưỡng này → nghi nhập sai đơn vị (giá bao thay vì giá kg...)
const PRICE_OUTLIER_RATIO = 3;

// Dòng tồn đầu kỳ / chứng từ chưa gắn ProductId (tên ngoài danh mục). Lô + NXT gom theo ProductId
// nên các dòng này KHÔNG được tính tồn — gom theo tên để người dùng gán lại sản phẩm.
async function getUnmappedStock(): Promise<{ Name: string; Unit: string; Qty: number; Value: number }[]> {
  const [adj, lines] = await Promise.all([
    executeQuery<any>(
      `SELECT ProductName, Year, Month, AdjQty, CostPrice FROM StockOpeningAdj
       WHERE ProductId IS NULL AND DATEFROMPARTS(Year, Month, 1) <= CAST(GETDATE() AS DATE)`
    ),
    executeQuery<any>(
      `SELECT d.ProductName, d.Unit, d.Amount, d.Price, i.Type, i.InvDate
       FROM InvoiceDetails d INNER JOIN Invoices i ON d.InvoiceId = i.Id
       WHERE d.ProductId IS NULL AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'`
    ),
  ]);

  const map = new Map<string, { Name: string; Unit: string; Qty: number; Value: number; From: Date | null }>();
  const get = (name: string) => {
    const k = (name || '').toLowerCase().trim();
    if (!map.has(k)) map.set(k, { Name: (name || '').trim(), Unit: '', Qty: 0, Value: 0, From: null });
    return map.get(k)!;
  };
  // Kỳ khai báo gần nhất làm điểm chốt, như FIFO/NXT
  for (const a of adj) {
    const row = get(a.ProductName);
    const date = new Date(a.Year, a.Month - 1, 1);
    if (row.From && date <= row.From) continue;
    row.From = date;
    row.Qty = Number(a.AdjQty) || 0;
    row.Value = row.Qty * (Number(a.CostPrice) || 0);
  }
  for (const d of lines) {
    const row = get(d.ProductName);
    if (row.From && new Date(d.InvDate) < row.From) continue;
    const sign = d.Type === 'in' ? 1 : -1;
    row.Qty += sign * (Number(d.Amount) || 0);
    row.Value += sign * (Number(d.Amount) || 0) * (Number(d.Price) || 0);
    if (!row.Unit) row.Unit = d.Unit || '';
  }
  return Array.from(map.values()).map(({ From, ...r }) => ({ ...r, Qty: eff(r.Qty) }));
}

export async function getStockReconciliation(): Promise<ReconcileRow[]> {
  const now = new Date();
  const [batches, ledger, products, unmapped] = await Promise.all([
    getOpenBatches(),
    getInventorySummary(now.getFullYear(), now.getMonth() + 1),
    // Tồn đúng như trang Danh mục SP hiển thị (tồn đầu kỳ gần nhất + nhập − xuất), KHÔNG phải cột Products.StockQty cũ
    getAllProducts(''),
    getUnmappedStock(),
  ]);

  // Khoá dòng = ProductId; chỉ dòng chưa gắn sản phẩm mới gom theo tên
  const map = new Map<string, ReconcileRow>();
  const get = (key: string, init: Partial<ReconcileRow>) => {
    let row = map.get(key);
    if (!row) {
      row = {
        ProductId: null,
        Code: '',
        Name: '',
        Unit: '',
        CostPrice: 0,
        BatchQty: 0,
        BatchValue: 0,
        LedgerQty: 0,
        LedgerValue: 0,
        ProductQty: 0,
        ProductValue: 0,
        WorstBatchPrice: null,
        WorstBatchInvoice: null,
        Issues: [],
        ...init,
      };
      map.set(key, row);
    }
    return row;
  };
  const orphanKey = (name: string) => `n:${(name || '').toLowerCase().trim()}`;

  const productList = products.map((p) => ({ ...p, Name: (p.Name || '').trim() }));
  for (const p of products) {
    const qtyP = eff(p.StockQty);
    const cost = Number(p.CostPrice) || 0;
    const row = get(`id:${p.Id}`, { ProductId: Number(p.Id), Code: p.Code || '', Name: (p.Name || '').trim(), Unit: p.Unit || '', CostPrice: cost });
    row.ProductQty = qtyP;
    row.ProductValue = qtyP * cost;
  }

  for (const r of ledger) {
    const row = get(`id:${r.ProductId}`, { ProductId: Number(r.ProductId), Code: r.Code, Name: r.Name, Unit: r.Unit });
    row.LedgerQty = eff(r.TonCuoi);
    row.LedgerValue = r.TienCuoi;
  }

  const worstRatio = new Map<ReconcileRow, number>();
  for (const b of batches) {
    // Lô cũ chưa có ProductId (tạo trước khi FIFO gom theo mã) — mất sau lần "Tính lại lô FIFO" kế tiếp
    const row = b.ProductId
      ? get(`id:${b.ProductId}`, { ProductId: b.ProductId, Code: b.ProductCode, Name: b.ProductName, Unit: b.Unit })
      : get(orphanKey(b.ProductName), { Name: b.ProductName, Unit: b.Unit });
    row.BatchQty += b.RemainingQty;
    row.BatchValue += b.RemainingQty * b.Price;
    if (row.CostPrice > 0 && b.Price > 0) {
      const ratio = Math.max(b.Price / row.CostPrice, row.CostPrice / b.Price);
      if (ratio > (worstRatio.get(row) ?? 1)) {
        worstRatio.set(row, ratio);
        row.WorstBatchPrice = b.Price;
        row.WorstBatchInvoice = b.InvoiceCode;
      }
    }
  }

  for (const u of unmapped) {
    const row = get(orphanKey(u.Name), { Name: u.Name, Unit: u.Unit });
    row.OrphanQty = u.Qty;
    row.OrphanValue = u.Value;
  }

  const result: ReconcileRow[] = [];
  for (const row of Array.from(map.values())) {
    row.BatchQty = eff(row.BatchQty);
    const qtys = [row.BatchQty, row.LedgerQty, row.ProductQty, row.OrphanQty ?? 0];
    if (qtys.every((q) => Math.abs(q) < 0.01) && row.BatchValue === 0) continue;

    if (row.ProductId === null) {
      // Không thuộc danh mục: không có tồn NXT/danh mục để so — chỉ cần gán lại
      row.Issues.push('orphan_batch');
      row.Suggestions = suggestProducts(row.Name, productList).map((s) => ({
        Id: Number(s.item.Id),
        Code: s.item.Code || '',
        Name: s.item.Name,
        Unit: s.item.Unit || '',
        Score: Number(s.score.toFixed(2)),
      }));
      result.push(row);
      continue;
    }

    // Phiếu NXT là nguồn chuẩn (khớp báo cáo NXT). Lô lệch phiếu = lỗi dữ liệu FIFO;
    // Danh mục SP lệch phiếu = 2 cách tính tồn đầu kỳ khác nhau (xem summaryReportService vs productService)
    if (Math.abs(row.BatchQty - row.LedgerQty) >= 0.01) row.Issues.push('qty_mismatch');
    if (Math.abs(row.ProductQty - row.LedgerQty) >= 0.01) row.Issues.push('product_stale');
    if ((worstRatio.get(row) ?? 1) >= PRICE_OUTLIER_RATIO) row.Issues.push('price_outlier');
    else {
      row.WorstBatchPrice = null;
      row.WorstBatchInvoice = null;
    }
    if (row.LedgerQty < 0 || row.ProductQty < 0) row.Issues.push('negative');
    result.push(row);
  }

  // Lệch giá trị lớn nhất lên đầu
  const spread = (r: ReconcileRow) =>
    Math.max(r.BatchValue, r.LedgerValue, r.ProductValue, r.OrphanValue ?? 0) -
    Math.min(r.BatchValue, r.LedgerValue, r.ProductValue);
  return result.sort((a, b) => spread(b) - spread(a));
}

// ─── 5. Tồn dưới định mức ─────────────────────────────────────────────────────

export type MinStockStatus = 'out' | 'low' | 'ok' | 'unset';

export interface MinStockRow {
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  Supplier: string;
  StockQty: number;
  MinStock: number;
  Shortage: number;
  CostPrice: number;
  ShortageValue: number;
  Status: MinStockStatus;
}

// Tồn lấy theo phiếu Nhập - Xuất (như báo cáo NXT), KHÔNG dùng Products.StockQty vì
// phiếu kho không cập nhật cột đó (xem báo cáo Đối chiếu tồn kho)
export async function getMinStockReport(): Promise<MinStockRow[]> {
  const now = new Date();
  const [rows, ledger] = await Promise.all([
    executeQuery<any>(
      `SELECT Id, Code, Name, Category, Unit, Supplier, MinStock, CostPrice
       FROM Products WHERE IsActive = 1 ORDER BY Category, Name`
    ),
    getInventorySummary(now.getFullYear(), now.getMonth() + 1),
  ]);
  const ledgerQty = new Map<number, number>();
  for (const l of ledger) ledgerQty.set(Number(l.ProductId), l.TonCuoi);

  return rows.map((r) => {
    const stock = eff(ledgerQty.get(Number(r.Id)) ?? 0);
    const min = eff(r.MinStock);
    const cost = Number(r.CostPrice) || 0;
    const shortage = min > 0 ? Math.max(0, eff(min - stock)) : 0;
    const status: MinStockStatus = min <= 0 ? 'unset' : stock <= 0 ? 'out' : stock < min ? 'low' : 'ok';
    return {
      Code: r.Code || '',
      Name: (r.Name || '').trim(),
      Category: r.Category || 'Khác',
      Unit: r.Unit || '',
      Supplier: (r.Supplier || '').trim(),
      StockQty: stock,
      MinStock: min,
      Shortage: shortage,
      CostPrice: cost,
      ShortageValue: shortage * cost,
      Status: status,
    };
  });
}
