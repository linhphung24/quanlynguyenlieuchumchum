// Chạy: npm run test:unit — đặt trước món đang hết trên cửa hàng online
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPreorder,
  planOrder,
  preorderEarliest,
  preorderLabel,
  preorderSlots,
  preorderTimeError,
  stockSlots,
} from '../src/lib/shop/preorder.ts';

const RULES = { enabled: true, cutoff: '18:00', from: '10:00', to: '21:00', maxDays: 7 };
/** Giờ VN → ms (ghi rõ +07:00 nên không phụ thuộc múi giờ máy chạy) */
const vn = (s) => Date.parse(`${s}:00+07:00`);
const iso = (t) => new Date(t).toISOString();

test('đặt lúc 17:59 nhận từ 10:00 hôm sau, đúng 18:00 thì sang ngày kia', () => {
  assert.equal(preorderEarliest(vn('2027-01-05T17:59'), RULES), vn('2027-01-06T10:00'));
  assert.equal(preorderEarliest(vn('2027-01-05T18:00'), RULES), vn('2027-01-07T10:00'));
});

test('sau nửa đêm tính theo ngày mới của giờ VN (UTC vẫn là hôm trước)', () => {
  const now = vn('2027-01-06T00:30');
  assert.equal(iso(now), '2027-01-05T17:30:00.000Z');
  assert.equal(preorderEarliest(now, RULES), vn('2027-01-07T10:00'));
});

test('cuối tháng: tối 31/01 nhận từ 02/02', () => {
  const now = vn('2027-01-31T23:30');
  assert.equal(preorderEarliest(now, RULES), vn('2027-02-02T10:00'));
  assert.equal(preorderLabel(now, RULES), 'Đặt trước, lấy từ 02/02');
  assert.equal(preorderLabel(vn('2027-01-31T09:00'), RULES), 'Đặt trước, mai lấy');
});

test('kiểm tra giờ nhận: sớm quá, quá 7 ngày, ngoài giờ', () => {
  const now = vn('2027-01-05T09:00');
  assert.match(preorderTimeError(vn('2027-01-05T15:00'), now, RULES), /sớm nhất 10:00 ngày 06\/01/);
  assert.match(preorderTimeError(vn('2027-01-06T09:30'), now, RULES), /sớm nhất/);
  assert.equal(preorderTimeError(vn('2027-01-06T10:00'), now, RULES), null);
  assert.equal(preorderTimeError(vn('2027-01-12T21:00'), now, RULES), null);
  assert.match(preorderTimeError(vn('2027-01-13T10:00'), now, RULES), /tối đa 7 ngày/);
  assert.match(preorderTimeError(vn('2027-01-08T09:00'), now, RULES), /10:00 đến 21:00/);
  assert.match(preorderTimeError(vn('2027-01-08T21:30'), now, RULES), /10:00 đến 21:00/);
});

test('mốc giờ đặt trước: 7 ngày, mỗi ngày 10:00 tới 21:00 cách 30 phút', () => {
  const days = preorderSlots(vn('2027-01-05T09:00'), RULES);
  assert.equal(days.length, 7);
  assert.equal(days[0].slots[0], vn('2027-01-06T10:00'));
  assert.equal(days[0].slots.length, 23); // 10:00 → 21:00 = 11 tiếng = 22 khoảng = 23 mốc
  assert.equal(days[6].slots.at(-1), vn('2027-01-12T21:00'));
  // Đặt sau 18:00 thì mất ngày mai
  assert.equal(preorderSlots(vn('2027-01-05T18:00'), RULES).length, 6);
});

test('cài đặt đặt xa nhất 1 ngày: sau 18:00 vẫn còn đúng 1 ngày để chọn', () => {
  const r = { ...RULES, maxDays: 1 };
  const now = vn('2027-01-05T19:00');
  const days = preorderSlots(now, r);
  assert.equal(days.length, 1);
  assert.equal(days[0].slots[0], vn('2027-01-07T10:00'));
  assert.equal(preorderTimeError(days[0].slots[0], now, r), null);
});

test('mọi mốc giờ hiện cho khách đều được máy chủ nhận', () => {
  for (const t of ['2027-01-05T00:00', '2027-01-05T17:59', '2027-01-05T18:00', '2027-02-28T23:59']) {
    for (const d of preorderSlots(vn(t), RULES)) for (const s of d.slots) assert.equal(preorderTimeError(s, vn(t), RULES), null);
  }
});

test('mốc giờ bánh có sẵn: chỉ hôm nay khi số ngày hẹn trước = 0, hết giờ thì không còn mốc', () => {
  const r = { openTime: '08:00', closeTime: '21:00', leadMinutes: 60, maxDays: 0 };
  const days = stockSlots(vn('2027-01-05T18:10'), r);
  assert.equal(days.length, 1);
  assert.deepEqual(days[0].slots.map(iso), ['19:30', '20:00', '20:30', '21:00'].map((h) => iso(vn(`2027-01-05T${h}`))));
  assert.equal(stockSlots(vn('2027-01-05T20:01'), r).length, 0);
});

test('món nào đặt trước được', () => {
  const cats = ['Bánh Mì', 'Trà'];
  assert.equal(canPreorder({ category: 'Trà', unitCount: 0 }, cats, true), true);
  assert.equal(canPreorder({ category: 'Nhân trung thu', unitCount: 0 }, cats, true), false);
  assert.equal(canPreorder({ category: 'Trà', unitCount: 2 }, cats, true), false, 'bán theo từng chiếc thì không');
  assert.equal(canPreorder({ category: 'Trà', unitCount: 0 }, cats, false), false, 'đang tắt');
});

const line = (id, qty, available, preorder) => ({ id, qty, available, preorder });
const plan = (lines, extra = {}) => planOrder({ lines, unitCount: 0, dayDiff: 0, stockMaxDays: 0, ...extra });

test('đủ hàng, nhận hôm nay: đơn thường', () => {
  assert.deepEqual(plan([line(1, 2, 2, true), line(2, 1, 5, false)]), { kind: 'stock' });
  assert.deepEqual(plan([line(1, 2, 2, true)], { dayDiff: null }), { kind: 'stock' });
});

test('vượt số còn: đặt trước nếu được phép, không thì báo thiếu đúng món', () => {
  assert.deepEqual(plan([line(1, 3, 2, true)]), { kind: 'preorder' });
  assert.deepEqual(plan([line(1, 3, 2, true), line(2, 1, 0, false)]), { kind: 'short', ids: [2] });
});

test('ngày nhận xa hơn số ngày cho hàng có sẵn: thành đơn đặt trước', () => {
  assert.deepEqual(plan([line(1, 1, 9, true)], { dayDiff: 1 }), { kind: 'preorder' });
  assert.deepEqual(plan([line(1, 1, 9, true)], { dayDiff: 2, stockMaxDays: 2 }), { kind: 'stock' });
});

test('đơn đặt trước không đi chung chiếc gato theo ảnh hay món không nhận đặt trước', () => {
  assert.deepEqual(plan([line(1, 1, 0, true)], { unitCount: 1 }), { kind: 'split', reason: 'units', ids: [] });
  assert.deepEqual(plan([line(1, 1, 0, true), line(2, 1, 5, false)]), { kind: 'split', reason: 'category', ids: [2] });
  assert.deepEqual(plan([], { unitCount: 1, dayDiff: 3 }), { kind: 'split', reason: 'units', ids: [] });
});
