/**
 * Biến CSDL THỬ NGHIỆM thành dữ liệu demo cho người thử (Google Play Closed testing). CHỈ chạy trên CSDL có chữ "test".
 * Chạy SAU create_test_db.js --scrub-only (bước đó xoá token / hội thoại / thiết bị / lương...).
 *
 *   node --env-file=.env.local scripts/seed_test_demo.js --db ChumChumDB_Test            # xem trước
 *   node --env-file=.env.local scripts/seed_test_demo.js --db ChumChumDB_Test --apply    # ghi thật (1 transaction)
 *   ... --password <mk>   mật khẩu chung của tài khoản test (mặc định Test@2026)
 *   ... --users 14        số tài khoản test   ... --customers 10   số khách demo
 *
 * Làm gì:
 *  - Danh mục hàng (Products): tên → "<Danh mục> 0001"... theo từng danh mục; đồng bộ tên trên phiếu, lô, tồn đầu, định mức
 *  - Nhà cung cấp → "Nhà cung cấp N" (bỏ SĐT / địa chỉ); đối tác trên phiếu nhập / phiếu thu chi theo NCC mới
 *  - Khách hàng → "Khách hàng 1..N" (SĐT 09000000xx), thêm cho đủ số khách demo; tên khách trên đơn chat / đơn POS / việc bếp
 *  - Xoá MỌI tài khoản người dùng → tạo test1..testN (test1 admin, test2 quản lý, rồi kế toán, thủ kho, bán hàng, trực page,
 *    thợ bánh, còn lại quản lý), bật chấm công, vào mọi tổ; tên người thao tác cũ (CreatedBy...) → "Test 1"
 *  - Xoá nhật ký thao tác (AuditLog) và các bảng sao lưu *_Bak
 */
const crypto = require('crypto');
const sql = require('mssql');

const args = process.argv.slice(2);
const argVal = (f, d) => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const DB = argVal('--db', '');
const APPLY = args.includes('--apply');
const PASSWORD = argVal('--password', 'Test@2026');
const N_USERS = Math.max(1, Math.min(50, Number(argVal('--users', 14))));
const N_CUSTOMERS = Math.max(1, Math.min(200, Number(argVal('--customers', 10))));

if (!/test/i.test(DB) || !/^[A-Za-z0-9_]+$/.test(DB)) {
  console.error('Phải chỉ rõ --db <tên CSDL có chữ "test">');
  process.exit(1);
}
if (DB.toLowerCase() === String(process.env.MSSQL_DATABASE || '').toLowerCase()) {
  console.error('--db trùng CSDL thật trong env — dừng.');
  process.exit(1);
}
if (PASSWORD.length < 6) {
  console.error('Mật khẩu ≥ 6 ký tự');
  process.exit(1);
}

/** Cùng định dạng src/lib/password.ts */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.pbkdf2Sync(pw, salt, 120000, 32, 'sha256');
  return `pbkdf2_sha256$120000$${salt.toString('base64')}$${dk.toString('base64')}`;
}

const ROLES = ['admin', 'manager', 'ketoan', 'thukho', 'staff', 'trucpage', 'thobanh'];
const roleOf = (i) => ROLES[i - 1] || 'manager';
const KEEP_ACTORS = "N'system', N'Website', N'Hệ thống'";

