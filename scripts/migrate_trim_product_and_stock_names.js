const sql = require('mssql');

const config = {
  user: process.env.MSSQL_USER || 'chumchum_app',
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER || '103.163.214.101',
  database: process.env.MSSQL_DATABASE || 'ChumChumDB',
  options: {
    encrypt: true,
    trustServerCertificate: true,
  },
};

async function migrate() {
  const pool = await sql.connect(config);
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const request = new sql.Request(transaction);

    // 1. Find all products with leading or trailing spaces
    const prods = await request.query(`
      SELECT Id, Code, Name FROM Products WHERE Name LIKE ' %' OR Name LIKE '% '
    `);
    console.log(`Found ${prods.recordset.length} products with untrimmed names.`);

    for (const p of prods.recordset) {
      const oldName = p.Name;
      const newName = p.Name.trim();
      console.log(`Updating product [${p.Id}]: '${oldName}' -> '${newName}'`);

      const reqP = new sql.Request(transaction);
      reqP.input('Id', sql.Int, p.Id);
      reqP.input('OldName', sql.NVarChar(255), oldName);
      reqP.input('NewName', sql.NVarChar(255), newName);

      await reqP.query(`
        UPDATE Products SET Name = @NewName WHERE Id = @Id;
        UPDATE InvoiceDetails SET ProductName = @NewName WHERE ProductId = @Id OR ProductName = @OldName;
        UPDATE Batches SET ProductName = @NewName WHERE ProductName = @OldName;
        UPDATE StockOpeningAdj SET ProductName = @NewName WHERE ProductName = @OldName;
        UPDATE RecipeIngredients SET ProductName = @NewName WHERE ProductName = @OldName;
      `);
    }

    // 2. Also trim any remaining StockOpeningAdj records
    const reqS = new sql.Request(transaction);
    await reqS.query(`
      UPDATE StockOpeningAdj 
      SET ProductName = LTRIM(RTRIM(ProductName))
      WHERE ProductName LIKE ' %' OR ProductName LIKE '% ';
    `);

    // 3. Remove orphaned test rows 228 and 230 created during testing
    const reqDel = new sql.Request(transaction);
    const delResult = await reqDel.query(`
      DELETE FROM StockOpeningAdj WHERE Id IN (228, 230);
    `);
    console.log(`Removed ${delResult.rowsAffected[0]} orphaned test rows (228, 230) from StockOpeningAdj.`);

    await transaction.commit();
    console.log('Migration committed successfully!');

    // 4. Rebuild FIFO batches
    console.log('Rebuilding FIFO batches...');
    await pool.request().query('DELETE FROM BatchDeductions; DELETE FROM Batches;');
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM Invoices WHERE Id = 0)
      BEGIN
          SET IDENTITY_INSERT Invoices ON;
          INSERT INTO Invoices (Id, Type, InvDate, Code, Partner, CreatedBy, ApprovalStatus) VALUES (0, 'in', '2000-01-01', 'TONDAU_DUMMY', 'System', 'System', 'approved');
          SET IDENTITY_INSERT Invoices OFF;
      END
    `);
    await pool.request().query(`
      INSERT INTO Batches (ProductName, InvoiceId, InvoiceCode, InvoiceDate, Quantity, RemainingQty, Price, Unit)
      SELECT 
          s.ProductName, 
          0 AS InvoiceId, 
          'TONDAU-' + RIGHT('0' + CAST(s.Month AS VARCHAR), 2) + '/' + CAST(s.Year AS VARCHAR) AS InvoiceCode, 
          CAST(CAST(s.Year AS VARCHAR) + '-' + RIGHT('0' + CAST(s.Month AS VARCHAR), 2) + '-01' AS DATETIME) AS InvoiceDate, 
          s.AdjQty AS Quantity, 
          s.AdjQty AS RemainingQty, 
          ISNULL(NULLIF(s.CostPrice, 0), ISNULL(p.CostPrice, 0)) AS Price, 
          ISNULL(p.Unit, 'kg') AS Unit
      FROM StockOpeningAdj s
      LEFT JOIN Products p ON LTRIM(RTRIM(s.ProductName)) = LTRIM(RTRIM(p.Name))
      WHERE s.AdjQty > 0;
    `);
    await pool.request().query(`
      INSERT INTO Batches (ProductName, InvoiceId, InvoiceCode, InvoiceDate, Quantity, RemainingQty, Price, Unit, MfgDate, ExpDate)
      SELECT d.ProductName, i.Id, i.Code, i.InvDate, d.Amount, d.Amount, d.Price, d.Unit, d.MfgDate, d.ExpDate
      FROM InvoiceDetails d
      INNER JOIN Invoices i ON d.InvoiceId = i.Id
      WHERE i.Type = 'in' AND ISNULL(i.ApprovalStatus, 'approved') = 'approved'
      ORDER BY i.InvDate ASC, i.Id ASC;
    `);
    console.log('FIFO Batches rebuilt successfully!');

  } catch (err) {
    await transaction.rollback();
    console.error('Migration failed and rolled back:', err);
    throw err;
  } finally {
    await pool.close();
  }
}

migrate().catch(console.error);
