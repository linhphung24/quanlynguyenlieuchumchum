/**
 * Băm toàn bộ mật khẩu còn lưu dạng thô trong Users.PasswordHash (PBKDF2, cùng định dạng src/lib/password.ts).
 * Chạy sau khi deploy bản web có băm mật khẩu (WinForms đã ngừng dùng nên không còn phụ thuộc).
 *
 *   node --env-file=.env.local scripts/hash_existing_passwords.js           # xem trước, không ghi
 *   node --env-file=.env.local scripts/hash_existing_passwords.js --apply   # ghi thật
 */
const crypto = require('crypto');
const sql = require('mssql');

const PREFIX = 'pbkdf2_sha256';
const ITERATIONS = 120000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
  return `${PREFIX}$${ITERATIONS}$${salt.toString('base64')}$${dk.toString('base64')}`;
}

for (const k of ['MSSQL_SERVER', 'MSSQL_DATABASE', 'MSSQL_USER', 'MSSQL_PASSWORD']) {
  if (!process.env[k]) {
    console.error(`Thiếu biến môi trường ${k}. Chạy kèm: node --env-file=.env.local scripts/hash_existing_passwords.js`);
    process.exit(1);
  }
}

const config = {
  user: process.env.MSSQL_USER,
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER,
  database: process.env.MSSQL_DATABASE,
  options: { encrypt: process.env.MSSQL_ENCRYPT !== 'false', trustServerCertificate: true },
};

async function main() {
  const apply = process.argv.includes('--apply');
  const pool = await sql.connect(config);
  const rows = (await pool.request().query('SELECT Id, Username, PasswordHash FROM Users')).recordset;
  const plain = rows.filter((r) => !String(r.PasswordHash || '').startsWith(PREFIX + '$'));
  console.log(`${rows.length} tài khoản, ${plain.length} còn mật khẩu dạng thô: ${plain.map((r) => r.Username).join(', ') || '—'}`);
  if (!apply) {
    console.log('Xem trước — thêm --apply để ghi.');
  } else {
    for (const r of plain) {
      await pool
        .request()
        .input('Id', sql.Int, r.Id)
        .input('Old', sql.NVarChar(255), r.PasswordHash)
        .input('Pass', sql.NVarChar(255), hashPassword(String(r.PasswordHash || '')))
        // WHERE PasswordHash = @Old: bỏ qua nếu ai đó vừa đổi mật khẩu trong lúc chạy
        .query('UPDATE Users SET PasswordHash = @Pass WHERE Id = @Id AND PasswordHash = @Old');
    }
    console.log(`Đã băm ${plain.length} mật khẩu.`);
  }
  await pool.close();
}

main().catch((e) => {
  console.error('Lỗi:', e.message);
  process.exit(1);
});
