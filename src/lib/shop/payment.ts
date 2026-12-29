/**
 * Thanh toán chuyển khoản (VietQR) cho đơn đặt trên web.
 *
 * - Tài khoản nhận = cấu hình POS → Cấu hình Ngân hàng QR (bảng PosPaymentSettings). Chưa cấu hình → chỉ thanh toán khi nhận.
 * - Nội dung chuyển khoản = mã đơn bỏ dấu "-" (DHO-261205-001 → DHO261205001) vì nhiều ngân hàng tự bỏ ký tự đặc biệt.
 * - Tiền về được xác nhận bởi SMS ngân hàng chuyển tiếp từ iPhone (lib/payments/bankSms.ts) → confirmWebOrderTransfer.
 * - Cột ChatOrders mới (tự thêm): PayMethod (cod|transfer), PayDeadline (UTC), PaidAt (UTC), PaidAmount, PaymentRef.
 *   Tiền nhận được cộng vào Deposit (đã cọc) → màn Đơn chat / bếp thấy "đã cọc", còn lại = Total − Deposit.
 * - Chuyển thiếu: cộng vào Deposit, chờ khách chuyển nốt phần còn lại (cùng nội dung) — đủ thì PaidAt được ghi.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { ShopSettings } from './settings';
import { ceilMoney } from '@/lib/utils';

export type PayMethod = 'cod' | 'transfer';

let colsReady: Promise<void> | null = null;
export function ensurePaymentColumns(): Promise<void> {
  if (!colsReady) {
    colsReady = executeNonQuery(`
      IF OBJECT_ID('ChatOrders') IS NULL RETURN;
      IF COL_LENGTH('ChatOrders', 'PayMethod') IS NULL ALTER TABLE ChatOrders ADD PayMethod VARCHAR(20) NULL;
      IF COL_LENGTH('ChatOrders', 'PayDeadline') IS NULL ALTER TABLE ChatOrders ADD PayDeadline DATETIME2 NULL;
      IF COL_LENGTH('ChatOrders', 'PaidAt') IS NULL ALTER TABLE ChatOrders ADD PaidAt DATETIME2 NULL;
      IF COL_LENGTH('ChatOrders', 'PaidAmount') IS NULL ALTER TABLE ChatOrders ADD PaidAmount DECIMAL(18,2) NULL;
      IF COL_LENGTH('ChatOrders', 'PaymentRef') IS NULL ALTER TABLE ChatOrders ADD PaymentRef NVARCHAR(200) NULL;`)
      .then(() => undefined)
      .catch((err) => {
        colsReady = null;
        throw err;
      });
  }
  return colsReady;
}

export interface BankAccount {
  bin: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

/** Số tài khoản mẫu ghi sẵn lúc cài đặt, không phải của tiệm: không bao giờ đưa cho khách */
const SAMPLE_ACCOUNT = '0988123456';

/** Tài khoản nhận tiền đã cấu hình ở POS (null = chưa cấu hình → không cho chuyển khoản) */
export async function getBankAccount(): Promise<BankAccount | null> {
  const rows = await executeQuery<any>(
    `SELECT TOP 1 BankBin, BankName, AccountNumber, AccountHolder FROM PosPaymentSettings WHERE IsActive = 1 ORDER BY Id DESC`
  ).catch(() => []);
  const r = rows[0];
  if (!r || !String(r.AccountNumber || '').trim() || !String(r.BankBin || '').trim()) return null;
  if (String(r.AccountNumber).trim() === SAMPLE_ACCOUNT) return null;
  return {
    bin: String(r.BankBin).trim(),
    bankName: String(r.BankName || '').trim(),
    accountNumber: String(r.AccountNumber).trim(),
    accountHolder: String(r.AccountHolder || '').trim(),
  };
}

/** Cách thanh toán thực tế: chưa có tài khoản ngân hàng → chỉ khi nhận hàng */
export function effectivePayMode(s: ShopSettings, bank: BankAccount | null): ShopSettings['payMode'] {
  return bank ? s.payMode : 'cod';
}

/** DHO-261205-001 → DHO261205001 */
export const transferContent = (orderCode: string) => orderCode.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function vietQrUrl(bank: BankAccount, amount: number, content: string) {
  return `https://img.vietqr.io/image/${bank.bin}-${bank.accountNumber}-compact2.png?amount=${Math.round(amount)}&addInfo=${encodeURIComponent(
    content
  )}&accountName=${encodeURIComponent(bank.accountHolder)}`;
}

