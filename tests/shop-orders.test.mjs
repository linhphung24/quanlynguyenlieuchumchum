// Chạy: npm run test:unit — cài đặt, quy trình và chính sách của đơn đặt trước trên web
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeShopSettings, preorderRules, preorderWorkflowSteps, renameInList } from '../src/lib/shop/settings.ts';
import { soldOutToday } from '../src/lib/shop/preorder.ts';
import { customerSteps } from '../src/lib/shop/orderSteps.ts';
import { buildPolicy } from '../src/lib/site/policies.ts';

test('mặc định tắt đặt trước, 2 page có sẵn; lưu trống thì bỏ page', () => {
  const s = normalizeShopSettings({});
  assert.equal(s.preorderEnabled, false);
  assert.deepEqual([s.preorderCutoff, s.preorderFrom, s.preorderMaxDays], ['18:00', '10:00', 7]);
  assert.equal(s.cakeContactUrl, 'https://www.facebook.com/tiembanhchumchum');
  assert.equal(s.snackContactUrl, 'https://www.facebook.com/LeLaTraBanh');
  assert.equal(normalizeShopSettings({ snackContactUrl: '' }).snackContactUrl, '');
  assert.equal(normalizeShopSettings({ snackContactUrl: 'javascript:alert(1)' }).snackContactUrl, '');
});

test('danh mục được đặt trước đọc được cả mảng lẫn chuỗi JSON, hỏng thì coi như trống', () => {
  assert.deepEqual(normalizeShopSettings({ preorderCategories: ['Trà', ' Trà ', ''] }).preorderCategories, ['Trà']);
  assert.deepEqual(normalizeShopSettings({ preorderCategories: '["Bánh Mì","Trà"]' }).preorderCategories, ['Bánh Mì', 'Trà']);
  assert.deepEqual(normalizeShopSettings({ preorderCategories: '["Bánh' }).preorderCategories, []);
});

test('chỉ chạy khi cửa hàng mở, đã bật và đã chọn danh mục; giờ nhận nằm trong giờ mở cửa', () => {
  const on = { enabled: true, preorderEnabled: true, preorderCategories: ['Trà'], openTime: '08:00', closeTime: '21:00' };
  assert.equal(preorderRules(normalizeShopSettings(on)).enabled, true);
  assert.equal(preorderRules(normalizeShopSettings({ ...on, preorderCategories: [] })).enabled, false);
  assert.equal(preorderRules(normalizeShopSettings({ ...on, enabled: false })).enabled, false);
  assert.equal(normalizeShopSettings({ ...on, preorderFrom: '06:00' }).preorderFrom, '08:00');
  assert.equal(preorderRules(normalizeShopSettings(on)).to, '21:00');
});

test('đổi tên / gộp danh mục thì danh sách đặt trước đổi theo', () => {
  assert.deepEqual(renameInList(['Bánh Mì', 'Trà'], 'Trà', 'Trà & Chè'), ['Bánh Mì', 'Trà & Chè']);
  assert.deepEqual(renameInList(['Bánh Mì', 'Trà'], 'Trà', 'Bánh Mì'), ['Bánh Mì']);
});

test('quy trình đặt trước không bước nào tăng giảm kho, bước cuối nhắc kiểm tra tiền', () => {
  const steps = preorderWorkflowSteps(5);
  assert.deepEqual(steps.map((s) => s.stock), ['none', 'none', 'none', 'none', 'none']);
  assert.deepEqual(steps.map((s) => s.phase), ['doing', 'done', 'received', 'received', 'delivered']);
  assert.deepEqual(steps.map((s) => s.groupId ?? null), [null, null, 5, 5, 5], 'bước của bếp theo tổ được giao, bước cửa hàng theo tổ bán hàng');
  assert.equal(steps.at(-1).checklist.length, 1);
});

const legal = { companyName: 'X', address: '', taxCode: '', phone: '', email: '', bizRegDate: '', bizRegPlace: '', representative: '', bctNoticeUrl: '', bctLogoUrl: '', stores: [] };
const facts = { shopName: 'X', payMode: 'cod', hasBank: false, payTimeoutMinutes: 30, allowDelivery: true, shippingFee: 0, openTime: '08:00', closeTime: '21:00', cakeEnabled: true, preorder: null, aiChat: false };
const text = (slug, f) => JSON.stringify(buildPolicy(slug, legal, f));

test('chính sách chỉ nói về đặt trước khi đang bật', () => {
  const on = { ...facts, preorder: { cutoff: '18:00', from: '10:00', maxDays: 7 } };
  for (const slug of ['dieu-kien-giao-dich', 'dieu-kien-cung-cap', 'giao-hang']) {
    assert.doesNotMatch(text(slug, facts), /Món đặt trước|món đặt trước/, slug);
    assert.match(text(slug, on), /đặt trước 18:00 thì nhận từ 10:00 ngày hôm sau/, slug);
  }
  assert.match(text('dieu-kien-cung-cap', facts), /website không nhận đơn vượt số lượng còn lại/);
});

test('sai giờ đặt trước: chỉ đơn chọn nhận hôm nay mới là hết hàng, từ ngày mai thì chọn lại giờ', () => {
  const lines = [
    { id: 1, qty: 2, available: 0, preorder: true },
    { id: 2, qty: 1, available: 3, preorder: true },
  ];
  assert.deepEqual(soldOutToday(lines, 0), [1]);
  assert.deepEqual(soldOutToday(lines, 1), []);
});

test('tiến độ đơn lấy tại tiệm không hiện bước đi ship', () => {
  const stepsJson = JSON.stringify([{ label: 'Đóng hộp' }, { label: 'Đi ship', onlyDelivery: true }, { label: 'Đã giao khách' }]);
  const base = { stepsJson, stepIndex: 0, status: 'making' };
  assert.deepEqual(customerSteps({ ...base, deliveryMethod: 'pickup' }), [
    { label: 'Đóng hộp', done: true },
    { label: 'Đã giao khách', done: false },
  ]);
  assert.deepEqual(customerSteps({ ...base, deliveryMethod: 'delivery' }).map((s) => s.label), ['Đóng hộp', 'Đi ship', 'Đã giao khách']);
  assert.ok(customerSteps({ ...base, status: 'done', deliveryMethod: 'pickup' }).every((s) => s.done));
  assert.deepEqual(customerSteps({ ...base, status: 'cancelled', deliveryMethod: 'pickup' }), []);
  assert.deepEqual(customerSteps({ ...base, stepsJson: '[{', deliveryMethod: 'pickup' }), []);
});
