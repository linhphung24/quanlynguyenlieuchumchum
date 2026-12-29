/**
 * Ca bán hàng POS: mở ca, chốt ca, báo cáo chốt ca (chi két = phiếu chi bán hàng lập trên app).
 *
 * Quy tắc:
 * - Đơn thuộc ca ĐANG MỞ lúc THANH TOÁN (pay route + webhook gán `PosOrders.ShiftId` khi thanh toán),
 *   không phải ca lúc tạo đơn → tiền nằm trong két ca nào thì tính cho ca đó.
 * - Doanh thu ca luôn tính lại từ PosOrders (không cộng dồn bộ đếm). Khi chốt, số liệu được lưu vào
 *   PosShifts để phiếu bàn giao in lại đúng như lúc chốt.
 * - Thu/chi tiền mặt trong ca: PosShiftCashMovements (dữ liệu cũ — web không còn lập thu/chi két)
 *   + phiếu chi bán hàng PosExpenseVouchers (lập trên app, xem lib/pos/expenseVouchers.ts; phiếu "Đã huỷ" không tính).
 *   PosShifts.TotalPaidIn/TotalPaidOut = tổng 2 nguồn này.
 */
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { ensurePosOrderSchema } from '@/lib/posOrderSchema';
import { ensureStoreColumns } from '@/lib/stores';

/** TransactionRef của đơn chuyển khoản do thu ngân bấm "Xác nhận thủ công" (không có giao dịch ngân hàng đối chiếu). */
export const MANUAL_TRANSFER_REF = 'Thu ngân xác nhận thủ công';

export const DENOMINATIONS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000] as const;

let schemaReady: Promise<void> | null = null;

export function ensureShiftSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await executeNonQuery(`
        IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PosShiftCashMovements')
        BEGIN
          CREATE TABLE PosShiftCashMovements (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            ShiftId INT NOT NULL FOREIGN KEY REFERENCES PosShifts(Id),
            Type NVARCHAR(10) NOT NULL CHECK (Type IN ('in', 'out')),
            Amount DECIMAL(18,2) NOT NULL,
            Reason NVARCHAR(255) NOT NULL,
            CreatedBy NVARCHAR(100) NOT NULL DEFAULT '',
            CreatedAt DATETIME2 NOT NULL DEFAULT GETDATE()
          );
          CREATE INDEX IX_PosShiftCashMovements_Shift ON PosShiftCashMovements(ShiftId);
        END;
        IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'PosExpenseVouchers')
        BEGIN
          CREATE TABLE PosExpenseVouchers (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            Code NVARCHAR(30) NOT NULL,
            ShiftId INT NULL FOREIGN KEY REFERENCES PosShifts(Id),
            Amount DECIMAL(18,2) NOT NULL,
            Payee NVARCHAR(255) NOT NULL DEFAULT '',
            Content NVARCHAR(500) NOT NULL,
            Note NVARCHAR(MAX) NULL,
            GoodsPhotos NVARCHAR(MAX) NULL,
            ReceiptPhotos NVARCHAR(MAX) NULL,
            Status NVARCHAR(20) NOT NULL DEFAULT 'pending',
            CreatedBy NVARCHAR(100) NOT NULL DEFAULT '',
            CreatedAt DATETIME2 NOT NULL DEFAULT GETDATE(),
            ReviewedBy NVARCHAR(100) NULL,
            ReviewedAt DATETIME2 NULL,
            ReviewNote NVARCHAR(500) NULL,
            CashVoucherId INT NULL
          );
          CREATE UNIQUE INDEX UX_PosExpenseVouchers_Code ON PosExpenseVouchers(Code);
          CREATE INDEX IX_PosExpenseVouchers_Shift ON PosExpenseVouchers(ShiftId);
          CREATE INDEX IX_PosExpenseVouchers_Status ON PosExpenseVouchers(Status, CreatedAt);
        END;
        IF COL_LENGTH('PosShifts', 'ClosedBy') IS NULL
          ALTER TABLE PosShifts ADD ClosedBy NVARCHAR(100) NULL;
        IF COL_LENGTH('PosShifts', 'ClosingDenominations') IS NULL
          ALTER TABLE PosShifts ADD ClosingDenominations NVARCHAR(MAX) NULL;
        IF COL_LENGTH('PosShifts', 'OpeningNotes') IS NULL
          ALTER TABLE PosShifts ADD OpeningNotes NVARCHAR(MAX) NULL;
        IF COL_LENGTH('PosShifts', 'ClosingTransferActual') IS NULL
          ALTER TABLE PosShifts ADD ClosingTransferActual DECIMAL(18,2) NULL;
        IF COL_LENGTH('PosShifts', 'TransferDifference') IS NULL
          ALTER TABLE PosShifts ADD TransferDifference DECIMAL(18,2) NULL;
      `);
      await ensurePosOrderSchema();
      // Mỗi cửa hàng chỉ 1 ca mở (index UX_PosShifts_OpenStore thay UX_PosShifts_Open cũ) — lib/stores.ts
      await ensureStoreColumns('PosShifts', 'PosShiftsIndex', 'PosFloors', 'PosOrders');
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

