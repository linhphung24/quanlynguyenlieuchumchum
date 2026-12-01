const sql = require('mssql');

const config = {
  user: process.env.MSSQL_USER || 'chumchum_app',
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER || '103.163.214.101',
  database: process.env.MSSQL_DATABASE || 'ChumChumDB',
  options: { encrypt: true, trustServerCertificate: true },
};

async function main() {
  console.log('Connecting to MSSQL...');
  const pool = await sql.connect(config);
  console.log('Connected.');

  const migrationSql = `
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ZaloNotificationConfigs')
    BEGIN
        CREATE TABLE ZaloNotificationConfigs (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            IsEnabled BIT NOT NULL DEFAULT 1,
            SendTime VARCHAR(10) NOT NULL DEFAULT '08:00',
            Method VARCHAR(20) NOT NULL DEFAULT 'bot',
            BotToken NVARCHAR(500) NULL,
            ChatId NVARCHAR(200) NULL,
            OaAccessToken NVARCHAR(MAX) NULL,
            OaUserId NVARCHAR(200) NULL,
            WebhookUrl NVARCHAR(1000) NULL,
            MinStockOnly BIT NOT NULL DEFAULT 1,
            IncludeZeroMinStock BIT NOT NULL DEFAULT 0,
            LastSentAt DATETIME2 NULL,
            LastStatus NVARCHAR(500) NULL,
            LastProductCount INT DEFAULT 0,
            UpdatedBy NVARCHAR(100) NULL,
            UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
        );

        INSERT INTO ZaloNotificationConfigs (
            IsEnabled, SendTime, Method, BotToken, ChatId, MinStockOnly, IncludeZeroMinStock, LastStatus, UpdatedBy
        ) VALUES (
            1, '08:00', 'bot', '', '', 1, 0, N'Chưa gửi thông báo lần nào', 'system'
        );
        PRINT 'Table ZaloNotificationConfigs created successfully.';
    END
    ELSE
    BEGIN
        PRINT 'Table ZaloNotificationConfigs already exists.';
    END
  `;

  await pool.request().query(migrationSql);

  const res = await pool.request().query('SELECT * FROM ZaloNotificationConfigs');
  console.log('Current ZaloNotificationConfigs in DB:', res.recordset);

  await pool.close();
  console.log('Done.');
}

main().catch((err) => {
  console.error('Migration error:', err);
  process.exit(1);
});
