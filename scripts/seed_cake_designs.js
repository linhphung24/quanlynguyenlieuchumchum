/**
 * Tạo dữ liệu mẫu cho "Bánh đặt theo mẫu" (/dat-banh): danh mục + mẫu bánh có size & giá + vị.
 * - Khớp theo MÃ mẫu (Code): mẫu đã có → bỏ qua (không ghi đè chỉnh sửa của quản trị).
 * - Danh mục khớp theo tên; chưa có thì tạo.
 * - Ảnh MINH HOẠ (vẽ, có chữ "Ảnh minh hoạ") ở scripts/seed-assets/cakes/<MÃ>.png — sinh lại bằng
 *   `node scripts/seed-assets/cakes/gen_cake_images.js` rồi chụp bằng Chrome headless. Ảnh được chép vào thư mục tệp
 *   của server (CHAT_UPLOAD_DIR hoặc ../chumchum-uploads/chat — giống src/lib/chat/files.ts) và CHỈ gắn cho mẫu
 *   đang không có ảnh nào → không đè ảnh thật quản trị đã tải. Nên thay bằng ảnh bánh thật của tiệm.
 *   Chạy script ở đúng máy chạy server (VPS) để ảnh nằm cùng ổ đĩa với server.
 *
 * Chạy (xem trước):  node --env-file=.env.local scripts/seed_cake_designs.js
 * Ghi thật:          node --env-file=.env.local scripts/seed_cake_designs.js --apply
 * Bảng ShopCakeCategories / ShopCakeDesigns phải có sẵn (tự tạo khi mở trang quản trị / trang /dat-banh lần đầu).
 */
const sql = require('mssql');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ASSET_DIR = path.join(__dirname, 'seed-assets', 'cakes');
const uploadDir = () => process.env.CHAT_UPLOAD_DIR || path.resolve(process.cwd(), '..', 'chumchum-uploads', 'chat');

