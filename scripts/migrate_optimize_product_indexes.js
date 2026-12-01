const sql = require('mssql');
const config = {
  user: process.env.MSSQL_USER || 'chumchum_app',
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER || '103.163.214.101',
  database: process.env.MSSQL_DATABASE || 'ChumChumDB',
  options: { encrypt: true, trustServerCertificate: true }
};

async function fixAndIndex() {
  const pool = await sql.connect(config);
  
  // 1. Backfill missing ProductId in InvoiceDetails
  const updateInv = await pool.request().query(`
    UPDATE d
    SET d.ProductId = p.Id
    FROM InvoiceDetails d
    INNER JOIN Products p ON LTRIM(RTRIM(d.ProductName)) = LTRIM(RTRIM(p.Name))
    WHERE d.ProductId IS NULL OR d.ProductId = 0
  `);
  console.log('Backfilled InvoiceDetails ProductId:', updateInv.rowsAffected[0]);

  // 2. Backfill missing ProductId in StockOpeningAdj
  const updateAdj = await pool.request().query(`
    UPDATE s
    SET s.ProductId = p.Id
    FROM StockOpeningAdj s
    INNER JOIN Products p ON LTRIM(RTRIM(s.ProductName)) = LTRIM(RTRIM(p.Name))
    WHERE s.ProductId IS NULL OR s.ProductId = 0
  `);
  console.log('Backfilled StockOpeningAdj ProductId:', updateAdj.rowsAffected[0]);

  // 3. Create Index on InvoiceDetails(ProductId)
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InvoiceDetails_ProductId' AND object_id = OBJECT_ID('InvoiceDetails'))
    BEGIN
      CREATE NONCLUSTERED INDEX IX_InvoiceDetails_ProductId 
      ON InvoiceDetails (ProductId) 
      INCLUDE (Amount, InvoiceId, ProductName);
      PRINT 'Created IX_InvoiceDetails_ProductId';
    END
  `);
  console.log('Index IX_InvoiceDetails_ProductId verified/created');

  // 4. Create Index on StockOpeningAdj(ProductId)
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_StockOpeningAdj_ProductId' AND object_id = OBJECT_ID('StockOpeningAdj'))
    BEGIN
      CREATE NONCLUSTERED INDEX IX_StockOpeningAdj_ProductId 
      ON StockOpeningAdj (ProductId, Year, Month) 
      INCLUDE (AdjQty, ProductName);
      PRINT 'Created IX_StockOpeningAdj_ProductId';
    END
  `);
  console.log('Index IX_StockOpeningAdj_ProductId verified/created');

  await pool.close();
}

fixAndIndex().catch(console.error);
