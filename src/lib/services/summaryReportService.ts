import { executeQuery, sql } from '@/lib/db';
import { TongHopRow } from '@/types';

export async function getInventorySummary(year: number, month: number): Promise<TongHopRow[]> {
  const result: TongHopRow[] = [];

  const startStr = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const startDate = new Date(year, month - 1, 1);

  // 1. Query danh sách sản phẩm active
  const dtProducts = await executeQuery<any>(
    'SELECT Id, Code, Name, Category, Unit, CostPrice FROM Products WHERE IsActive = 1 ORDER BY Category, Name'
  );

  // Gom theo ProductId — dòng thiếu ProductId (tên ngoài danh mục) không được tính
  const productById = new Map<number, any>();
  for (const p of dtProducts) productById.set(Number(p.Id), p);

  // 2. Query tất cả StockOpeningAdj đến kỳ này (để lấy tồn đầu kỳ này hoặc tồn kỳ gần nhất trước đó)
  const dtAdj = await executeQuery<any>(
    `SELECT ProductId, Year, Month, AdjQty, CostPrice
     FROM StockOpeningAdj
     WHERE ProductId IS NOT NULL AND ((Year < @Year) OR (Year = @Year AND Month <= @Month))
     ORDER BY Year DESC, Month DESC`,
    {
      Year: { type: sql.Int, value: year },
      Month: { type: sql.Int, value: month },
    }
  );

  const currentMonthAdj = new Map<number, { qty: number; costPrice: number | null }>();
  const latestPrevAdj = new Map<number, { qty: number; costPrice: number | null; date: Date }>();

  for (const r of dtAdj) {
    const pId = Number(r.ProductId);
    if (!productById.has(pId)) continue;

    if (r.Year === year && r.Month === month) {
      if (!currentMonthAdj.has(pId)) {
        currentMonthAdj.set(pId, {
          qty: Number(r.AdjQty) || 0,
          costPrice: r.CostPrice !== null && r.CostPrice !== undefined ? Number(r.CostPrice) : null,
        });
      }
    } else {
      if (!latestPrevAdj.has(pId)) {
        latestPrevAdj.set(pId, {
          qty: Number(r.AdjQty) || 0,
          costPrice: r.CostPrice !== null && r.CostPrice !== undefined ? Number(r.CostPrice) : null,
          date: new Date(r.Year, r.Month - 1, 1),
        });
      }
    }
  }

  // 3. Query toàn bộ hoá đơn nhập/xuất đã duyệt đến hết tháng này
  const dtInvoices = await executeQuery<any>(
    `SELECT i.Type, i.InvDate, d.ProductId, d.Amount, d.Price, d.Unit
     FROM InvoiceDetails d
     INNER JOIN Invoices i ON d.InvoiceId = i.Id
     WHERE i.InvDate <= @End
       AND d.ProductId IS NOT NULL
       AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'`,
    {
      End: { type: sql.Date, value: endStr },
    }
  );

  // Phân loại phát sinh:
  // - inMonth: startDate <= InvDate <= endStr
  // - beforeMonth: InvDate < startDate
  const pmapInMonth = new Map<
    number,
    { nhap: number; tienNhap: number; xuat: number; tienXuat: number }
  >();
  const pmapBefore = new Map<number, Array<{ type: string; date: Date; amt: number }>>();

  for (const r of dtInvoices) {
    const pId = Number(r.ProductId);
    if (!productById.has(pId)) continue;

    const invDate = new Date(r.InvDate);
    const amt = Number(r.Amount) || 0;
    const price = Number(r.Price) || 0;

    if (invDate >= startDate) {
      if (!pmapInMonth.has(pId)) {
        pmapInMonth.set(pId, { nhap: 0, tienNhap: 0, xuat: 0, tienXuat: 0 });
      }
      const cur = pmapInMonth.get(pId)!;
      if (r.Type === 'in') {
        cur.nhap += amt;
        cur.tienNhap += amt * price;
      } else {
        cur.xuat += amt;
        cur.tienXuat += amt * price;
      }
    } else {
      if (!pmapBefore.has(pId)) {
        pmapBefore.set(pId, []);
      }
      pmapBefore.get(pId)!.push({
        type: r.Type,
        date: invDate,
        amt: amt,
      });
    }
  }

  // 4. Tổng hợp dữ liệu từng sản phẩm
  let stt = 1;
  for (const r of dtProducts) {
    const pId = Number(r.Id);
    const pName = (r.Name || '').trim();
    const donGia = Number(r.CostPrice) || 0;
    const category = r.Category || 'Khác';
    const unit = r.Unit || 'kg';
    const code = r.Code || '';

    const e = pmapInMonth.get(pId) || { nhap: 0, tienNhap: 0, xuat: 0, tienXuat: 0 };
    const curAdj = currentMonthAdj.get(pId);
    const hasAdj = Boolean(curAdj);

    let tonDau = 0;
    let donGiaDau = donGia;

    if (curAdj) {
      tonDau = curAdj.qty;
      if (curAdj.costPrice !== null && curAdj.costPrice > 0) {
        donGiaDau = curAdj.costPrice;
      }
    } else {
      const prevAdj = latestPrevAdj.get(pId);
      const beforeList = pmapBefore.get(pId) || [];
      if (prevAdj) {
        tonDau = prevAdj.qty;
        if (prevAdj.costPrice !== null && prevAdj.costPrice > 0) {
          donGiaDau = prevAdj.costPrice;
        }
        for (const item of beforeList) {
          if (item.date >= prevAdj.date) {
            tonDau += (item.type === 'in' ? item.amt : -item.amt);
          }
        }
      } else {
        for (const item of beforeList) {
          tonDau += (item.type === 'in' ? item.amt : -item.amt);
        }
      }
    }

    const tonCuoi = tonDau + e.nhap - e.xuat;

    if (
      Math.abs(tonDau) < 0.001 &&
      Math.abs(tonCuoi) < 0.001 &&
      Math.abs(e.nhap) < 0.001 &&
      Math.abs(e.xuat) < 0.001
    ) {
      continue;
    }

    result.push({
      STT: stt++,
      ProductId: pId,
      Code: code,
      Name: pName,
      Category: category,
      Unit: unit,
      DonGia: donGia,
      TonDau: tonDau,
      TienDau: tonDau * donGiaDau,
      Nhap: e.nhap,
      TienNhap: e.tienNhap > 0 ? e.tienNhap : e.nhap * donGia,
      Xuat: e.xuat,
      TienXuat: e.tienXuat > 0 ? e.tienXuat : e.xuat * donGia,
      TonCuoi: tonCuoi,
      TienCuoi: tonCuoi * donGia,
      TonDauAuto: !hasAdj,
    });
  }

  return result;
}

