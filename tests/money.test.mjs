// Tiền bán hàng: dòng món POS, đơn chat, làm tròn, điểm, chốt ca
import test from 'node:test';
import assert from 'node:assert/strict';
import { useDb, calls } from './support/db.mjs';
import { calcLine, sumLines, normalizePercent } from '../src/lib/pos/orderLines.ts';
import { lineDiscount, lineNet, shortMoney, buildOrderLines } from '../src/lib/chat/orderText.ts';
import { ceilMoney, fmtVnd } from '../src/lib/utils.ts';
import { rankForSpent } from '../src/lib/chat/loyalty.ts';
import { refreshClosedShiftTotals } from '../src/lib/pos/shifts.ts';

test('POS: chiết khấu % làm tròn tới đồng, không âm, không vượt thành tiền', () => {
  assert.deepEqual(calcLine({ Quantity: 3, Price: 35000, DiscountPercent: 10 }), { qty: 3, price: 35000, percent: 10, discount: 10500, subtotal: 94500 });
  assert.equal(calcLine({ Quantity: 1, Price: 33333, DiscountPercent: 15 }).discount, 5000); // 4999,95
  assert.equal(calcLine({ Quantity: 1, Price: 20000, DiscountPercent: 100 }).subtotal, 0);
  assert.equal(calcLine({ Quantity: 1, Price: 20000, DiscountPercent: 250 }).subtotal, 0);
  assert.equal(calcLine({ Quantity: 1, Price: 20000, Discount: 50000 }).subtotal, 0);
  assert.equal(calcLine({ Quantity: 1, Price: 20000, Discount: -5000 }).subtotal, 20000);
});

test('POS: có % thì bỏ qua số tiền giảm cũ; chỉ có số tiền thì giữ nguyên', () => {
  assert.equal(calcLine({ Quantity: 2, Price: 50000, Discount: 99999, DiscountPercent: 10 }).discount, 10000);
  assert.equal(calcLine({ Quantity: 2, Price: 50000, Discount: 7000 }).subtotal, 93000);
  assert.equal(calcLine({ Quantity: 2, Price: 50000, Discount: 7000, DiscountPercent: null }).subtotal, 93000);
});

test('POS: phần trăm nhập sai coi như không giảm', () => {
  for (const v of ['abc', -5, 0, null, undefined, NaN]) assert.equal(normalizePercent(v), 0);
  assert.equal(normalizePercent('12.345'), 12.35);
});

test('POS: tổng giỏ = cộng từng dòng', () => {
  const items = [{ Quantity: 3, Price: 35000, DiscountPercent: 10 }, { Quantity: 1, Price: 220000 }, { Quantity: 2, Price: 12500, Discount: 5000 }];
  const s = sumLines(items);
  assert.equal(s.gross, 350000);
  assert.equal(s.lineDiscount, 15500);
  assert.equal(s.subtotal, 334500);
  assert.equal(items.reduce((t, i) => t + calcLine(i).subtotal, 0), 334500);
});

test('đơn chat: giảm giá dòng theo % hoặc số tiền', () => {
  assert.equal(lineDiscount(2, 350000, 0, 10), 70000);
  assert.equal(lineDiscount(1, 350000, 50000), 50000);
  assert.equal(lineDiscount(1, 350000, 999999), 350000);
  assert.equal(lineDiscount(1, 350000, 50000, 200), 350000);
  assert.equal(lineNet({ qty: 2, price: 350000, discount: 70000 }), 630000);
});

test('đơn chat: đã cọc thì ghi số còn lại, cọc dư không ra số âm', () => {
  const order = {
    customerName: 'A', phone: '0900000000', deliveryAt: null, deliveryMethod: 'pickup', address: '', cakeMessage: '', accessories: '',
    items: [{ name: 'Gato', qty: 1, price: 350000 }], shippingFee: 0, discount: 0, pointsDiscount: 0, total: 350000, deposit: 100000,
  };
  assert.ok(buildOrderLines(order).includes('Đã cọc : 100k — Còn lại : 250k'));
  assert.ok(buildOrderLines({ ...order, deposit: 400000 }).includes('Đã cọc : 400k — Còn lại : 0k'));
});

test('hiển thị tiền: làm tròn lên, bỏ sai số dấu phẩy động', () => {
  assert.equal(ceilMoney(1000.1), 1001);
  assert.equal(ceilMoney(0.1 + 0.2 - 0.3), 0);
  assert.equal(ceilMoney(1.1 * 1000), 1100); // 1100.0000000000002
  assert.equal(ceilMoney(-1000.1), -1001);
  assert.equal(ceilMoney('abc'), 0);
  assert.equal(fmtVnd(1234567), '1.234.567');
  assert.equal(shortMoney(1250000), '1.250k');
  assert.equal(shortMoney(12500), '12.500đ');
});

test('hạng khách theo tổng chi tiêu, không tự tụt hạng', () => {
  assert.equal(rankForSpent(499999, 'regular'), 'regular');
  assert.equal(rankForSpent(500000, 'regular'), 'member');
  assert.equal(rankForSpent(2000000, 'member'), 'vip');
  assert.equal(rankForSpent(5000000, 'vip'), 'diamond');
  assert.equal(rankForSpent(2000000, 'diamond'), 'diamond');
  assert.equal(rankForSpent(0, 'vip'), 'vip');
});

const closedShift = (shift) => (text) => {
  if (/SELECT \* FROM PosShifts/.test(text)) return [{ Id: 7, OpeningCash: 1000000, ...shift }];
  if (/FROM PosOrders WHERE ShiftId/.test(text)) return [{ CashSales: 2500000, QRSales: 4000000, OtherSales: 0, TotalSales: 6500000 }];
  if (/AS PaidIn/.test(text)) return [{ PaidIn: 200000, PaidOut: 300000 }];
};

test('sửa đơn của ca đã chốt: tính lại lệch két và lệch chuyển khoản', async () => {
  useDb(closedShift({ ClosingCashActual: 3350000, ClosingTransferActual: 4100000 }));
  await refreshClosedShiftTotals(7);
  const u = calls.find((c) => /UPDATE PosShifts/.test(c.text)).values;
  assert.equal(u.CashDiff, -50000); // phải có 1.000.000 + 2.500.000 + 200.000 − 300.000 = 3.400.000
  assert.equal(u.TrDiff, 100000);
  assert.equal(u.Cash, 2500000);
});

test('chưa đối soát chuyển khoản thì để trống, không ghi lệch 0', async () => {
  useDb(closedShift({ ClosingCashActual: 3400000, ClosingTransferActual: null }));
  await refreshClosedShiftTotals(7);
  const u = calls.find((c) => /UPDATE PosShifts/.test(c.text)).values;
  assert.equal(u.CashDiff, 0);
  assert.equal(u.TrDiff, null);
});
