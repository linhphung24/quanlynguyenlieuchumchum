import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { AI_LIKE, foldText } from '@/lib/searchText';
import {
  SupplierDebtSummary,
  SupplierDebtTransaction,
  SupplierDebtDetailReport,
  Supplier,
  SupplierOpeningDebtItem,
} from '@/types';
import { logAudit } from '@/lib/audit';
import { ceilMoney } from '@/lib/utils';
import { normalizeProductName, suggestProducts } from '@/lib/productMatch';
import { isDateLocked } from '@/lib/services/periodLockService';

export async function getSupplierDebtSummary(
  fromDate: string,
  toDate: string,
  keyword: string = ''
): Promise<{
  suppliers: SupplierDebtSummary[];
  totals: {
    totalPayable: number;
    totalPurchased: number;
    totalPaid: number;
    suppliersInDebtCount: number;
  };
}> {
  // Query all active suppliers or partners with transactions
  const query = `
    WITH InvoicesWithTotal AS (
      SELECT 
        i.Id,
        i.Type,
        i.InvDate,
        i.Code,
        i.SupplierId,
        LOWER(LTRIM(RTRIM(i.Partner))) AS NormalizedPartner,
        i.Partner,
        i.ApprovalStatus,
        ISNULL((
          SELECT SUM(CASE WHEN d.Subtotal > 0 THEN d.Subtotal ELSE d.Amount * d.Price END)
          FROM InvoiceDetails d 
          WHERE d.InvoiceId = i.Id
        ), 0) AS TotalAmount
      FROM Invoices i
      WHERE i.Type = 'in'
        AND (i.SupplierId IS NOT NULL OR (i.Partner IS NOT NULL AND LTRIM(RTRIM(i.Partner)) <> ''))
    ),
    VouchersWithSupplier AS (
      SELECT 
        v.Id,
        v.Type,
        v.VoucherDate,
        v.Code,
        v.SupplierId,
        LOWER(LTRIM(RTRIM(v.Partner))) AS NormalizedPartner,
        v.Partner,
        v.Amount
      FROM CashVouchers v
      WHERE v.Partner IS NOT NULL AND LTRIM(RTRIM(v.Partner)) <> ''
    ),
    ActiveSuppliers AS (
      SELECT 
        s.Id,
        LTRIM(RTRIM(s.Name)) AS Name,
        s.Phone,
        s.Address,
        LOWER(LTRIM(RTRIM(s.Name))) AS NormalizedName,
        ISNULL(o.OpeningDebt, 0) AS OpeningDebt,
        ISNULL(CONVERT(VARCHAR(10), o.OpeningDate, 120), '2000-01-01') AS OpeningDate
      FROM Suppliers s
      LEFT JOIN SupplierDebtOpening o ON o.SupplierId = s.Id
      WHERE s.IsActive = 1
    ),
    CanonicalSuppliers AS (
      SELECT 
        MIN(Id) AS Id,
        MAX(Name) AS Name,
        MAX(Phone) AS Phone,
        MAX(Address) AS Address,
        NormalizedName,
        MAX(OpeningDebt) AS InitialOpeningDebt,
        MAX(OpeningDate) AS InitialOpeningDate
      FROM ActiveSuppliers
      GROUP BY NormalizedName
    )
    SELECT 
      s.Id AS SupplierId,
      s.Name AS SupplierName,
      s.Phone,
      s.Address,
      s.InitialOpeningDebt,
      s.InitialOpeningDate,
      -- Dư nợ đầu kỳ (< FromDate)
      s.InitialOpeningDebt
      + ISNULL((
        SELECT SUM(i.TotalAmount)
        FROM InvoicesWithTotal i
        WHERE i.Type = 'in'
          AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
          AND i.InvDate >= s.InitialOpeningDate AND i.InvDate < @FromDate
          AND (i.SupplierId = s.Id OR i.NormalizedPartner = s.NormalizedName)
      ), 0) 
      - ISNULL((
        SELECT SUM(v.Amount)
        FROM VouchersWithSupplier v
        WHERE v.Type = 'chi'
          AND v.VoucherDate >= s.InitialOpeningDate AND v.VoucherDate < @FromDate
          AND (v.SupplierId = s.Id OR v.NormalizedPartner = s.NormalizedName)
      ), 0)
      + ISNULL((
        SELECT SUM(v.Amount)
        FROM VouchersWithSupplier v
        WHERE v.Type = 'thu'
          AND v.VoucherDate >= s.InitialOpeningDate AND v.VoucherDate < @FromDate
          AND (v.SupplierId = s.Id OR v.NormalizedPartner = s.NormalizedName)
      ), 0) AS DauKy,

      -- Phát sinh TĂNG trong kỳ (Tiền hàng Nhập kho [FromDate, ToDate])
      ISNULL((
        SELECT SUM(i.TotalAmount)
        FROM InvoicesWithTotal i
        WHERE i.Type = 'in'
          AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
          AND i.InvDate >= @FromDate AND i.InvDate <= @ToDate
          AND i.InvDate >= s.InitialOpeningDate
          AND (i.SupplierId = s.Id OR i.NormalizedPartner = s.NormalizedName)
      ), 0) AS TangTrongKy,

      -- Phát sinh GIẢM trong kỳ (Phiếu chi trả NCC − phiếu thu NCC hoàn lại [FromDate, ToDate])
      ISNULL((
        SELECT SUM(v.Amount)
        FROM VouchersWithSupplier v
        WHERE v.Type = 'chi'
          AND v.VoucherDate >= @FromDate AND v.VoucherDate <= @ToDate
          AND v.VoucherDate >= s.InitialOpeningDate
          AND (v.SupplierId = s.Id OR v.NormalizedPartner = s.NormalizedName)
      ), 0)
      - ISNULL((
        SELECT SUM(v.Amount)
        FROM VouchersWithSupplier v
        WHERE v.Type = 'thu'
          AND v.VoucherDate >= @FromDate AND v.VoucherDate <= @ToDate
          AND v.VoucherDate >= s.InitialOpeningDate
          AND (v.SupplierId = s.Id OR v.NormalizedPartner = s.NormalizedName)
      ), 0) AS GiamTrongKy,

      -- Ngày phiếu nhập / phiếu chi gần nhất tính đến cuối kỳ
      (
        SELECT CONVERT(VARCHAR(10), MAX(i.InvDate), 120)
        FROM InvoicesWithTotal i
        WHERE ISNULL(i.ApprovalStatus, 'approved') = 'approved'
          AND i.InvDate <= @ToDate
          AND (i.SupplierId = s.Id OR i.NormalizedPartner = s.NormalizedName)
      ) AS LastImportDate,
      (
        SELECT CONVERT(VARCHAR(10), MAX(v.VoucherDate), 120)
        FROM VouchersWithSupplier v
        WHERE v.Type = 'chi'
          AND v.VoucherDate <= @ToDate
          AND (v.SupplierId = s.Id OR v.NormalizedPartner = s.NormalizedName)
      ) AS LastPaymentDate
    FROM CanonicalSuppliers s
    ORDER BY LastImportDate DESC, s.Name ASC
  `;

  const rows = await executeQuery<any>(query, {
    FromDate: { type: sql.Date, value: fromDate },
    ToDate: { type: sql.Date, value: toDate },
  });

  const kw = foldText(keyword.trim());
  // Tìm theo số phiếu (NK-..., PC-...): lấy NCC có chứng từ khớp mã
  const byCode = kw.length >= 3 ? await suppliersByDocCode(keyword.trim()) : null;

  const suppliers: SupplierDebtSummary[] = rows
    .map((r) => {
      const dauKy = Number(r.DauKy) || 0;
      const tangTrongKy = Number(r.TangTrongKy) || 0;
      const giamTrongKy = Number(r.GiamTrongKy) || 0;
      const cuoiKy = dauKy + tangTrongKy - giamTrongKy;

      let status: 'in_debt' | 'settled' | 'overpaid' = 'settled';
      if (cuoiKy > 100) status = 'in_debt';
      else if (cuoiKy < -100) status = 'overpaid';

      return {
        SupplierId: Number(r.SupplierId),
        SupplierName: r.SupplierName || '',
        Phone: r.Phone || '',
        Address: r.Address || '',
        DauKy: Math.round(dauKy),
        TangTrongKy: Math.round(tangTrongKy),
        GiamTrongKy: Math.round(giamTrongKy),
        CuoiKy: Math.round(cuoiKy),
        Status: status,
        InitialOpeningDebt: Number(r.InitialOpeningDebt) || 0,
        InitialOpeningDate: r.InitialOpeningDate !== '2000-01-01' ? r.InitialOpeningDate : undefined,
        LastImportDate: r.LastImportDate || undefined,
        LastPaymentDate: r.LastPaymentDate || undefined,
      };
    })
    .filter((s) => {
      // Exclude suppliers with absolutely 0 transactions
      const hasActivity = s.DauKy !== 0 || s.TangTrongKy !== 0 || s.GiamTrongKy !== 0 || s.CuoiKy !== 0;
      if (!hasActivity) return false;
      if (!kw) return true;
      return (
        foldText(s.SupplierName).includes(kw) ||
        (s.Phone && foldText(s.Phone).includes(kw)) ||
        (!!byCode && (byCode.ids.has(s.SupplierId) || byCode.names.has(s.SupplierName.trim().toLowerCase())))
      );
    });

  // Calculate overall totals
  let totalPayable = 0;
  let totalPurchased = 0;
  let totalPaid = 0;
  let suppliersInDebtCount = 0;

  for (const s of suppliers) {
    if (s.CuoiKy > 0) {
      totalPayable += s.CuoiKy;
      suppliersInDebtCount++;
    }
    totalPurchased += s.TangTrongKy;
    totalPaid += s.GiamTrongKy;
  }

  return {
    suppliers,
    totals: {
      totalPayable: Math.round(totalPayable),
      totalPurchased: Math.round(totalPurchased),
      totalPaid: Math.round(totalPaid),
      suppliersInDebtCount,
    },
  };
}

