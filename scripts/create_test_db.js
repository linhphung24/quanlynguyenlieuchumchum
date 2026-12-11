/**
 * Tạo CSDL THỬ NGHIỆM (mặc định ChumChumTestDB) = bản sao CSDL thật rồi LÀM SẠCH, cho môi trường test.chumchumbakery.com
 * (người thử app trên Google Play Closed testing). Chạy TRÊN VPS (SQL Server cùng máy, cần quyền BACKUP / CREATE DATABASE).
 *
 *   cd /var/www/chumchum-web
 *   NODE_PATH=/opt/chumchum-tools/node_modules node --env-file=.env.production scripts/create_test_db.js            # xem trước
 *   NODE_PATH=/opt/chumchum-tools/node_modules node --env-file=.env.production scripts/create_test_db.js --apply    # tạo mới
 *   ... --apply --replace        # xoá CSDL test cũ, chép lại từ bản thật
 *   ... --scrub-only --apply     # chỉ làm sạch lại CSDL test đang có (không chép)
 *   ... --target TenKhac         # đổi tên CSDL test
 *
 * Nguồn = MSSQL_DATABASE trong env (CSDL thật). Bản sao lưu dùng COPY_ONLY → không ảnh hưởng chuỗi backup của CSDL thật.
 * Tài khoản SQL của app KHÔNG có quyền BACKUP / RESTORE → đặt MSSQL_ADMIN_USER (mặc định sa) + MSSQL_ADMIN_PASSWORD
 * (deploy_test_vps.sh tự hỏi mật khẩu, không lưu). Login của app tự vào được CSDL test (user trong CSDL gắn theo SID login).
 *
 * LÀM SẠCH (để server test KHÔNG nhắn / gửi gì ra ngoài bằng danh nghĩa tiệm, và người thử không thấy dữ liệu cá nhân thật):
 *  - Xoá tài khoản chat (token Facebook / Zalo OA / phiên Zalo cá nhân), hội thoại, tin nhắn, danh bạ chat
 *  - Xoá thiết bị nhận thông báo đẩy (chat / bếp / nhân sự) + refresh token app → server test không báo vào điện thoại thật
 *  - Xoá cấu hình Zalo bot tồn kho, Trello, VAPID, khoá SMS ngân hàng, tắt hóa đơn điện tử, khoá máy chấm công
 *  - Ẩn danh khách hàng (tên / SĐT / email / địa chỉ), khách trên đơn chat, tài khoản khách online, người mua HĐĐT
 *  - Xoá hồ sơ cá nhân + lương nhân viên (CCCD, ngân hàng, lương), bảng lương / phiếu lương
 * Giữ: danh mục hàng, kho, phiếu nhập xuất, menu bán, quy trình, công việc, tài khoản nhân viên (mật khẩu như bản thật).
 */
const sql = require('mssql');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const argVal = (f, d) => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

for (const k of ['MSSQL_SERVER', 'MSSQL_DATABASE', 'MSSQL_USER', 'MSSQL_PASSWORD']) {
  if (!process.env[k]) {
    console.error(`Thiếu biến môi trường ${k}. Chạy kèm --env-file=.env.production (env của bản THẬT).`);
    process.exit(1);
  }
}

const SOURCE = process.env.MSSQL_DATABASE;
const TARGET = argVal('--target', 'ChumChumTestDB');
const APPLY = has('--apply');
const REPLACE = has('--replace');
const SCRUB_ONLY = has('--scrub-only');

if (!/^[A-Za-z][A-Za-z0-9_]{2,60}$/.test(TARGET)) {
  console.error(`Tên CSDL test không hợp lệ: ${TARGET}`);
  process.exit(1);
}
if (TARGET.toLowerCase() === SOURCE.toLowerCase()) {
  console.error('CSDL test TRÙNG tên CSDL thật — dừng lại.');
  process.exit(1);
}
if (!/test/i.test(TARGET)) {
  console.error(`Tên CSDL test phải có chữ "test" (đang là ${TARGET}) — tránh làm sạch nhầm CSDL thật.`);
  process.exit(1);
}

