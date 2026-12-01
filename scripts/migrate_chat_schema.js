/**
 * Migration: Phân hệ Chat đa kênh (Messenger + Zalo OA + Zalo cá nhân) + CRM + Đơn hàng chat
 * Chạy: node scripts/migrate_chat_schema.js
 * An toàn khi chạy lại nhiều lần (IF NOT EXISTS).
 */
const sql = require('mssql');

const config = {
  user: process.env.MSSQL_USER || 'chumchum_app',
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER || '103.163.214.101',
  database: process.env.MSSQL_DATABASE || 'ChumChumDB',
  options: { encrypt: true, trustServerCertificate: true, connectTimeout: 15000, requestTimeout: 60000 },
};

const steps = [
  [
    'ChatSettings',
    `IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChatSettings')
     CREATE TABLE ChatSettings (
       [Key]     NVARCHAR(100) NOT NULL PRIMARY KEY,
       [Value]   NVARCHAR(MAX) NULL,
       UpdatedBy NVARCHAR(100) NULL,
       UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
     );`,
  ],
  [
    'ChatAccounts',
    `IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChatAccounts')
     BEGIN
       CREATE TABLE ChatAccounts (
         Id             INT IDENTITY(1,1) PRIMARY KEY,
         Channel        VARCHAR(20)   NOT NULL,          -- facebook | zalo_oa | zalo_personal
         ExternalId     NVARCHAR(100) NOT NULL,          -- Page ID | OA ID | Zalo UID
         Name           NVARCHAR(255) NULL,
         AvatarUrl      NVARCHAR(1000) NULL,
         AccessToken    NVARCHAR(MAX) NULL,
         RefreshToken   NVARCHAR(MAX) NULL,
         TokenExpiresAt DATETIME2 NULL,
         SessionData    NVARCHAR(MAX) NULL,              -- Zalo cá nhân: cookie/imei/userAgent (JSON)
         Status         VARCHAR(20)   NOT NULL DEFAULT 'connected', -- connected | disconnected | error
         LastError      NVARCHAR(1000) NULL,
         LastSyncAt     DATETIME2 NULL,
         IsActive       BIT NOT NULL DEFAULT 1,
         CreatedBy      NVARCHAR(100) NULL,
         CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
         UpdatedAt      DATETIME2 NULL,
         CONSTRAINT UQ_ChatAccounts UNIQUE (Channel, ExternalId)
       );
     END`,
  ],
  [
    'ChatContacts',
    `IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChatContacts')
     BEGIN
       CREATE TABLE ChatContacts (
         Id             INT IDENTITY(1,1) PRIMARY KEY,
         AccountId      INT NOT NULL FOREIGN KEY REFERENCES ChatAccounts(Id) ON DELETE CASCADE,
         Channel        VARCHAR(20)   NOT NULL,
         PlatformUserId NVARCHAR(100) NOT NULL,          -- PSID | Zalo user_id | Zalo UID
         DisplayName    NVARCHAR(255) NULL,
         AvatarUrl      NVARCHAR(1000) NULL,
         Phone          NVARCHAR(20)  NULL,
         CustomerId     INT NULL FOREIGN KEY REFERENCES Customers(Id) ON DELETE SET NULL,
         IsFriend       BIT NOT NULL DEFAULT 0,          -- bạn bè Zalo / follower OA
         CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
         UpdatedAt      DATETIME2 NULL,
         CONSTRAINT UQ_ChatContacts UNIQUE (AccountId, PlatformUserId)
       );
       CREATE INDEX IX_ChatContacts_Customer ON ChatContacts(CustomerId);
       CREATE INDEX IX_ChatContacts_Phone ON ChatContacts(Phone);
     END`,
  ],
  [
    'ChatThreads',
    `IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChatThreads')
     BEGIN
       CREATE TABLE ChatThreads (
         Id               INT IDENTITY(1,1) PRIMARY KEY,
         AccountId        INT NOT NULL FOREIGN KEY REFERENCES ChatAccounts(Id) ON DELETE CASCADE,
         ContactId        INT NULL FOREIGN KEY REFERENCES ChatContacts(Id),
         Channel          VARCHAR(20)   NOT NULL,
         PlatformThreadId NVARCHAR(100) NOT NULL,
         LastMessage      NVARCHAR(500) NULL,
         LastMessageAt    DATETIME2 NULL,
         LastDirection    VARCHAR(5) NULL,
         UnreadCount      INT NOT NULL DEFAULT 0,
         AssignedTo       NVARCHAR(100) NULL,
         Status           VARCHAR(20) NOT NULL DEFAULT 'open',  -- open | done
         CreatedAt        DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
         UpdatedAt        DATETIME2 NULL,
         CONSTRAINT UQ_ChatThreads UNIQUE (AccountId, PlatformThreadId)
       );
       CREATE INDEX IX_ChatThreads_LastMessageAt ON ChatThreads(LastMessageAt DESC);
     END`,
  ],
  [
    'ChatMessages',
    `IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChatMessages')
     BEGIN
       CREATE TABLE ChatMessages (
         Id            BIGINT IDENTITY(1,1) PRIMARY KEY,
         ThreadId      INT NOT NULL FOREIGN KEY REFERENCES ChatThreads(Id) ON DELETE CASCADE,
         PlatformMsgId NVARCHAR(200) NULL,
         Direction     VARCHAR(5)  NOT NULL,             -- in | out
         MsgType       VARCHAR(20) NOT NULL DEFAULT 'text', -- text | image | sticker | file | other
         Content       NVARCHAR(MAX) NULL,
         Attachments   NVARCHAR(MAX) NULL,               -- JSON [{type,url,name}]
         SenderName    NVARCHAR(255) NULL,
         SentBy        NVARCHAR(100) NULL,               -- nhân viên gửi từ app
         SentAt        DATETIME2 NOT NULL,
         CreatedAt     DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
       );
       CREATE INDEX IX_ChatMessages_Thread ON ChatMessages(ThreadId, SentAt);
       CREATE UNIQUE INDEX UX_ChatMessages_PlatformMsg ON ChatMessages(ThreadId, PlatformMsgId) WHERE PlatformMsgId IS NOT NULL;
     END`,
  ],
  [
    'ChatOrders',
    `IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ChatOrders')
     BEGIN
       CREATE TABLE ChatOrders (
         Id             INT IDENTITY(1,1) PRIMARY KEY,
         OrderCode      NVARCHAR(30)  NOT NULL UNIQUE,
         ThreadId       INT NULL,
         ContactId      INT NULL,
         CustomerId     INT NULL FOREIGN KEY REFERENCES Customers(Id) ON DELETE SET NULL,
         Channel        VARCHAR(20)   NULL,
         CustomerName   NVARCHAR(255) NOT NULL,
         Phone          NVARCHAR(20)  NULL,
         Address        NVARCHAR(500) NULL,
         DeliveryMethod VARCHAR(20)   NOT NULL DEFAULT 'pickup', -- pickup | delivery
         DeliveryAt     DATETIME2 NULL,
         Items          NVARCHAR(MAX) NOT NULL,          -- JSON [{menuItemId,name,qty,price,note}]
         Subtotal       DECIMAL(18,2) NOT NULL DEFAULT 0,
         ShippingFee    DECIMAL(18,2) NOT NULL DEFAULT 0,
         Discount       DECIMAL(18,2) NOT NULL DEFAULT 0,
         PointsUsed     INT NOT NULL DEFAULT 0,
         PointsDiscount DECIMAL(18,2) NOT NULL DEFAULT 0,
         Total          DECIMAL(18,2) NOT NULL DEFAULT 0,
         Deposit        DECIMAL(18,2) NOT NULL DEFAULT 0,
         Note           NVARCHAR(MAX) NULL,
         Status         VARCHAR(20) NOT NULL DEFAULT 'new', -- new | confirmed | making | delivering | done | cancelled
         PointsEarned   INT NOT NULL DEFAULT 0,
         TrelloCardId   NVARCHAR(100) NULL,
         TrelloUrl      NVARCHAR(500) NULL,
         TrelloError    NVARCHAR(500) NULL,
         CreatedBy      NVARCHAR(100) NULL,
         CreatedAt      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
         UpdatedBy      NVARCHAR(100) NULL,
         UpdatedAt      DATETIME2 NULL
       );
       CREATE INDEX IX_ChatOrders_Customer ON ChatOrders(CustomerId);
       CREATE INDEX IX_ChatOrders_CreatedAt ON ChatOrders(CreatedAt DESC);
     END`,
  ],
  [
    // Mẫu đơn: "Nội dung" (chữ trên bánh) + "Phụ kiện tặng kèm". src/lib/chat/orders.ts cũng tự thêm nếu thiếu.
    'ChatOrders.CakeMessage/Accessories',
    `IF COL_LENGTH('ChatOrders', 'CakeMessage') IS NULL ALTER TABLE ChatOrders ADD CakeMessage NVARCHAR(1000) NULL;
     IF COL_LENGTH('ChatOrders', 'Accessories') IS NULL ALTER TABLE ChatOrders ADD Accessories NVARCHAR(2000) NULL;`,
  ],
  [
    'Customers.Tags/Source',
    `IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('Customers') AND name = 'Tags')
       ALTER TABLE Customers ADD Tags NVARCHAR(500) NULL;
     IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('Customers') AND name = 'Source')
       ALTER TABLE Customers ADD Source NVARCHAR(30) NULL;`,
  ],
  [
    // Thông báo đẩy (Web Push): mỗi thiết bị 1 dòng. src/lib/chat/push.ts cũng tự tạo nếu thiếu.
    'ChatPushSubscriptions',
    `IF OBJECT_ID('ChatPushSubscriptions') IS NULL
     BEGIN
       CREATE TABLE ChatPushSubscriptions (
         Id         INT IDENTITY(1,1) PRIMARY KEY,
         Endpoint   NVARCHAR(800) NOT NULL,
         P256dh     NVARCHAR(200) NOT NULL,
         Auth       NVARCHAR(100) NOT NULL,
         UserName   NVARCHAR(100) NOT NULL,
         Mode       VARCHAR(10)   NOT NULL DEFAULT 'all',  -- all | mine
         UserAgent  NVARCHAR(300) NULL,
         CreatedAt  DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
         LastSentAt DATETIME2 NULL
       );
       CREATE UNIQUE INDEX UX_ChatPushSubscriptions_Endpoint ON ChatPushSubscriptions(Endpoint);
     END`,
  ],
];

async function main() {
  console.log('Connecting to MSSQL at ' + config.server + '...');
  const pool = await sql.connect(config);
  for (const [name, query] of steps) {
    await pool.request().query(query);
    console.log('✓ ' + name);
  }
  await pool.close();
  console.log('Chat migration completed.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
