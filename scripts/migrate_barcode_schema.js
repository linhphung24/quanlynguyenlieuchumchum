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
  console.log('Connected! Adding Barcode column if not exists...');

  // 1. Add Barcode to PosMenuItems
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME = 'PosMenuItems' AND COLUMN_NAME = 'Barcode'
    )
    BEGIN
      ALTER TABLE PosMenuItems ADD Barcode NVARCHAR(100) NULL;
      PRINT 'Added Barcode column to PosMenuItems';
    END
    ELSE
    BEGIN
      PRINT 'Barcode column already exists in PosMenuItems';
    END
  `);

  // Index on Barcode for PosMenuItems
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT * FROM sys.indexes 
      WHERE name = 'IX_PosMenuItems_Barcode' AND object_id = OBJECT_ID('PosMenuItems')
    )
    BEGIN
      CREATE INDEX IX_PosMenuItems_Barcode ON PosMenuItems(Barcode);
      PRINT 'Created index IX_PosMenuItems_Barcode';
    END
  `);

  // 2. Add Barcode to Products
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME = 'Products' AND COLUMN_NAME = 'Barcode'
    )
    BEGIN
      ALTER TABLE Products ADD Barcode NVARCHAR(100) NULL;
      PRINT 'Added Barcode column to Products';
    END
    ELSE
    BEGIN
      PRINT 'Barcode column already exists in Products';
    END
  `);

  // Index on Barcode for Products
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT * FROM sys.indexes 
      WHERE name = 'IX_Products_Barcode' AND object_id = OBJECT_ID('Products')
    )
    BEGIN
      CREATE INDEX IX_Products_Barcode ON Products(Barcode);
      PRINT 'Created index IX_Products_Barcode';
    END
  `);

  console.log('Migration completed successfully!');
  await pool.close();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