const num = (v: unknown) => Number(v) || 0;

const storeParam = (storeId: number) => ({ St: { type: sql.Int, value: Number(storeId) || 1 } });

/** Ca đang mở của 1 cửa hàng (mỗi cửa hàng 1 ca riêng, 1 két riêng). */
export async function getOpenShift(storeId: number): Promise<any | null> {
  await ensureShiftSchema();
  const rows = await executeQuery<any>(
    `SELECT TOP 1 * FROM PosShifts WHERE Status = 'open' AND StoreId = @St ORDER BY Id DESC`,
    storeParam(storeId)
  );
  return rows[0] || null;
}

export async function getOpenShiftId(storeId: number): Promise<number | null> {
  await ensureShiftSchema();
  const id = await executeScalar<number>(
    `SELECT TOP 1 Id FROM PosShifts WHERE Status = 'open' AND StoreId = @St ORDER BY Id DESC`,
    storeParam(storeId)
  );
  return id ? Number(id) : null;
}

export interface ShiftStats {
  TotalOrders: number;
  CancelledOrders: number;
  CancelledAmount: number;
  CashSales: number;
  QRSales: number;
  OtherSales: number;
  TotalSales: number;
  DiscountTotal: number;
  PaidIn: number;
  PaidOut: number;
  QROrders: number;
  /** Đơn chuyển khoản KHÔNG có giao dịch ngân hàng tự xác nhận (thu ngân bấm tay / đổi sang CK khi sửa đơn) */
  ManualQROrders: number;
  ManualQRAmount: number;
  EditedOrders: number;
}

