/**
 * Hóa đơn điện tử bán hàng (MISA meInvoice) — lưu trữ, nguồn dữ liệu, hàng đợi phát hành.
 *
 * - Bảng EInvoices: 1 dòng / 1 hóa đơn. Nguồn: 'pos' (PosOrders.Id), 'chat' (ChatOrders.Id), 'manual' (lập tay, vd đơn sỉ).
 *   Mỗi nguồn chỉ có 1 hóa đơn GỐC (unique index); xuất lại cho công ty = hóa đơn THAY THẾ (ReplacesId) theo quy định thuế.
 * - RefID (GUID) gửi MISA để chống trùng — giữ nguyên khi phát hành lại hóa đơn lỗi.
 * - MISA yêu cầu phát hành TUẦN TỰ theo ký hiệu → 1 hàng đợi trong process (PM2 chạy 1 instance).
 * - Lỗi meInvoice KHÔNG chặn thanh toán POS: hóa đơn nằm ở trạng thái 'error', bộ quét nền thử lại lỗi tạm thời.
 * - POS tách khỏi kho: module này chỉ ĐỌC PosOrders / ChatOrders, không ghi gì vào kho.
 */
import { randomUUID } from 'crypto';
import { AI_LIKE } from '@/lib/searchText';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { buildInvoiceData, EInvoiceLineInput, OPTION_USER_DEFINED } from './build';
import { getMeInvoiceConfig, getStatus, isSandboxTaxCode, MeInvoiceError, previewInvoice, publishInvoices, viewLink } from './meinvoice';

export type EInvoiceSource = 'pos' | 'chat' | 'manual';
export type EInvoiceStatus = 'pending' | 'publishing' | 'published' | 'error' | 'replaced';

export interface EInvoiceBuyer {
  fullName?: string;
  legalName?: string;
  taxCode?: string;
  address?: string;
  email?: string;
  phone?: string;
}

export interface EInvoiceSettings {
  enabled: boolean;
  autoPos: boolean;
  invSeries: string;
  invTemplateNo: string;
  signType: number;
  vatRate: number;
  paymentMethodName: string;
}

const DEFAULT_SETTINGS: EInvoiceSettings = {
  enabled: false,
  autoPos: true,
  invSeries: '',
  invTemplateNo: '1',
  signType: 5,
  vatRate: 8,
  paymentMethodName: 'TM/CK',
};

/** Mã lỗi MISA nên thử lại (theo tài liệu "Lưu ý khi bắt đầu") + lỗi mạng/giới hạn tần suất */
const RETRYABLE = new Set(['InvoiceDuplicated', 'InvoiceNumberNotCotinuous', 'Network', 'TooManyRequests']);
const MAX_ATTEMPTS = 5;

