// Chuyển khoản: đọc SMS ngân hàng, tìm mã đơn, dựng mã VietQR
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSmsAmount, findOrderCodes, isTrustedSmsSender } from '../src/lib/payments/bankSms.ts';
import { crc16, findBank, transferText, vietQrPayload } from '../src/lib/vietqr.ts';

test('SMS: đọc số tiền ghi có, không nhầm với số dư', () => {
  assert.deepEqual(parseSmsAmount('OCB: TK 0123 +500,000 VND. So du: 20,800,066 VND. ND: DHO261205001'), { amount: 500000, credit: true });
  assert.deepEqual(parseSmsAmount('So du: 20,800,066 VND. PS: +350.000đ'), { amount: 350000, credit: true });
  assert.deepEqual(parseSmsAmount('Tài khoản ghi có 1,250,000.00 VND'), { amount: 1250000, credit: true });
});

test('SMS: tin trừ tiền không được coi là khách trả', () => {
  assert.deepEqual(parseSmsAmount('TK 0123 -500,000 VND. So du 1,000,000 VND'), { amount: 500000, credit: false });
  assert.equal(parseSmsAmount('Tai khoan ghi no 200,000 VND').credit, false);
});

test('SMS: số điện thoại, tin không có tiền', () => {
  assert.equal(parseSmsAmount('Goi +84901234567 de duoc ho tro').amount, 0);
  assert.equal(parseSmsAmount('Ma OTP cua ban la 123456').amount, 0);
});

test('SMS: tìm mã đơn dù ngân hàng bỏ dấu gạch, dấu cách', () => {
  assert.deepEqual(findOrderCodes('CT DEN dho 261205 001 GD'), { web: ['DHO-261205-001'], pos: [] });
  assert.deepEqual(findOrderCodes('CCB ORD-20261205-0012'), { web: [], pos: ['ORD-20261205-0012'] });
  assert.deepEqual(findOrderCodes('chuyen tien an trua'), { web: [], pos: [] });
});

test('SMS: chỉ tin người gửi OCB', () => {
  assert.equal(isTrustedSmsSender('OCB'), true);
  for (const s of ['', null, undefined, '0901234567', 'OCB-khuyenmai']) assert.equal(isTrustedSmsSender(s), false);
});

test('VietQR: mã kiểm tra CRC và nội dung đúng chuẩn', () => {
  assert.equal(crc16('123456789'), '29B1'); // giá trị chuẩn của CRC-16/CCITT-FALSE
  const qr = vietQrPayload({ bin: '970448', account: '0123456789', amount: 350000, content: 'DHO261205001' });
  assert.ok(qr.includes('5406350000'));
  assert.ok(qr.includes('0006970448') && qr.includes('01100123456789') && qr.includes('0812DHO261205001'));
  assert.equal(qr.slice(-4), crc16(qr.slice(0, -4)));
});

test('nhận tên ngân hàng gõ tay, không chắc thì trả trống', () => {
  assert.equal(findBank('Techcombank (TCB)').bin, '970407');
  assert.equal(findBank('NH Quân đội').bin, '970422');
  assert.equal(findBank('VPBank').bin, '970432');
  assert.equal(findBank('Sài Gòn Công Thương').bin, '970400');
  assert.equal(findBank('ngân hàng nào đó'), null);
  assert.equal(transferText('Lương T11/2026 Nguyễn Đức Ánh'), 'LUONG T11 2026 NGUYEN DUC ANH');
});
