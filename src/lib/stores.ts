/**
 * Cửa hàng / địa điểm (nhiều cửa hàng, sản xuất tập trung — docs/multi-store-plan.md).
 *
 * Bảng `Stores`: mỗi dòng là 1 địa điểm có KHO THÀNH PHẨM riêng.
 *  - Kind 'store'      : cửa hàng bán hàng (POS, ca, bàn, kiểm kê cuối ca, hủy hàng)
 *  - Kind 'production' : xưởng sản xuất — bánh làm cho cửa hàng KHÔNG nằm cùng chỗ xưởng nhập vào đây, rồi chuyển đi
 *  - AtWorkshop        : cửa hàng nằm CHUNG chỗ với xưởng → bánh làm cho cửa hàng này nhập thẳng kho cửa hàng (không qua chuyển)
 * Id 1 = cửa hàng chính (cửa hàng có trước khi có nhiều cửa hàng). Mọi dữ liệu cũ (kho thành phẩm, ca, đơn POS, việc bếp)
 * được gán Id 1 qua DEFAULT của cột StoreId → code nào chưa biết cửa hàng vẫn chạy như trước.
 *
 * Cửa hàng của 1 request (`resolveStoreId`): header `x-store-id` (app điện thoại) → query `storeId` → cookie `cc_store`
 * (web: chọn ở góc trên, mỗi máy POS = 1 trình duyệt nhớ cửa hàng của nó) → cửa hàng đầu tiên người dùng được phép.
 * Phân quyền: cột `Users.StoreIds` (NULL = mọi cửa hàng, '[1,3]' = chỉ các cửa hàng này). Admin luôn thấy tất cả.
 */
import { NextRequest, NextResponse } from 'next/server';
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { authedUser } from '@/lib/serverAuth';

export const MAIN_STORE_ID = 1;
export const STORE_COOKIE = 'cc_store';
export const STORE_KINDS = ['store', 'production'] as const;
export type StoreKind = (typeof STORE_KINDS)[number];

export interface Store {
  Id: number;
  Code: string;
  Name: string;
  Kind: StoreKind;
  Address: string;
  Phone: string;
  AtWorkshop: boolean;
  SalesGroupId: number | null;
  SalesGroupName: string | null;
  SortOrder: number;
  IsActive: boolean;
}

const isDup = (e: any) => {
  const n = e?.number ?? e?.originalError?.info?.number;
  return n === 2601 || n === 2627;
};