export interface StockCardItem {
  InvoiceId: number;
  InvDate: string;
  Code: string;
  Type: 'in' | 'out';
  Partner: string;
  Note: string;
  Unit: string;
  Price: number;
  QtyIn: number;
  QtyOut: number;
  RunningBalance: number;
}

export interface StockCardReport {
  ProductName: string;
  ProductCode?: string;
  Category?: string;
  Unit: string;
  CostPrice: number;
  FromDate: string;
  ToDate: string;
  OpeningBalance: number;
  TotalIn: number;
  TotalOut: number;
  ClosingBalance: number;
  Transactions: StockCardItem[];
}

export async function getStockCardReport(
  productName: string,
  fromDate: string,
  toDate: string
): Promise<StockCardReport | null> {
  const normName = productName.trim().toLowerCase();

  const prodRows = await executeQuery<any>(
    `SELECT TOP 1 Id, Code, Name, Category, Unit, CostPrice 
     FROM Products 
     WHERE LOWER(LTRIM(RTRIM(Name))) = @Name OR Code = @Name`,
    { Name: { type: sql.NVarChar(255), value: normName } }
  );

  const product = prodRows.length > 0 ? prodRows[0] : null;
  const prodId = product ? Number(product.Id) : null;
  const unit = product?.Unit || 'kg';
  const code = product?.Code || '';
  const category = product?.Category || '';
  const costPrice = Number(product?.CostPrice) || 0;

  // 1. Opening balance before fromDate
  const openRows = await executeQuery<any>(
    `SELECT ISNULL(SUM(CASE WHEN i.Type = 'in' THEN d.Amount ELSE -d.Amount END), 0) AS OpeningQty
     FROM InvoiceDetails d
     INNER JOIN Invoices i ON d.InvoiceId = i.Id
     WHERE d.ProductId = @ProductId
       AND i.InvDate < @FromDate
       AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'`,
    {
      ProductId: { type: sql.Int, value: prodId },
      FromDate: { type: sql.Date, value: fromDate },
    }
  );
  const openingBalance = Number(openRows[0]?.OpeningQty) || 0;

  // 2. Transactions during period
  const transRows = await executeQuery<any>(
    `SELECT i.Id AS InvoiceId, i.InvDate, i.Code, i.Type, i.Partner, i.Note, d.Amount, d.Price, d.Unit
     FROM InvoiceDetails d
     INNER JOIN Invoices i ON d.InvoiceId = i.Id
     WHERE d.ProductId = @ProductId
       AND i.InvDate >= @FromDate AND i.InvDate <= @ToDate
       AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
     ORDER BY i.InvDate ASC, i.Id ASC`,
    {
      ProductId: { type: sql.Int, value: prodId },
      FromDate: { type: sql.Date, value: fromDate },
      ToDate: { type: sql.Date, value: toDate },
    }
  );

  let running = openingBalance;
  let totalIn = 0;
  let totalOut = 0;

  const transactions: StockCardItem[] = transRows.map((r) => {
    const isSupply = r.Type === 'in';
    const amt = Number(r.Amount) || 0;
    const qtyIn = isSupply ? amt : 0;
    const qtyOut = isSupply ? 0 : amt;

    running += isSupply ? amt : -amt;
    totalIn += qtyIn;
    totalOut += qtyOut;

    return {
      InvoiceId: Number(r.InvoiceId),
      InvDate: r.InvDate ? new Date(r.InvDate).toISOString().split('T')[0] : '',
      Code: r.Code || '',
      Type: r.Type,
      Partner: r.Partner || '',
      Note: r.Note || '',
      Unit: r.Unit || unit,
      Price: Number(r.Price) || 0,
      QtyIn: qtyIn,
      QtyOut: qtyOut,
      RunningBalance: running,
    };
  });

  return {
    ProductName: product ? product.Name : productName,
    ProductCode: code,
    Category: category,
    Unit: unit,
    CostPrice: costPrice,
    FromDate: fromDate,
    ToDate: toDate,
    OpeningBalance: openingBalance,
    TotalIn: totalIn,
    TotalOut: totalOut,
    ClosingBalance: running,
    Transactions: transactions,
  };
}

