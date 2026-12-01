/**
 * NHẬP MỘT LẦN menu từ trang đặt hàng iPOS vào Menu bán (PosMenuItems) — sau đó tiệm chỉ dùng web, bỏ iPOS.
 *
 * Lấy từ API công khai https://weborder.ipos.vn/api/v1/menu (trang order.ipos.vn đọc từ đây):
 *   - Danh mục: tên nhóm iPOS → PosMenuItems.Category; thứ tự nhóm → ShopSettings.categoryOrder
 *   - Ảnh: tải về thư mục tệp của app (cùng chỗ + cùng cách đặt tên với src/lib/chat/files.ts → saveUpload)
 *   - Ẩn/hiện trên web: món ACTIVE trong nhóm đang bật → hiện; còn lại → ShopHidden = 1
 *   - Món có trên iPOS (giá > 0) mà Menu bán chưa có → thêm mới
 *   - Món Menu bán không có trên iPOS → danh mục Gato / Phụ Kiện / Khác, ẩn khỏi web
 * KHÔNG đổi tên, giá, ĐVT, công thức (Menu bán là dữ liệu gốc). Giá lệch chỉ in ra để kiểm tra.
 * Ghép món theo MÃ (iPOS store_item_id = PosMenuItems.Code).
 *
 * PHẢI chạy trên VPS (ảnh lưu vào ổ đĩa của server đang chạy web):
 *   cd /var/www/chumchum-web
 *   node --env-file=.env.production scripts/import_ipos_menu.js            # xem trước, không ghi
 *   node --env-file=.env.production scripts/import_ipos_menu.js --apply    # ghi thật
 * Tuỳ chọn:
 *   --replace-images   thay cả ảnh món đã có
 *   --pos-inactive     món đang tắt trên iPOS cũng tắt luôn ở POS (IsActive = 0)
 *   --url=<link>       link order.ipos.vn khác (mặc định BANHCHUMCHUM / 30925)
 */
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
let sql;
try {
  sql = require('mssql');
} catch {
  // Bản deploy standalone của Next gói mssql vào code server → không có node_modules/mssql cho script
  console.error(
    'Thiếu thư viện mssql. Trên VPS chạy:\n' +
      '  mkdir -p /opt/chumchum-tools && cd /opt/chumchum-tools && npm init -y >/dev/null && npm i mssql@12\n' +
      '  cd /var/www/chumchum-web && NODE_PATH=/opt/chumchum-tools/node_modules node --env-file=.env.production scripts/import_ipos_menu.js'
  );
  process.exit(1);
}

const DEFAULT_URL = 'https://order.ipos.vn/menu?pos_parent=BANHCHUMCHUM&pos_id=30925';
const IMAGE_HOST_RE = /(^|\.)(foodbook\.vn|ipos\.vn|fptcloud\.com)$/i;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

for (const k of ['MSSQL_SERVER', 'MSSQL_DATABASE', 'MSSQL_USER', 'MSSQL_PASSWORD']) {
  if (!process.env[k]) {
    console.error(`Thiếu biến môi trường ${k}. Chạy kèm: node --env-file=.env.production scripts/import_ipos_menu.js`);
    process.exit(1);
  }
}

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const REPLACE_IMAGES = args.includes('--replace-images');
const POS_INACTIVE = args.includes('--pos-inactive');
const URL_ARG = (args.find((a) => a.startsWith('--url=')) || '').slice(6) || DEFAULT_URL;

// Giống uploadDir() trong src/lib/chat/files.ts (cwd của app = thư mục cha của scripts/)
const UPLOAD_DIR = process.env.CHAT_UPLOAD_DIR || path.resolve(__dirname, '..', '..', 'chumchum-uploads', 'chat');

const config = {
  user: process.env.MSSQL_USER,
  password: process.env.MSSQL_PASSWORD,
  server: process.env.MSSQL_SERVER,
  port: process.env.MSSQL_PORT ? Number(process.env.MSSQL_PORT) : undefined,
  database: process.env.MSSQL_DATABASE,
  options: { encrypt: process.env.MSSQL_ENCRYPT !== 'false', trustServerCertificate: true },
  requestTimeout: 120000,
};

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