export async function getSupplierDebtDetail(
  supplierId: number,
  fromDate: string,
  toDate: string
): Promise<SupplierDebtDetailReport | null> {
  // Get supplier info
  const supRows = await executeQuery<any>(
    'SELECT Id, Name, Phone, Address, Note FROM Suppliers WHERE Id = @Id',
    { Id: { type: sql.Int, value: supplierId } }
  );

  let supplierName = '';
  let phone = '';
  let address = '';

  if (supRows.length > 0) {
    supplierName = supRows[0].Name;
    phone = supRows[0].Phone || '';
    address = supRows[0].Address || '';
  } else {
    return null;
  }

  const normalizedName = supplierName.trim().toLowerCase();

  // 1. Get Opening Debt from SupplierDebtOpening if exists
  const openingRow = await executeQuery<any>(
    `SELECT TOP 1 
        ISNULL(OpeningDebt, 0) AS OpeningDebt, 
        CONVERT(VARCHAR(10), OpeningDate, 120) AS OpeningDate, 
        Note 
     FROM SupplierDebtOpening 
     WHERE SupplierId = @SupplierId 
        OR SupplierId IN (
          SELECT Id FROM Suppliers WHERE LOWER(LTRIM(RTRIM(Name))) = @NormalizedName
        )`,
    {
      SupplierId: { type: sql.Int, value: supplierId },
      NormalizedName: { type: sql.NVarChar(255), value: normalizedName },
    }
  );

  const initialOpeningDebt = Number(openingRow[0]?.OpeningDebt) || 0;
  const initialOpeningDate = openingRow[0]?.OpeningDate || '2000-01-01';
  const initialOpeningNote = openingRow[0]?.Note || '';

  // 1. Calculate Beginning Balance (Dư đầu kỳ < fromDate)
  const dauKyQuery = `
    SELECT 
      @InitialOpeningDebt
      + ISNULL((
        SELECT SUM(CASE WHEN d.Subtotal > 0 THEN d.Subtotal ELSE d.Amount * d.Price END)
        FROM Invoices i
        JOIN InvoiceDetails d ON i.Id = d.InvoiceId
        WHERE i.Type = 'in'
          AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
          AND i.InvDate >= @InitialOpeningDate AND i.InvDate < @FromDate
          AND (i.SupplierId = @SupplierId OR LOWER(LTRIM(RTRIM(i.Partner))) = @NormalizedName)
      ), 0)
      - ISNULL((
        SELECT SUM(v.Amount)
        FROM CashVouchers v
        WHERE v.Type = 'chi'
          AND v.VoucherDate >= @InitialOpeningDate AND v.VoucherDate < @FromDate
          AND (v.SupplierId = @SupplierId OR LOWER(LTRIM(RTRIM(v.Partner))) = @NormalizedName)
      ), 0)
      + ISNULL((
        SELECT SUM(v.Amount)
        FROM CashVouchers v
        WHERE v.Type = 'thu'
          AND v.VoucherDate >= @InitialOpeningDate AND v.VoucherDate < @FromDate
          AND (v.SupplierId = @SupplierId OR LOWER(LTRIM(RTRIM(v.Partner))) = @NormalizedName)
      ), 0) AS DauKy
  `;

  const dauKyRes = await executeQuery<any>(dauKyQuery, {
    SupplierId: { type: sql.Int, value: supplierId },
    NormalizedName: { type: sql.NVarChar(255), value: normalizedName },
    FromDate: { type: sql.Date, value: fromDate },
    InitialOpeningDebt: { type: sql.Decimal(18, 2), value: initialOpeningDebt },
    InitialOpeningDate: { type: sql.Date, value: initialOpeningDate },
  });

  const dauKy = Math.round(Number(dauKyRes[0]?.DauKy) || 0);

  // 2. Fetch Invoices in period
  const invoicesQuery = `
    SELECT 
      i.Id,
      i.Type,
      i.InvDate,
      i.Code,
      i.Note,
      ISNULL((
        SELECT SUM(CASE WHEN d.Subtotal > 0 THEN d.Subtotal ELSE d.Amount * d.Price END)
        FROM InvoiceDetails d WHERE d.InvoiceId = i.Id
      ), 0) AS TotalAmount
    FROM Invoices i
    WHERE i.Type = 'in'
      AND i.InvDate >= @FromDate AND i.InvDate <= @ToDate
      AND i.InvDate >= @InitialOpeningDate
      AND (i.SupplierId = @SupplierId OR LOWER(LTRIM(RTRIM(i.Partner))) = @NormalizedName)
      AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
  `;

  const invoicesRes = await executeQuery<any>(invoicesQuery, {
    SupplierId: { type: sql.Int, value: supplierId },
    NormalizedName: { type: sql.NVarChar(255), value: normalizedName },
    FromDate: { type: sql.Date, value: fromDate },
    ToDate: { type: sql.Date, value: toDate },
    InitialOpeningDate: { type: sql.Date, value: initialOpeningDate },
  });

  // 3. Fetch CashVouchers in period
  const vouchersQuery = `
    SELECT 
      v.Id,
      v.Type,
      v.VoucherDate,
      v.Code,
      v.Reason,
      v.Amount
    FROM CashVouchers v
    WHERE v.VoucherDate >= @FromDate AND v.VoucherDate <= @ToDate
      AND v.VoucherDate >= @InitialOpeningDate
      AND (v.SupplierId = @SupplierId OR LOWER(LTRIM(RTRIM(v.Partner))) = @NormalizedName)
  `;

  const vouchersRes = await executeQuery<any>(vouchersQuery, {
    SupplierId: { type: sql.Int, value: supplierId },
    NormalizedName: { type: sql.NVarChar(255), value: normalizedName },
    FromDate: { type: sql.Date, value: fromDate },
    ToDate: { type: sql.Date, value: toDate },
    InitialOpeningDate: { type: sql.Date, value: initialOpeningDate },
  });

  // 4. Combine and Sort all transactions
  interface RawTx {
    id: number | string;
    docKind: 'invoice' | 'voucher';
    docId: number;
    docType: 'nhap_kho' | 'xuat_kho' | 'phieu_chi' | 'phieu_thu';
    docTypeName: string;
    docDate: string;
    docCode: string;
    description: string;
    increase: number;
    decrease: number;
  }

  const rawTxList: RawTx[] = [];

  // Chỉ phiếu nhập kho mới phát sinh công nợ phải trả NCC
  for (const inv of invoicesRes) {
    const amount = Number(inv.TotalAmount) || 0;
    rawTxList.push({
      id: `inv-${inv.Id}`,
      docKind: 'invoice',
      docId: Number(inv.Id),
      docType: 'nhap_kho',
      docTypeName: 'Nhập kho',
      docDate: inv.InvDate ? new Date(inv.InvDate).toISOString().split('T')[0] : '',
      docCode: inv.Code || '',
      description: inv.Note || 'Nhập kho nguyên vật liệu',
      increase: amount,
      decrease: 0,
    });
  }

  for (const vou of vouchersRes) {
    const isChi = vou.Type === 'chi';
    const amount = Number(vou.Amount) || 0;
    rawTxList.push({
      id: `vou-${vou.Id}`,
      docKind: 'voucher',
      docId: Number(vou.Id),
      docType: isChi ? 'phieu_chi' : 'phieu_thu',
      docTypeName: isChi ? 'Phiếu chi' : 'Phiếu thu',
      docDate: vou.VoucherDate ? new Date(vou.VoucherDate).toISOString().split('T')[0] : '',
      docCode: vou.Code || '',
      description: vou.Reason || (isChi ? 'Chi thanh toán tiền hàng' : 'Thu hoàn tiền NCC'),
      increase: isChi ? 0 : amount,
      decrease: isChi ? amount : 0,
    });
  }

  // Sort chronologically: Date ASC, then Code ASC
  rawTxList.sort((a, b) => {
    if (a.docDate !== b.docDate) return a.docDate.localeCompare(b.docDate);
    return a.docCode.localeCompare(b.docCode);
  });

  // Calculate Running Balance
  let running = dauKy;
  let totalIncrease = 0;
  let totalDecrease = 0;

  const transactions: SupplierDebtTransaction[] = rawTxList.map((t) => {
    running = running + t.increase - t.decrease;
    totalIncrease += t.increase;
    totalDecrease += t.decrease;

    return {
      Id: t.id,
      DocKind: t.docKind,
      DocId: t.docId,
      DocType: t.docType,
      DocTypeName: t.docTypeName,
      DocDate: t.docDate,
      DocCode: t.docCode,
      Description: t.description,
      AmountIncrease: Math.round(t.increase),
      AmountDecrease: Math.round(t.decrease),
      RunningBalance: Math.round(running),
    };
  });

  return {
    SupplierId: supplierId,
    SupplierName: supplierName,
    Phone: phone,
    Address: address,
    FromDate: fromDate,
    ToDate: toDate,
    DauKy: dauKy,
    TangTrongKy: Math.round(totalIncrease),
    GiamTrongKy: Math.round(totalDecrease),
    CuoiKy: Math.round(running),
    InitialOpeningDebt: initialOpeningDebt,
    InitialOpeningDate: initialOpeningDate !== '2000-01-01' ? initialOpeningDate : undefined,
    InitialOpeningNote: initialOpeningNote || undefined,
    Transactions: transactions,
  };
}

