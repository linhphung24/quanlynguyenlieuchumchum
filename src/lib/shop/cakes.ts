/**
 * Bánh đặt theo mẫu trên web (/dat-banh): danh mục tự thiết kế (bánh cưới, bánh trẻ em...) + mẫu bánh có giá theo size.
 * TÁCH khỏi Menu bán / kho thành phẩm: bánh đặt làm mới theo đơn nên không có tồn kho.
 *
 * Bảng (tự tạo): `ShopCakeCategories`, `ShopCakeDesigns` (Images / Sizes / Flavors lưu JSON).
 * Đặt bánh BẮT BUỘC đăng nhập tài khoản khách (customerAuth) → đơn chat Channel='web' gắn ShopAccountId + khách CRM
 * → việc bếp theo `ShopSettings.cakeWorkflowId` (null = quy trình mặc định của Bánh đặt). Ảnh mẫu + ảnh khách gửi
 * thành ảnh mẫu (RefPhotos) của việc để bếp làm đúng.
 */
import crypto from 'crypto';
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { getShopSettings } from './settings';
import { normalizePhone, ShopError, WEB_CHANNEL, WEB_ORDER_USER } from './orders';
import type { ShopAccount } from './customerAuth';
import { cakeTimingRules, validateCakePickup, vnDayStart } from './cakeTiming';

export interface CakeSize {
  /** Mã ổn định (đơn đặt tham chiếu theo id, đổi tên / giá không ảnh hưởng) */
  id: string;
  label: string;
  /** Ghi chú size: "16cm · 4–6 người" */
  note: string;
  price: number;
}

export interface CakeCategory {
  Id: number;
  Name: string;
  Description: string | null;
  ImageUrl: string | null;
  SortOrder: number;
  IsActive: boolean;
  DesignCount?: number;
}

