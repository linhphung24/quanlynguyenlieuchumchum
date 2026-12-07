import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { getSmsKey, handleBankSms, listSmsLog, rotateSmsKey } from '@/lib/payments/bankSms';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_POSPaymentSettings';

/** GET — khoá bí mật cho Phím tắt iPhone + nhật ký SMS gần đây (quyền Sửa cấu hình thanh toán vì lộ khoá) */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const [key, log] = await Promise.all([getSmsKey(), listSmsLog(50)]);
    return NextResponse.json({ key, log });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

/** POST { action: 'rotate' } đổi khoá · { action: 'test', text } thử đọc 1 tin (không xác nhận đơn) */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json();
    if (b.action === 'rotate') {
      const key = await rotateSmsKey();
      await logAudit(a.user, a.user, 'UPDATE', 'PaymentConfig', 'bank_sms_key', 'Đổi khoá nhận SMS ngân hàng');
      return NextResponse.json({ key });
    }
    if (b.action === 'test') {
      return NextResponse.json(await handleBankSms({ text: String(b.text || ''), dryRun: true }));
    }
    return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