let schemaReady: Promise<void> | null = null;
export function ensureEInvoiceSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('EInvoices') IS NULL
      BEGIN
        CREATE TABLE EInvoices (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          SourceType VARCHAR(10) NOT NULL,
          SourceId INT NULL,
          SourceCode NVARCHAR(50) NULL,
          RefID VARCHAR(36) NOT NULL,
          Status VARCHAR(12) NOT NULL,
          ReplacesId INT NULL,
          ReplacedById INT NULL,
          ReplaceNote NVARCHAR(500) NULL,
          SignType TINYINT NULL,
          InvSeries VARCHAR(20) NULL,
          InvTemplateNo VARCHAR(10) NULL,
          InvNo VARCHAR(20) NULL,
          InvDate DATE NULL,
          TransactionID VARCHAR(50) NULL,
          BuyerFullName NVARCHAR(255) NULL,
          BuyerLegalName NVARCHAR(400) NULL,
          BuyerTaxCode VARCHAR(20) NULL,
          BuyerAddress NVARCHAR(500) NULL,
          BuyerEmail NVARCHAR(255) NULL,
          BuyerPhone VARCHAR(30) NULL,
          VatRate DECIMAL(5,2) NOT NULL,
          AmountWithoutVat DECIMAL(18,2) NOT NULL,
          VatAmount DECIMAL(18,2) NOT NULL,
          TotalAmount DECIMAL(18,2) NOT NULL,
          Lines NVARCHAR(MAX) NOT NULL,
          ErrorCode VARCHAR(60) NULL,
          ErrorMessage NVARCHAR(1000) NULL,
          Attempts INT NOT NULL CONSTRAINT DF_EInvoices_Attempts DEFAULT 0,
          IsSandbox BIT NOT NULL CONSTRAINT DF_EInvoices_Sandbox DEFAULT 0,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_EInvoices_CreatedAt DEFAULT SYSUTCDATETIME(),
          PublishedAt DATETIME2 NULL,
          UpdatedAt DATETIME2 NULL
        );
        CREATE UNIQUE INDEX UX_EInvoices_RefID ON EInvoices (RefID);
        CREATE UNIQUE INDEX UX_EInvoices_SourceOriginal ON EInvoices (SourceType, SourceId) WHERE SourceId IS NOT NULL AND ReplacesId IS NULL;
        CREATE INDEX IX_EInvoices_Source ON EInvoices (SourceType, SourceId);
        CREATE INDEX IX_EInvoices_CreatedAt ON EInvoices (CreatedAt DESC);
      END;
      IF OBJECT_ID('EInvoiceSettings') IS NULL
        CREATE TABLE EInvoiceSettings ([Key] VARCHAR(50) NOT NULL PRIMARY KEY, Value NVARCHAR(MAX) NULL, UpdatedBy NVARCHAR(100) NULL, UpdatedAt DATETIME2 NULL);
      IF OBJECT_ID('PosOrders') IS NOT NULL AND COL_LENGTH('PosOrders', 'EInvoiceBuyer') IS NULL
        ALTER TABLE PosOrders ADD EInvoiceBuyer NVARCHAR(2000) NULL;`)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

/* ───────────────────────── Cấu hình ───────────────────────── */

export async function getEInvoiceSettings(): Promise<EInvoiceSettings> {
  await ensureEInvoiceSchema();
  const rows = await executeQuery<{ Key: string; Value: string | null }>('SELECT [Key], Value FROM EInvoiceSettings');
  const m = new Map(rows.map((r) => [r.Key, r.Value ?? '']));
  const bool = (k: string, d: boolean) => (m.has(k) ? m.get(k) === '1' : d);
  const num = (k: string, d: number) => (m.has(k) && m.get(k) !== '' && Number.isFinite(Number(m.get(k))) ? Number(m.get(k)) : d);
  return {
    enabled: bool('enabled', DEFAULT_SETTINGS.enabled),
    autoPos: bool('autoPos', DEFAULT_SETTINGS.autoPos),
    invSeries: m.get('invSeries') || DEFAULT_SETTINGS.invSeries,
    invTemplateNo: m.get('invTemplateNo') || DEFAULT_SETTINGS.invTemplateNo,
    signType: num('signType', DEFAULT_SETTINGS.signType),
    vatRate: num('vatRate', DEFAULT_SETTINGS.vatRate),
    paymentMethodName: m.get('paymentMethodName') || DEFAULT_SETTINGS.paymentMethodName,
  };
}

export async function saveEInvoiceSettings(input: Partial<EInvoiceSettings>, user: string): Promise<EInvoiceSettings> {
  const cur = await getEInvoiceSettings();
  const next: EInvoiceSettings = { ...cur, ...input };
  next.invSeries = String(next.invSeries || '').trim().toUpperCase();
  next.invTemplateNo = String(next.invTemplateNo || '1').trim();
  next.signType = Number(next.signType);
  next.vatRate = Number(next.vatRate);
  next.paymentMethodName = String(next.paymentMethodName || 'TM/CK').trim();
  if (![2, 5].includes(next.signType)) throw new Error('Kiểu ký chỉ được 2 (ký số từ xa / MISA eSign) hoặc 5 (máy tính tiền, không ký)');
  if (![0, 5, 8, 10].includes(next.vatRate)) throw new Error('Thuế suất chỉ được 0, 5, 8 hoặc 10%');
  if (next.invSeries && !/^[1-6][CK]\d{2}[A-Z]{3}$/.test(next.invSeries)) throw new Error('Ký hiệu hóa đơn không hợp lệ (vd 1C26MAA)');
  if (next.enabled && !next.invSeries) throw new Error('Chọn ký hiệu hóa đơn trước khi bật');
  const pairs: [string, string][] = [
    ['enabled', next.enabled ? '1' : '0'],
    ['autoPos', next.autoPos ? '1' : '0'],
    ['invSeries', next.invSeries],
    ['invTemplateNo', next.invTemplateNo],
    ['signType', String(next.signType)],
    ['vatRate', String(next.vatRate)],
    ['paymentMethodName', next.paymentMethodName],
  ];
  for (const [k, v] of pairs) {
    await executeNonQuery(
      `MERGE EInvoiceSettings AS t USING (SELECT @K AS [Key]) s ON t.[Key] = s.[Key]
       WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES (@K, @V, @U, SYSUTCDATETIME());`,
      { K: { type: sql.VarChar(50), value: k }, V: { type: sql.NVarChar(sql.MAX), value: v }, U: { type: sql.NVarChar(100), value: user } }
    );
  }
  await logAudit(user, user, 'update', 'EInvoiceSettings', '', JSON.stringify(next));
  return next;
}

/* ───────────────────────── Người mua ───────────────────────── */

export function normalizeBuyer(b: EInvoiceBuyer | null | undefined): EInvoiceBuyer {
  const s = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const buyer: EInvoiceBuyer = {
    fullName: s(b?.fullName, 255),
    legalName: s(b?.legalName, 400),
    taxCode: s(b?.taxCode, 20).replace(/\s+/g, ''),
    address: s(b?.address, 500),
    email: s(b?.email, 255),
    phone: s(b?.phone, 30),
  };
  if (buyer.taxCode) {
    if (!/^\d{10}(-\d{3})?$|^\d{12}$/.test(buyer.taxCode)) throw new Error('Mã số thuế người mua không hợp lệ (10 số, 10 số-3 số, hoặc 12 số)');
    if (!buyer.legalName) throw new Error('Có mã số thuế thì phải nhập tên đơn vị (công ty)');
    if (!buyer.address) throw new Error('Có mã số thuế thì phải nhập địa chỉ đơn vị');
  }
  if (buyer.email && !/^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(buyer.email)) throw new Error('Email người mua không hợp lệ (chỉ 1 email)');
  return buyer;
}

const hasCompany = (b: EInvoiceBuyer) => !!b.taxCode;

/* ───────────────────────── Nguồn dữ liệu ───────────────────────── */

export interface InvoiceSourceData {
  sourceType: EInvoiceSource;
  sourceId: number | null;
  sourceCode: string | null;
  lines: EInvoiceLineInput[];
  total: number;
  buyer: EInvoiceBuyer;
}

export async function loadPosSource(orderId: number): Promise<InvoiceSourceData> {
  await ensureEInvoiceSchema();
  const [o] = await executeQuery<any>('SELECT * FROM PosOrders WHERE Id = @Id', { Id: { type: sql.Int, value: orderId } });
  if (!o) throw new Error('Không tìm thấy đơn POS');
  if (o.PaymentStatus !== 'paid') throw new Error(`Đơn ${o.OrderCode} chưa thanh toán`);
  const details = await executeQuery<any>(
    `SELECT ProductName, ProductCode, Unit, Quantity, Price, Discount FROM PosOrderDetails
     WHERE OrderId = @Id AND ISNULL(Status, '') <> 'cancelled' ORDER BY Id`,
    { Id: { type: sql.Int, value: orderId } }
  );
  let saved: EInvoiceBuyer = {};
  try {
    saved = o.EInvoiceBuyer ? JSON.parse(o.EInvoiceBuyer) : {};
  } catch {}
  return {
    sourceType: 'pos',
    sourceId: orderId,
    sourceCode: o.OrderCode,
    lines: details.map((d) => ({ name: d.ProductName, code: d.ProductCode, unit: d.Unit, qty: Number(d.Quantity), price: Number(d.Price), discount: Number(d.Discount) || 0 })),
    total: Number(o.FinalAmount) || 0,
    buyer: { fullName: o.CustomerName || '', phone: o.CustomerPhone || '', ...saved },
  };
}

export async function loadChatSource(orderId: number): Promise<InvoiceSourceData> {
  const [o] = await executeQuery<any>('SELECT * FROM ChatOrders WHERE Id = @Id', { Id: { type: sql.Int, value: orderId } });
  if (!o) throw new Error('Không tìm thấy đơn chat');
  if (o.Status === 'cancelled') throw new Error(`Đơn ${o.OrderCode} đã huỷ`);
  let items: any[] = [];
  try {
    items = JSON.parse(o.Items || '[]');
  } catch {}
  const lines: EInvoiceLineInput[] = items.map((i) => ({ name: String(i.name || ''), unit: i.unit || 'Cái', qty: Number(i.qty) || 0, price: Number(i.price) || 0, discount: Number(i.discount) || 0 }));
  if (Number(o.ShippingFee) > 0) lines.push({ name: 'Phí vận chuyển', unit: 'Lần', qty: 1, price: Number(o.ShippingFee) });
  return {
    sourceType: 'chat',
    sourceId: orderId,
    sourceCode: o.OrderCode,
    lines,
    total: Number(o.Total) || 0,
    buyer: { fullName: o.CustomerName || '', phone: o.Phone || '' },
  };
}

/* ───────────────────────── Bản ghi ───────────────────────── */

export interface EInvoiceRow {
  Id: number;
  SourceType: EInvoiceSource;
  SourceId: number | null;
  SourceCode: string | null;
  RefID: string;
  Status: EInvoiceStatus;
  ReplacesId: number | null;
  ReplacedById: number | null;
  ReplaceNote: string | null;
  SignType: number | null;
  InvSeries: string | null;
  InvTemplateNo: string | null;
  InvNo: string | null;
  InvDate: Date | null;
  TransactionID: string | null;
  BuyerFullName: string | null;
  BuyerLegalName: string | null;
  BuyerTaxCode: string | null;
  BuyerAddress: string | null;
  BuyerEmail: string | null;
  BuyerPhone: string | null;
  VatRate: number;
  AmountWithoutVat: number;
  VatAmount: number;
  TotalAmount: number;
  Lines: string;
  ErrorCode: string | null;
  ErrorMessage: string | null;
  Attempts: number;
  IsSandbox: boolean;
  CreatedBy: string;
  CreatedAt: Date;
  PublishedAt: Date | null;
}

export async function getEInvoice(id: number): Promise<EInvoiceRow | null> {
  await ensureEInvoiceSchema();
  const [r] = await executeQuery<EInvoiceRow>('SELECT * FROM EInvoices WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return r || null;
}

/** Hóa đơn hiện hành của 1 nguồn (bản thay thế mới nhất nếu có) */
export async function getCurrentForSource(sourceType: EInvoiceSource, sourceId: number): Promise<EInvoiceRow | null> {
  await ensureEInvoiceSchema();
  const [r] = await executeQuery<EInvoiceRow>(
    `SELECT TOP 1 * FROM EInvoices WHERE SourceType = @T AND SourceId = @S AND ReplacedById IS NULL ORDER BY Id DESC`,
    { T: { type: sql.VarChar(10), value: sourceType }, S: { type: sql.Int, value: sourceId } }
  );
  return r || null;
}

export async function listEInvoices(f: { from?: string; to?: string; status?: string; sourceType?: string; search?: string }) {
  await ensureEInvoiceSchema();
  const where: string[] = [];
  const p: Record<string, { type: any; value: any }> = {};
  if (f.from) {
    where.push(`CAST(DATEADD(HOUR, 7, CreatedAt) AS DATE) >= @From`);
    p.From = { type: sql.Date, value: f.from };
  }
  if (f.to) {
    where.push(`CAST(DATEADD(HOUR, 7, CreatedAt) AS DATE) <= @To`);
    p.To = { type: sql.Date, value: f.to };
  }
  if (f.status && f.status !== 'all') {
    where.push('Status = @Status');
    p.Status = { type: sql.VarChar(12), value: f.status };
  }
  if (f.sourceType && f.sourceType !== 'all') {
    where.push('SourceType = @Src');
    p.Src = { type: sql.VarChar(10), value: f.sourceType };
  }
  if (f.search?.trim()) {
    where.push(`(SourceCode ${AI_LIKE} @Q OR InvNo ${AI_LIKE} @Q OR BuyerFullName ${AI_LIKE} @Q OR BuyerLegalName ${AI_LIKE} @Q OR BuyerTaxCode ${AI_LIKE} @Q OR TransactionID ${AI_LIKE} @Q)`);
    p.Q = { type: sql.NVarChar(200), value: `%${f.search.trim()}%` };
  }
  return executeQuery<EInvoiceRow>(
    `SELECT TOP 1000 * FROM EInvoices ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY Id DESC`,
    p
  );
}

interface CreateInput extends InvoiceSourceData {
  replaces?: EInvoiceRow | null;
  replaceNote?: string;
}

async function insertRecord(input: CreateInput, settings: EInvoiceSettings, user: string): Promise<number> {
  const buyer = normalizeBuyer(input.buyer);
  const built = buildInvoiceData(input.lines, input.total, settings.vatRate); // kiểm tra dữ liệu ngay khi tạo
  const cfg = getMeInvoiceConfig();
  const [row] = await executeQuery<{ Id: number }>(
    `INSERT INTO EInvoices (SourceType, SourceId, SourceCode, RefID, Status, ReplacesId, ReplaceNote,
       BuyerFullName, BuyerLegalName, BuyerTaxCode, BuyerAddress, BuyerEmail, BuyerPhone,
       VatRate, AmountWithoutVat, VatAmount, TotalAmount, Lines, IsSandbox, CreatedBy)
     OUTPUT INSERTED.Id
     VALUES (@SourceType, @SourceId, @SourceCode, @RefID, 'pending', @ReplacesId, @ReplaceNote,
       @FullName, @LegalName, @TaxCode, @Address, @Email, @Phone,
       @VatRate, @Net, @Vat, @Total, @Lines, @Sandbox, @User)`,
    {
      SourceType: { type: sql.VarChar(10), value: input.sourceType },
      SourceId: { type: sql.Int, value: input.sourceId },
      SourceCode: { type: sql.NVarChar(50), value: input.sourceCode },
      RefID: { type: sql.VarChar(36), value: randomUUID() },
      ReplacesId: { type: sql.Int, value: input.replaces?.Id ?? null },
      ReplaceNote: { type: sql.NVarChar(500), value: input.replaceNote || null },
      FullName: { type: sql.NVarChar(255), value: buyer.fullName || null },
      LegalName: { type: sql.NVarChar(400), value: buyer.legalName || null },
      TaxCode: { type: sql.VarChar(20), value: buyer.taxCode || null },
      Address: { type: sql.NVarChar(500), value: buyer.address || null },
      Email: { type: sql.NVarChar(255), value: buyer.email || null },
      Phone: { type: sql.VarChar(30), value: buyer.phone || null },
      VatRate: { type: sql.Decimal(5, 2), value: settings.vatRate },
      Net: { type: sql.Decimal(18, 2), value: built.totals.TotalAmountWithoutVATOC },
      Vat: { type: sql.Decimal(18, 2), value: built.totals.TotalVATAmountOC },
      Total: { type: sql.Decimal(18, 2), value: built.totals.TotalAmountOC },
      Lines: { type: sql.NVarChar(sql.MAX), value: JSON.stringify({ lines: input.lines, total: input.total }) },
      Sandbox: { type: sql.Bit, value: cfg ? isSandboxTaxCode(cfg.taxCode) : false },
      User: { type: sql.NVarChar(100), value: user },
    }
  );
  return row.Id;
}

/**
 * Lập hóa đơn cho 1 nguồn (đơn POS / đơn chat) hoặc lập tay, rồi đưa vào hàng đợi phát hành.
 * Nguồn đã có hóa đơn: đang lỗi → cập nhật người mua + dữ liệu rồi phát hành lại (giữ RefID); đã phát hành → báo dùng "thay thế".
 */
export async function issueInvoice(input: InvoiceSourceData, user: string): Promise<EInvoiceRow> {
  const settings = await getEInvoiceSettings();
  if (!settings.enabled) throw new Error('Chưa bật hóa đơn điện tử (Kế toán → Hóa đơn điện tử → Cấu hình)');
  if (!getMeInvoiceConfig()) throw new Error('Máy chủ chưa cấu hình tài khoản meInvoice (biến môi trường MEINVOICE_*)');

  if (input.sourceType !== 'manual' && input.sourceId) {
    const cur = await getCurrentForSource(input.sourceType, input.sourceId);
    if (cur) {
      if (cur.Status === 'error') {
        const buyer = normalizeBuyer(input.buyer);
        const built = buildInvoiceData(input.lines, input.total, settings.vatRate);
        await executeNonQuery(
          `UPDATE EInvoices SET Status = 'pending', ErrorCode = NULL, ErrorMessage = NULL, Attempts = 0,
             BuyerFullName = @FullName, BuyerLegalName = @LegalName, BuyerTaxCode = @TaxCode, BuyerAddress = @Address,
             BuyerEmail = @Email, BuyerPhone = @Phone, VatRate = @VatRate, AmountWithoutVat = @Net, VatAmount = @Vat,
             TotalAmount = @Total, Lines = @Lines, UpdatedAt = SYSUTCDATETIME()
           WHERE Id = @Id AND Status = 'error'`,
          {
            Id: { type: sql.Int, value: cur.Id },
            FullName: { type: sql.NVarChar(255), value: buyer.fullName || null },
            LegalName: { type: sql.NVarChar(400), value: buyer.legalName || null },
            TaxCode: { type: sql.VarChar(20), value: buyer.taxCode || null },
            Address: { type: sql.NVarChar(500), value: buyer.address || null },
            Email: { type: sql.NVarChar(255), value: buyer.email || null },
            Phone: { type: sql.VarChar(30), value: buyer.phone || null },
            VatRate: { type: sql.Decimal(5, 2), value: settings.vatRate },
            Net: { type: sql.Decimal(18, 2), value: built.totals.TotalAmountWithoutVATOC },
            Vat: { type: sql.Decimal(18, 2), value: built.totals.TotalVATAmountOC },
            Total: { type: sql.Decimal(18, 2), value: built.totals.TotalAmountOC },
            Lines: { type: sql.NVarChar(sql.MAX), value: JSON.stringify({ lines: input.lines, total: input.total }) },
          }
        );
        await logAudit(user, user, 'update', 'EInvoices', String(cur.Id), `Phát hành lại hóa đơn ${input.sourceCode || ''}`);
        return (await runPublish(cur.Id))!;
      }
      if (cur.Status === 'published') throw new Error(`Đơn ${input.sourceCode} đã có hóa đơn số ${cur.InvNo} — dùng "Xuất thay thế" để đổi thông tin người mua`);
      throw new Error(`Đơn ${input.sourceCode} đang được phát hành hóa đơn, chờ giây lát`);
    }
  }

  let id: number;
  try {
    id = await insertRecord(input, settings, user);
  } catch (e: any) {
    if (/UX_EInvoices_SourceOriginal|duplicate key/i.test(e?.message || '')) throw new Error(`Đơn ${input.sourceCode} đã có hóa đơn`);
    throw e;
  }
  await logAudit(user, user, 'create', 'EInvoices', String(id), `Lập hóa đơn ${input.sourceType} ${input.sourceCode || ''} — ${input.total}`);
  return (await runPublish(id))!;
}

/** Hóa đơn thay thế (vd khách lấy hóa đơn công ty sau khi đã xuất hóa đơn bán lẻ). Hóa đơn gốc phải đã phát hành. */
export async function replaceInvoice(id: number, buyerInput: EInvoiceBuyer, note: string, user: string): Promise<EInvoiceRow> {
  const settings = await getEInvoiceSettings();
  if (!settings.enabled) throw new Error('Chưa bật hóa đơn điện tử');
  const org = await getEInvoice(id);
  if (!org) throw new Error('Không tìm thấy hóa đơn');
  if (org.Status !== 'published' || org.ReplacedById) throw new Error('Chỉ thay thế được hóa đơn đã phát hành và chưa bị thay thế');
  const pending = await executeQuery<{ Id: number }>(`SELECT Id FROM EInvoices WHERE ReplacesId = @Id AND Status IN ('pending','publishing','error')`, {
    Id: { type: sql.Int, value: id },
  });
  if (pending.length) throw new Error('Hóa đơn này đã có bản thay thế đang xử lý — xem trong danh sách');
  const saved = JSON.parse(org.Lines || '{}');
  const reason = (note || '').trim() || (hasCompany(normalizeBuyer(buyerInput)) ? 'Khách yêu cầu xuất hóa đơn đơn vị (bổ sung thông tin người mua)' : 'Sửa thông tin người mua');
  const newId = await insertRecord(
    {
      sourceType: org.SourceType,
      sourceId: org.SourceId,
      sourceCode: org.SourceCode,
      lines: saved.lines || [],
      total: Number(saved.total ?? org.TotalAmount),
      buyer: buyerInput,
      replaces: org,
      replaceNote: reason,
    },
    { ...settings, vatRate: Number(org.VatRate) },
    user
  );
  await logAudit(user, user, 'create', 'EInvoices', String(newId), `Lập hóa đơn thay thế cho số ${org.InvNo} (${org.InvSeries}) — ${reason}`);
  return (await runPublish(newId))!;
}

/* ───────────────────────── Phát hành (hàng đợi) ───────────────────────── */

const g = globalThis as unknown as { __einvoiceChain?: Promise<unknown> };

/** Đưa vào hàng đợi tuần tự và chờ kết quả */
export function runPublish(id: number): Promise<EInvoiceRow | null> {
  const prev = g.__einvoiceChain || Promise.resolve();
  const job = prev.then(() => publishOne(id)).catch((e) => {
    console.error('[einvoice] publish', id, e);
    return getEInvoice(id);
  });
  g.__einvoiceChain = job.catch(() => undefined);
  return job;
}

const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const ymd = (d: Date | string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function toMisaInvoice(r: EInvoiceRow, settings: EInvoiceSettings, org: EInvoiceRow | null) {
  const saved = JSON.parse(r.Lines || '{}');
  const built = buildInvoiceData(saved.lines || [], Number(saved.total ?? r.TotalAmount), Number(r.VatRate));
  const inv: Record<string, any> = {
    RefID: r.RefID,
    InvSeries: settings.invSeries,
    InvDate: vnToday(),
    CurrencyCode: 'VND',
    ExchangeRate: 1,
    PaymentMethodName: settings.paymentMethodName,
    IsInvoiceSummary: false,
    IsSendEmail: !!r.BuyerEmail,
    ...(r.BuyerEmail ? { ReceiverEmail: r.BuyerEmail, ReceiverName: r.BuyerLegalName || r.BuyerFullName || '' } : {}),
    BuyerFullName: r.BuyerFullName || '',
    BuyerLegalName: r.BuyerLegalName || '',
    BuyerTaxCode: r.BuyerTaxCode || '',
    BuyerAddress: r.BuyerAddress || '',
    BuyerEmail: r.BuyerEmail || '',
    BuyerPhoneNumber: r.BuyerPhone || '',
    ...built.totals,
    OriginalInvoiceDetail: built.details,
    TaxRateInfo: built.taxRateInfo,
    OptionUserDefined: OPTION_USER_DEFINED,
  };
  if (org) {
    const orgSeries = org.InvSeries || '';
    Object.assign(inv, {
      ReferenceType: 1,
      OrgInvoiceType: 1,
      OrgInvTemplateNo: org.InvTemplateNo || orgSeries.slice(0, 1),
      OrgInvSeries: orgSeries.slice(1),
      OrgInvNo: org.InvNo,
      OrgInvDate: ymd(org.InvDate),
      InvoiceNote: r.ReplaceNote || 'Thay thế hóa đơn',
      // Phụ lục XVII: 14 = thay thế HĐ khởi tạo từ máy tính tiền lập sai, 13 = thay thế HĐ lập sai
      AdjustReplaceReasonCode: orgSeries.charAt(4) === 'M' ? 14 : 13,
    });
  }
  return inv;
}

/**
 * Hóa đơn NHÁP (chưa phát hành, không có số): dựng đúng dữ liệu sẽ phát hành rồi gọi MISA "xem trước" → tải PDF về.
 * `replaces` = hóa đơn bán lẻ đã phát hành (nháp là hóa đơn thay thế). Link MISA chỉ sống 5 phút nên tải ngay.
 */
export async function buildDraftPdf(input: InvoiceSourceData, replaces: EInvoiceRow | null, replaceNote: string): Promise<Buffer> {
  const settings = await getEInvoiceSettings();
  const cfg = getMeInvoiceConfig();
  if (!settings.enabled || !cfg) throw new Error('Chưa bật / chưa cấu hình hóa đơn điện tử');
  if (!settings.invSeries) throw new Error('Chưa chọn ký hiệu hóa đơn trong Cấu hình');
  const buyer = normalizeBuyer(input.buyer);
  const vatRate = replaces ? Number(replaces.VatRate) : settings.vatRate;
  const built = buildInvoiceData(input.lines, input.total, vatRate);
  const row = {
    RefID: randomUUID(),
    Lines: JSON.stringify({ lines: input.lines, total: input.total }),
    TotalAmount: built.totals.TotalAmountOC,
    VatRate: vatRate,
    BuyerFullName: buyer.fullName || null,
    BuyerLegalName: buyer.legalName || null,
    BuyerTaxCode: buyer.taxCode || null,
    BuyerAddress: buyer.address || null,
    BuyerEmail: buyer.email || null,
    BuyerPhone: buyer.phone || null,
    ReplaceNote: replaces ? replaceNote : null,
  } as unknown as EInvoiceRow;
  const link = await previewInvoice(cfg, settings.signType, toMisaInvoice(row, settings, replaces));
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(link, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`Không tải được file nháp từ MISA (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100 || buf.subarray(0, 4).toString() !== '%PDF') throw new Error('MISA không trả về file PDF hóa đơn nháp');
    return buf;
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Tải hóa đơn nháp từ MISA quá lâu' : e?.message || String(e));
  } finally {
    clearTimeout(t);
  }
}

