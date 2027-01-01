// Lô nguyên liệu FIFO, lô thành phẩm, công nợ nhà cung cấp
import test from 'node:test';
import assert from 'node:assert/strict';
import { useDb } from './support/db.mjs';
import { computeFifoPlan } from '../src/lib/services/fifoBatchService.ts';
import { computeLotQueues } from '../src/lib/production/fgExpiry.ts';
import { getSupplierDebtDetail, getSupplierDebtSummary } from '../src/lib/services/debtService.ts';

const FLOUR = { Id: 1, Name: 'Bột mì', Unit: 'kg', CostPrice: 20000, IsActive: true };
let detail = 0;
const inLine = (InvoiceId, date, Amount, Price, ProductId = 1) => ({ DetailId: ++detail, ProductId, ProductName: 'Bột mì', Amount, Price, Unit: 'kg', InvoiceId, Code: `NK-${InvoiceId}`, InvDate: `${date}T00:00:00Z` });
const outLine = (InvoiceId, date, Amount, ProductId = 1) => ({ ...inLine(InvoiceId, date, Amount, 0, ProductId), Code: `XK-${InvoiceId}`, Subtotal: 0 });
const plan = ({ opening = [], ins = [], outs = [], products = [FLOUR] }) =>
  computeFifoPlan(async (text) =>
    /FROM Products/.test(text) ? products : /StockOpeningAdj/.test(text) ? opening : /Type = 'in'/.test(text) ? ins : outs);
const remaining = (p) => p.batches.map((b) => b.Remaining);

test('FIFO: trừ lô cũ nhất trước, giá xuất là bình quân các lô đã trừ', async () => {
  const p = await plan({ ins: [inLine(1, '2026-10-01', 10, 20000), inLine(2, '2026-10-05', 10, 30000)], outs: [outLine(3, '2026-10-06', 15)] });
  assert.deepEqual(remaining(p), [0, 5]);
  assert.deepEqual(p.deductions.map((d) => d.QtyUsed), [10, 5]);
  assert.equal(p.priceUpdates[0].Subtotal, 350000);
  assert.equal(p.priceUpdates[0].Price, 23333.33);
});

test('FIFO: nhập trễ ngày cũ hơn vẫn được trừ trước', async () => {
  const p = await plan({ ins: [inLine(2, '2026-10-05', 10, 30000), inLine(9, '2026-10-01', 10, 20000)], outs: [outLine(3, '2026-10-06', 10)] });
  assert.deepEqual(remaining(p), [10, 0]);
});

test('FIFO: tồn đầu kỳ gần nhất là mốc, phiếu trước mốc bị bỏ qua', async () => {
  const p = await plan({
    opening: [{ ProductId: 1, Year: 2026, Month: 9, AdjQty: 99, CostPrice: 1 }, { ProductId: 1, Year: 2026, Month: 10, AdjQty: 4, CostPrice: 0 }],
    ins: [inLine(1, '2026-09-20', 50, 20000), inLine(2, '2026-10-02', 6, 25000)],
    outs: [outLine(3, '2026-09-25', 30), outLine(4, '2026-10-03', 5)],
  });
  assert.deepEqual(p.batches.map((b) => b.InvoiceCode), ['TONDAU-10/2026', 'NK-2']);
  assert.equal(p.batches[0].Price, 20000); // tồn đầu không khai giá → giá vốn danh mục
  assert.deepEqual(remaining(p), [0, 5]);
});

test('FIFO: xuất quá tồn thì báo thiếu, không cho lô âm', async () => {
  const p = await plan({ ins: [inLine(1, '2026-10-01', 3, 20000)], outs: [outLine(2, '2026-10-02', 5)] });
  assert.deepEqual(remaining(p), [0]);
  assert.equal(p.shortages[0].Missing, 2);
});

test('FIFO: dòng chưa gắn mã sản phẩm không sinh lô, không trừ nhầm hàng khác', async () => {
  const p = await plan({ ins: [inLine(1, '2026-10-01', 10, 20000), inLine(2, '2026-10-01', 7, 1, null)], outs: [outLine(3, '2026-10-02', 7, null)] });
  assert.deepEqual(remaining(p), [10]);
  assert.equal(p.deductions.length, 0);
});

test('FIFO: số lẻ không để sót 0,000001', async () => {
  const p = await plan({ ins: [inLine(1, '2026-10-01', 0.3, 20000)], outs: [outLine(2, '2026-10-02', 0.1), outLine(3, '2026-10-03', 0.2)] });
  assert.deepEqual(remaining(p), [0]);
  assert.equal(p.shortages.length, 0);
});