let ready: Promise<void> | null = null;
/** Bảng Stores (+ 2 dòng mặc định: cửa hàng chính Id 1, xưởng sản xuất) + cột Users.StoreIds. */
export function ensureStoresTable(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('Stores') IS NULL
      BEGIN
        CREATE TABLE Stores (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Code VARCHAR(20) NOT NULL CONSTRAINT UQ_Stores_Code UNIQUE,
          Name NVARCHAR(150) NOT NULL,
          Kind VARCHAR(20) NOT NULL CONSTRAINT DF_Stores_Kind DEFAULT 'store',
          Address NVARCHAR(500) NULL,
          Phone NVARCHAR(30) NULL,
          AtWorkshop BIT NOT NULL CONSTRAINT DF_Stores_AtWorkshop DEFAULT 0,
          SalesGroupId INT NULL,
          SortOrder INT NOT NULL CONSTRAINT DF_Stores_Sort DEFAULT 0,
          IsActive BIT NOT NULL CONSTRAINT DF_Stores_Active DEFAULT 1,
          CreatedBy NVARCHAR(100) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Stores_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
        SET IDENTITY_INSERT Stores ON;
        INSERT INTO Stores (Id, Code, Name, Kind, AtWorkshop, SortOrder, CreatedBy)
        VALUES (1, 'CH1', N'Cửa hàng chính', 'store', 1, 1, 'system'),
               (2, 'XUONG', N'Xưởng sản xuất', 'production', 1, 0, 'system');
        SET IDENTITY_INSERT Stores OFF;
      END
      IF COL_LENGTH('Users', 'StoreIds') IS NULL
        ALTER TABLE Users ADD StoreIds NVARCHAR(MAX) NULL;`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/**
 * Cột StoreId (mặc định = cửa hàng chính) cho các bảng theo cửa hàng. Gọi ở CUỐI hàm ensure… của từng phân hệ
 * (sau CREATE TABLE) — mỗi bảng chạy 1 lần / process.
 */
const columnsDone = new Set<string>();
const STORE_COLUMN_SQL: Record<string, string> = {
  FgMovements: `
    IF COL_LENGTH('FgMovements', 'StoreId') IS NULL
      ALTER TABLE FgMovements ADD StoreId INT NOT NULL CONSTRAINT DF_FgMovements_StoreId DEFAULT 1;
    -- Lô chuyển kho: ngày làm của lô gốc (hạn dùng tính theo ngày làm, không theo ngày nhận) + số thứ tự lô
    IF COL_LENGTH('FgMovements', 'ProducedAt') IS NULL
      ALTER TABLE FgMovements ADD ProducedAt DATETIME2 NULL;
    IF COL_LENGTH('FgMovements', 'LotNo') IS NULL
      ALTER TABLE FgMovements ADD LotNo INT NOT NULL CONSTRAINT DF_FgMovements_LotNo DEFAULT 0;`,
  FgMovementsIndex: `
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_FgMovements_TaskStepLot')
    BEGIN
      IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_FgMovements_TaskStep')
        DROP INDEX UX_FgMovements_TaskStep ON FgMovements;
      EXEC('CREATE UNIQUE INDEX UX_FgMovements_TaskStepLot ON FgMovements (RefType, RefId, StepKey, MenuItemId, LotNo) WHERE RefType = ''task''');
    END
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_FgMovements_Store')
      CREATE INDEX IX_FgMovements_Store ON FgMovements (StoreId, MenuItemId, CreatedAt);`,
  FgUnits: `
    IF COL_LENGTH('FgUnits', 'StoreId') IS NULL
      ALTER TABLE FgUnits ADD StoreId INT NOT NULL CONSTRAINT DF_FgUnits_StoreId DEFAULT 1;`,
  PosShifts: `
    IF COL_LENGTH('PosShifts', 'StoreId') IS NULL
      ALTER TABLE PosShifts ADD StoreId INT NOT NULL CONSTRAINT DF_PosShifts_StoreId DEFAULT 1;`,
  PosShiftsIndex: `
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PosShifts_Open')
      DROP INDEX UX_PosShifts_Open ON PosShifts;
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PosShifts_OpenStore')
      EXEC('CREATE UNIQUE INDEX UX_PosShifts_OpenStore ON PosShifts (StoreId) WHERE Status = ''open''');`,
  PosFloors: `
    IF COL_LENGTH('PosFloors', 'StoreId') IS NULL
      ALTER TABLE PosFloors ADD StoreId INT NOT NULL CONSTRAINT DF_PosFloors_StoreId DEFAULT 1;`,
  PosOrders: `
    IF COL_LENGTH('PosOrders', 'StoreId') IS NULL
      ALTER TABLE PosOrders ADD StoreId INT NOT NULL CONSTRAINT DF_PosOrders_StoreId DEFAULT 1;`,
  ProductionTasks: `
    IF COL_LENGTH('ProductionTasks', 'StoreId') IS NULL
      ALTER TABLE ProductionTasks ADD StoreId INT NOT NULL CONSTRAINT DF_ProductionTasks_StoreId DEFAULT 1;
    -- Chuyển hàng: kho đi (StoreId = kho đến)
    IF COL_LENGTH('ProductionTasks', 'FromStoreId') IS NULL
      ALTER TABLE ProductionTasks ADD FromStoreId INT NULL;
    -- Chuyển hàng: báo cáo lệch khi nhận (JSON) + xử lý của quản lý
    IF COL_LENGTH('ProductionTasks', 'Discrepancy') IS NULL
      ALTER TABLE ProductionTasks ADD Discrepancy NVARCHAR(MAX) NULL;`,
};

export async function ensureStoreColumns(...tables: (keyof typeof STORE_COLUMN_SQL)[]): Promise<void> {
  await ensureStoresTable();
  for (const t of tables) {
    if (columnsDone.has(t)) continue;
    const base = t.replace(/Index$/, '');
    const exists = await executeScalar<number>(`SELECT CASE WHEN OBJECT_ID(@T) IS NULL THEN 0 ELSE 1 END`, {
      T: { type: sql.NVarChar(128), value: base },
    });
    if (!exists) continue; // bảng chưa tạo → lần sau
    try {
      await executeNonQuery(STORE_COLUMN_SQL[t]);
      columnsDone.add(t);
    } catch (e) {
      // Index ca mở theo cửa hàng: dữ liệu cũ đang có 2 ca mở cùng cửa hàng → bỏ qua, không chặn app
      if (t === 'PosShiftsIndex') {
        console.warn('[stores] Không tạo được UX_PosShifts_OpenStore:', (e as Error).message);
        columnsDone.add(t);
        continue;
      }
      throw e;
    }
  }
}

// ── Đọc danh sách (cache ngắn trong process) ──────────────────────────────────────────────
let cache: { at: number; list: Store[] } | null = null;
const CACHE_MS = 30_000;
export function clearStoreCache() {
  cache = null;
}

export async function listStores(opts: { includeInactive?: boolean } = {}): Promise<Store[]> {
  await ensureStoresTable();
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const rows = await executeQuery<any>(
      `SELECT s.*, g.Name AS SalesGroupName FROM Stores s
       LEFT JOIN ProductionGroups g ON g.Id = s.SalesGroupId
       ORDER BY s.SortOrder, s.Id`
    ).catch(async (e) => {
      if (!/ProductionGroups/i.test(String(e?.message))) throw e;
      return executeQuery<any>(`SELECT s.*, NULL AS SalesGroupName FROM Stores s ORDER BY s.SortOrder, s.Id`);
    });
    cache = {
      at: Date.now(),
      list: rows.map((r) => ({
        Id: Number(r.Id),
        Code: r.Code,
        Name: r.Name,
        Kind: (r.Kind === 'production' ? 'production' : 'store') as StoreKind,
        Address: r.Address || '',
        Phone: r.Phone || '',
        AtWorkshop: !!r.AtWorkshop,
        SalesGroupId: r.SalesGroupId != null ? Number(r.SalesGroupId) : null,
        SalesGroupName: r.SalesGroupName || null,
        SortOrder: Number(r.SortOrder) || 0,
        IsActive: !!r.IsActive,
      })),
    };
  }
  return opts.includeInactive ? cache.list : cache.list.filter((s) => s.IsActive);
}

export async function getStore(id: number | null | undefined): Promise<Store | null> {
  if (!id) return null;
  return (await listStores({ includeInactive: true })).find((s) => s.Id === Number(id)) || null;
}

export async function storeName(id: number | null | undefined): Promise<string> {
  return (await getStore(id))?.Name || (id ? `Cửa hàng #${id}` : '');
}

/** Xưởng sản xuất đang dùng (null = chưa có / đã tắt → bánh làm cho mọi cửa hàng nhập thẳng kho cửa hàng đó). */
export async function getProductionStore(): Promise<Store | null> {
  return (await listStores()).find((s) => s.Kind === 'production') || null;
}

/**
 * Kho nhận bánh khi bếp làm xong (bước tăng kho) cho cửa hàng `storeId`:
 * cửa hàng chung chỗ xưởng → kho cửa hàng; cửa hàng ở xa → kho xưởng (rồi lập việc chuyển hàng).
 */
export async function productionTargetStoreId(storeId: number): Promise<number> {
  const s = await getStore(storeId);
  if (!s || s.Kind === 'production' || s.AtWorkshop) return storeId;
  return (await getProductionStore())?.Id ?? storeId;
}

// ── Phân quyền người dùng ─────────────────────────────────────────────────────────────────
export type StoreAccess = number[] | null;

export function parseStoreAccess(raw: unknown): StoreAccess {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return null;
    return Array.from(new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  } catch {
    return null;
  }
}

export function serializeStoreAccess(access: StoreAccess): string | null {
  return access === null ? null : JSON.stringify(parseStoreAccess(access) || []);
}

export async function getUserStoreAccess(userId: number, role: string): Promise<StoreAccess> {
  if (role === 'admin') return null;
  if (!userId) return [];
  await ensureStoresTable();
  const raw = await executeScalar<string | null>('SELECT StoreIds FROM Users WHERE Id = @Id', { Id: { type: sql.Int, value: userId } });
  return parseStoreAccess(raw);
}

/** Cửa hàng người dùng được dùng (đang hoạt động). */
export async function allowedStores(userId: number, role: string): Promise<Store[]> {
  const [all, access] = await Promise.all([listStores(), getUserStoreAccess(userId, role)]);
  return access === null ? all : all.filter((s) => access.includes(s.Id));
}

export async function requestAllowedStores(req: NextRequest): Promise<Store[]> {
  const a = authedUser(req);
  return allowedStores(a.userId, a.role);
}

export class StoreError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Cửa hàng người dùng chọn (chưa kiểm tra quyền). */
export function requestedStoreId(req: NextRequest): number | null {
  const v =
    req.headers.get('x-store-id') ||
    req.nextUrl.searchParams.get('storeId') ||
    req.cookies.get(STORE_COOKIE)?.value ||
    '';
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Cửa hàng của request. `sales: true` = thao tác bán hàng (POS, ca): xưởng sản xuất không được chọn.
 * Không có cửa hàng nào được phép → ném StoreError 403.
 */
export async function resolveStoreId(req: NextRequest, opts: { sales?: boolean } = {}): Promise<number> {
  const allowed = await requestAllowedStores(req);
  if (!allowed.length) throw new StoreError('Tài khoản chưa được phân quyền cửa hàng nào — liên hệ quản lý', 403);
  const want = requestedStoreId(req);
  const chosen = want ? allowed.find((s) => s.Id === want) : undefined;
  if (chosen) {
    if (opts.sales && chosen.Kind !== 'store') {
      throw new StoreError(`Đang chọn "${chosen.Name}" — đây không phải cửa hàng bán hàng. Chọn cửa hàng ở góc trên màn hình`);
    }
    return chosen.Id;
  }
  const pick = opts.sales ? allowed.find((s) => s.Kind === 'store') : allowed.find((s) => s.Kind === 'store') || allowed[0];
  if (!pick) throw new StoreError('Tài khoản chưa được phân quyền cửa hàng bán hàng nào', 403);
  return pick.Id;
}

/** Người gọi có được làm việc với cửa hàng này không. */
export async function canUseStore(req: NextRequest, storeId: number): Promise<boolean> {
  return (await requestAllowedStores(req)).some((s) => s.Id === Number(storeId));
}

/** Trả NextResponse lỗi nếu là StoreError, ngược lại null (route tự xử lý lỗi khác). */
export function storeErrorResponse(e: unknown): NextResponse | null {
  if (e instanceof StoreError) return NextResponse.json({ error: e.message, code: 'store' }, { status: e.status });
  return null;
}

// ── Tổ bán hàng theo cửa hàng ─────────────────────────────────────────────────────────────
const plain = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * Tổ bán hàng của cửa hàng (kiểm kê cuối ca, hủy hàng, nhận hàng chuyển đến). Chưa gắn:
 *  - cửa hàng chính: tổ "bán hàng" có sẵn (như trước khi có nhiều cửa hàng)
 *  - xưởng: tổ của cửa hàng chung chỗ xưởng
 *  - cửa hàng khác: tạo "Tổ bán hàng <tên cửa hàng>"
 * rồi lưu lại vào Stores.SalesGroupId.
 */
export async function storeSalesGroupId(storeId: number, user = 'system'): Promise<number | null> {
  const s = await getStore(storeId);
  if (!s) return null;
  if (s.SalesGroupId) return s.SalesGroupId;
  try {
    const { listGroups, saveGroup } = await import('@/lib/production/groups');
    let groupId: number | null = null;
    if (s.Id === MAIN_STORE_ID) {
      const groups = await listGroups();
      const found =
        groups.find((g) => plain(g.Name) === 'to ban hang') || groups.find((g) => plain(g.Name).includes('ban hang') && !/ch\d|cua hang/.test(plain(g.Name)));
      groupId = found?.Id ?? null;
      if (!groupId) {
        const created = (await saveGroup(null, { name: 'Tổ bán hàng', description: 'Nhân viên quầy cửa hàng chính' }, user)) as { Id?: number } | null;
        groupId = created?.Id ?? null;
      }
    } else if (s.Kind === 'production') {
      const twin = (await listStores()).find((x) => x.Kind === 'store' && x.AtWorkshop && x.Id !== s.Id);
      groupId = twin ? await storeSalesGroupId(twin.Id, user) : null;
    } else {
      const name = `Tổ bán hàng ${s.Name}`.slice(0, 100);
      const groups = await listGroups();
      const found = groups.find((g) => plain(g.Name) === plain(name));
      groupId =
        found?.Id ??
        (((await saveGroup(null, { name, description: `Nhân viên quầy ${s.Name}` }, user)) as { Id?: number } | null)?.Id ?? null);
    }
    if (groupId) {
      await executeNonQuery('UPDATE Stores SET SalesGroupId = @G WHERE Id = @Id AND SalesGroupId IS NULL', {
        G: { type: sql.Int, value: groupId },
        Id: { type: sql.Int, value: s.Id },
      });
      clearStoreCache();
    }
    return groupId;
  } catch (e) {
    console.error('[stores] không xác định được tổ bán hàng', e);
    return null;
  }
}

// ── Quản trị ──────────────────────────────────────────────────────────────────────────────
export interface SaveStoreInput {
  id?: number;
  code: string;
  name: string;
  kind?: string;
  address?: string;
  phone?: string;
  atWorkshop?: boolean;
  salesGroupId?: number | null;
  sortOrder?: number;
  isActive?: boolean;
}

export async function saveStore(input: SaveStoreInput, user: string): Promise<Store> {
  await ensureStoresTable();
  const code = String(input.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
  const name = String(input.name || '').trim().slice(0, 150);
  if (!code) throw new StoreError('Nhập mã cửa hàng (vd CH2)');
  if (!name) throw new StoreError('Nhập tên cửa hàng');
  const kind: StoreKind = input.kind === 'production' ? 'production' : 'store';
  const id = Number(input.id) || 0;
  const old = id ? await getStore(id) : null;
  if (id && !old) throw new StoreError('Không tìm thấy cửa hàng', 404);
  const isActive = input.isActive !== false;
  if (id === MAIN_STORE_ID && (!isActive || kind !== 'store')) {
    throw new StoreError('Cửa hàng chính (dữ liệu cũ gắn vào đây) không ngừng dùng / đổi thành xưởng được');
  }
  if (kind === 'production' && isActive) {
    const other = (await listStores()).find((s) => s.Kind === 'production' && s.Id !== id);
    if (other) throw new StoreError(`Đã có xưởng sản xuất "${other.Name}" — chỉ dùng 1 xưởng`);
  }
  if (old && old.IsActive && !isActive) {
    const open = await executeScalar<number>(`SELECT COUNT(*) FROM PosShifts WHERE StoreId = @S AND Status = 'open'`, {
      S: { type: sql.Int, value: id },
    }).catch(() => 0);
    if (open) throw new StoreError('Cửa hàng đang có ca bán hàng mở — chốt ca trước khi ngừng dùng');
  }
  const groupId = Number(input.salesGroupId) > 0 ? Math.floor(Number(input.salesGroupId)) : null;
  const params = {
    C: { type: sql.VarChar(20), value: code },
    N: { type: sql.NVarChar(150), value: name },
    K: { type: sql.VarChar(20), value: kind },
    A: { type: sql.NVarChar(500), value: String(input.address || '').trim().slice(0, 500) || null },
    P: { type: sql.NVarChar(30), value: String(input.phone || '').trim().slice(0, 30) || null },
    W: { type: sql.Bit, value: input.atWorkshop ? 1 : 0 },
    G: { type: sql.Int, value: groupId },
    O: { type: sql.Int, value: Math.floor(Number(input.sortOrder) || 0) },
    Act: { type: sql.Bit, value: isActive ? 1 : 0 },
    U: { type: sql.NVarChar(100), value: user },
  };
  let newId = id;
  try {
    if (id) {
      await executeNonQuery(
        `UPDATE Stores SET Code = @C, Name = @N, Kind = @K, Address = @A, Phone = @P, AtWorkshop = @W, SalesGroupId = @G,
           SortOrder = @O, IsActive = @Act, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
        { ...params, Id: { type: sql.Int, value: id } }
      );
    } else {
      newId = Number(
        await executeScalar<number>(
          `INSERT INTO Stores (Code, Name, Kind, Address, Phone, AtWorkshop, SalesGroupId, SortOrder, IsActive, CreatedBy)
           OUTPUT INSERTED.Id VALUES (@C, @N, @K, @A, @P, @W, @G, @O, @Act, @U)`,
          params
        )
      );
    }
  } catch (e) {
    if (isDup(e)) throw new StoreError(`Mã "${code}" đã dùng cho cửa hàng khác`);
    throw e;
  }
  clearStoreCache();
  await logAudit(
    user,
    user,
    id ? 'UPDATE' : 'CREATE',
    'Stores',
    String(newId),
    `${id ? 'Sửa' : 'Thêm'} ${kind === 'production' ? 'xưởng' : 'cửa hàng'} ${code} "${name}"${input.atWorkshop ? ' (chung chỗ xưởng)' : ''}${
      isActive ? '' : ' — ngừng dùng'
    }`
  );
  const saved = await getStore(newId);
  if (!saved) throw new StoreError('Không lưu được cửa hàng', 500);
  // Cửa hàng mới chưa chọn tổ → tạo sẵn "Tổ bán hàng <tên>"
  if (!saved.SalesGroupId && saved.IsActive && saved.Kind === 'store') {
    await storeSalesGroupId(saved.Id, user);
    return (await getStore(newId)) || saved;
  }
  return saved;
}