(async () => {
  const pool = await new sql.ConnectionPool({
    user: process.env.MSSQL_USER,
    password: process.env.MSSQL_PASSWORD,
    server: process.env.MSSQL_SERVER,
    port: process.env.MSSQL_PORT ? Number(process.env.MSSQL_PORT) : undefined,
    database: DB,
    options: { encrypt: process.env.MSSQL_ENCRYPT !== 'false', trustServerCertificate: true },
    requestTimeout: 10 * 60 * 1000,
  }).connect();

  const meta = (await pool.request().query(
    "SELECT OBJECT_NAME(c.object_id) AS t, c.name AS c, TYPE_NAME(c.user_type_id) AS ty FROM sys.columns c WHERE OBJECTPROPERTY(c.object_id,'IsUserTable') = 1"
  )).recordset;
  const cols = new Set(meta.map((r) => `${r.t.toLowerCase()}.${r.c.toLowerCase()}`));
  const tables = new Set(meta.map((r) => r.t.toLowerCase()));
  const T = (t) => tables.has(t.toLowerCase());
  const C = (t, c) => cols.has(`${t.toLowerCase()}.${c.toLowerCase()}`);

  const steps = [];
  const add = (label, q) => q && steps.push([label, q]);

  // ---------- Hàng hoá: bảng đổi tên cũ → mới (theo Id), dùng cho các cột tên lưu kèm
  add('Bảng tạm tên hàng', `
    CREATE TABLE #pmap (Id INT PRIMARY KEY, OldName NVARCHAR(400) COLLATE DATABASE_DEFAULT, NewName NVARCHAR(400) COLLATE DATABASE_DEFAULT);
    INSERT INTO #pmap (Id, OldName, NewName)
    SELECT Id, Name, ISNULL(NULLIF(LTRIM(RTRIM(Category)), N''), N'Hàng') + N' ' +
           RIGHT(N'0000' + CAST(ROW_NUMBER() OVER (PARTITION BY Category ORDER BY Id) AS NVARCHAR(10)), 4)
    FROM Products;`);
  add('Danh mục hàng: đổi tên', `UPDATE p SET p.Name = m.NewName${C('Products', 'Description') ? ', p.Description = NULL' : ''} FROM Products p JOIN #pmap m ON m.Id = p.Id`);
  const nameCols = [
    ['InvoiceDetails', 'ProductName'], ['Batches', 'ProductName'], ['StockOpeningAdj', 'ProductName'],
    ['PosMenuItemRecipes', 'ProductName'], ['RecipeIngredients', 'ProductName'],
  ];
  for (const [t, c] of nameCols) {
    if (!T(t) || !C(t, c)) continue;
    if (C(t, 'ProductId')) {
      add(`${t}: tên hàng theo mã`, `UPDATE x SET x.[${c}] = m.NewName FROM [${t}] x JOIN #pmap m ON m.Id = x.ProductId`);
      // Mỗi dòng 1 tên riêng (StockOpeningAdj có UNIQUE theo tên + kỳ)
      add(`${t}: dòng chưa gắn mã`, `UPDATE [${t}] SET [${c}] = N'Hàng ngoài danh mục ' + CAST(Id AS NVARCHAR(10)) WHERE ProductId IS NULL`);
    } else {
      add(`${t}: tên hàng theo tên cũ`, `UPDATE x SET x.[${c}] = ISNULL(m.NewName, N'Hàng ngoài danh mục') FROM [${t}] x LEFT JOIN #pmap m ON m.OldName = x.[${c}]`);
    }
  }

  // ---------- Nhà cung cấp
  if (T('Suppliers')) {
    add('Bảng tạm NCC', `
      CREATE TABLE #smap (Id INT PRIMARY KEY, OldName NVARCHAR(400) COLLATE DATABASE_DEFAULT, NewName NVARCHAR(400) COLLATE DATABASE_DEFAULT);
      INSERT INTO #smap SELECT Id, Name, N'Nhà cung cấp ' + CAST(ROW_NUMBER() OVER (ORDER BY Id) AS NVARCHAR(10)) FROM Suppliers;`);
    add('Nhà cung cấp: đổi tên', `UPDATE s SET s.Name = m.NewName, s.Phone = NULL, s.Address = NULL, s.Note = NULL FROM Suppliers s JOIN #smap m ON m.Id = s.Id`);
    if (C('Products', 'Supplier'))
      add('Danh mục hàng: NCC', `UPDATE p SET p.Supplier = CASE WHEN ISNULL(p.Supplier, N'') = N'' THEN N'' ELSE ISNULL(m.NewName, N'Nhà cung cấp khác') END FROM Products p LEFT JOIN #smap m ON m.OldName = p.Supplier`);
    for (const t of ['Invoices', 'CashVouchers']) {
      if (!T(t) || !C(t, 'Partner')) continue;
      add(`${t}: đối tác`, `UPDATE x SET x.Partner = CASE
          WHEN s1.NewName IS NOT NULL THEN s1.NewName
          WHEN s2.NewName IS NOT NULL THEN s2.NewName
          WHEN ISNULL(x.Partner, N'') = N'' THEN x.Partner
          ${t === 'Invoices' ? "WHEN x.Type = 'out' THEN N'Bộ phận sản xuất'" : ''}
          ELSE N'Đối tượng khác' END
        FROM [${t}] x LEFT JOIN #smap s1 ON s1.Id = x.SupplierId LEFT JOIN #smap s2 ON s2.OldName = x.Partner`);
    }
    add('Phiếu thu chi: địa chỉ / người nộp nhận', [
      C('CashVouchers', 'PartnerAddress') ? 'UPDATE CashVouchers SET PartnerAddress = NULL' : '',
      C('CashVouchers', 'Receiver') ? "UPDATE CashVouchers SET Receiver = CASE WHEN ISNULL(Receiver, N'') = N'' THEN Receiver ELSE N'Test 1' END" : '',
    ].filter(Boolean).join(';\n') || null);
  }

  // ---------- Khách hàng: đánh số lại + thêm cho đủ
  if (T('Customers')) {
    add('Khách hàng: đánh số lại', `
      UPDATE Customers SET CustomerCode = N'TMP' + CAST(Id AS NVARCHAR(10)), Phone = N'T' + CAST(Id AS NVARCHAR(10));
      ;WITH r AS (SELECT Id, ROW_NUMBER() OVER (ORDER BY Id) AS n FROM Customers)
      UPDATE c SET c.CustomerCode = N'KH' + RIGHT(N'0000' + CAST(r.n AS NVARCHAR(10)), 4),
                   c.Name = N'Khách hàng ' + CAST(r.n AS NVARCHAR(10)),
                   c.Phone = N'09' + RIGHT(N'00000000' + CAST(r.n AS NVARCHAR(10)), 8),
                   c.Email = NULL, c.Address = NULL, c.Birthday = NULL, c.Notes = NULL
      FROM Customers c JOIN r ON r.Id = c.Id;`);
    add(`Khách hàng: thêm cho đủ ${N_CUSTOMERS}`, `
      DECLARE @n INT = (SELECT COUNT(*) FROM Customers);
      WHILE @n < ${N_CUSTOMERS}
      BEGIN
        SET @n += 1;
        INSERT INTO Customers (CustomerCode, Name, Phone, Points, TotalSpent, CreatedBy${C('Customers', 'Source') ? ', Source' : ''})
        VALUES (N'KH' + RIGHT(N'0000' + CAST(@n AS NVARCHAR(10)), 4), N'Khách hàng ' + CAST(@n AS NVARCHAR(10)),
                N'09' + RIGHT(N'00000000' + CAST(@n AS NVARCHAR(10)), 8), (@n % 5) * 20, (@n % 7) * 150000, N'Test 1'${C('Customers', 'Source') ? ", 'pos'" : ''});
      END`);
    for (const t of ['ChatOrders', 'PosOrders']) {
      if (!T(t) || !C(t, 'CustomerName')) continue;
      const phoneCol = C(t, 'Phone') ? 'Phone' : C(t, 'CustomerPhone') ? 'CustomerPhone' : null;
      add(`${t}: tên khách`, `UPDATE o SET o.CustomerName = CASE WHEN c.Id IS NOT NULL THEN c.Name WHEN ISNULL(o.CustomerName, N'') = N'' THEN o.CustomerName ELSE N'Khách lẻ' END
          ${phoneCol ? `, o.[${phoneCol}] = CASE WHEN c.Id IS NOT NULL THEN c.Phone WHEN ISNULL(o.[${phoneCol}], N'') = N'' THEN o.[${phoneCol}] ELSE N'0900000000' END` : ''}
          ${C(t, 'Address') ? ", o.Address = CASE WHEN ISNULL(o.Address, N'') = N'' THEN o.Address ELSE N'Địa chỉ demo' END" : ''}
        FROM [${t}] o LEFT JOIN Customers c ON c.Id = o.CustomerId`);
    }
  }
  if (T('ProductionTasks')) {
    const sets = [
      C('ProductionTasks', 'PartnerName') && "PartnerName = CASE WHEN ISNULL(PartnerName, N'') = N'' THEN PartnerName ELSE N'Khách sỉ demo' END",
      C('ProductionTasks', 'PartnerPhone') && "PartnerPhone = CASE WHEN ISNULL(PartnerPhone, N'') = N'' THEN PartnerPhone ELSE N'0900000000' END",
      C('ProductionTasks', 'PartnerAddress') && "PartnerAddress = CASE WHEN ISNULL(PartnerAddress, N'') = N'' THEN PartnerAddress ELSE N'Địa chỉ demo' END",
    ].filter(Boolean);
    if (sets.length) add('Việc bếp: khách', `UPDATE ProductionTasks SET ${sets.join(', ')}`);
  }

  // ---------- Tài khoản: tạo test1..N, chuyển tham chiếu, xoá tài khoản cũ
  const userValues = [];
  for (let i = 1; i <= N_USERS; i++) userValues.push({ u: `test${i}`, n: `Test ${i}`, r: roleOf(i), h: hashPassword(PASSWORD) });
  add('Tài khoản: đổi tên tài khoản cũ trùng test*', `UPDATE Users SET Username = N'old_' + CAST(Id AS NVARCHAR(10)) + N'_' + Username WHERE Username LIKE N'test%'`);
  add(`Tài khoản: tạo test1..test${N_USERS}`, userValues
    .map((v) => `INSERT INTO Users (Username, PasswordHash, FullName, Role, CreatedBy) VALUES (N'${v.u}', N'${v.h}', N'${v.n}', N'${v.r}', N'system')`)
    .join(';\n'));
  add('Bảng tạm tài khoản', `
    CREATE TABLE #newu (Id INT PRIMARY KEY, n INT);
    INSERT INTO #newu SELECT Id, CAST(SUBSTRING(Username, 5, 10) AS INT) FROM Users WHERE Username LIKE N'test[0-9]%' AND CreatedAt >= DATEADD(MINUTE, -30, SYSDATETIME());`);
  if (T('PosShifts')) add('Ca POS: thu ngân → test1', `UPDATE PosShifts SET CashierId = (SELECT Id FROM #newu WHERE n = 1)${C('PosShifts', 'CashierName') ? ", CashierName = N'Test 1'" : ''} WHERE CashierId NOT IN (SELECT Id FROM #newu)`);
  for (const t of ['HrEmployees', 'ProductionGroupMembers', 'AuthRefreshTokens', 'HrPunches', 'HrRequests', 'HrSchedules', 'HrStatusHistory', 'HrPayAdjustments', 'HrDeviceUsers', 'HrReminderLog']) {
    if (T(t) && C(t, 'UserId')) add(`${t}: bỏ dòng của tài khoản cũ`, `DELETE FROM [${t}] WHERE UserId NOT IN (SELECT Id FROM #newu)`);
  }
  add('Tài khoản: xoá tài khoản cũ', 'DELETE FROM Users WHERE Id NOT IN (SELECT Id FROM #newu)');
  if (T('HrEmployees')) add('Chấm công: bật cho tài khoản test', `
    INSERT INTO HrEmployees (UserId, Enabled, EmployeeCode${C('HrEmployees', 'StartDate') ? ', StartDate' : ''})
    SELECT Id, 1, N'NV' + RIGHT(N'000' + CAST(n AS NVARCHAR(10)), 3)${C('HrEmployees', 'StartDate') ? ', CAST(DATEADD(DAY, -30, SYSDATETIME()) AS DATE)' : ''}
    FROM #newu WHERE Id NOT IN (SELECT UserId FROM HrEmployees)`);
  if (T('ProductionGroupMembers') && T('ProductionGroups')) add('Tổ bếp: thêm tài khoản test vào mọi tổ', `
    INSERT INTO ProductionGroupMembers (GroupId, UserId, IsLeader${C('ProductionGroupMembers', 'AddedBy') ? ', AddedBy' : ''})
    SELECT g.Id, u.Id, CASE WHEN u.n = 2 THEN 1 ELSE 0 END${C('ProductionGroupMembers', 'AddedBy') ? ", N'system'" : ''}
    FROM ProductionGroups g CROSS JOIN #newu u
    WHERE NOT EXISTS (SELECT 1 FROM ProductionGroupMembers m WHERE m.GroupId = g.Id AND m.UserId = u.Id)`);

  // ---------- Tên người thao tác cũ trong mọi bảng → "Test 1"
  const ACTOR_COLS = ['CreatedBy', 'UpdatedBy', 'ApprovedBy', 'ClosedBy', 'AssignedTo', 'StartedBy', 'CompletedBy', 'ReceivedBy',
    'DeliveredBy', 'EditedBy', 'LastEditedBy', 'AddedBy', 'EInvoiceRequestedBy', 'EInvoiceSkipBy', 'UserName', 'SentBy', 'DoneBy', 'Author', 'Cashier'];
  const actorTargets = meta.filter((r) => ACTOR_COLS.some((c) => c.toLowerCase() === r.c.toLowerCase()) && /char/i.test(r.ty)
    && !/_bak$/i.test(r.t) && r.t.toLowerCase() !== 'users');
  for (const r of actorTargets) {
    add(`${r.t}.${r.c} → Test 1`, `UPDATE [${r.t}] SET [${r.c}] = N'Test 1' WHERE ISNULL([${r.c}], N'') <> N'' AND [${r.c}] NOT IN (${KEEP_ACTORS}) AND [${r.c}] NOT LIKE N'Hệ thống%' AND [${r.c}] NOT LIKE N'Test %'`);
  }

  // ---------- Nhật ký + bảng sao lưu cũ
  if (T('AuditLog')) add('Nhật ký thao tác', 'DELETE FROM AuditLog');
  if (T('Personnel')) add('Bảng nhân sự cũ (Personnel)', 'DELETE FROM Personnel');
  for (const t of meta.map((r) => r.t).filter((t, i, a) => /_bak$/i.test(t) && a.indexOf(t) === i)) add(`Bảng sao lưu ${t}`, `DELETE FROM [${t}]`);

  console.log(`CSDL: ${DB} — ${steps.length} bước${APPLY ? '' : ' (XEM TRƯỚC — thêm --apply để ghi)'}`);
  if (!APPLY) {
    steps.forEach(([l]) => console.log('  - ' + l));
    await pool.close();
    return;
  }
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const [label, q] of steps) {
      const r = await new sql.Request(tx).batch(q);
      const n = (r.rowsAffected || []).reduce((a, b) => a + b, 0);
      console.log(`  ✓ ${label}: ${n}`);
    }
    await tx.commit();
    console.log(`\nXong. Tài khoản test1..test${N_USERS}, mật khẩu chung: ${PASSWORD}`);
    userValues.forEach((v) => console.log(`  ${v.u.padEnd(7)} ${v.r}`));
  } catch (e) {
    await tx.rollback().catch(() => {});
    console.error('\nLỗi — đã HUỶ toàn bộ thay đổi:', e.message);
    process.exitCode = 1;
  }
  await pool.close();
})().catch((e) => {
  console.error('Lỗi:', e.message);
  process.exit(1);
});