export async function getSupplierOpeningDebts(): Promise<SupplierOpeningDebtItem[]> {
  const query = `
    SELECT 
      s.Id AS SupplierId,
      s.Name AS SupplierName,
      s.Phone,
      s.Address,
      ISNULL(o.OpeningDebt, 0) AS OpeningDebt,
      ISNULL(CONVERT(VARCHAR(10), o.OpeningDate, 120), '2026-01-01') AS OpeningDate,
      o.Note,
      CONVERT(VARCHAR(19), o.UpdatedAt, 120) AS UpdatedAt,
      o.UpdatedBy
    FROM Suppliers s
    LEFT JOIN SupplierDebtOpening o ON o.SupplierId = s.Id
    WHERE s.IsActive = 1
    ORDER BY s.Name ASC
  `;
  const rows = await executeQuery<any>(query);
  return rows.map((r) => ({
    SupplierId: Number(r.SupplierId),
    SupplierName: r.SupplierName || '',
    Phone: r.Phone || '',
    Address: r.Address || '',
    OpeningDebt: Number(r.OpeningDebt) || 0,
    OpeningDate: r.OpeningDate || '2026-01-01',
    Note: r.Note || '',
    UpdatedAt: r.UpdatedAt || undefined,
    UpdatedBy: r.UpdatedBy || undefined,
  }));
}