test('FIFO: nhập = đã trừ + còn lại, với dữ liệu ngẫu nhiên', async () => {
  let seed = 11;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const day = () => `2026-10-${String(1 + rnd(28)).padStart(2, '0')}`;
  const sortByDate = (l) => l.sort((a, b) => a.InvDate.localeCompare(b.InvDate));
  const ins = sortByDate(Array.from({ length: 60 }, (_, i) => inLine(i + 1, day(), (1 + rnd(900)) / 100, 1000 + rnd(9000))));
  const outs = sortByDate(Array.from({ length: 80 }, (_, i) => outLine(i + 100, day(), (1 + rnd(700)) / 100)));
  const p = await plan({ ins, outs });
  p.batches.forEach((b, i) => {
    const used = p.deductions.filter((d) => d.batchIdx === i).reduce((s, d) => s + d.QtyUsed, 0);
    assert.ok(b.Remaining >= 0 && Math.abs(b.Quantity - used - b.Remaining) < 0.001);
  });
});

test('FIFO: một phiếu xuất có 2 dòng cùng hàng, tổng tiền phiếu không bị nhân đôi', async () => {
  const p = await plan({ ins: [inLine(1, '2026-10-01', 10, 20000)], outs: [outLine(2, '2026-10-02', 3), outLine(2, '2026-10-02', 2)] });
  assert.equal(p.priceUpdates.reduce((s, u) => s + u.Subtotal, 0), 100000);
});

test('FIFO: 2 dòng cùng hàng ăn vào 2 lô khác giá, mỗi dòng đúng giá lô của mình', async () => {
  const p = await plan({
    ins: [inLine(1, '2026-10-01', 3, 20000), inLine(2, '2026-10-02', 5, 30000)],
    outs: [outLine(3, '2026-10-03', 3), outLine(3, '2026-10-03', 2)],
  });
  assert.deepEqual(p.priceUpdates.map((u) => [u.Price, u.Subtotal]), [[20000, 60000], [30000, 60000]]);
});

test('thành phẩm: lô chuyển đến giữ ngày làm gốc nên được bán trước', async () => {
  useDb((text) => (/FROM FgMovements/.test(text) && /ORDER BY CreatedAt/.test(text)
    ? [
        { Id: 1, MenuItemId: 5, Qty: 4, Kind: 'task_in', RefCode: 'CV-1', CreatedAt: '2026-12-10T01:00:00Z' },
        { Id: 2, MenuItemId: 5, Qty: 3, Kind: 'transfer_in', RefCode: 'CV-2', CreatedAt: '2026-12-10T05:00:00Z', ProducedAt: '2026-12-09T01:00:00Z' },
        { Id: 3, MenuItemId: 5, Qty: -4, Kind: 'pos_sale', RefCode: 'ORD', CreatedAt: '2026-12-10T06:00:00Z' },
      ]
    : []));
  const lots = (await computeLotQueues(1)).get(5);
  assert.deepEqual(lots.map((l) => [l.source, l.qty]), [['CV-1', 3]]);
});

test('công nợ: cuối kỳ = đầu kỳ + nhập − trả; NCC trả dư không trừ vào nợ của NCC khác', async () => {
  const supplier = (SupplierId, DauKy, TangTrongKy, GiamTrongKy) => ({ SupplierId, SupplierName: `NCC ${SupplierId}`, DauKy, TangTrongKy, GiamTrongKy, InitialOpeningDate: '2000-01-01' });
  useDb(() => [supplier(1, 1000000, 500000, 300000), supplier(2, 0, 200000, 500000), supplier(3, 100000, 0, 100000), supplier(4, 0, 0, 0)]);
  const r = await getSupplierDebtSummary('2026-11-01', '2026-11-30');
  assert.deepEqual(r.suppliers.map((s) => [s.CuoiKy, s.Status]), [[1200000, 'in_debt'], [-300000, 'overpaid'], [0, 'settled']]);
  assert.equal(r.totals.totalPayable, 1200000);
  assert.equal(r.totals.suppliersInDebtCount, 1);
});

test('sổ công nợ: mỗi dòng giữ mã phiếu thật để mở đúng phiếu nhập / phiếu thu chi, kể cả khi trùng mã số', async () => {
  useDb((text) => {
    if (/FROM Suppliers WHERE Id = @Id/.test(text)) return [{ Id: 9, Name: 'NCC A' }];
    if (/FROM SupplierDebtOpening/.test(text)) return [];
    if (/AS DauKy/.test(text)) return [{ DauKy: 100000 }];
    if (/i\.InvDate,\s+i\.Code/.test(text)) return [{ Id: 7, Type: 'in', InvDate: '2026-11-02T00:00:00Z', Code: 'NK-7', TotalAmount: 500000 }];
    return [
      { Id: 7, Type: 'chi', VoucherDate: '2026-11-03T00:00:00Z', Code: 'PC-7', Amount: 300000 },
      { Id: 8, Type: 'thu', VoucherDate: '2026-11-04T00:00:00Z', Code: 'PT-8', Amount: 50000 },
    ];
  });
  const r = await getSupplierDebtDetail(9, '2026-11-01', '2026-11-30');
  assert.deepEqual(r.Transactions.map((t) => [t.DocKind, t.DocId, t.RunningBalance]), [
    ['invoice', 7, 600000],
    ['voucher', 7, 300000],
    ['voucher', 8, 350000],
  ]);
});