const ADMIN = !!process.env.MSSQL_ADMIN_PASSWORD;
const cfg = (database) => ({
  user: ADMIN ? process.env.MSSQL_ADMIN_USER || 'sa' : process.env.MSSQL_USER,
  password: ADMIN ? process.env.MSSQL_ADMIN_PASSWORD : process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER,
  port: process.env.MSSQL_PORT ? Number(process.env.MSSQL_PORT) : undefined,
  database,
  options: { encrypt: process.env.MSSQL_ENCRYPT !== 'false', trustServerCertificate: true, connectTimeout: 15000 },
  requestTimeout: 60 * 60 * 1000,
});

async function copyDatabase() {
  const pool = await new sql.ConnectionPool(cfg('master')).connect();
  try {
    const exists = (await pool.request().input('n', TARGET).query('SELECT 1 AS x FROM sys.databases WHERE name = @n')).recordset.length > 0;
    if (exists && !REPLACE) {
      throw new Error(`CSDL ${TARGET} đã có. Thêm --replace để chép lại từ ${SOURCE}, hoặc --scrub-only để chỉ làm sạch lại.`);
    }
    const dir = (await pool.request().query("SELECT CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS NVARCHAR(500)) AS p")).recordset[0].p;
    const sep = dir && dir.includes('\\') ? '\\' : '/';
    const bak = `${String(dir || '/var/opt/mssql/data').replace(/[\\/]+$/, '')}${sep}${SOURCE}_for_${TARGET}.bak`;
    const dataDir = (await pool.request().query("SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS NVARCHAR(500)) AS p")).recordset[0].p;
    const dataPath = String(dataDir || '/var/opt/mssql/data').replace(/[\\/]+$/, '');

    console.log(`Nguồn: ${SOURCE} → đích: ${TARGET}${exists ? ' (GHI ĐÈ)' : ''}`);
    console.log(`Tệp sao lưu tạm: ${bak}`);
    console.log(`Thư mục dữ liệu: ${dataPath}`);
    const perm = (await pool.request().query("SELECT IS_SRVROLEMEMBER('sysadmin') AS sa, IS_SRVROLEMEMBER('dbcreator') AS dbc")).recordset[0];
    if (!perm.sa && !perm.dbc) {
      const msg = 'Tài khoản SQL đang dùng không có quyền sao lưu / tạo CSDL → đặt MSSQL_ADMIN_PASSWORD (và MSSQL_ADMIN_USER nếu không phải sa).';
      if (APPLY) throw new Error(msg);
      console.log('⚠️  ' + msg);
    }
    if (!APPLY) return false;

    console.log('Đang sao lưu (COPY_ONLY)...');
    await pool.request().batch(`BACKUP DATABASE [${SOURCE}] TO DISK = N'${bak.replace(/'/g, "''")}' WITH COPY_ONLY, INIT, FORMAT`);
    const files = (await pool.request().batch(`RESTORE FILELISTONLY FROM DISK = N'${bak.replace(/'/g, "''")}'`)).recordset;
    const moves = files
      .map((f) => {
        const ext = f.Type === 'L' ? '_log.ldf' : f.FileId === 1 ? '.mdf' : `_${f.FileId}.ndf`;
        return `MOVE N'${String(f.LogicalName).replace(/'/g, "''")}' TO N'${dataPath}${sep}${TARGET}${ext}'`;
      })
      .join(', ');
    if (exists) {
      await pool.request().batch(`ALTER DATABASE [${TARGET}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE`);
    }
    console.log('Đang khôi phục thành CSDL test...');
    await pool.request().batch(`RESTORE DATABASE [${TARGET}] FROM DISK = N'${bak.replace(/'/g, "''")}' WITH ${moves}, REPLACE, RECOVERY`);
    await pool.request().batch(`ALTER DATABASE [${TARGET}] SET MULTI_USER`);
    console.log('Đã chép xong. (Tệp .bak tạm giữ lại trên server — xoá tay nếu cần chỗ trống.)');
    return true;
  } finally {
    await pool.close();
  }
}

