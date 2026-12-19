import { NextRequest, NextResponse } from 'next/server';
import { authedUser, getRights } from '@/lib/serverAuth';
import { logAudit } from '@/lib/audit';
import { canApproveExpense } from '@/lib/constants';
import { ShiftError } from '@/lib/pos/shifts';
import {
  countPendingExpenses,
  createExpenseVoucher,
  ensureExpenseSchema,
  listExpenseVouchers,
  readExpenseForm,
} from '@/lib/pos/expenseVouchers';
import { resolveStoreId } from '@/lib/stores';
import { ceilMoney } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const FEATURE = 'Menu_POSShifts';
const vnd = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;

/**
 * GET ?status=pending|approved|rejected|cancelled&from&to&shiftId&mine=1
 * Quyền: Xem ca bán hàng (Menu_POSShifts) hoặc vai trò duyệt phiếu chi (Kế toán / Quản lý).
 */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const approver = canApproveExpense(a.role);
  const rights = await getRights(req, FEATURE);
  if (!approver && !rights.view) {
    return NextResponse.json({ error: 'Tài khoản không có quyền xem phiếu chi bán hàng' }, { status: 403 });
  }
  try {
    await ensureExpenseSchema();
    const sp = req.nextUrl.searchParams;
    const [vouchers, pending] = await Promise.all([
      listExpenseVouchers({
        status: sp.get('status'),
        from: sp.get('from'),
        to: sp.get('to'),
        shiftId: Number(sp.get('shiftId')) || null,
        createdBy: sp.get('mine') ? a.user : null,
      }),
      countPendingExpenses(),
    ]);
    return NextResponse.json({
      vouchers,
      pending,
      rights: { create: rights.create, approve: approver },
      user: a.user,
    });
  } catch (error: any) {
    console.error('[expense-vouchers] GET', error);
    return NextResponse.json({ error: error.message || 'Lỗi tải phiếu chi' }, { status: 500 });
  }
}

/**
 * Lập phiếu chi bán hàng — CHỈ từ app điện thoại (token Bearer), multipart:
 * amount, content, payee?, note?, goodsPhotos[] (ảnh hàng hóa), receiptPhotos[] (ảnh giấy biên nhận).
 * Quyền: Thêm trên Menu_POSShifts (thu ngân). Phải đang có ca mở.
 */
export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId) return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  const rights = await getRights(req, FEATURE);
  if (!rights.create) {
    return NextResponse.json({ error: 'Tài khoản không có quyền lập phiếu chi bán hàng' }, { status: 403 });
  }
  if (!(req.headers.get('authorization') || '').toLowerCase().startsWith('bearer ')) {
    return NextResponse.json({ error: 'Phiếu chi bán hàng chỉ lập trên app điện thoại (chụp ảnh hàng hóa + biên nhận)' }, { status: 400 });
  }
  if (!(req.headers.get('content-type') || '').includes('multipart/form-data')) {
    return NextResponse.json({ error: 'Cần gửi dạng multipart/form-data kèm ảnh' }, { status: 400 });
  }
  try {
    await ensureExpenseSchema();
    const { goods, receipts, fields } = await readExpenseForm(await req.formData());
    const v = await createExpenseVoucher({
      storeId: await resolveStoreId(req, { sales: true }),
      amount: Number(fields.amount) || 0,
      content: fields.content || '',
      payee: fields.payee || '',
      note: fields.note || '',
      goods,
      receipts,
      user: a.user,
    });
    await logAudit(
      a.user,
      a.user,
      'CREATE',
      'PosExpenseVouchers',
      String(v.Id),
      `Lập phiếu chi bán hàng ${v.Code} (ca ${v.ShiftCode || '?'}) ${vnd(v.Amount)} — ${v.Content}${v.Payee ? ` — ${v.Payee}` : ''}`
    );
    return NextResponse.json({ success: true, voucher: v });
  } catch (error: any) {
    if (error instanceof ShiftError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[expense-vouchers] POST', error);
    return NextResponse.json({ error: error.message || 'Lỗi lập phiếu chi' }, { status: 500 });
  }
}