async function setError(id: number, code: string | null, message: string) {
  await executeNonQuery(
    `UPDATE EInvoices SET Status = 'error', ErrorCode = @Code, ErrorMessage = @Msg, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
    { Id: { type: sql.Int, value: id }, Code: { type: sql.VarChar(60), value: code ? code.slice(0, 60) : null }, Msg: { type: sql.NVarChar(1000), value: message.slice(0, 1000) } }
  );
}

async function publishOne(id: number): Promise<EInvoiceRow | null> {
  await ensureEInvoiceSchema();
  const settings = await getEInvoiceSettings();
  const cfg = getMeInvoiceConfig();
  // "Giành" bản ghi: chỉ 1 lần chạy được chuyển pending/error → publishing
  const [r] = await executeQuery<EInvoiceRow>(
    `UPDATE EInvoices SET Status = 'publishing', Attempts = Attempts + 1, SignType = @Sign, InvSeries = @Series,
       InvTemplateNo = @Tpl, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.*
     WHERE Id = @Id AND Status IN ('pending', 'error')`,
    {
      Id: { type: sql.Int, value: id },
      Sign: { type: sql.TinyInt, value: settings.signType },
      Series: { type: sql.VarChar(20), value: settings.invSeries || null },
      Tpl: { type: sql.VarChar(10), value: settings.invTemplateNo || null },
    }
  );
  if (!r) return getEInvoice(id);
  if (!cfg) {
    await setError(id, 'Config', 'Máy chủ chưa cấu hình tài khoản meInvoice (MEINVOICE_*)');
    return getEInvoice(id);
  }
  if (!settings.invSeries) {
    await setError(id, 'Config', 'Chưa chọn ký hiệu hóa đơn trong Cấu hình');
    return getEInvoice(id);
  }
  const org = r.ReplacesId ? await getEInvoice(r.ReplacesId) : null;
  if (r.ReplacesId && (!org || org.Status !== 'published')) {
    await setError(id, 'Original', 'Hóa đơn gốc không còn ở trạng thái đã phát hành');
    return getEInvoice(id);
  }

  let invoice: Record<string, any>;
  try {
    invoice = toMisaInvoice(r, settings, org);
  } catch (e: any) {
    await setError(id, 'Data', e.message);
    return getEInvoice(id);
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const [res] = await publishInvoices(cfg, settings.signType, [invoice]);
      if (res && !res.ErrorCode && res.InvNo) {
        await executeNonQuery(
          `UPDATE EInvoices SET Status = 'published', InvNo = @No, InvSeries = @Series, InvTemplateNo = @Tpl, InvDate = @Date,
             TransactionID = @Tx, ErrorCode = NULL, ErrorMessage = NULL, PublishedAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME()
           WHERE Id = @Id`,
          {
            Id: { type: sql.Int, value: id },
            No: { type: sql.VarChar(20), value: res.InvNo },
            Series: { type: sql.VarChar(20), value: res.InvSeries || settings.invSeries },
            Tpl: { type: sql.VarChar(10), value: res.InvTemplateNo || settings.invTemplateNo },
            Date: { type: sql.Date, value: (res.InvDate || invoice.InvDate).slice(0, 10) },
            Tx: { type: sql.VarChar(50), value: res.TransactionID },
          }
        );
        if (org) {
          await executeNonQuery(`UPDATE EInvoices SET Status = 'replaced', ReplacedById = @New, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Org`, {
            New: { type: sql.Int, value: id },
            Org: { type: sql.Int, value: org.Id },
          });
        }
        return getEInvoice(id);
      }
      const code = res?.ErrorCode || 'Unknown';
      if (RETRYABLE.has(code) && attempt < 3) {
        await new Promise((ok) => setTimeout(ok, 1500 * attempt));
        continue;
      }
      await setError(id, code, res?.DescriptionErrorCode || code);
      return getEInvoice(id);
    } catch (e: any) {
      const code = e instanceof MeInvoiceError ? e.code || `HTTP${e.status}` : 'Network';
      if (RETRYABLE.has(code) && attempt < 3) {
        await new Promise((ok) => setTimeout(ok, 2000 * attempt));
        continue;
      }
      await setError(id, code, e?.message || String(e));
      return getEInvoice(id);
    }
  }
  return getEInvoice(id);
}

/* ───────────────────────── POS tự xuất ───────────────────────── */

/** Lưu thông tin người mua (hóa đơn công ty) lên đơn POS trước khi thanh toán. null = bỏ. */
export async function savePosBuyer(orderId: number, buyer: EInvoiceBuyer | null) {
  await ensureEInvoiceSchema();
  const value = buyer ? JSON.stringify(normalizeBuyer(buyer)) : null;
  await executeNonQuery('UPDATE PosOrders SET EInvoiceBuyer = @B WHERE Id = @Id', {
    Id: { type: sql.Int, value: orderId },
    B: { type: sql.NVarChar(2000), value: value },
  });
}

/**
 * Gọi sau khi đơn POS chuyển "paid" (thu ngân hoặc webhook chuyển khoản): phát hành NGAY hóa đơn máy tính tiền bán lẻ.
 * Đơn có yêu cầu hóa đơn CÔNG TY (thu ngân nhập MST trước khi thanh toán → `PosOrders.EInvoiceBuyer.taxCode`)
 * thì KHÔNG phát hành — chờ Quản lý / Kế toán / Thủ kho duyệt ở trang "Duyệt đơn bán & HĐĐT" (lib/einvoice/review.ts).
 * Không bao giờ ném lỗi: lỗi MISA nằm ở EInvoices.Status = 'error', duyệt lại được ở trang duyệt.
 */
export async function autoIssueForPosOrder(orderId: number, user: string): Promise<void> {
  try {
    const settings = await getEInvoiceSettings();
    if (!settings.enabled || !getMeInvoiceConfig()) return;
    if (await getCurrentForSource('pos', orderId)) return;
    const src = await loadPosSource(orderId);
    if (src.buyer.taxCode) {
      // hóa đơn công ty → gửi bản nháp qua Zalo cho khách (SĐT thu ngân nhập), chờ duyệt
      if (src.buyer.phone && src.total > 0) {
        const { sendDraftForPosOrder } = await import('./draft');
        void sendDraftForPosOrder(orderId);
      }
      return;
    }
    if (!settings.autoPos || src.total <= 0 || !src.lines.length) return;
    await issueInvoice(src, user);
  } catch (e) {
    console.error('[einvoice] auto POS', orderId, e);
  }
}

/* ───────────────────────── Tiện ích ───────────────────────── */

export async function getViewLink(id: number): Promise<string> {
  const r = await getEInvoice(id);
  const cfg = getMeInvoiceConfig();
  if (!r?.TransactionID) throw new Error('Hóa đơn chưa phát hành');
  if (!cfg) throw new Error('Máy chủ chưa cấu hình meInvoice');
  return viewLink(cfg, r.TransactionID);
}

export async function fetchMisaStatus(id: number) {
  const r = await getEInvoice(id);
  const cfg = getMeInvoiceConfig();
  if (!r?.TransactionID) throw new Error('Hóa đơn chưa phát hành');
  if (!cfg) throw new Error('Máy chủ chưa cấu hình meInvoice');
  const [s] = await getStatus(cfg, [r.TransactionID]);
  return s || null;
}

/** Bộ quét nền: phát hành bản ghi kẹt 'pending' (process tắt giữa chừng) và thử lại lỗi tạm thời. */
export async function sweepEInvoices(): Promise<number> {
  await ensureEInvoiceSchema();
  await executeNonQuery(
    `UPDATE EInvoices SET Status = 'error', ErrorCode = 'Stuck', ErrorMessage = N'Bị gián đoạn khi đang phát hành — bấm Phát hành lại (MISA chống trùng theo RefID)', UpdatedAt = SYSUTCDATETIME()
     WHERE Status = 'publishing' AND UpdatedAt < DATEADD(MINUTE, -10, SYSUTCDATETIME())`
  );
  const rows = await executeQuery<{ Id: number }>(
    `SELECT TOP 20 Id FROM EInvoices
     WHERE (Status = 'pending' AND CreatedAt < DATEADD(MINUTE, -2, SYSUTCDATETIME()))
        OR (Status = 'error' AND ErrorCode IN ('Network', 'TooManyRequests', 'InvoiceNumberNotCotinuous', 'Stuck') AND Attempts < ${MAX_ATTEMPTS}
            AND UpdatedAt < DATEADD(MINUTE, -5, SYSUTCDATETIME()))
     ORDER BY Id`
  );
  for (const r of rows) await runPublish(r.Id);
  return rows.length;
}

export function startEInvoiceWorker() {
  const s = globalThis as unknown as { __einvoiceWorker?: NodeJS.Timeout };
  if (s.__einvoiceWorker || process.env.EINVOICE_WORKER === '0') return;
  s.__einvoiceWorker = setInterval(() => {
    sweepEInvoices().catch((e) => console.error('[einvoice] sweep', e?.message || e));
  }, 3 * 60 * 1000);
}