export async function saveSupplierOpeningDebt(
  supplierId: number,
  openingDebt: number,
  openingDate: string = '2026-01-01',
  note: string = '',
  currentUser: string = 'system'
): Promise<void> {
  const query = `
    MERGE SupplierDebtOpening AS target
    USING (SELECT @SupplierId AS SupplierId) AS source
    ON (target.SupplierId = source.SupplierId)
    WHEN MATCHED THEN
      UPDATE SET 
        OpeningDebt = @OpeningDebt,
        OpeningDate = @OpeningDate,
        Note = @Note,
        UpdatedBy = @UpdatedBy,
        UpdatedAt = GETDATE()
    WHEN NOT MATCHED THEN
      INSERT (SupplierId, OpeningDate, OpeningDebt, Note, CreatedBy, CreatedAt, UpdatedBy, UpdatedAt)
      VALUES (@SupplierId, @OpeningDate, @OpeningDebt, @Note, @UpdatedBy, GETDATE(), @UpdatedBy, GETDATE());
  `;

  await executeNonQuery(query, {
    SupplierId: { type: sql.Int, value: supplierId },
    OpeningDebt: { type: sql.Decimal(18, 2), value: openingDebt },
    OpeningDate: { type: sql.Date, value: openingDate },
    Note: { type: sql.NVarChar(500), value: note || null },
    UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
  });

  await logAudit(
    currentUser,
    currentUser,
    'UPDATE_OPENING_DEBT',
    'SupplierDebtOpening',
    String(supplierId),
    `Khai báo số dư đầu kỳ công nợ NCC ID ${supplierId}: ${ceilMoney(openingDebt).toLocaleString('vi-VN')} đ (Ngày: ${openingDate})`
  );
}