async function fetchMenu() {
  const u = new URL(URL_ARG);
  const parent = u.searchParams.get('pos_parent');
  const id = u.searchParams.get('pos_id');
  if (!parent || !id) throw new Error('Link iPOS thiếu pos_parent / pos_id');
  const res = await fetch(`https://weborder.ipos.vn/api/v1/menu?pos_parent=${encodeURIComponent(parent)}&pos_id=${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`iPOS HTTP ${res.status}`);
  const d = (await res.json())?.data;
  if (!d || !Array.isArray(d.items)) throw new Error('Không đọc được menu iPOS');
  return { items: d.items, types: d.item_types || [] };
}

async function downloadImage(url) {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'https:' || !IMAGE_HOST_RE.test(u.hostname)) throw new Error(`host lạ ${u.hostname}`);
    const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (loc) {
      current = new URL(loc, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
    if (!ext) throw new Error(`không phải ảnh (${mime || '?'})`);
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length || data.length > MAX_IMAGE_BYTES) throw new Error('ảnh rỗng hoặc quá 10 MB');
    return { data, ext };
  }
  throw new Error('chuyển hướng quá nhiều lần');
}

/** Lưu giống saveUpload → URL công khai /api/chat/files/<id>?name= */
async function storeImage(data, ext, code) {
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, id), data);
  const name = `${String(code || 'mon').replace(/[^A-Za-z0-9_-]/g, '') || 'mon'}.${ext}`;
  return `/api/chat/files/${id}?name=${encodeURIComponent(name)}`;
}

async function main() {
  console.log(APPLY ? '=== GHI THẬT ===' : '=== XEM TRƯỚC (thêm --apply để ghi) ===');
  console.log('Thư mục ảnh:', UPLOAD_DIR);
  const pool = await sql.connect(config);
  await pool.request().query(`
    IF OBJECT_ID('ShopSettings') IS NULL
      CREATE TABLE ShopSettings (
        [Key] VARCHAR(50) NOT NULL PRIMARY KEY,
        [Value] NVARCHAR(2000) NULL,
        UpdatedBy NVARCHAR(100) NULL,
        UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopSettings_UpdatedAt DEFAULT SYSUTCDATETIME()
      );
    IF COL_LENGTH('PosMenuItems', 'ShopHidden') IS NULL
      ALTER TABLE PosMenuItems ADD ShopHidden BIT NOT NULL CONSTRAINT DF_PosMenuItems_ShopHidden DEFAULT 0;`);

  const { items, types } = await fetchMenu();
  const menu = (await pool.request().query('SELECT Id, Code, Name, Category, Price, ImageUrl, IsActive, ShopHidden, SortOrder FROM PosMenuItems')).recordset;
  const typeById = new Map(types.map((t) => [t.text_id, t]));
  const ipByCode = new Map(items.map((i) => [String(i.store_item_id || '').trim().toUpperCase(), i]));
  const menuCodes = new Set(menu.map((m) => String(m.Code || '').trim().toUpperCase()));

  // Thứ tự danh mục: nhóm đang bật theo sort iPOS, rồi nhóm đang tắt, rồi Khác
  const order = [...types]
    .sort((a, b) => Number(b.active) - Number(a.active) || a.sort - b.sort)
    .map((t) => clean(t.name))
    .filter((n, i, arr) => n && arr.indexOf(n) === i);
  for (const extra of ['Gato', 'Phụ Kiện', 'Khác']) if (!order.includes(extra)) order.push(extra);

  const updates = [];
  const priceDiffs = [];
  const fallbackCat = (name) => (/^gato/i.test(name) ? 'Gato' : /^pk\b/i.test(name) ? 'Phụ Kiện' : 'Khác');

  for (const m of menu) {
    const ip = ipByCode.get(String(m.Code || '').trim().toUpperCase());
    const type = ip && ip.type_id ? typeById.get(ip.type_id) : null;
    const category = type ? clean(type.name) : ip ? 'Khác' : fallbackCat(m.Name);
    const visible = !!ip && ip.status === 'ACTIVE' && !!type && Number(type.active) === 1;
    const img = ip && ip.image_url && (REPLACE_IMAGES || !m.ImageUrl) ? ip.image_url : null;
    if (ip && visible && Number(ip.ta_price) > 0 && Number(ip.ta_price) !== Number(m.Price)) {
      priceDiffs.push(`${m.Code} ${m.Name}: Menu bán ${Number(m.Price)} — iPOS ${ip.ta_price}`);
    }
    updates.push({
      id: m.Id,
      code: m.Code,
      name: m.Name,
      category,
      hidden: !visible,
      img,
      posInactive: POS_INACTIVE && !visible && !!m.IsActive,
      changed: category !== m.Category || !visible !== !!m.ShopHidden || !!img || (POS_INACTIVE && !visible && !!m.IsActive),
    });
  }

  const maxSort = Math.max(0, ...menu.map((m) => Number(m.SortOrder) || 0));
  const inserts = items
    .filter((i) => !menuCodes.has(String(i.store_item_id || '').trim().toUpperCase()) && Number(i.ta_price) > 0 && clean(i.name))
    .map((i, k) => {
      const type = typeById.get(i.type_id);
      return {
        code: String(i.store_item_id).trim(),
        name: clean(i.name),
        price: Number(i.ta_price),
        category: type ? clean(type.name) : 'Khác',
        hidden: !(i.status === 'ACTIVE' && type && Number(type.active) === 1),
        img: i.image_url || null,
        sort: maxSort + k + 1,
      };
    });

  const changed = updates.filter((u) => u.changed);
  const catCount = {};
  for (const u of updates) if (!u.hidden) catCount[u.category] = (catCount[u.category] || 0) + 1;
  console.log(`\niPOS: ${items.length} món, ${types.length} nhóm. Menu bán: ${menu.length} món.`);
  console.log(`Sẽ cập nhật ${changed.length} món, thêm mới ${inserts.length} món, tải ${changed.filter((u) => u.img).length + inserts.filter((i) => i.img).length} ảnh.`);
  console.log(`Hiện trên web: ${updates.filter((u) => !u.hidden).length + inserts.filter((i) => !i.hidden).length} món · ẩn: ${updates.filter((u) => u.hidden).length + inserts.filter((i) => i.hidden).length}`);
  if (POS_INACTIVE) console.log(`Tắt ở POS: ${updates.filter((u) => u.posInactive).length} món`);
  console.log('\nThứ tự danh mục (số món hiện trên web):');
  for (const c of order) console.log(`  ${c}: ${catCount[c] || 0}`);
  if (inserts.length) console.log('\nThêm mới:\n  ' + inserts.map((i) => `${i.code} ${i.name} ${i.price}đ [${i.category}]`).join('\n  '));
  if (priceDiffs.length) console.log('\nGIÁ LỆCH (không tự sửa, kiểm tra ở Menu bán):\n  ' + priceDiffs.join('\n  '));

  if (!APPLY) {
    await pool.close();
    return;
  }

  // Tải ảnh trước (ngoài transaction), 4 luồng
  const jobs = [...changed.filter((u) => u.img), ...inserts.filter((i) => i.img)];
  const imgErrors = [];
  let qi = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (qi < jobs.length) {
        const j = jobs[qi++];
        try {
          const { data, ext } = await downloadImage(j.img);
          j.imgPath = await storeImage(data, ext, j.code);
        } catch (e) {
          imgErrors.push(`${j.code} ${j.name}: ${e.message}`);
        }
        if (++done % 20 === 0) console.log(`  ...đã tải ${done}/${jobs.length} ảnh`);
      }
    })
  );

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const u of changed) {
      const r = new sql.Request(tx);
      r.input('Id', sql.Int, u.id);
      r.input('C', sql.NVarChar(100), u.category);
      r.input('H', sql.Bit, u.hidden ? 1 : 0);
      r.input('Img', sql.NVarChar(500), u.imgPath || null);
      r.input('Off', sql.Bit, u.posInactive ? 1 : 0);
      await r.query(`UPDATE PosMenuItems SET Category = @C, ShopHidden = @H,
        ImageUrl = COALESCE(@Img, ImageUrl), IsActive = CASE WHEN @Off = 1 THEN 0 ELSE IsActive END,
        UpdatedBy = N'Nhập từ iPOS', UpdatedAt = GETDATE() WHERE Id = @Id`);
    }
    for (const i of inserts) {
      const r = new sql.Request(tx);
      r.input('Code', sql.NVarChar(50), i.code);
      r.input('Name', sql.NVarChar(255), i.name);
      r.input('C', sql.NVarChar(100), i.category);
      r.input('P', sql.Decimal(18, 2), i.price);
      r.input('Img', sql.NVarChar(500), i.imgPath || null);
      r.input('S', sql.Int, i.sort);
      r.input('H', sql.Bit, i.hidden ? 1 : 0);
      await r.query(`INSERT INTO PosMenuItems (Code, Name, Category, Unit, Price, CostPrice, ImageUrl, IsActive, SortOrder, CreatedBy, ShopHidden)
        VALUES (@Code, @Name, @C, N'cái', @P, 0, @Img, 1, @S, N'Nhập từ iPOS', @H)`);
    }
    const r = new sql.Request(tx);
    r.input('K', sql.VarChar(50), 'categoryOrder');
    r.input('V', sql.NVarChar(2000), JSON.stringify(order));
    await r.query(`MERGE ShopSettings AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
      WHEN MATCHED THEN UPDATE SET [Value] = @V, UpdatedBy = N'Nhập từ iPOS', UpdatedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT ([Key], [Value], UpdatedBy) VALUES (@K, @V, N'Nhập từ iPOS');`);
    const a = new sql.Request(tx);
    a.input('D', sql.NVarChar(sql.MAX), `Nhập menu từ iPOS: cập nhật ${changed.length} món, thêm ${inserts.length} món, ${jobs.length - imgErrors.length} ảnh`);
    await a.query(`INSERT INTO AuditLog (UserId, UserName, Action, Entity, EntityId, Detail, CreatedAt)
      VALUES (N'system', N'Nhập từ iPOS', 'UPDATE', 'PosMenuItems', 'ipos-import', @D, GETDATE())`);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }

  console.log(`\nXONG: cập nhật ${changed.length} món, thêm ${inserts.length} món, ${jobs.length - imgErrors.length}/${jobs.length} ảnh.`);
  if (imgErrors.length) console.log('Ảnh lỗi:\n  ' + imgErrors.join('\n  '));
  await pool.close();
}

main().catch((e) => {
  console.error('LỖI:', e.message);
  process.exit(1);
});
