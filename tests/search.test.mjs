// Tìm kiếm không phân biệt hoa thường và dấu tiếng Việt
import './support/register.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { filterSuggestions, foldText, matchText } = await import('../src/lib/searchText.ts');

test('gõ không dấu, chữ thường vẫn ra tên có dấu, chữ hoa', () => {
  for (const q of ['cong', 'con', 'CONG', 'công', 'Công ty', 'cong ty']) {
    assert.equal(matchText(q, 'CÔNG TY TNHH CHUM CHUM'), true, q);
  }
  assert.equal(matchText('cong', 'Bột mì'), false);
});

test('gõ có dấu vẫn ra tên viết không dấu', () => {
  assert.equal(matchText('hộp gà', 'ANH KHOA -HOP GA TO'), true);
});

test('chữ đ / Đ tính là d', () => {
  assert.equal(foldText('Đường ĐEN đá'), 'duong den da');
  assert.equal(matchText('duong', 'Đường đen'), true);
});

test('chữ gõ kiểu dấu rời (máy Mac, iPhone) vẫn khớp', () => {
  assert.equal(matchText('công'.normalize('NFD'), 'CÔNG TY'), true);
  assert.equal(matchText('cong', 'Công ty'.normalize('NFD')), true);
});

test('ô tìm trống là không lọc; khớp 1 trong các trường là đủ', () => {
  assert.equal(matchText('   ', 'Bột mì'), true);
  assert.equal(matchText('vl01', 'Bột mì', null, undefined, 'VL0123'), true);
  // không ghép cuối trường này với đầu trường kia
  assert.equal(matchText('mi vl', 'Bột mì', 'VL0123'), false);
});

test('gợi ý chọn hàng: bỏ dấu, khớp mọi từ, tìm được theo mã, tên bắt đầu bằng từ khoá lên trước', () => {
  const opts = [
    { value: 'Khay bột mì', hint: 'VL0002' },
    { value: 'Bột mì số 13', hint: 'VL0001' },
    { value: 'Đường đen' },
  ];
  const names = (q) => filterSuggestions(opts, q).map((o) => o.value);
  assert.deepEqual(names('bot mi'), ['Bột mì số 13', 'Khay bột mì']);
  assert.deepEqual(names('bot 13'), ['Bột mì số 13']);
  assert.deepEqual(names('vl0002'), ['Khay bột mì']);
  assert.deepEqual(names('duong'), ['Đường đen']);
  assert.equal(names('').length, 3);
});

test('mọi câu SQL tìm theo từ khoá đều dùng AI_LIKE', () => {
  const bad = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f.name)) {
        readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (/\bLIKE @(S|Q|Kw|Like|Search|Keyword)\b/.test(line)) bad.push(`${p}:${i + 1}`);
        });
      }
    }
  };
  walk(new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  assert.deepEqual(bad, []);
});