export async function saveBulkSupplierOpeningDebts(
  items: { supplierId: number; openingDebt: number; openingDate: string; note?: string }[],
  currentUser: string = 'system'
): Promise<void> {
  for (const item of items) {
    await saveSupplierOpeningDebt(
      item.supplierId,
      item.openingDebt,
      item.openingDate || '2026-01-01',
      item.note || '',
      currentUser
    );
  }
}

// ─── Chứng từ chưa gắn nhà cung cấp ─────────────────────────────────────────
// Sổ công nợ chỉ nhận phiếu có SupplierId hoặc tên đối tác TRÙNG KHÍT tên NCC trong danh mục.
// Phiếu ghi tên lệch (vd thiếu "( CÓ VAT)") bị bỏ ra ngoài công nợ mà không ai biết → liệt kê để gắn lại.

export interface UnlinkedDebtDoc {
  Kind: 'invoice' | 'voucher';
  Id: number;
  Code: string;
  DocDate: string;
  DocType: string; // 'in' | 'chi' | 'thu'
  Partner: string;
  Amount: number;
  Description: string;
  Suggestions: { Id: number; Name: string }[];
}

/** Bỏ dấu, ký tự đặc biệt và cụm "(có VAT)/(k VAT)" để so tên NCC. */
function supplierKey(name: string): string {
  return normalizeProductName(name)
    .replace(/\b(co|k|ko|khong)\s+vat\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function suggestSuppliers(partner: string, suppliers: { Id: number; Name: string }[]) {
  const key = supplierKey(partner);
  if (!key) return [];
  const exact = suppliers.filter((s) => supplierKey(s.Name) === key);
  if (exact.length) return exact.slice(0, 3);
  const prefix = suppliers.filter((s) => {
    const k = supplierKey(s.Name);
    return k.startsWith(key + ' ') || key.startsWith(k + ' ');
  });
  if (prefix.length) return prefix.slice(0, 3);
  return suggestProducts(partner, suppliers, 3, 0.5).map((x) => x.item);
}

export async function getUnlinkedDebtDocs(): Promise<UnlinkedDebtDoc[]> {
  const notMatched = (alias: string) => `NOT EXISTS (
      SELECT 1 FROM Suppliers s WHERE s.IsActive = 1
        AND (s.Id = ${alias}.SupplierId OR LOWER(LTRIM(RTRIM(s.Name))) = LOWER(LTRIM(RTRIM(${alias}.Partner))))
    )`;
  const rows = await executeQuery<any>(
    `SELECT 'invoice' AS Kind, i.Id, i.Code, CONVERT(VARCHAR(10), i.InvDate, 120) AS DocDate, i.Type AS DocType,
            ISNULL(i.Partner, '') AS Partner, ISNULL(i.Note, '') AS Description,
            ISNULL((SELECT SUM(CASE WHEN d.Subtotal > 0 THEN d.Subtotal ELSE d.Amount * d.Price END)
                    FROM InvoiceDetails d WHERE d.InvoiceId = i.Id), 0) AS Amount
       FROM Invoices i
      WHERE i.Type = 'in' AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
        AND ${notMatched('i')}
     UNION ALL
     SELECT 'voucher', v.Id, v.Code, CONVERT(VARCHAR(10), v.VoucherDate, 120), v.Type,
            ISNULL(v.Partner, ''), ISNULL(v.Reason, ''), v.Amount
       FROM CashVouchers v
      WHERE v.Type IN ('chi', 'thu')
        AND EXISTS (SELECT 1 FROM CashVoucherDetails cd WHERE cd.VoucherId = v.Id
                      AND ((v.Type = 'chi' AND cd.DebitAccount LIKE '331%') OR (v.Type = 'thu' AND cd.CreditAccount LIKE '331%')))
        AND ${notMatched('v')}
     ORDER BY DocDate DESC, Code DESC`
  );
  if (!rows.length) return [];
  const suppliers = await executeQuery<{ Id: number; Name: string }>(
    'SELECT Id, LTRIM(RTRIM(Name)) AS Name FROM Suppliers WHERE IsActive = 1'
  );
  return rows.map((r) => ({
    Kind: r.Kind,
    Id: Number(r.Id),
    Code: r.Code || '',
    DocDate: r.DocDate || '',
    DocType: r.DocType || '',
    Partner: r.Partner || '',
    Amount: Number(r.Amount) || 0,
    Description: r.Description || '',
    Suggestions: suggestSuppliers(r.Partner || '', suppliers).map((s) => ({ Id: Number(s.Id), Name: s.Name })),
  }));
}

/**
 * Gắn phiếu nhập / phiếu thu-chi vào NCC trong danh mục: ghi SupplierId + đổi tên đối tác theo tên NCC.
 * Không đổi số tiền, hàng hoá, tồn kho. Chặn khi kỳ đã khoá sổ.
 */
export async function linkDebtDocToSupplier(
  kind: 'invoice' | 'voucher',
  id: number,
  supplierId: number,
  userName: string
): Promise<{ code: string; oldPartner: string; newPartner: string }> {
  const sup = (
    await executeQuery<{ Id: number; Name: string }>(
      'SELECT Id, LTRIM(RTRIM(Name)) AS Name FROM Suppliers WHERE Id = @Id AND IsActive = 1',
      { Id: { type: sql.Int, value: supplierId } }
    )
  )[0];
  if (!sup) throw new Error('Nhà cung cấp không tồn tại hoặc đã ngừng dùng');

  const table = kind === 'invoice' ? 'Invoices' : 'CashVouchers';
  const dateCol = kind === 'invoice' ? 'InvDate' : 'VoucherDate';
  const doc = (
    await executeQuery<any>(
      `SELECT Id, Code, Partner, CONVERT(VARCHAR(10), ${dateCol}, 120) AS DocDate FROM ${table} WHERE Id = @Id`,
      { Id: { type: sql.Int, value: id } }
    )
  )[0];
  if (!doc) throw new Error('Không tìm thấy chứng từ');
  if (await isDateLocked(doc.DocDate)) {
    throw new Error(`Kỳ của chứng từ ${doc.Code} đã khoá sổ — mở khoá sổ trước khi gắn nhà cung cấp`);
  }

  await executeNonQuery(`UPDATE ${table} SET SupplierId = @SupplierId, Partner = @Partner WHERE Id = @Id`, {
    Id: { type: sql.Int, value: id },
    SupplierId: { type: sql.Int, value: sup.Id },
    Partner: { type: sql.NVarChar(255), value: sup.Name },
  });
  await logAudit(
    userName,
    userName,
    'UPDATE',
    kind === 'invoice' ? 'Invoice' : 'CashVoucher',
    String(id),
    `Gắn nhà cung cấp cho ${doc.Code}: "${doc.Partner || ''}" → "${sup.Name}" (Sổ công nợ NCC)`
  );
  return { code: doc.Code, oldPartner: doc.Partner || '', newPartner: sup.Name };
}

/** NCC (Id + tên chuẩn hoá) có chứng từ khớp mã đang tìm — để ô tìm kiếm Sổ công nợ tìm được theo số phiếu. */
async function suppliersByDocCode(kw: string): Promise<{ ids: Set<number>; names: Set<string> }> {
  const rows = await executeQuery<{ SupplierId: number | null; Partner: string | null }>(
    `SELECT SupplierId, Partner FROM Invoices WHERE Type = 'in' AND Code ${AI_LIKE} @Kw
     UNION
     SELECT SupplierId, Partner FROM CashVouchers WHERE Code ${AI_LIKE} @Kw`,
    { Kw: { type: sql.NVarChar(100), value: `%${kw}%` } }
  );
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const r of rows) {
    if (r.SupplierId) ids.add(Number(r.SupplierId));
    if (r.Partner?.trim()) names.add(r.Partner.trim().toLowerCase());
  }
  return { ids, names };
}