/** Số liệu ca tính trực tiếp từ đơn + thu/chi trong ca. */
export async function computeShiftStats(shiftId: number): Promise<ShiftStats> {
  const P = { ShiftId: { type: sql.Int, value: shiftId } };
  const [o] = await executeQuery<any>(
    `SELECT
       COUNT(CASE WHEN OrderStatus = 'completed' THEN 1 END) AS TotalOrders,
       COUNT(CASE WHEN OrderStatus = 'cancelled' THEN 1 END) AS CancelledOrders,
       ISNULL(SUM(CASE WHEN OrderStatus = 'cancelled' THEN FinalAmount END), 0) AS CancelledAmount,
       ISNULL(SUM(CASE WHEN OrderStatus = 'completed' AND PaymentMethod = 'cash' THEN FinalAmount END), 0) AS CashSales,
       ISNULL(SUM(CASE WHEN OrderStatus = 'completed' AND PaymentMethod = 'qr_transfer' THEN FinalAmount END), 0) AS QRSales,
       ISNULL(SUM(CASE WHEN OrderStatus = 'completed' AND ISNULL(PaymentMethod, '') NOT IN ('cash', 'qr_transfer') THEN FinalAmount END), 0) AS OtherSales,
       ISNULL(SUM(CASE WHEN OrderStatus = 'completed' THEN FinalAmount END), 0) AS TotalSales,
       ISNULL(SUM(CASE WHEN OrderStatus = 'completed' THEN DiscountAmount END), 0) AS DiscountTotal,
       COUNT(CASE WHEN OrderStatus = 'completed' AND PaymentMethod = 'qr_transfer' THEN 1 END) AS QROrders,
       COUNT(CASE WHEN OrderStatus = 'completed' AND PaymentMethod = 'qr_transfer' AND ${MANUAL_REF_SQL} THEN 1 END) AS ManualQROrders,
       ISNULL(SUM(CASE WHEN OrderStatus = 'completed' AND PaymentMethod = 'qr_transfer' AND ${MANUAL_REF_SQL} THEN FinalAmount END), 0) AS ManualQRAmount,
       COUNT(CASE WHEN OrderStatus = 'completed' AND ISNULL(EditCount, 0) > 0 THEN 1 END) AS EditedOrders
     FROM PosOrders WHERE ShiftId = @ShiftId`,
    P
  );
  const [m] = await executeQuery<any>(
    `SELECT
       ISNULL((SELECT SUM(Amount) FROM PosShiftCashMovements WHERE ShiftId = @ShiftId AND Type = 'in'), 0) AS PaidIn,
       ISNULL((SELECT SUM(Amount) FROM PosShiftCashMovements WHERE ShiftId = @ShiftId AND Type = 'out'), 0)
       + ${EXPENSE_SUM_SQL('@ShiftId')} AS PaidOut`,
    P
  );
  return {
    TotalOrders: num(o?.TotalOrders),
    CancelledOrders: num(o?.CancelledOrders),
    CancelledAmount: num(o?.CancelledAmount),
    CashSales: num(o?.CashSales),
    QRSales: num(o?.QRSales),
    OtherSales: num(o?.OtherSales),
    TotalSales: num(o?.TotalSales),
    DiscountTotal: num(o?.DiscountTotal),
    PaidIn: num(m?.PaidIn),
    PaidOut: num(m?.PaidOut),
    QROrders: num(o?.QROrders),
    ManualQROrders: num(o?.ManualQROrders),
    ManualQRAmount: num(o?.ManualQRAmount),
    EditedOrders: num(o?.EditedOrders),
  };
}

const MANUAL_REF_SQL = `(TransactionRef IS NULL OR TransactionRef = '' OR TransactionRef = N'${MANUAL_TRANSFER_REF}' OR TransactionRef LIKE N'Sửa đơn%')`;

/** Đơn đã thanh toán của ca (danh sách đối soát + sửa đơn). */
export async function getShiftOrders(shiftId: number): Promise<any[]> {
  return executeQuery<any>(
    `SELECT Id, OrderCode, TableName, CustomerName, PaymentMethod, FinalAmount, CashReceived, CashChange,
            TransactionRef, PaidAt, ISNULL(EditCount, 0) AS EditCount, LastEditedBy, LastEditedAt,
            CASE WHEN PaymentMethod = 'qr_transfer' AND ${MANUAL_REF_SQL} THEN 1 ELSE 0 END AS ManualTransfer
     FROM PosOrders
     WHERE ShiftId = @ShiftId AND OrderStatus = 'completed'
     ORDER BY PaidAt DESC, Id DESC`,
    { ShiftId: { type: sql.Int, value: shiftId } }
  );
}

/**
 * Ca ĐÃ CHỐT có đơn vừa bị sửa → tính lại doanh thu đã lưu + chênh lệch két / chuyển khoản theo số thực tế đã đếm lúc chốt.
 */