export interface CakeDesign {
  Id: number;
  CategoryId: number | null;
  Code: string | null;
  Name: string;
  Description: string | null;
  Images: string[];
  Sizes: CakeSize[];
  Flavors: string[];
  LeadDays: number | null;
  AllowMessage: boolean;
  SortOrder: number;
  IsActive: boolean;
  IsFeatured: boolean;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

let schemaReady: Promise<void> | null = null;
export function ensureCakeSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('ShopCakeCategories') IS NULL
      BEGIN
        CREATE TABLE ShopCakeCategories (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Name NVARCHAR(100) NOT NULL,
          Description NVARCHAR(500) NULL,
          ImageUrl NVARCHAR(500) NULL,
          SortOrder INT NOT NULL CONSTRAINT DF_ShopCakeCategories_Sort DEFAULT 0,
          IsActive BIT NOT NULL CONSTRAINT DF_ShopCakeCategories_Active DEFAULT 1,
          CreatedBy NVARCHAR(100) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopCakeCategories_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
        -- Danh mục gợi ý ban đầu (chỉ khi mới tạo bảng) — sửa / xoá / thêm ở Quản trị → Cửa hàng online
        INSERT INTO ShopCakeCategories (Name, Description, SortOrder, CreatedBy) VALUES
          (N'Bánh sinh nhật', N'Bánh kem sinh nhật cho người thân, bạn bè', 1, 'system'),
          (N'Bánh trẻ em', N'Bánh tạo hình nhân vật, màu sắc vui nhộn cho bé', 2, 'system'),
          (N'Bánh cưới', N'Bánh cưới nhiều tầng, bánh kỷ niệm ngày cưới', 3, 'system'),
          (N'Bánh sự kiện', N'Khai trương, tất niên, sự kiện công ty', 4, 'system');
      END
      IF OBJECT_ID('ShopCakeDesigns') IS NULL
        CREATE TABLE ShopCakeDesigns (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          CategoryId INT NULL,
          Code NVARCHAR(30) NULL,
          Name NVARCHAR(150) NOT NULL,
          Description NVARCHAR(2000) NULL,
          Images NVARCHAR(MAX) NULL,
          Sizes NVARCHAR(MAX) NULL,
          Flavors NVARCHAR(MAX) NULL,
          LeadDays INT NULL,
          AllowMessage BIT NOT NULL CONSTRAINT DF_ShopCakeDesigns_Msg DEFAULT 1,
          SortOrder INT NOT NULL CONSTRAINT DF_ShopCakeDesigns_Sort DEFAULT 0,
          IsActive BIT NOT NULL CONSTRAINT DF_ShopCakeDesigns_Active DEFAULT 1,
          IsFeatured BIT NOT NULL CONSTRAINT DF_ShopCakeDesigns_Featured DEFAULT 0,
          CreatedBy NVARCHAR(100) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopCakeDesigns_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );`)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

const parseJson = <T>(v: string | null, def: T): T => {
  try {
    const x = JSON.parse(v || '');
    return x ?? def;
  } catch {
    return def;
  }
};

function mapDesign(r: any): CakeDesign {
  return {
    Id: r.Id,
    CategoryId: r.CategoryId ?? null,
    Code: r.Code || null,
    Name: r.Name,
    Description: r.Description || null,
    Images: parseJson<string[]>(r.Images, []).filter((x) => typeof x === 'string'),
    Sizes: parseJson<CakeSize[]>(r.Sizes, []).map((s) => ({ id: String(s.id), label: String(s.label || ''), note: String(s.note || ''), price: Number(s.price) || 0 })),
    Flavors: parseJson<string[]>(r.Flavors, []).map(String),
    LeadDays: r.LeadDays ?? null,
    AllowMessage: !!r.AllowMessage,
    SortOrder: Number(r.SortOrder) || 0,
    IsActive: !!r.IsActive,
    IsFeatured: !!r.IsFeatured,
    UpdatedBy: r.UpdatedBy || null,
    UpdatedAt: r.UpdatedAt || null,
  };
}

export async function listCakeCategories(): Promise<CakeCategory[]> {
  await ensureCakeSchema();
  const rows = await executeQuery<any>(
    `SELECT c.Id, c.Name, c.Description, c.ImageUrl, c.SortOrder, c.IsActive,
            (SELECT COUNT(*) FROM ShopCakeDesigns d WHERE d.CategoryId = c.Id) AS DesignCount
     FROM ShopCakeCategories c ORDER BY c.SortOrder, c.Name`
  );
  return rows.map((r) => ({ ...r, IsActive: !!r.IsActive, DesignCount: Number(r.DesignCount) || 0 }));
}

export async function listCakeDesigns(): Promise<CakeDesign[]> {
  await ensureCakeSchema();
  const rows = await executeQuery<any>('SELECT * FROM ShopCakeDesigns ORDER BY IsFeatured DESC, SortOrder, Name');
  return rows.map(mapDesign);
}

export async function getCakeDesign(id: number): Promise<CakeDesign | null> {
  await ensureCakeSchema();
  const r = await executeQuery<any>('SELECT * FROM ShopCakeDesigns WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return r[0] ? mapDesign(r[0]) : null;
}

// ───────────── Quản trị: danh mục ─────────────

export async function saveCakeCategory(id: number | null, input: { name?: unknown; description?: unknown; imageUrl?: unknown; isActive?: unknown }, user: string) {
  await ensureCakeSchema();
  const name = String(input.name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (name.length < 2) throw new ShopError('Nhập tên danh mục');
  const dup = await executeScalar<number>('SELECT TOP 1 Id FROM ShopCakeCategories WHERE Name = @N AND Id <> @Id', {
    N: { type: sql.NVarChar(100), value: name },
    Id: { type: sql.Int, value: id || 0 },
  });
  if (dup) throw new ShopError(`Đã có danh mục "${name}"`);
  const p = {
    N: { type: sql.NVarChar(100), value: name },
    D: { type: sql.NVarChar(500), value: String(input.description || '').trim().slice(0, 500) || null },
    Img: { type: sql.NVarChar(500), value: String(input.imageUrl || '').trim().slice(0, 500) || null },
    A: { type: sql.Bit, value: input.isActive === false ? 0 : 1 },
    U: { type: sql.NVarChar(100), value: user },
  };
  if (id) {
    await executeNonQuery(
      'UPDATE ShopCakeCategories SET Name = @N, Description = @D, ImageUrl = @Img, IsActive = @A, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
      { ...p, Id: { type: sql.Int, value: id } }
    );
    return id;
  }
  return Number(
    await executeScalar<number>(
      `INSERT INTO ShopCakeCategories (Name, Description, ImageUrl, IsActive, SortOrder, CreatedBy)
       OUTPUT INSERTED.Id VALUES (@N, @D, @Img, @A, (SELECT ISNULL(MAX(SortOrder), 0) + 1 FROM ShopCakeCategories), @U)`,
      p
    )
  );
}

export async function deleteCakeCategory(id: number) {
  await ensureCakeSchema();
  const n = await executeScalar<number>('SELECT COUNT(*) FROM ShopCakeDesigns WHERE CategoryId = @Id', { Id: { type: sql.Int, value: id } });
  if (n) throw new ShopError(`Danh mục còn ${n} mẫu bánh — chuyển mẫu sang danh mục khác hoặc ẩn danh mục thay vì xoá`);
  await executeNonQuery('DELETE FROM ShopCakeCategories WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
}

export async function reorderCakeCategories(ids: number[], user: string) {
  await ensureCakeSchema();
  const list = Array.from(new Set(ids.map(Number).filter((x) => x > 0))).slice(0, 200);
  for (let i = 0; i < list.length; i++) {
    await executeNonQuery('UPDATE ShopCakeCategories SET SortOrder = @S, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id', {
      Id: { type: sql.Int, value: list[i] },
      S: { type: sql.Int, value: i + 1 },
      U: { type: sql.NVarChar(100), value: user },
    });
  }
}

// ───────────── Quản trị: mẫu bánh ─────────────

export interface CakeDesignInput {
  categoryId?: unknown;
  code?: unknown;
  name?: unknown;
  description?: unknown;
  images?: unknown;
  sizes?: unknown;
  flavors?: unknown;
  leadDays?: unknown;
  allowMessage?: unknown;
  sortOrder?: unknown;
  isActive?: unknown;
  isFeatured?: unknown;
}

/** Ảnh mẫu chỉ nhận ảnh đã tải lên server (đường dẫn /api/chat/files/...) hoặc https */
const okImage = (u: string) => /^\/api\/chat\/files\/[\w.-]+$/.test(u) || /^https:\/\/[^\s"'<>]+$/.test(u);

export async function saveCakeDesign(id: number | null, input: CakeDesignInput, user: string) {
  await ensureCakeSchema();
  const name = String(input.name || '').trim().replace(/\s+/g, ' ').slice(0, 150);
  if (name.length < 2) throw new ShopError('Nhập tên mẫu bánh');
  const categoryId = Number(input.categoryId) > 0 ? Number(input.categoryId) : null;
  if (categoryId) {
    const ok = await executeScalar<number>('SELECT COUNT(*) FROM ShopCakeCategories WHERE Id = @Id', { Id: { type: sql.Int, value: categoryId } });
    if (!ok) throw new ShopError('Danh mục không tồn tại');
  }
  const code = String(input.code || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 30) || null;
  if (code) {
    const dup = await executeScalar<number>('SELECT TOP 1 Id FROM ShopCakeDesigns WHERE Code = @C AND Id <> @Id', {
      C: { type: sql.NVarChar(30), value: code },
      Id: { type: sql.Int, value: id || 0 },
    });
    if (dup) throw new ShopError(`Mã mẫu ${code} đã dùng cho mẫu khác`);
  }
  const images = (Array.isArray(input.images) ? input.images : []).map((x) => String(x).trim()).filter(okImage).slice(0, 12);
  const seen = new Set<string>();
  const sizes: CakeSize[] = [];
  for (const raw of Array.isArray(input.sizes) ? input.sizes : []) {
    const s = raw as Partial<CakeSize>;
    const label = String(s?.label || '').trim().slice(0, 50);
    const price = Math.round(Number(s?.price));
    if (!label) continue;
    if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) throw new ShopError(`Size "${label}": nhập giá lớn hơn 0`);
    let sid = String(s?.id || '').replace(/[^\w-]/g, '').slice(0, 16);
    if (!sid || seen.has(sid)) sid = crypto.randomBytes(4).toString('hex');
    seen.add(sid);
    sizes.push({ id: sid, label, note: String(s?.note || '').trim().slice(0, 100), price });
  }
  if (!sizes.length) throw new ShopError('Cần ít nhất 1 size kèm giá');
  if (sizes.length > 15) throw new ShopError('Tối đa 15 size / mẫu');
  const flavors = Array.from(new Set((Array.isArray(input.flavors) ? input.flavors : []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean))).slice(0, 20);
  const leadRaw = input.leadDays;
  const leadDays = leadRaw === null || leadRaw === '' || leadRaw === undefined ? null : Math.min(60, Math.max(0, Math.round(Number(leadRaw)) || 0));

  const p = {
    Cat: { type: sql.Int, value: categoryId },
    Code: { type: sql.NVarChar(30), value: code },
    N: { type: sql.NVarChar(150), value: name },
    D: { type: sql.NVarChar(2000), value: String(input.description || '').trim().slice(0, 2000) || null },
    Img: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(images) },
    Sz: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(sizes) },
    Fl: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(flavors) },
    Ld: { type: sql.Int, value: leadDays },
    Msg: { type: sql.Bit, value: input.allowMessage === false ? 0 : 1 },
    So: { type: sql.Int, value: Math.round(Number(input.sortOrder)) || 0 },
    A: { type: sql.Bit, value: input.isActive === false ? 0 : 1 },
    F: { type: sql.Bit, value: input.isFeatured ? 1 : 0 },
    U: { type: sql.NVarChar(100), value: user },
  };
  if (id) {
    await executeNonQuery(
      `UPDATE ShopCakeDesigns SET CategoryId = @Cat, Code = @Code, Name = @N, Description = @D, Images = @Img, Sizes = @Sz, Flavors = @Fl,
         LeadDays = @Ld, AllowMessage = @Msg, SortOrder = @So, IsActive = @A, IsFeatured = @F, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       WHERE Id = @Id`,
      { ...p, Id: { type: sql.Int, value: id } }
    );
    return id;
  }
  return Number(
    await executeScalar<number>(
      `INSERT INTO ShopCakeDesigns (CategoryId, Code, Name, Description, Images, Sizes, Flavors, LeadDays, AllowMessage, SortOrder, IsActive, IsFeatured, CreatedBy, UpdatedBy, UpdatedAt)
       OUTPUT INSERTED.Id VALUES (@Cat, @Code, @N, @D, @Img, @Sz, @Fl, @Ld, @Msg, @So, @A, @F, @U, @U, SYSUTCDATETIME())`,
      p
    )
  );
}

export async function setCakeDesignActive(id: number, active: boolean, user: string) {
  await ensureCakeSchema();
  await executeNonQuery('UPDATE ShopCakeDesigns SET IsActive = @A, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
    A: { type: sql.Bit, value: active ? 1 : 0 },
    U: { type: sql.NVarChar(100), value: user },
  });
}

export async function deleteCakeDesign(id: number) {
  await ensureCakeSchema();
  // Đơn cũ lưu tên + size + giá trong ChatOrders.Items → xoá mẫu không ảnh hưởng đơn đã đặt
  await executeNonQuery('DELETE FROM ShopCakeDesigns WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
}

// ───────────── Trang khách ─────────────

export async function publicCakeCatalog() {
  const s = await getShopSettings();
  const [cats, designs] = await Promise.all([listCakeCategories(), listCakeDesigns()]);
  const activeCats = cats.filter((c) => c.IsActive);
  const catIds = new Set(activeCats.map((c) => c.Id));
  const list = designs
    .filter((d) => d.IsActive && d.Sizes.length && (d.CategoryId == null || catIds.has(d.CategoryId)))
    .map((d) => ({
      id: d.Id,
      categoryId: d.CategoryId,
      code: d.Code || '',
      name: d.Name,
      description: d.Description || '',
      images: d.Images,
      sizes: d.Sizes,
      flavors: d.Flavors,
      leadDays: d.LeadDays ?? s.cakeLeadDays,
      allowMessage: d.AllowMessage,
      featured: d.IsFeatured,
      fromPrice: Math.min(...d.Sizes.map((x) => x.price)),
    }));
  const used = new Set(list.map((d) => d.categoryId));
  return {
    categories: activeCats
      .filter((c) => used.has(c.Id))
      .map((c) => ({ id: c.Id, name: c.Name, description: c.Description || '', imageUrl: c.ImageUrl })),
    designs: list,
    hasUncategorized: used.has(null),
  };
}

export const CAKE_GROUP_NAME = 'Sản xuất tầng 2';

/** Tổ nhận việc bánh theo mẫu: tổ chọn ở Cài đặt (còn dùng) → tổ có tên chứa "tầng 2" → tự tạo "Sản xuất tầng 2". */
export async function ensureCakeGroupId(configured: number | null, user = 'system'): Promise<number | null> {
  try {
    const { listGroups, saveGroup } = await import('@/lib/production/groups');
    const groups = await listGroups();
    if (configured && groups.some((g) => g.Id === configured)) return configured;
    const plain = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
    const found = groups.find((g) => /\btang 2\b/.test(plain(g.Name)));
    if (found) return found.Id;
    const created = await saveGroup(null, { name: CAKE_GROUP_NAME, description: 'Làm bánh đặt theo mẫu từ web (ưu tiên Cao)' }, user);
    return (created as { Id?: number } | null)?.Id ?? null;
  } catch (e) {
    console.error('[shop-cake] không tạo được tổ sản xuất tầng 2', e);
    return null;
  }
}

export interface CakeOrderInput {
  designId?: unknown;
  sizeId?: unknown;
  flavor?: unknown;
  qty?: unknown;
  cakeMessage?: unknown;
  note?: unknown;
  receiverName?: unknown;
  receiverPhone?: unknown;
  deliveryMethod?: unknown;
  address?: unknown;
  deliveryAt?: unknown;
}

/**
 * Khách (đã đăng nhập) đặt 1 mẫu bánh. Giá lấy theo size phía server. `photos` = ảnh khách gửi kèm (URL đã lưu).
 * Giờ nhận: theo `cakeTiming` (chuẩn bị 4 tiếng bánh ≤ 300k / 6 tiếng bánh đắt hơn, nhận 08:00 – 16:00) + đặt trước tối đa cakeMaxDays.
 */
export async function placeCakeOrder(account: ShopAccount, input: CakeOrderInput, photos: { url: string; name: string }[]) {
  const s = await getShopSettings();
  if (!s.enabled || !s.cakeEnabled) throw new ShopError('Tiệm tạm ngừng nhận đặt bánh online', 503);
  const design = await getCakeDesign(Number(input.designId));
  if (!design || !design.IsActive) throw new ShopError('Mẫu bánh không còn nhận đặt', 404);
  if (design.CategoryId) {
    const catOk = await executeScalar<number>('SELECT COUNT(*) FROM ShopCakeCategories WHERE Id = @Id AND IsActive = 1', {
      Id: { type: sql.Int, value: design.CategoryId },
    });
    if (!catOk) throw new ShopError('Mẫu bánh không còn nhận đặt', 404);
  }
  const size = design.Sizes.find((x) => x.id === String(input.sizeId || ''));
  if (!size) throw new ShopError('Vui lòng chọn size bánh');
  const flavor = String(input.flavor || '').trim();
  if (design.Flavors.length && !design.Flavors.includes(flavor)) throw new ShopError('Vui lòng chọn vị bánh');
  const qty = Math.floor(Number(input.qty) || 1);
  if (qty < 1 || qty > 10) throw new ShopError('Số lượng từ 1 đến 10 bánh — cần nhiều hơn vui lòng nhắn page của tiệm');

  const receiverName = String(input.receiverName || account.FullName).trim().replace(/\s+/g, ' ').slice(0, 100);
  if (receiverName.length < 2) throw new ShopError('Vui lòng nhập tên người nhận');
  const phone = normalizePhone(input.receiverPhone || account.Phone);
  if (!phone) throw new ShopError('Số điện thoại người nhận không hợp lệ');
  const delivery = input.deliveryMethod === 'delivery';
  if (delivery && !s.allowDelivery) throw new ShopError('Hiện chỉ nhận bánh tại tiệm');
  const address = String(input.address || '').trim().slice(0, 300);
  if (delivery && address.length < 6) throw new ShopError('Vui lòng nhập địa chỉ giao hàng');

  const at = new Date(String(input.deliveryAt || ''));
  if (isNaN(at.getTime())) throw new ShopError('Vui lòng chọn ngày giờ nhận bánh');
  const now = Date.now();
  const rules = cakeTimingRules(s);
  const timeErr = validateCakePickup(at.getTime(), now, size.price, rules, design.LeadDays ?? s.cakeLeadDays);
  if (timeErr) throw new ShopError(timeErr);
  const dayDiff = Math.round((vnDayStart(at.getTime()) - vnDayStart(now)) / 86_400_000);
  if (dayDiff > s.cakeMaxDays) throw new ShopError(`Chỉ nhận đặt trước tối đa ${s.cakeMaxDays} ngày`);

  const cakeMessage = design.AllowMessage ? String(input.cakeMessage || '').trim().slice(0, 200) : '';
  const note = String(input.note || '').trim().slice(0, 1000);
  const itemName = `${design.Name} — ${size.label}${flavor ? ` · ${flavor}` : ''}`;

  const { createChatOrder } = await import('@/lib/chat/orders');
  const order = await createChatOrder(
    {
      customerName: receiverName,
      phone,
      address: delivery ? address : '',
      deliveryMethod: delivery ? 'delivery' : 'pickup',
      deliveryAt: at.toISOString(),
      items: [{ name: itemName, qty, price: size.price, note: design.Code ? `Mẫu ${design.Code}` : 'Bánh theo mẫu web' }],
      shippingFee: delivery ? s.shippingFee : 0,
      customerId: account.CustomerId || null,
      note: [
        `Đặt bánh theo mẫu trên web${design.Code ? ` · Mẫu ${design.Code}` : ''} · ${design.Name}`,
        `Size: ${size.label}${size.note ? ` (${size.note})` : ''}${flavor ? ` · Vị: ${flavor}` : ''}`,
        `Tài khoản: ${account.FullName} ${account.Phone}`,
        photos.length ? `Khách gửi ${photos.length} ảnh tham khảo` : '',
        note ? `Khách ghi chú: ${note}` : '',
        delivery && !s.shippingFee ? 'Phí ship: báo khách khi xác nhận' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      cakeMessage,
      accessories: '',
      sendConfirmation: false,
      workflowId: s.cakeWorkflowId || null,
      channel: WEB_CHANNEL,
      // Bánh theo mẫu = bếp làm mới → giao tổ sản xuất (mặc định "Sản xuất tầng 2"), ưu tiên Cao
      task: { priority: 2, groupId: await ensureCakeGroupId(s.cakeGroupId) },
    },
    WEB_ORDER_USER
  );

  await executeNonQuery(`UPDATE ChatOrders SET ShopKind = 'design' WHERE Id = @O`, { O: { type: sql.Int, value: order.id } }).catch((e) =>
    console.error('[shop-cake] đánh dấu đơn bánh theo mẫu lỗi', e)
  );
  const { attachOrderToAccount } = await import('./customerAuth');
  await attachOrderToAccount(order.id, account.Id).catch((e) => console.error('[shop-cake] gắn đơn vào tài khoản lỗi', e));

  // Ảnh mẫu + ảnh khách gửi → ảnh mẫu của việc bếp
  const ref = [
    ...design.Images.slice(0, 4).map((url, i) => ({ id: `design-${design.Id}-${i}`, url, name: `Mẫu ${design.Code || design.Name}` })),
    ...photos.map((p, i) => ({ id: `customer-${i}`, url: p.url, name: `Ảnh khách gửi: ${p.name}`.slice(0, 120) })),
  ];
  if (ref.length) {
    await executeNonQuery('UPDATE ProductionTasks SET RefPhotos = @P WHERE ChatOrderId = @O', {
      P: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(ref) },
      O: { type: sql.Int, value: order.id },
    }).catch((e) => console.error('[shop-cake] gắn ảnh mẫu vào việc lỗi', e));
  }
  return { id: order.id, code: order.code, total: order.total, phone };
}
