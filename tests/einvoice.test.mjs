// Hóa đơn điện tử: tách thuế từ giá đã gồm thuế, tổng phải đúng bằng số khách trả
import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, buildInvoiceData } from '../src/lib/einvoice/build.ts';

const line = (qty, price, discount = 0, name = 'Bánh') => ({ name, qty, price, discount });

function checkConsistent(inv, paid) {
  assert.equal(inv.totals.TotalAmount, paid);
  assert.equal(inv.totals.TotalAmountWithoutVAT + inv.totals.TotalVATAmount, paid);
  assert.equal(inv.totals.TotalSaleAmount - inv.totals.TotalDiscountAmount, inv.totals.TotalAmountWithoutVAT);
  assert.equal(inv.taxRateInfo[0].AmountWithoutVATOC, inv.totals.TotalAmountWithoutVAT);
  for (const d of inv.details) assert.equal(d.AmountOC - d.DiscountAmountOC, d.AmountWithoutVATOC);
}

test('thuế 8%: 108.000 = 100.000 + 8.000', () => {
  const inv = buildInvoiceData([line(2, 54000)], 108000, 8);
  assert.equal(inv.totals.TotalAmountWithoutVAT, 100000);
  assert.equal(inv.totals.TotalVATAmount, 8000);
  assert.equal(inv.details[0].UnitPrice, 50000);
  checkConsistent(inv, 108000);
});

test('giảm giá cả đơn chia theo tỷ lệ, không lệch đồng nào', () => {
  const inv = buildInvoiceData([line(3, 35000), line(1, 220000), line(7, 12345)], 377777, 8);
  checkConsistent(inv, 377777);
});

test('tổng luôn khớp với nhiều giỏ hàng và mức giảm khác nhau', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 500; i++) {
    const lines = Array.from({ length: 1 + rnd(6) }, () => line(1 + rnd(9), 1000 + rnd(400000)));
    const gross = lines.reduce((s, l) => s + l.qty * l.price, 0);
    const paid = gross - rnd(Math.floor(gross / 2));
    checkConsistent(buildInvoiceData(lines, paid, [0, 5, 8, 10][rnd(4)]), paid);
  }
});

test('trả nhiều hơn tiền hàng thì thêm dòng phụ thu', () => {
  const inv = buildInvoiceData([line(1, 100000)], 130000, 8);
  assert.equal(inv.details[1].ItemName, 'Phụ thu');
  checkConsistent(inv, 130000);
});

test('món tặng 0 đồng là hàng khuyến mại', () => {
  const inv = buildInvoiceData([line(1, 100000), line(1, 0, 0, 'Nến')], 100000, 8);
  assert.deepEqual(inv.details.map((d) => d.ItemType), [1, 2]);
  checkConsistent(inv, 100000);
});

test('không có dòng hàng thì báo lỗi', () => {
  assert.throws(() => buildInvoiceData([], 0, 8), /không có dòng hàng/);
  assert.throws(() => buildInvoiceData([line(0, 1000)], 0, 8), /không có dòng hàng/);
});

test('chia tiền: phần dư dồn vào dòng lớn nhất', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(0, [5, 5]), [0, 0]);
  assert.deepEqual(allocate(10, [0, 0]), [0, 0]);
});