export interface PeriodMovement {
  InvoiceId: number;
  InvDate: string;
  InvoiceCode: string;
  Type: 'in' | 'out';
  Partner: string;
  Note: string;
  ProductId: number;
  ProductCode: string;
  ProductName: string;
  Unit: string;
  Qty: number;
  Price: number;
  Amount: number;
}

/**
 * Phát sinh nhập/xuất từng dòng phiếu trong tháng — cùng điều kiện với getInventorySummary
 * (phiếu đã duyệt, dòng có ProductId, sản phẩm đang dùng) để cộng lại khớp bảng NXT.
 */
export async function getPeriodMovements(year: number, month: number): Promise<PeriodMovement[]> {
  const startStr = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const rows = await executeQuery<any>(
    `SELECT i.Id AS InvoiceId, i.InvDate, i.Code AS InvoiceCode, i.Type, i.Partner, i.Note,
            p.Id AS ProductId, p.Code AS ProductCode, p.Name AS ProductName, p.Unit AS ProductUnit,
            d.Unit, d.Amount, d.Price
     FROM InvoiceDetails d
     INNER JOIN Invoices i ON d.InvoiceId = i.Id
     INNER JOIN Products p ON p.Id = d.ProductId AND p.IsActive = 1
     WHERE i.InvDate >= @Start AND i.InvDate <= @End
       AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
     ORDER BY i.InvDate ASC, i.Id ASC, d.Id ASC`,
    {
      Start: { type: sql.Date, value: startStr },
      End: { type: sql.Date, value: endStr },
    }
  );

  return rows.map((r) => {
    const qty = Number(r.Amount) || 0;
    const price = Number(r.Price) || 0;
    return {
      InvoiceId: Number(r.InvoiceId),
      InvDate: r.InvDate ? new Date(r.InvDate).toISOString().split('T')[0] : '',
      InvoiceCode: r.InvoiceCode || '',
      Type: r.Type === 'in' ? 'in' : 'out',
      Partner: r.Partner || '',
      Note: r.Note || '',
      ProductId: Number(r.ProductId),
      ProductCode: r.ProductCode || '',
      ProductName: (r.ProductName || '').trim(),
      Unit: r.Unit || r.ProductUnit || '',
      Qty: qty,
      Price: price,
      Amount: qty * price,
    };
  });
}