async function scrub() {
  const pool = await new sql.ConnectionPool(cfg(TARGET)).connect();
  const tables = new Set(
    (await pool.request().query('SELECT name FROM sys.tables')).recordset.map((r) => r.name.toLowerCase())
  );
  const colRows = (await pool.request().query('SELECT OBJECT_NAME(object_id) AS t, name AS c FROM sys.columns')).recordset;
  const cols = new Set(colRows.map((r) => `${String(r.t).toLowerCase()}.${String(r.c).toLowerCase()}`));
  const T = (t) => tables.has(t.toLowerCase());
  const C = (t, c) => cols.has(`${t.toLowerCase()}.${c.toLowerCase()}`);

  /** UPDATE chỉ các cột đang có. sets: { Cột: 'biểu thức SQL' } */
  const updateCols = (t, sets, where = '') => {
    if (!T(t)) return null;
    const parts = Object.entries(sets).filter(([c]) => C(t, c)).map(([c, v]) => `[${c}] = ${v}`);
    return parts.length ? `UPDATE [${t}] SET ${parts.join(', ')}${where ? ' WHERE ' + where : ''}` : null;
  };
  const del = (t, where = '') => (T(t) ? `DELETE FROM [${t}]${where ? ' WHERE ' + where : ''}` : null);

  const steps = [
    // --- Kênh chat: bỏ token + toàn bộ hội thoại (tin nhắn thật của khách)
    ['Đơn chat: bỏ liên kết hội thoại', updateCols('ChatOrders', { ThreadId: 'NULL', ContactId: 'NULL' })],
    ['Tin nhắn chat', del('ChatMessages')],
    ['Hội thoại chat', del('ChatThreads')],
    ['Danh bạ chat', del('ChatContacts')],
    ['Tài khoản kênh chat (token FB / Zalo)', del('ChatAccounts')],
    ['Cài đặt chat: Trello / VAPID / tài khoản nhắn khách', del('ChatSettings', "[Key] LIKE 'trello%' OR [Key] LIKE 'vapid%' OR [Key] IN ('customer_zalo_account_id','state_secret')")],
    ['Cài đặt chat: tắt Trello', T('ChatSettings') ? "INSERT INTO ChatSettings ([Key],[Value]) SELECT 'trello_enabled','0' WHERE NOT EXISTS (SELECT 1 FROM ChatSettings WHERE [Key]='trello_enabled')" : null],
    // --- Thông báo đẩy + phiên app
    ['Thiết bị nhận thông báo chat', del('ChatPushSubscriptions')],
    ['Thiết bị nhận thông báo bếp', del('ProductionPushDevices')],
    ['Thiết bị nhận thông báo nhân sự', del('HrPushDevices')],
    ['Refresh token app', del('AuthRefreshTokens')],
    // --- Tích hợp gửi ra ngoài
    ['Zalo bot cảnh báo tồn kho', updateCols('ZaloNotificationConfigs', { IsEnabled: '0', BotToken: 'NULL', ChatId: 'NULL', OaAccessToken: 'NULL', OaUserId: 'NULL', WebhookUrl: 'NULL' })],
    ['Khoá SMS ngân hàng', del('PaymentConfig', "[Key] = 'bank_sms_key'")],
    ['Nhật ký SMS ngân hàng', del('BankSmsLog')],
    ['Hóa đơn điện tử: tắt', updateCols('EInvoiceSettings', { Value: "'0'" }, "[Key] IN ('enabled','autoPos')")],
    ['Máy chấm công vân tay: vô hiệu khoá', updateCols('HrDevices', { IsActive: '0', KeyHash: "REPLICATE('0',64)" })],
    ['Cửa hàng online: tắt nhận đơn', updateCols('ShopSettings', { Value: "'0'" }, "[Key] IN ('enabled','cakeEnabled')")],
    // --- Dữ liệu cá nhân khách hàng
    ['Khách hàng: ẩn danh', updateCols('Customers', {
      Name: "N'Khách thử ' + CAST(Id AS NVARCHAR(10))",
      Phone: "'0900' + RIGHT('000000' + CAST(Id AS VARCHAR(10)), 6)",
      Email: 'NULL', Address: 'NULL', Birthday: 'NULL', Notes: 'NULL',
    })],
    ['Đơn chat: ẩn danh khách', updateCols('ChatOrders', {
      CustomerName: "N'Khách thử ' + CAST(Id AS NVARCHAR(10))",
      Phone: "'0911' + RIGHT('000000' + CAST(Id AS VARCHAR(10)), 6)",
      Address: "CASE WHEN Address IS NULL THEN NULL ELSE N'Địa chỉ thử' END",
    })],
    ['Đơn POS: người mua hóa đơn', updateCols('PosOrders', { EInvoiceBuyer: 'NULL', EInvoiceDraftFile: 'NULL', EInvoiceDraftTo: 'NULL' })],
    ['Tài khoản khách online', del('ShopAccounts')],
    ['Mã OTP khách', del('ShopOtpCodes')],
    // --- Dữ liệu cá nhân + lương nhân viên
    ['Phiếu lương', del('HrPayslips')],
    ['Điều chỉnh lương', del('HrPayAdjustments')],
    ['Bảng lương', del('HrPayrolls')],
    ['Hồ sơ nhân viên: CCCD / ngân hàng / lương', updateCols('HrEmployees', {
      Profile: 'NULL', BaseSalary: 'NULL', HourlyRate: 'NULL', Allowances: 'NULL', InsuranceSalary: 'NULL',
      IdNumber: 'NULL', IdIssueDate: 'NULL', IdIssuePlace: 'NULL', TaxCode: 'NULL',
      BankName: 'NULL', BankAccount: 'NULL', BankHolder: 'NULL', EmergencyName: 'NULL', EmergencyPhone: 'NULL',
      ContractNo: 'NULL', LifeInsurance: 'NULL', Dependents: 'NULL',
    })],
    ['Người dùng: SĐT / email / ngày sinh / địa chỉ', updateCols('Users', { Phone: 'NULL', Email: 'NULL', Birthday: 'NULL', Address: 'NULL' })],
  ].filter(([, q]) => q);

  console.log(`\nLàm sạch ${TARGET}: ${steps.length} bước${APPLY ? '' : ' (XEM TRƯỚC — thêm --apply để chạy)'}`);
  let failed = 0;
  for (const [label, q] of steps) {
    if (!APPLY) {
      console.log(`  - ${label}`);
      continue;
    }
    try {
      const r = await pool.request().batch(q);
      const n = Array.isArray(r.rowsAffected) ? r.rowsAffected.reduce((a, b) => a + b, 0) : 0;
      console.log(`  ✓ ${label}: ${n} dòng`);
    } catch (e) {
      failed++;
      console.log(`  ✗ ${label}: ${e.message}`);
    }
  }
  await pool.close();
  if (failed) {
    console.log(`\n⚠️  ${failed} bước lỗi — xem lại trước khi cho người thử dùng.`);
    process.exitCode = 1;
  }
}

(async () => {
  try {
    if (!SCRUB_ONLY) {
      const copied = await copyDatabase();
      if (!APPLY) {
        console.log('\n(Xem trước) Thêm --apply để chép + làm sạch.');
        return;
      }
      if (!copied) return;
    }
    await scrub();
    if (APPLY) console.log(`\nXong. Đặt MSSQL_DATABASE=${TARGET} trong env của môi trường test.`);
  } catch (e) {
    console.error('Lỗi:', e.message);
    process.exit(1);
  }
})();