/** Chép ảnh minh hoạ vào thư mục tệp server, trả URL /api/chat/files/<id> (cùng định dạng tên với saveUpload) */
function storeImage(code) {
  const src = path.join(ASSET_DIR, `${code}.png`);
  if (!fs.existsSync(src)) return null;
  if (!APPLY) return `(ảnh ${code}.png)`;
  const dir = uploadDir();
  fs.mkdirSync(dir, { recursive: true });
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(16).toString('hex')}.png`;
  fs.copyFileSync(src, path.join(dir, id));
  return `/api/chat/files/${id}`;
}

const APPLY = process.argv.includes('--apply');
const USER = 'seed';

const CATEGORIES = [
  { name: 'Bánh sinh nhật', description: 'Bánh kem sinh nhật cho người thân, bạn bè' },
  { name: 'Bánh trẻ em', description: 'Bánh tạo hình nhân vật, màu sắc vui nhộn cho bé' },
  { name: 'Bánh cưới', description: 'Bánh cưới nhiều tầng, bánh kỷ niệm ngày cưới' },
  { name: 'Bánh sự kiện', description: 'Khai trương, tất niên, sự kiện công ty' },
  { name: 'Bánh bento', description: 'Bánh mini hộp nhỏ 1–2 người, tặng bạn bè' },
];

const FLAVORS_CREAM = ['Vani', 'Socola', 'Dâu tây', 'Trà xanh matcha', 'Cà phê'];
const FLAVORS_MOUSSE = ['Chanh dây', 'Xoài', 'Việt quất', 'Socola'];

// Size chuẩn bánh kem tròn
const round = (p16, p18, p20, p24) => [
  { id: 's16', label: '16cm', note: '4–6 người', price: p16 },
  { id: 's18', label: '18cm', note: '6–8 người', price: p18 },
  { id: 's20', label: '20cm', note: '8–10 người', price: p20 },
  ...(p24 ? [{ id: 's24', label: '24cm', note: '12–15 người', price: p24 }] : []),
];

const DESIGNS = [
  // ── Bánh sinh nhật ──
  { cat: 'Bánh sinh nhật', code: 'SN01', name: 'Bánh kem hoa hồng kem bơ', featured: true,
    description: 'Cốt bông lan mềm, phủ kem bơ Hàn Quốc, bắt hoa hồng tông pastel trên mặt.',
    sizes: round(280000, 330000, 390000, 520000), flavors: FLAVORS_CREAM },
  { cat: 'Bánh sinh nhật', code: 'SN02', name: 'Bánh kem trái cây tươi',
    description: 'Kem tươi whipping ít ngọt, trang trí trái cây theo mùa (dâu, kiwi, nho, việt quất).',
    sizes: round(250000, 300000, 360000, 480000), flavors: ['Vani', 'Socola'] },
  { cat: 'Bánh sinh nhật', code: 'SN03', name: 'Bánh socola chảy (drip cake)', featured: true,
    description: 'Cốt socola ẩm, kem socola, sốt ganache chảy viền, trang trí macaron và kẹo.',
    sizes: round(320000, 380000, 450000, 590000), flavors: ['Socola', 'Socola cam', 'Socola bạc hà'] },
  { cat: 'Bánh sinh nhật', code: 'SN04', name: 'Bánh tráng gương (mirror glaze)',
    description: 'Mousse mịn phủ lớp tráng gương bóng, màu theo yêu cầu.',
    sizes: round(350000, 420000, 490000), flavors: FLAVORS_MOUSSE, leadDays: 3 },
  { cat: 'Bánh sinh nhật', code: 'SN05', name: 'Bánh kem vẽ tay theo ảnh',
    description: 'Vẽ tay chân dung / hình ảnh theo ảnh khách gửi. Vui lòng đính kèm ảnh khi đặt.',
    sizes: round(380000, 450000, 520000, 680000), flavors: FLAVORS_CREAM, leadDays: 3 },
  { cat: 'Bánh sinh nhật', code: 'SN06', name: 'Bánh kem phong cách Hàn tối giản',
    description: 'Kem phủ trơn màu pastel, viết chữ tay, phong cách tối giản.',
    sizes: [
      { id: 's12', label: '12cm', note: '2–3 người', price: 190000 },
      ...round(250000, 300000, 350000),
    ], flavors: FLAVORS_CREAM },

  // ── Bánh trẻ em ──
  { cat: 'Bánh trẻ em', code: 'TE01', name: 'Bánh hình xe ô tô', featured: true,
    description: 'Tạo hình xe ô tô bằng fondant, màu theo yêu cầu, kèm tên bé.',
    sizes: round(420000, 490000, 560000), flavors: ['Vani', 'Socola', 'Dâu tây'], leadDays: 3 },
  { cat: 'Bánh trẻ em', code: 'TE02', name: 'Bánh công chúa váy hoa',
    description: 'Búp bê công chúa với chân váy là bánh kem bắt hoa.',
    sizes: [
      { id: 's18', label: '18cm', note: '6–8 người', price: 520000 },
      { id: 's20', label: '20cm', note: '8–10 người', price: 590000 },
    ], flavors: ['Vani', 'Dâu tây'], leadDays: 3 },
  { cat: 'Bánh trẻ em', code: 'TE03', name: 'Bánh con giáp',
    description: 'Tạo hình con giáp năm sinh của bé, nặn fondant thủ công.',
    sizes: round(380000, 450000, 520000), flavors: ['Vani', 'Socola', 'Dâu tây'], leadDays: 3 },
  { cat: 'Bánh trẻ em', code: 'TE04', name: 'Bánh thôi nôi / đầy tháng',
    description: 'Bánh 1–2 tầng tông pastel, kèm số tuổi và tên bé.',
    sizes: [
      { id: 't1', label: '1 tầng 18cm', note: '6–8 người', price: 450000 },
      { id: 't2', label: '2 tầng 14+20cm', note: '15–20 người', price: 950000 },
    ], flavors: ['Vani', 'Dâu tây', 'Socola'], leadDays: 4 },

  // ── Bánh cưới ──
  { cat: 'Bánh cưới', code: 'CU01', name: 'Bánh cưới 2 tầng hoa tươi', featured: true,
    description: 'Kem bơ trắng ngà, trang trí hoa tươi theo tông tiệc cưới.',
    sizes: [
      { id: 't2', label: '2 tầng 16+22cm', note: '25–30 người', price: 1350000 },
      { id: 't2l', label: '2 tầng 18+24cm', note: '35–40 người', price: 1650000 },
    ], flavors: ['Vani', 'Socola', 'Trà xanh matcha'], leadDays: 7 },
  { cat: 'Bánh cưới', code: 'CU02', name: 'Bánh cưới 3 tầng cổ điển',
    description: 'Fondant trắng, viền ngọc trai, hoa đường thủ công.',
    sizes: [
      { id: 't3', label: '3 tầng 14+18+24cm', note: '50–60 người', price: 2800000 },
      { id: 't3l', label: '3 tầng 16+20+26cm', note: '70–80 người', price: 3500000 },
    ], flavors: ['Vani', 'Socola', 'Red velvet'], leadDays: 10 },
  { cat: 'Bánh cưới', code: 'CU03', name: 'Bánh kỷ niệm ngày cưới',
    description: 'Bánh 1 tầng tông đỏ / trắng, chữ kỷ niệm và số năm.',
    sizes: round(300000, 360000, 420000), flavors: [...FLAVORS_CREAM, 'Red velvet'] },

  // ── Bánh sự kiện ──
  { cat: 'Bánh sự kiện', code: 'SK01', name: 'Bánh khai trương in logo',
    description: 'Bánh chữ nhật in logo công ty bằng giấy ăn được. Gửi file logo khi đặt.',
    sizes: [
      { id: 'a5', label: '20x30cm', note: '20–25 người', price: 650000 },
      { id: 'a4', label: '30x40cm', note: '35–45 người', price: 1100000 },
    ], flavors: ['Vani', 'Socola'], leadDays: 3 },
  { cat: 'Bánh sự kiện', code: 'SK02', name: 'Set cupcake sự kiện',
    description: 'Cupcake kem bơ, topper logo / chữ theo yêu cầu.',
    sizes: [
      { id: 'c12', label: 'Hộp 12 chiếc', note: '', price: 300000 },
      { id: 'c24', label: 'Hộp 24 chiếc', note: '', price: 570000 },
      { id: 'c48', label: '48 chiếc', note: 'Giao kèm khay', price: 1100000 },
    ], flavors: ['Vani', 'Socola', 'Red velvet'], leadDays: 3 },

  // ── Bánh bento ──
  { cat: 'Bánh bento', code: 'BT01', name: 'Bánh bento vẽ chữ', featured: true,
    description: 'Bánh mini 10cm trong hộp giấy xinh, kèm thìa nến. Viết chữ / vẽ hình đơn giản.',
    sizes: [{ id: 'b10', label: '10cm', note: '1–2 người', price: 150000 }],
    flavors: ['Vani', 'Socola', 'Dâu tây', 'Trà xanh matcha'], leadDays: 1 },
  { cat: 'Bánh bento', code: 'BT02', name: 'Combo bento + 2 cupcake',
    description: 'Bánh bento 10cm kèm 2 cupcake cùng tông, hộp quà.',
    sizes: [{ id: 'cb', label: 'Combo', note: '2–3 người', price: 210000 }],
    flavors: ['Vani', 'Socola', 'Dâu tây'], leadDays: 1 },
];

async function main() {
  const pool = await sql.connect({
    user: process.env.MSSQL_USER, password: process.env.MSSQL_PASSWORD,
    server: process.env.MSSQL_SERVER, database: process.env.MSSQL_DATABASE,
    options: { encrypt: process.env.MSSQL_ENCRYPT !== 'false', trustServerCertificate: true },
  });
  console.log(`DB: ${process.env.MSSQL_DATABASE} — ${APPLY ? 'GHI THẬT' : 'XEM TRƯỚC (thêm --apply để ghi)'}`);
  const ok = (await pool.request().query("SELECT OBJECT_ID('ShopCakeCategories') c, OBJECT_ID('ShopCakeDesigns') d")).recordset[0];
  if (!ok.c || !ok.d) throw new Error('Chưa có bảng ShopCakeCategories/ShopCakeDesigns — mở trang /dat-banh hoặc Quản trị → Cửa hàng online 1 lần để tự tạo');

  const catRows = (await pool.request().query('SELECT Id, Name FROM ShopCakeCategories')).recordset;
  const catId = new Map(catRows.map((r) => [r.Name, r.Id]));
  for (const c of CATEGORIES) {
    if (catId.has(c.name)) continue;
    console.log(`+ Danh mục: ${c.name}`);
    if (!APPLY) { catId.set(c.name, -1); continue; }
    const r = await pool.request()
      .input('N', sql.NVarChar(100), c.name).input('D', sql.NVarChar(500), c.description).input('U', sql.NVarChar(100), USER)
      .query(`INSERT INTO ShopCakeCategories (Name, Description, IsActive, SortOrder, CreatedBy)
              OUTPUT INSERTED.Id VALUES (@N, @D, 1, (SELECT ISNULL(MAX(SortOrder),0)+1 FROM ShopCakeCategories), @U)`);
    catId.set(c.name, r.recordset[0].Id);
  }

  const existingRows = (await pool.request().query('SELECT Id, Code, Images, UpdatedBy FROM ShopCakeDesigns WHERE Code IS NOT NULL')).recordset;
  // DB dùng chung giữa 2 máy (vd seed ở máy dev, server chạy trên VPS): ảnh minh hoạ do script này gắn
  // (UpdatedBy = 'seed', đúng 1 ảnh) mà tệp không có trên ổ đĩa máy này → chép lại đúng tên tệp đó.
  let restored = 0;
  for (const r of existingRows) {
    if (r.UpdatedBy !== USER) continue;
    let imgs = [];
    try { imgs = JSON.parse(r.Images || '[]'); } catch { continue; }
    const m = imgs.length === 1 && /^\/api\/chat\/files\/([\w-]+\.png)$/.exec(imgs[0]);
    const src = path.join(ASSET_DIR, `${r.Code}.png`);
    if (!m || !fs.existsSync(src) || fs.existsSync(path.join(uploadDir(), m[1]))) continue;
    console.log(`~ ${r.Code}: thiếu tệp ảnh trên máy này → chép lại ${m[1]}`);
    restored++;
    if (APPLY) { fs.mkdirSync(uploadDir(), { recursive: true }); fs.copyFileSync(src, path.join(uploadDir(), m[1])); }
  }
  const existing = new Map(existingRows.map((r) => [r.Code, r]));
  const noImages = (json) => { try { const a = JSON.parse(json || '[]'); return !Array.isArray(a) || a.length === 0; } catch { return true; } };
  let added = 0, skipped = 0, imaged = 0;
  for (const [i, d] of DESIGNS.entries()) {
    const old = existing.get(d.code);
    if (old) {
      skipped++;
      if (noImages(old.Images)) {
        const url = storeImage(d.code);
        if (!url) continue;
        console.log(`~ ${d.code}: gắn ảnh minh hoạ`);
        imaged++;
        if (APPLY) await pool.request().input('Id', sql.Int, old.Id).input('Img', sql.NVarChar(sql.MAX), JSON.stringify([url])).input('U', sql.NVarChar(100), USER)
          .query("UPDATE ShopCakeDesigns SET Images = @Img, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id AND (Images IS NULL OR Images IN ('', '[]'))");
      }
      continue;
    }
    const img = storeImage(d.code);
    const price = d.sizes.map((s) => s.price);
    console.log(`+ ${d.code} ${d.name} [${d.cat}] ${Math.min(...price).toLocaleString('vi-VN')}–${Math.max(...price).toLocaleString('vi-VN')}đ`);
    added++;
    if (!APPLY) continue;
    await pool.request()
      .input('Cat', sql.Int, catId.get(d.cat) || null)
      .input('Code', sql.NVarChar(30), d.code)
      .input('N', sql.NVarChar(150), d.name)
      .input('D', sql.NVarChar(2000), d.description)
      .input('Img', sql.NVarChar(sql.MAX), JSON.stringify(img ? [img] : []))
      .input('Sz', sql.NVarChar(sql.MAX), JSON.stringify(d.sizes))
      .input('Fl', sql.NVarChar(sql.MAX), JSON.stringify(d.flavors || []))
      .input('Ld', sql.Int, d.leadDays ?? null)
      .input('So', sql.Int, i + 1)
      .input('F', sql.Bit, d.featured ? 1 : 0)
      .input('U', sql.NVarChar(100), USER)
      .query(`INSERT INTO ShopCakeDesigns (CategoryId, Code, Name, Description, Images, Sizes, Flavors, LeadDays, AllowMessage, SortOrder, IsActive, IsFeatured, CreatedBy, UpdatedBy, UpdatedAt)
              VALUES (@Cat, @Code, @N, @D, @Img, @Sz, @Fl, @Ld, 1, @So, 1, @F, @U, @U, SYSUTCDATETIME())`);
  }
  console.log(`Mẫu mới: ${added}, đã có (bỏ qua): ${skipped}, gắn ảnh cho mẫu cũ: ${imaged}, chép lại ảnh thiếu: ${restored}`);
  if (added || imaged || restored) console.log(`Thư mục ảnh: ${uploadDir()}`);
  await pool.close();
}

main().catch((e) => { console.error('Lỗi:', e.message); process.exit(1); });
