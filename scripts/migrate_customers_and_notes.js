const sql = require('mssql');

const config = {
  user: process.env.MSSQL_USER || 'chumchum_app',
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER || '103.163.214.101',
  database: process.env.MSSQL_DATABASE || 'ChumChumDB',
  options: {
    encrypt: true,
    trustServerCertificate: true,
    connectTimeout: 15000,
    requestTimeout: 30000,
  },
};

async function migrate() {
  console.log('Connecting to MSSQL at ' + config.server + '...');
  const pool = await sql.connect(config);
  console.log('Connected! Creating Customers & CustomerPointsLog tables...');

  // 1. Customers Table
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Customers')
    BEGIN
      CREATE TABLE Customers (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        CustomerCode NVARCHAR(50) NOT NULL UNIQUE,
        Name NVARCHAR(100) NOT NULL,
        Phone NVARCHAR(20) NOT NULL UNIQUE,
        Email NVARCHAR(100) NULL,
        Address NVARCHAR(255) NULL,
        Birthday DATE NULL,
        Rank NVARCHAR(20) NOT NULL DEFAULT 'regular',
        Points INT NOT NULL DEFAULT 0,
        TotalSpent DECIMAL(18,2) NOT NULL DEFAULT 0,
        Notes NVARCHAR(MAX) NULL,
        IsActive BIT NOT NULL DEFAULT 1,
        CreatedBy NVARCHAR(100) NOT NULL DEFAULT '',
        UpdatedBy NVARCHAR(100) NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT GETDATE(),
        UpdatedAt DATETIME2 NULL
      );
      CREATE INDEX IX_Customers_Phone ON Customers(Phone);
      CREATE INDEX IX_Customers_Name ON Customers(Name);
      PRINT 'Created table Customers';
    END
    ELSE
    BEGIN
      PRINT 'Table Customers already exists';
    END
  `);

  // 2. CustomerPointsLog Table
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'CustomerPointsLog')
    BEGIN
      CREATE TABLE CustomerPointsLog (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        CustomerId INT NOT NULL FOREIGN KEY REFERENCES Customers(Id) ON DELETE CASCADE,
        OrderId INT NULL,
        PointDelta INT NOT NULL,
        CurrentPoints INT NOT NULL DEFAULT 0,
        Reason NVARCHAR(255) NOT NULL,
        CreatedBy NVARCHAR(100) NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      CREATE INDEX IX_CustomerPointsLog_CustomerId ON CustomerPointsLog(CustomerId);
      PRINT 'Created table CustomerPointsLog';
    END
    ELSE
    BEGIN
      PRINT 'Table CustomerPointsLog already exists';
    END
  `);

  // 3. Add columns to PosOrders (Note, CustomerId, CustomerCode, PointsEarned, PointsUsed, PointsDiscount)
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('PosOrders') AND name = 'Note')
    BEGIN
      ALTER TABLE PosOrders ADD Note NVARCHAR(MAX) NULL;
      PRINT 'Added column Note to PosOrders';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('PosOrders') AND name = 'CustomerId')
    BEGIN
      ALTER TABLE PosOrders ADD CustomerId INT NULL;
      PRINT 'Added column CustomerId to PosOrders';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('PosOrders') AND name = 'CustomerCode')
    BEGIN
      ALTER TABLE PosOrders ADD CustomerCode NVARCHAR(50) NULL;
      PRINT 'Added column CustomerCode to PosOrders';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('PosOrders') AND name = 'PointsEarned')
    BEGIN
      ALTER TABLE PosOrders ADD PointsEarned INT NOT NULL DEFAULT 0;
      PRINT 'Added column PointsEarned to PosOrders';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('PosOrders') AND name = 'PointsUsed')
    BEGIN
      ALTER TABLE PosOrders ADD PointsUsed INT NOT NULL DEFAULT 0;
      PRINT 'Added column PointsUsed to PosOrders';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('PosOrders') AND name = 'PointsDiscount')
    BEGIN
      ALTER TABLE PosOrders ADD PointsDiscount DECIMAL(18,2) NOT NULL DEFAULT 0;
      PRINT 'Added column PointsDiscount to PosOrders';
    END
  `);

  // 4. Seed sample customers if table is empty
  const countRes = await pool.request().query('SELECT COUNT(*) AS Total FROM Customers');
  if (countRes.recordset[0].Total === 0) {
    console.log('Seeding initial customers...');
    await pool.request().query(`
      INSERT INTO Customers (CustomerCode, Name, Phone, Email, Address, Birthday, Rank, Points, TotalSpent, Notes, CreatedBy)
      VALUES 
        ('KH0001', N'Nguyễn Văn An', '0912345678', 'an.nguyen@gmail.com', N'Số 12 Kim Mã, Ba Đình, Hà Nội', '1992-05-15', 'vip', 350, 3500000, N'Khách VIP thích bánh croissant bơ tỏi', 'Hệ thống'),
        ('KH0002', N'Trần Thị Bích', '0987654321', 'bich.tran@gmail.com', N'Ngõ 175 Cầu Giấy, Hà Nội', '1995-10-20', 'member', 120, 1200000, N'Thường ghé mua cà phê sáng', 'Hệ thống'),
        ('KH0003', N'Lê Hoàng Long', '0903112233', 'long.le@gmail.com', N'Toà Landmark 72, Nam Từ Liêm', '1988-12-01', 'diamond', 820, 8200000, N'Khách đặt bánh sinh nhật công ty định kỳ', 'Hệ thống'),
        ('KH0004', N'Phạm Thu Hà', '0934567890', 'thuha.pham@gmail.com', N'Số 8 Hoàng Cầu, Đống Đa, Hà Nội', '1998-03-22', 'regular', 45, 450000, N'Khách quen khu vực lân cận', 'Hệ thống');
      
      PRINT 'Seeded 4 initial customers';
    `);
  }

  console.log('Migration completed successfully!');
  await pool.close();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