/** Ghi cách thanh toán lúc tạo đơn web */
export async function setOrderPayMethod(orderId: number, method: PayMethod, timeoutMinutes: number) {
  await ensurePaymentColumns();
  await executeNonQuery(
    `UPDATE ChatOrders SET PayMethod = @M,
       PayDeadline = CASE WHEN @M = 'transfer' AND @T > 0 THEN DATEADD(MINUTE, @T, SYSUTCDATETIME()) ELSE NULL END
     WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: orderId },
      M: { type: sql.VarChar(20), value: method },
      T: { type: sql.Int, value: timeoutMinutes },
    }
  );
}

export interface WebPayment {
  method: PayMethod;
  paid: boolean;
  paidAt: string | null;
  paidAmount: number;
  /** Số còn phải chuyển */
  due: number;
  deadline: string | null;
  cancelled: boolean;
  /** Chỉ có khi method = transfer và chưa trả đủ */
  transfer?: { content: string; qrUrl: string; bankName: string; accountNumber: string; accountHolder: string };
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Trạng thái thanh toán của 1 đơn (row có Total, Deposit, Status, OrderCode + các cột thanh toán) */
export function buildWebPayment(o: any, bank: BankAccount | null): WebPayment | null {
  if (o.PayMethod !== 'transfer' && o.PayMethod !== 'cod') return null;
  const total = Number(o.Total) || 0;
  const due = Math.max(0, total - (Number(o.Deposit) || 0));
  const paid = !!o.PaidAt;
  const cancelled = o.Status === 'cancelled';
  const p: WebPayment = {
    method: o.PayMethod,
    paid,
    paidAt: iso(o.PaidAt),
    paidAmount: Number(o.PaidAmount) || 0,
    due: paid ? 0 : due,
    deadline: iso(o.PayDeadline),
    cancelled,
  };
  if (o.PayMethod === 'transfer' && !paid && !cancelled && bank && due > 0) {
    const content = transferContent(o.OrderCode);
    p.transfer = {
      content,
      qrUrl: vietQrUrl(bank, due, content),
      bankName: bank.bankName,
      accountNumber: bank.accountNumber,
      accountHolder: bank.accountHolder,
    };
  }
  return p;
}

export type WebTransferResult =
  | { status: 'paid' | 'partial'; orderId: number; orderCode: string; due: number }
  | { status: 'already_paid' | 'cancelled_order'; orderId: number; orderCode: string }
  | { status: 'not_found' };

/** Tiền về cho đơn web (mã DHO-…). Cộng dồn vào Deposit; đủ tổng tiền → PaidAt. */
export async function confirmWebOrderTransfer(orderCode: string, amount: number, reference: string, by: string): Promise<WebTransferResult> {
  await ensurePaymentColumns();
  const rows = await executeQuery<any>(
    `SELECT TOP 1 Id, OrderCode, Status, Total, Deposit, PaidAt, PaidAmount FROM ChatOrders WHERE OrderCode = @C`,
    { C: { type: sql.NVarChar(30), value: orderCode } }
  );
  const o = rows[0];
  if (!o) return { status: 'not_found' };
  const orderId = Number(o.Id);
  if (o.PaidAt) return { status: 'already_paid', orderId, orderCode };

  const updated = await executeQuery<any>(
    `UPDATE ChatOrders SET
       PaidAmount = ISNULL(PaidAmount, 0) + @A,
       Deposit = ISNULL(Deposit, 0) + @A,
       PaymentRef = LEFT(CONCAT(CASE WHEN PaymentRef IS NULL THEN '' ELSE PaymentRef + ' | ' END, @Ref), 200),
       PaidAt = CASE WHEN ISNULL(Deposit, 0) + @A >= Total THEN SYSUTCDATETIME() ELSE NULL END,
       UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.PaidAt, INSERTED.Total, INSERTED.Deposit
     WHERE Id = @Id AND PaidAt IS NULL`,
    {
      Id: { type: sql.Int, value: orderId },
      A: { type: sql.Decimal(18, 2), value: amount },
      Ref: { type: sql.NVarChar(200), value: reference.slice(0, 120) },
    }
  );
  if (!updated.length) return { status: 'already_paid', orderId, orderCode };
  const u = updated[0];
  const due = Math.max(0, (Number(u.Total) || 0) - (Number(u.Deposit) || 0));
  const vnd = (n: number) => ceilMoney(n).toLocaleString('vi-VN') + 'đ';
  const text =
    o.Status === 'cancelled'
      ? `Nhận chuyển khoản ${vnd(amount)} cho đơn ĐÃ HUỶ — cần liên hệ khách hoàn tiền hoặc khôi phục đơn`
      : u.PaidAt
        ? `Khách đã chuyển khoản đủ ${vnd(amount)} (tự xác nhận)`
        : `Khách chuyển khoản ${vnd(amount)} — còn thiếu ${vnd(due)}`;

  try {
    const { logAudit } = await import('@/lib/audit');
    await logAudit(by, by, 'UPDATE', 'ChatOrders', String(orderId), `Đơn ${orderCode}: ${text}`);
    const tasks = await executeQuery<any>('SELECT Id FROM ProductionTasks WHERE ChatOrderId = @O', { O: { type: sql.Int, value: orderId } });
    if (tasks[0]) {
      const { logTaskEvent } = await import('@/lib/production/tasks');
      await logTaskEvent(Number(tasks[0].Id), by, text);
    }
    const { emitChat } = await import('@/lib/chat/bus');
    emitChat({ type: 'order', orderId });
  } catch (e) {
    console.error('[shop-pay] ghi nhật ký thanh toán lỗi', e);
  }
  if (o.Status === 'cancelled') return { status: 'cancelled_order', orderId, orderCode };
  // Đủ tiền + việc bếp chỉ còn bước "Đã giao khách" → tự hoàn thành (không cần nhân viên bấm)
  if (u.PaidAt) {
    try {
      const t = await executeQuery<any>('SELECT Id FROM ProductionTasks WHERE ChatOrderId = @O', { O: { type: sql.Int, value: orderId } });
      if (t[0]) {
        const { autoFinishPaidOrderTask } = await import('@/lib/production/tasks');
        await autoFinishPaidOrderTask(Number(t[0].Id), by);
      }
    } catch (e) {
      console.error('[shop-pay] tự hoàn thành việc lỗi', e);
    }
  }
  return { status: u.PaidAt ? 'paid' : 'partial', orderId, orderCode, due };
}

export const PAY_TIMEOUT_USER = 'Hệ thống (quá hạn chuyển khoản)';

/** Huỷ đơn web chọn chuyển khoản mà quá hạn chưa nhận đồng nào (trả lại hàng đang giữ). Gọi mỗi phút từ bộ hẹn giờ. */
export async function cancelExpiredUnpaidWebOrders(): Promise<number> {
  await ensurePaymentColumns();
  const rows = await executeQuery<any>(
    `SELECT TOP 50 Id FROM ChatOrders
     WHERE Channel = 'web' AND PayMethod = 'transfer' AND PaidAt IS NULL AND ISNULL(PaidAmount, 0) = 0
       AND PayDeadline IS NOT NULL AND PayDeadline < SYSUTCDATETIME() AND Status = 'new'`
  );
  if (!rows.length) return 0;
  const { updateChatOrderStatus } = await import('@/lib/chat/orders');
  let n = 0;
  for (const r of rows) {
    try {
      await updateChatOrderStatus(Number(r.Id), 'cancelled', PAY_TIMEOUT_USER);
      n++;
    } catch (e) {
      console.error('[shop-pay] tự huỷ đơn quá hạn lỗi', r.Id, e);
    }
  }
  return n;
}

/** Trạng thái thanh toán đơn web theo mã + SĐT (SĐT đóng vai trò mật khẩu như trang tra cứu) */
export async function getWebOrderPayment(code: string, phone: string) {
  await ensurePaymentColumns();
  const rows = await executeQuery<any>(
    `SELECT TOP 1 OrderCode, Status, Total, Deposit, PayMethod, PayDeadline, PaidAt, PaidAmount
     FROM ChatOrders WHERE OrderCode = @C AND Phone = @P AND Channel = 'web'`,
    { C: { type: sql.NVarChar(30), value: code }, P: { type: sql.NVarChar(20), value: phone } }
  );
  if (!rows[0]) return null;
  const bank = rows[0].PayMethod === 'transfer' ? await getBankAccount() : null;
  return { status: String(rows[0].Status), payment: buildWebPayment(rows[0], bank) };
}
