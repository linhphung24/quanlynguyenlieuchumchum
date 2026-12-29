import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, executeNonQuery } from '@/lib/db';
import { requirePermission } from '@/lib/serverAuth';
import { SAMPLE_ACCOUNT } from '@/lib/vietqr';

// Đọc DB mỗi lần gọi: không có dòng này Next build sẵn GET thành file tĩnh → dữ liệu cũ + PUT bị 405
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const rows = await executeQuery<any>(
      `SELECT TOP 1 * FROM PosPaymentSettings WHERE IsActive = 1 ORDER BY Id DESC`
    );

    if (rows.length === 0) {
      // Chưa cấu hình: để trống số tài khoản, màn hình sẽ không tạo QR
      return NextResponse.json({
        BankBin: '970422',
        BankName: 'MBBank',
        AccountNumber: '',
        AccountHolder: '',
        QrPrefix: 'CCB',
      });
    }

    // Số mẫu lúc cài đặt coi như chưa cấu hình → popup QR, bill tạm tính, màn hình khách đều không hiện QR
    if (String(rows[0].AccountNumber || '').trim() === SAMPLE_ACCOUNT) {
      return NextResponse.json({ ...rows[0], AccountNumber: '', AccountHolder: '' });
    }
    return NextResponse.json(rows[0]);
  } catch (error: any) {
    console.error('Error fetching payment settings:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lấy cấu hình thanh toán' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requirePermission(req, 'Menu_POSPaymentSettings', 'edit');
  if (auth instanceof NextResponse) return auth;
  try {
    const body = await req.json().catch(() => ({}));
    const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
    const BankBin = str(body.BankBin, 20) || '970422';
    const BankName = str(body.BankName, 100) || 'MBBank';
    const AccountNumber = str(body.AccountNumber, 50).replace(/\s+/g, '');
    const AccountHolder = str(body.AccountHolder, 150).toUpperCase();
    const QrPrefix = str(body.QrPrefix, 20).toUpperCase() || 'CCB';
    const WebhookSecret = str(body.WebhookSecret, 255) || null;

    if (!/^\d{6}$/.test(BankBin)) return NextResponse.json({ error: 'Mã BIN ngân hàng phải gồm 6 chữ số' }, { status: 400 });
    if (!/^[0-9A-Za-z]{4,30}$/.test(AccountNumber)) return NextResponse.json({ error: 'Số tài khoản không hợp lệ' }, { status: 400 });
    if (AccountNumber === SAMPLE_ACCOUNT) return NextResponse.json({ error: 'Đây là số tài khoản mẫu, không phải của tiệm. Nhập số tài khoản thật.' }, { status: 400 });
    if (!AccountHolder) return NextResponse.json({ error: 'Vui lòng nhập tên chủ tài khoản' }, { status: 400 });

    const params = {
      BankBin: { value: BankBin },
      BankName: { value: BankName },
      AccountNumber: { value: AccountNumber },
      AccountHolder: { value: AccountHolder },
      QrPrefix: { value: QrPrefix },
      WebhookSecret: { value: WebhookSecret },
    };
    const existing = await executeQuery<any>(`SELECT TOP 1 Id FROM PosPaymentSettings ORDER BY Id DESC`);

    if (existing.length > 0) {
      await executeNonQuery(
        `UPDATE PosPaymentSettings SET
           BankBin = @BankBin, BankName = @BankName, AccountNumber = @AccountNumber,
           AccountHolder = @AccountHolder, QrPrefix = @QrPrefix, WebhookSecret = @WebhookSecret,
           IsActive = 1, UpdatedAt = GETDATE()
         WHERE Id = @Id`,
        { ...params, Id: { value: existing[0].Id } }
      );
    } else {
      await executeNonQuery(
        `INSERT INTO PosPaymentSettings (BankBin, BankName, AccountNumber, AccountHolder, QrPrefix, WebhookSecret)
         VALUES (@BankBin, @BankName, @AccountNumber, @AccountHolder, @QrPrefix, @WebhookSecret)`,
        params
      );
    }

    return NextResponse.json({ success: true, message: 'Đã lưu cấu hình tài khoản VietQR' });
  } catch (error: any) {
    console.error('Error saving payment settings:', error);
    return NextResponse.json({ error: error.message || 'Lỗi lưu cấu hình thanh toán' }, { status: 500 });
  }
}