export async function refreshClosedShiftTotals(shiftId: number): Promise<void> {
  const [shift] = await executeQuery<any>(`SELECT * FROM PosShifts WHERE Id = @Id AND Status = 'closed'`, {
    Id: { type: sql.Int, value: shiftId },
  });
  if (!shift) return;
  const st = await computeShiftStats(shiftId);
  const expected = expectedCashOf(shift.OpeningCash, st.CashSales, st.PaidIn, st.PaidOut);
  const cashDiff = shift.ClosingCashActual === null || shift.ClosingCashActual === undefined ? null : num(shift.ClosingCashActual) - expected;
  const transferDiff =
    shift.ClosingTransferActual === null || shift.ClosingTransferActual === undefined ? null : num(shift.ClosingTransferActual) - st.QRSales;
  await executeNonQuery(
    `UPDATE PosShifts SET TotalCashSales = @Cash, TotalQRSales = @QR, TotalOtherSales = @Other,
       CashDifference = @CashDiff, TransferDifference = @TrDiff
     WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: shiftId },
      Cash: { type: sql.Decimal(18, 2), value: st.CashSales },
      QR: { type: sql.Decimal(18, 2), value: st.QRSales },
      Other: { type: sql.Decimal(18, 2), value: st.OtherSales },
      CashDiff: { type: sql.Decimal(18, 2), value: cashDiff },
      TrDiff: { type: sql.Decimal(18, 2), value: transferDiff },
    }
  );
}

export function expectedCashOf(openingCash: number, cashSales: number, paidIn: number, paidOut: number) {
  return num(openingCash) + num(cashSales) + num(paidIn) - num(paidOut);
}

/** Đơn còn đang phục vụ, chưa thanh toán (cảnh báo trước khi chốt ca). */
export async function getPendingOrders(storeId: number): Promise<any[]> {
  return executeQuery<any>(
    `SELECT TOP 50 Id, OrderCode, TableName, FinalAmount, CreatedAt
     FROM PosOrders
     WHERE OrderStatus = 'serving' AND PaymentStatus = 'unpaid' AND FinalAmount > 0 AND StoreId = @St
     ORDER BY Id ASC`,
    storeParam(storeId)
  );
}

/**
 * Huỷ 1 đơn treo (chưa thanh toán) — chỉ admin gọi (kiểm tra ở route).
 * "Giành" bằng WHERE PaymentStatus='unpaid' → không bao giờ huỷ đơn đã thu tiền. Trả bàn nếu bàn còn trỏ vào đơn.
 */
export async function cancelPendingOrder(orderId: number, storeId: number): Promise<{ OrderCode: string; TableName: string | null; FinalAmount: number }> {
  const [o] = await executeQuery<any>(
    `SELECT Id, OrderCode, TableId, TableName, FinalAmount, PaymentStatus, OrderStatus, StoreId FROM PosOrders WHERE Id = @Id`,
    { Id: { type: sql.Int, value: orderId } }
  );
  if (!o || Number(o.StoreId) !== storeId) throw new ShiftError('Không tìm thấy đơn', 404);
  if (o.PaymentStatus === 'paid') throw new ShiftError('Đơn đã thanh toán, không huỷ được', 400);
  if (o.OrderStatus === 'cancelled') throw new ShiftError('Đơn đã được huỷ trước đó', 400);
  const done = await executeQuery<any>(
    `UPDATE PosOrders SET OrderStatus = 'cancelled', PaymentStatus = 'cancelled', UpdatedAt = GETDATE()
     OUTPUT INSERTED.Id
     WHERE Id = @Id AND PaymentStatus = 'unpaid' AND OrderStatus <> 'cancelled'`,
    { Id: { type: sql.Int, value: orderId } }
  );
  if (done.length === 0) throw new ShiftError('Đơn vừa thay đổi trạng thái — tải lại trang', 409);
  await executeQuery<any>(
    `UPDATE PosTables SET Status = 'available', CurrentOrderId = NULL OUTPUT INSERTED.Id WHERE CurrentOrderId = @Id`,
    { Id: { type: sql.Int, value: orderId } }
  );
  return { OrderCode: o.OrderCode, TableName: o.TableName || null, FinalAmount: Number(o.FinalAmount) || 0 };
}

/** Số đơn đã thanh toán hôm nay khi không có ca nào mở (không thuộc ca nào). */
export async function countPaidOutsideShiftToday(storeId: number): Promise<{ count: number; amount: number }> {
  const [r] = await executeQuery<any>(
    `SELECT COUNT(*) AS Cnt, ISNULL(SUM(FinalAmount), 0) AS Amount
     FROM PosOrders
     WHERE ShiftId IS NULL AND OrderStatus = 'completed' AND StoreId = @St
       AND PaidAt >= CAST(GETDATE() AS DATE)`,
    storeParam(storeId)
  );
  return { count: num(r?.Cnt), amount: num(r?.Amount) };
}

/** Tổng phiếu chi bán hàng (chưa huỷ) của 1 ca — biểu thức SQL. */
const EXPENSE_SUM_SQL = (shiftIdExpr: string) =>
  `ISNULL((SELECT SUM(Amount) FROM PosExpenseVouchers WHERE ShiftId = ${shiftIdExpr} AND Status <> 'cancelled'), 0)`;

/**
 * Các khoản thu/chi két của ca: dòng cũ PosShiftCashMovements (Source 'cash') + phiếu chi bán hàng (Source 'expense',
 * kèm Code / Status duyệt). Phiếu đã huỷ không liệt kê.
 */
export async function getMovements(shiftId: number): Promise<any[]> {
  const rows = await executeQuery<any>(
    `SELECT Id, Type, Amount, Reason, CreatedBy, CreatedAt, 'cash' AS Source,
            CAST(NULL AS NVARCHAR(30)) AS Code, CAST(NULL AS NVARCHAR(20)) AS Status, CAST(NULL AS NVARCHAR(255)) AS Payee
     FROM PosShiftCashMovements WHERE ShiftId = @ShiftId
     UNION ALL
     SELECT Id, 'out', Amount, Content, CreatedBy, CreatedAt, 'expense', Code, Status, Payee
     FROM PosExpenseVouchers WHERE ShiftId = @ShiftId AND Status <> 'cancelled'
     ORDER BY CreatedAt ASC`,
    { ShiftId: { type: sql.Int, value: shiftId } }
  );
  return rows.map((r) => (r.Source === 'expense' ? { ...r, Reason: `${r.Code} · ${r.Reason}` } : r));
}

export class ShiftError extends Error {
  constructor(message: string, public status = 400, public data?: Record<string, unknown>) {
    super(message);
  }
}

/** Tiền mặt thực tế ca trước (gợi ý tiền đầu ca). */
export async function getLastClosingCash(storeId: number): Promise<number | null> {
  const v = await executeScalar<number>(
    `SELECT TOP 1 ClosingCashActual FROM PosShifts WHERE Status = 'closed' AND ClosingCashActual IS NOT NULL AND StoreId = @St ORDER BY Id DESC`,
    storeParam(storeId)
  );
  return v === null || v === undefined ? null : num(v);
}

export async function openShift(opts: {
  /** Cửa hàng mở ca (mỗi cửa hàng 1 ca riêng) */
  storeId: number;
  openingCash: number;
  cashierId: number;
  cashierName: string;
  notes: string;
}): Promise<any> {
  const openingCash = Math.round(num(opts.openingCash));
  if (openingCash < 0) throw new ShiftError('Tiền đầu ca không hợp lệ');
  if (await getOpenShiftId(opts.storeId)) {
    throw new ShiftError('Cửa hàng này đang có một ca đang mở. Vui lòng chốt ca cũ trước khi mở ca mới.');
  }

  // Mã ca SHIFT-YYYYMMDD-XX theo giờ SQL Server (cùng nguồn với OpenedAt). Thử lại khi trùng mã / trùng ca mở.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rows = await executeQuery<any>(
        `DECLARE @Prefix NVARCHAR(20) = 'SHIFT-' + CONVERT(CHAR(8), GETDATE(), 112);
         DECLARE @Seq INT = ISNULL((
           SELECT MAX(TRY_CAST(RIGHT(ShiftCode, LEN(ShiftCode) - LEN(@Prefix) - 1) AS INT))
           FROM PosShifts WHERE ShiftCode LIKE @Prefix + '-%'), 0) + 1;
         INSERT INTO PosShifts (
           ShiftCode, CashierId, CashierName, OpenedAt, OpeningCash,
           TotalCashSales, TotalQRSales, TotalOtherSales, TotalPaidIn, TotalPaidOut,
           Status, Notes, OpeningNotes, StoreId
         )
         OUTPUT INSERTED.*
         VALUES (
           @Prefix + '-' + RIGHT('0' + CAST(@Seq AS VARCHAR(10)), CASE WHEN @Seq < 100 THEN 2 ELSE LEN(@Seq) END),
           @CashierId, @CashierName, GETDATE(), @OpeningCash,
           0, 0, 0, 0, 0, 'open', NULL, @Notes, @St
         )`,
        {
          ...storeParam(opts.storeId),
          CashierId: { type: sql.Int, value: opts.cashierId },
          CashierName: { type: sql.NVarChar(100), value: opts.cashierName.slice(0, 100) },
          OpeningCash: { type: sql.Decimal(18, 2), value: openingCash },
          Notes: { type: sql.NVarChar(sql.MAX), value: opts.notes || null },
        }
      );
      return rows[0];
    } catch (e: any) {
      const code = e?.number ?? e?.originalError?.info?.number;
      if (code === 2601 || code === 2627) {
        if (await getOpenShiftId(opts.storeId)) {
          throw new ShiftError('Một máy khác vừa mở ca. Vui lòng tải lại trang.');
        }
        continue; // trùng mã ca → sinh lại
      }
      throw e;
    }
  }
  throw new ShiftError('Không sinh được mã ca, vui lòng thử lại', 500);
}

export async function closeShift(opts: {
  /** Cửa hàng chốt ca */
  storeId: number;
  denominations: Record<string, number> | null;
  closingCashActual: number;
  /** Tiền chuyển khoản thực nhận theo app / sao kê ngân hàng (null = không đối soát) */
  transferActual?: number | null;
  notes: string;
  user: string;
  confirmPending: boolean;
}): Promise<{ shiftId: number; difference: number; transferDifference: number | null }> {
  const shift = await getOpenShift(opts.storeId);
  if (!shift) throw new ShiftError('Không có ca bán hàng nào đang mở');

  if (!opts.confirmPending) {
    const pending = await getPendingOrders(opts.storeId);
    if (pending.length > 0) {
      throw new ShiftError(`Còn ${pending.length} đơn chưa thanh toán`, 409, { pendingOrders: pending });
    }
  }

  // Bảng kê mệnh giá (nếu có) là nguồn của tiền thực tế → server tự cộng lại, không tin số client gửi
  let denoms: Record<string, number> | null = null;
  let actual = Math.round(num(opts.closingCashActual));
  if (opts.denominations && typeof opts.denominations === 'object') {
    denoms = {};
    actual = 0;
    for (const d of DENOMINATIONS) {
      const cnt = Math.max(0, Math.floor(num(opts.denominations[String(d)])));
      if (cnt > 0) {
        denoms[String(d)] = cnt;
        actual += d * cnt;
      }
    }
  }
  if (actual < 0) throw new ShiftError('Tiền thực tế không hợp lệ');

  const st = await computeShiftStats(shift.Id);
  const expected = expectedCashOf(shift.OpeningCash, st.CashSales, st.PaidIn, st.PaidOut);
  const difference = actual - expected;

  let transferActual: number | null = null;
  if (opts.transferActual !== undefined && opts.transferActual !== null && String(opts.transferActual) !== '') {
    transferActual = Math.round(num(opts.transferActual));
    if (transferActual < 0) throw new ShiftError('Tiền chuyển khoản thực nhận không hợp lệ');
  }
  const transferDifference = transferActual === null ? null : transferActual - st.QRSales;

  const affected = await executeNonQuery(
    `UPDATE PosShifts SET
       ClosedAt = GETDATE(),
       ClosedBy = @ClosedBy,
       ClosingCashActual = @Actual,
       ClosingDenominations = @Denoms,
       TotalCashSales = @Cash,
       TotalQRSales = @QR,
       TotalOtherSales = @Other,
       TotalPaidIn = @PaidIn,
       TotalPaidOut = @PaidOut,
       CashDifference = @Diff,
       ClosingTransferActual = @TrActual,
       TransferDifference = @TrDiff,
       Status = 'closed',
       Notes = @Notes
     WHERE Id = @Id AND Status = 'open'`,
    {
      Id: { type: sql.Int, value: shift.Id },
      ClosedBy: { type: sql.NVarChar(100), value: opts.user.slice(0, 100) },
      Actual: { type: sql.Decimal(18, 2), value: actual },
      Denoms: { type: sql.NVarChar(sql.MAX), value: denoms ? JSON.stringify(denoms) : null },
      Cash: { type: sql.Decimal(18, 2), value: st.CashSales },
      QR: { type: sql.Decimal(18, 2), value: st.QRSales },
      Other: { type: sql.Decimal(18, 2), value: st.OtherSales },
      PaidIn: { type: sql.Decimal(18, 2), value: st.PaidIn },
      PaidOut: { type: sql.Decimal(18, 2), value: st.PaidOut },
      Diff: { type: sql.Decimal(18, 2), value: difference },
      TrActual: { type: sql.Decimal(18, 2), value: transferActual },
      TrDiff: { type: sql.Decimal(18, 2), value: transferDifference },
      Notes: { type: sql.NVarChar(sql.MAX), value: opts.notes || null },
    }
  );
  if (!affected) throw new ShiftError('Ca đã được chốt từ máy khác', 409);
  return { shiftId: shift.Id, difference, transferDifference };
}

/** Báo cáo chốt ca (Z-Report). Ca đã chốt: tiền lấy theo số đã lưu lúc chốt. Ca đang mở: tính trực tiếp. */
export async function buildShiftReport(shiftId: number) {
  const [shift] = await executeQuery<any>(`SELECT * FROM PosShifts WHERE Id = @Id`, {
    Id: { type: sql.Int, value: shiftId },
  });
  if (!shift) return null;

  const live = await computeShiftStats(shiftId);
  const closed = shift.Status === 'closed';
  const cash = closed ? num(shift.TotalCashSales) : live.CashSales;
  const qr = closed ? num(shift.TotalQRSales) : live.QRSales;
  const other = closed ? num(shift.TotalOtherSales) : live.OtherSales;
  const paidIn = closed ? num(shift.TotalPaidIn) : live.PaidIn;
  const paidOut = closed ? num(shift.TotalPaidOut) : live.PaidOut;
  const expected = expectedCashOf(shift.OpeningCash, cash, paidIn, paidOut);

  let denominations: Record<string, number> | null = null;
  if (shift.ClosingDenominations) {
    try {
      denominations = JSON.parse(shift.ClosingDenominations);
    } catch {
      denominations = null;
    }
  }

  const P = { ShiftId: { type: sql.Int, value: shiftId } };
  const [itemStats, movements, orders] = await Promise.all([
    executeQuery<any>(
      `SELECT d.ProductName, d.Unit, SUM(d.Quantity) AS TotalQty, SUM(d.Subtotal) AS TotalAmount
       FROM PosOrderDetails d
       JOIN PosOrders o ON d.OrderId = o.Id
       WHERE o.ShiftId = @ShiftId AND o.OrderStatus = 'completed' AND ISNULL(d.Status, '') <> 'cancelled'
       GROUP BY d.ProductName, d.Unit
       ORDER BY TotalAmount DESC`,
      P
    ),
    getMovements(shiftId),
    getShiftOrders(shiftId),
  ]);
  // Kiểm kê thành phẩm cuối ca (null = ca đang mở / không có món theo dõi tồn)
  const { stocktakesByShift } = await import('@/lib/production/stocktakeReview');
  const stocktake = (await stocktakesByShift([shiftId])).get(shiftId) ?? null;
  const transferActual =
    closed && shift.ClosingTransferActual !== null && shift.ClosingTransferActual !== undefined ? num(shift.ClosingTransferActual) : null;

  return {
    shift: {
      ...shift,
      ClosingDenominations: undefined,
    },
    summary: {
      openingCash: num(shift.OpeningCash),
      totalOrders: live.TotalOrders,
      cancelledOrders: live.CancelledOrders,
      cancelledAmount: live.CancelledAmount,
      discountTotal: live.DiscountTotal,
      cashSales: cash,
      qrSales: qr,
      otherSales: other,
      totalSales: cash + qr + other,
      paidIn,
      paidOut,
      expectedCash: expected,
      closingCashActual: closed ? num(shift.ClosingCashActual) : null,
      cashDifference: closed ? num(shift.CashDifference) : null,
      qrOrders: live.QROrders,
      manualQrOrders: live.ManualQROrders,
      manualQrAmount: live.ManualQRAmount,
      transferActual,
      transferDifference: transferActual === null ? null : transferActual - qr,
      editedOrders: live.EditedOrders,
    },
    denominations,
    itemStats,
    movements,
    orders,
    stocktake,
  };
}

export async function listClosedShifts(from?: string | null, to?: string | null, storeId?: number | null) {
  const where: string[] = [`Status = 'closed'`];
  const params: Record<string, { type: any; value: any }> = {};
  if (storeId) {
    where.push('StoreId = @St');
    params.St = { type: sql.Int, value: storeId };
  }
  // Ca thuộc kỳ lọc nếu khoảng [mở ca, chốt ca] GIAO với kỳ — ca mở 29/11 chốt 02/12 phải hiện khi lọc tháng 12
  // (trước đây lọc theo ngày mở ca → ca kéo dài qua đầu tháng bị mất khỏi lịch sử).
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    where.push(`ISNULL(ClosedAt, OpenedAt) >= @From`);
    params.From = { type: sql.Date, value: from };
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    where.push(`OpenedAt < DATEADD(DAY, 1, CAST(@To AS DATETIME))`);
    params.To = { type: sql.Date, value: to };
  }
  const rows = await executeQuery<any>(
    `SELECT TOP 200 Id, ShiftCode, CashierName, ClosedBy, StoreId,
       (SELECT Name FROM Stores s WHERE s.Id = PosShifts.StoreId) AS StoreName, OpenedAt, ClosedAt, OpeningCash,
       TotalCashSales, TotalQRSales, TotalOtherSales, TotalPaidIn, TotalPaidOut,
       ClosingCashActual, CashDifference, ClosingTransferActual, TransferDifference,
       OpeningCash + TotalCashSales + TotalPaidIn - TotalPaidOut AS ExpectedCash,
       TotalCashSales + TotalQRSales + TotalOtherSales AS TotalSales,
       (SELECT COUNT(*) FROM PosOrders o WHERE o.ShiftId = PosShifts.Id AND o.OrderStatus = 'completed') AS TotalOrders
     FROM PosShifts
     WHERE ${where.join(' AND ')}
     ORDER BY ISNULL(ClosedAt, OpenedAt) DESC, Id DESC`,
    params
  );
  const { stocktakesByShift } = await import('@/lib/production/stocktakeReview');
  const st = await stocktakesByShift(rows.map((r) => Number(r.Id)));
  return rows.map((r) => {
    const s = st.get(Number(r.Id));
    return { ...r, StocktakeState: s?.state ?? null, StocktakeTaskId: s?.taskId ?? null, StocktakeDiffs: s?.diffs.length ?? 0 };
  });
}
