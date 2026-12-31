// Lớp đọc CSDL (src/lib/db.ts) trên mssql giả
import test from 'node:test';
import assert from 'node:assert/strict';
import { setResult } from './support/mssql.mjs';

Object.assign(process.env, { MSSQL_USER: 'x', MSSQL_PASSWORD: 'x', MSSQL_SERVER: 'x', MSSQL_DATABASE: 'x' });
const { executeQuery, executeScalar } = await import('#db-that');

test('câu lệnh không trả bảng nào (IF ... INSERT OUTPUT mà không chèn) → mảng rỗng, không phải undefined', async () => {
  // Lỗi thật: nhắc chấm công và tự chấm ra đọc `rows.length` nên hỏng khi mốc đã được giành
  setResult({ recordset: undefined, rowsAffected: [] });
  assert.deepEqual(await executeQuery('IF 1 = 0 INSERT ...'), []);
  assert.equal(await executeScalar('IF 1 = 0 INSERT ...'), null);
});

test('có dữ liệu thì trả nguyên các dòng', async () => {
  setResult({ recordset: [{ a: 1 }, { a: 2 }], rowsAffected: [2] });
  assert.deepEqual(await executeQuery('SELECT a'), [{ a: 1 }, { a: 2 }]);
});
