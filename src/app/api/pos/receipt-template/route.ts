import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery } from '@/lib/db';
import { requirePermission } from '@/lib/serverAuth';

// Đọc DB mỗi lần gọi: không có dòng này Next build sẵn GET thành file tĩnh → dữ liệu cũ + PUT bị 405
export const dynamic = 'force-dynamic';

/** Cột tuỳ chọn QR mới (tự thêm): QR thanh toán trên bill tạm tính, QR xuất hóa đơn VAT trên phiếu đã thanh toán */
let columnsReady: Promise<void> | null = null;
function ensureQrColumns() {
  if (!columnsReady) {
    columnsReady = executeNonQuery(`
      IF COL_LENGTH('PosReceiptTemplates', 'ShowPaymentQr') IS NULL
        ALTER TABLE PosReceiptTemplates ADD ShowPaymentQr BIT NOT NULL CONSTRAINT DF_PosReceiptTemplates_ShowPaymentQr DEFAULT 1;
      IF COL_LENGTH('PosReceiptTemplates', 'ShowEInvoiceQr') IS NULL
        ALTER TABLE PosReceiptTemplates ADD ShowEInvoiceQr BIT NOT NULL CONSTRAINT DF_PosReceiptTemplates_ShowEInvoiceQr DEFAULT 1;
    `)
      .then(() => undefined)
      .catch((e) => {
        columnsReady = null;
        throw e;
      });
  }
  return columnsReady;
}

export async function GET() {
  try {
    await ensureQrColumns();
    const rows = await executeQuery<any>(
      `SELECT TOP 1 * FROM PosReceiptTemplates WHERE IsDefault = 1 ORDER BY Id DESC`
    );

    if (rows.length === 0) {
      return NextResponse.json({
        TemplateName: 'Mẫu in chuẩn K80',
        PaperSize: 'k80',
        ShopName: 'CHUM CHUM BAKERY',
        ShopAddress: 'Số 18 Ngõ 120 Trần Cung, Cầu Giấy, Hà Nội',
        ShopPhone: '0988.123.456',
        WifiInfo: 'WiFi: ChumChum_Bakery / Pass: chumchum68',
        HeaderTitle: 'PHIẾU THANH TOÁN',
        FooterMessage: 'Cảm ơn Quý khách & Hẹn gặp lại!',
        ShowLogo: true,
        ShowCashier: true,
        ShowTable: true,
        ShowCustomer: false,
        ShowItemNote: true,
        ShowQrCode: true,
        ShowPaymentQr: true,
        ShowEInvoiceQr: true,
        QrType: 'vietqr',
      });
    }

    return NextResponse.json(rows[0]);
  } catch (error: any) {
    console.error('Error fetching receipt template:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy mẫu in hóa đơn' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requirePermission(req, 'Menu_POSReceiptTemplate', 'edit');
  if (auth instanceof NextResponse) return auth;
  try {
    await ensureQrColumns();
    const body = await req.json().catch(() => ({}));
    const str = (v: unknown, def: string, max: number) => String(v ?? def).slice(0, max);
    const bit = (v: unknown, def: boolean) => ((v === undefined || v === null ? def : !!v) ? 1 : 0);

    const params = {
      TemplateName: { value: str(body.TemplateName, 'Mẫu in chuẩn K80', 100) },
      PaperSize: { value: body.PaperSize === 'k57' ? 'k57' : 'k80' },
      ShopName: { value: str(body.ShopName, 'CHUM CHUM BAKERY', 255) },
      ShopAddress: { value: str(body.ShopAddress, '', 255) },
      ShopPhone: { value: str(body.ShopPhone, '', 50) },
      WifiInfo: { value: str(body.WifiInfo, '', 100) },
      HeaderTitle: { value: str(body.HeaderTitle, 'PHIẾU THANH TOÁN', 100) },
      FooterMessage: { value: str(body.FooterMessage, 'Cảm ơn Quý khách & Hẹn gặp lại!', 1000) },
      ShowLogo: { value: bit(body.ShowLogo, true) },
      ShowCashier: { value: bit(body.ShowCashier, true) },
      ShowTable: { value: bit(body.ShowTable, true) },
      ShowCustomer: { value: bit(body.ShowCustomer, false) },
      ShowItemNote: { value: bit(body.ShowItemNote, true) },
      ShowQrCode: { value: bit(body.ShowQrCode, true) },
      ShowPaymentQr: { value: bit(body.ShowPaymentQr, true) },
      ShowEInvoiceQr: { value: bit(body.ShowEInvoiceQr, true) },
      QrType: { value: body.QrType === 'custom_url' ? 'custom_url' : 'vietqr' },
      CustomQrUrl: { value: str(body.CustomQrUrl, '', 500).trim() || null },
    };

    const existing = await executeQuery<any>(`SELECT TOP 1 Id FROM PosReceiptTemplates ORDER BY Id DESC`);

    if (existing.length > 0) {
      await executeNonQuery(
        `UPDATE PosReceiptTemplates SET
           TemplateName = @TemplateName, PaperSize = @PaperSize, ShopName = @ShopName,
           ShopAddress = @ShopAddress, ShopPhone = @ShopPhone, WifiInfo = @WifiInfo,
           HeaderTitle = @HeaderTitle, FooterMessage = @FooterMessage,
           ShowLogo = @ShowLogo, ShowCashier = @ShowCashier, ShowTable = @ShowTable,
           ShowCustomer = @ShowCustomer, ShowItemNote = @ShowItemNote, ShowQrCode = @ShowQrCode,
           ShowPaymentQr = @ShowPaymentQr, ShowEInvoiceQr = @ShowEInvoiceQr,
           QrType = @QrType, CustomQrUrl = @CustomQrUrl, UpdatedAt = GETDATE()
         WHERE Id = @Id`,
        { ...params, Id: { value: existing[0].Id } }
      );
    } else {
      await executeNonQuery(
        `INSERT INTO PosReceiptTemplates (
           TemplateName, PaperSize, ShopName, ShopAddress, ShopPhone, WifiInfo,
           HeaderTitle, FooterMessage, ShowLogo, ShowCashier, ShowTable,
           ShowCustomer, ShowItemNote, ShowQrCode, ShowPaymentQr, ShowEInvoiceQr, QrType, CustomQrUrl
         ) VALUES (
           @TemplateName, @PaperSize, @ShopName, @ShopAddress, @ShopPhone, @WifiInfo,
           @HeaderTitle, @FooterMessage, @ShowLogo, @ShowCashier, @ShowTable,
           @ShowCustomer, @ShowItemNote, @ShowQrCode, @ShowPaymentQr, @ShowEInvoiceQr, @QrType, @CustomQrUrl
         )`,
        params
      );
    }

    return NextResponse.json({ success: true, message: 'Đã lưu mẫu thiết kế hóa đơn thành công!' });
  } catch (error: any) {
    console.error('Error updating receipt template:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lưu mẫu in hóa đơn' }, { status: 500 });
  }
}
