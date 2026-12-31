// Chạy: npm run test:unit — xếp món lên trang cửa hàng online
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupShelves, pickHero, plainText, splitShelf } from '../src/lib/shop/shelves.ts';

const it = (id, category, o = {}) => ({ id, name: `Món ${id}`, category, imageUrl: '/a.jpg', available: 5, ...o });
const ids = (l) => l.map((i) => i.id);

test('mở đầu theo danh sách của tiệm, bỏ món hết hoặc không có ảnh', () => {
  const items = [it(1, 'A'), it(2, 'A', { available: 0 }), it(3, 'B', { imageUrl: null }), it(4, 'C')];
  assert.deepEqual(ids(pickHero(items, [4, 2, 3, 1], 3, false)), [4, 1]);
});

test('thiếu món thì lấy thêm mỗi danh mục 1 món, rồi mới lặp danh mục', () => {
  const items = [it(1, 'A'), it(2, 'A'), it(3, 'B'), it(4, 'C')];
  assert.deepEqual(ids(pickHero(items, [2], 3, false)), [2, 3, 4]);
  assert.deepEqual(ids(pickHero([it(1, 'A'), it(2, 'A'), it(3, 'A')], [], 3, false)), [1, 2, 3]);
});

test('đang nói "cho hôm nay" thì không đưa món đặt trước lên mở đầu', () => {
  const items = [it(1, 'A', { available: 0, preorder: true }), it(2, 'B')];
  assert.deepEqual(ids(pickHero(items, [1], 3, true)), [2]);
  assert.deepEqual(ids(pickHero(items, [1], 3, false)), [1, 2]);
});

test('bánh bán từng chiếc không lên mở đầu', () => {
  assert.deepEqual(ids(pickHero([it(1, 'Gato', { units: [{ id: 9, photoUrl: '/u.jpg' }] }), it(2, 'A')], [1], 3, true)), [2]);
});

test('chia kệ: chỉ món đặt được, giữ thứ tự danh mục, gato tách riêng', () => {
  const r = groupShelves([it(1, 'B'), it(2, 'Gato'), it(3, 'A'), it(4, 'B'), it(5, 'C', { available: 0 }), it(6, 'C', { available: 0, preorder: true })], 'Gato');
  assert.deepEqual(ids(r.cakes), [2]);
  assert.deepEqual(r.shelves.map((s) => [s.category, ids(s.items)]), [['B', [1, 4]], ['A', [3]], ['C', [6]]]);
});

test('món chưa có ảnh nằm ở danh sách gọn', () => {
  const r = splitShelf([it(1, 'A'), it(2, 'A', { imageUrl: null }), it(3, 'A')]);
  assert.deepEqual([ids(r.photo), ids(r.plain)], [[1, 3], [2]]);
});

test('tìm bỏ dấu', () => {
  assert.equal(plainText('Bánh Đậu Đỏ'), 'banh dau do');
});
