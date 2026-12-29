// Chạy: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import { stocktakeDiffs, stocktakeState, movementOf, normalizeReviewLines } from '../src/lib/production/stocktakeRules.ts';
import { normalizeTargets, totalPenalty, targetsLabel } from '../src/lib/production/violationTargets.ts';

const items = [
  { name: 'Bông lan', qty: 5, countedQty: 4, menuItemId: 1 },
  { name: 'Su kem', qty: 3, countedQty: 4, menuItemId: 2 },
  { name: 'Gato', qty: 2, countedQty: 2, menuItemId: 3 },
];

test('chỉ lấy món lệch, làm tròn 3 số', () => {
  assert.deepEqual(stocktakeDiffs(items).map((d) => [d.name, d.delta]), [['Bông lan', -1], ['Su kem', 1]]);
  assert.equal(stocktakeDiffs([{ name: 'x', qty: 0.3, countedQty: 0.1 + 0.2, menuItemId: 9 }]).length, 0);
  assert.equal(stocktakeDiffs([{ name: 'x', qty: 3, countedQty: null, menuItemId: 9 }]).length, 0);
});

test('trạng thái kiểm kê', () => {
  assert.equal(stocktakeState(items, false, null), 'counting');
  assert.equal(stocktakeState(items, true, null), 'pending');
  assert.equal(stocktakeState([items[2]], true, null), 'matched');
  assert.equal(stocktakeState(items, true, { by: 'A' }), 'resolved');
});

test('dòng kho theo cách xử lý', () => {
  assert.deepEqual(movementOf(-1, 'damaged'), { kind: 'waste', qty: -1 });
  assert.deepEqual(movementOf(-2, 'lost'), { kind: 'adjust', qty: -2 });
  assert.deepEqual(movementOf(1, 'found'), { kind: 'adjust', qty: 1 });
  assert.equal(movementOf(-1, 'miscount'), null);
});

test('phải chọn đủ và đúng cách xử lý', () => {
  const d = stocktakeDiffs(items);
  assert.throws(() => normalizeReviewLines(d, [{ menuItemId: 1, action: 'lost' }]), /Su kem/);
  assert.throws(() => normalizeReviewLines(d, [{ menuItemId: 1, action: 'found' }, { menuItemId: 2, action: 'found' }]), /Bông lan/);
  const ok = normalizeReviewLines(d, [{ menuItemId: 1, action: 'damaged' }, { menuItemId: 2, action: 'miscount' }]);
  assert.deepEqual(ok.map((l) => l.action), ['damaged', 'miscount']);
});

test('đối tượng vi phạm: tổ + nhiều người, bỏ trùng', () => {
  const t = normalizeTargets([
    { type: 'group', groupId: 3, penalty: 100000 },
    { type: 'user', user: ' An ', penalty: '50000' },
    { type: 'user', user: 'Bình' },
    { type: 'user', user: 'An', penalty: 1 },
  ]);
  assert.equal(t.length, 3);
  assert.deepEqual(t[1], { type: 'user', groupId: null, user: 'An', penalty: 50000 });
  assert.equal(totalPenalty(t), 150000);
  assert.equal(totalPenalty([{ type: 'user', groupId: null, user: 'An', penalty: null }]), null);
  assert.equal(targetsLabel([{ type: 'group', groupName: 'Tầng 2' }, { type: 'user', user: 'An' }]), 'tổ Tầng 2, An');
});

test('đối tượng vi phạm sai thì báo lỗi', () => {
  assert.throws(() => normalizeTargets([]), /ít nhất/);
  assert.throws(() => normalizeTargets([{ type: 'user', user: '' }]), /ít nhất/);
  assert.throws(() => normalizeTargets([{ type: 'user', user: 'An', penalty: -1 }]), /không hợp lệ/);
  assert.throws(() => normalizeTargets(Array.from({ length: 21 }, (_, i) => ({ type: 'user', user: 'U' + i }))), /20/);
});
