/**
 * Cửa hàng online (web cho khách): cấu hình dạng key/value trong bảng ShopSettings + cột PosMenuItems.ShopHidden.
 * Mặt hàng bán online = món trong Menu bán (PosMenuItems), tồn = kho thành phẩm (FgMovements).
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import type { PreorderRules } from './preorder';
import { WorkflowStep, ensureWorkflowSchema, listWorkflows, saveWorkflow, shippingStep, PAYMENT_CHECK_ITEM } from '@/lib/production/workflows';

export interface ShopSettings {
  enabled: boolean;
  name: string;
  tagline: string;
  notice: string;
  phone: string;
  address: string;
  /** Giờ nhận hàng sớm nhất / muộn nhất trong ngày (giờ VN, "HH:mm") */
  openTime: string;
  closeTime: string;
  /** Đặt trước tối thiểu bao nhiêu phút (thời gian soạn hàng) */
  leadMinutes: number;
  /** Cho đặt trước tối đa bao nhiêu ngày */
  maxDays: number;
  allowDelivery: boolean;
  /** Phí ship cố định; 0 = báo phí sau khi xác nhận */
  shippingFee: number;
  /** Quy trình (loại Bánh đặt) gắn cho đơn web — bước có "giảm kho" sẽ trừ kho thành phẩm */
  workflowId: number | null;
  /** Số lượng tối đa 1 món / 1 đơn (chống đặt ảo ôm hết hàng) */
  maxQtyPerItem: number;
  /** Danh mục Menu bán hiện ở khu "Bánh gato" đầu trang web, chia tab theo mức giá (220k, 250k...) */
  cakeCategory: string;
  /** Đặt bánh theo mẫu (/dat-banh): bật/tắt riêng, vẫn cần `enabled` */
  cakeEnabled: boolean;
  /** Đặt trước thêm tối thiểu (ngày) cho mẫu không khai báo riêng — 0 = chỉ theo số giờ chuẩn bị bên dưới */
  cakeLeadDays: number;
  /** Khung giờ khách nhận bánh theo mẫu trong ngày (giờ VN) — cũng là giờ bếp nhận làm */
  cakePickupFrom: string;
  cakePickupTo: string;
  /** Thời gian chuẩn bị tối thiểu (giờ): bánh giá ≤ cakePriceThreshold / bánh giá cao hơn */
  cakeLeadHoursSmall: number;
  cakeLeadHoursLarge: number;
  cakePriceThreshold: number;
  /** Đặt ngoài khung giờ (hoặc không kịp trong ngày) → sớm nhất giờ này của ngày làm kế tiếp */
  cakeNextDayTime: string;
  /** Page tư vấn bánh sinh nhật, bánh theo mẫu */
  cakeContactUrl: string;
  /** Page tư vấn trà, chè, ăn vặt và các món còn lại */
  snackContactUrl: string;
  /** Tổ sản xuất nhận việc bánh theo mẫu — null = tự dùng / tạo tổ "Sản xuất tầng 2" */
  cakeGroupId: number | null;
  /** Đặt trước tối đa (ngày) cho bánh đặt theo mẫu */
  cakeMaxDays: number;
  /** Quy trình (loại Bánh đặt) cho đơn bánh theo mẫu — null = quy trình mặc định của Bánh đặt (bếp làm mới) */
  cakeWorkflowId: number | null;
  /**
   * Đặt trước món đang hết (lib/shop/preorder.ts): bếp làm theo đơn, nhận từ hôm sau. Chỉ món thuộc các danh mục đã chọn.
   */
  preorderEnabled: boolean;
  preorderCategories: string[];
  /** Đặt trước giờ này thì nhận từ hôm sau, từ giờ này trở đi thì ngày kia */
  preorderCutoff: string;
  /** Giờ nhận sớm nhất trong ngày của đơn đặt trước */
  preorderFrom: string;
  /** Đặt xa nhất bao nhiêu ngày */
  preorderMaxDays: number;
  /** Tổ nhận việc — null = chưa giao tổ nào */
  preorderGroupId: number | null;
  /** Quy trình (loại Bánh đặt) cho đơn đặt trước — null = tự tạo "Đặt trước trên web" */
  preorderWorkflowId: number | null;
  /** Thanh toán đơn web: cod = khi nhận hàng · both = khách chọn · transfer = bắt buộc chuyển khoản QR */
  payMode: 'cod' | 'both' | 'transfer';
  /** Đơn chọn chuyển khoản mà chưa nhận tiền sau N phút → tự huỷ (trả hàng giữ). 0 = không tự huỷ */
  payTimeoutMinutes: number;
  /**
   * Thông tin pháp lý hiện ở chân trang + trang chính sách (yêu cầu khi thông báo website TMĐT bán hàng).
   * Tên DN, địa chỉ trụ sở, MST, SĐT lấy từ Thông tin công ty (CompanyInfo) — ở đây chỉ phần CompanyInfo không có.
   */
  legalEmail: string;
  /** Ngày cấp / nơi cấp Giấy chứng nhận đăng ký doanh nghiệp (số GCN = MST) */
  bizRegDate: string;
  bizRegPlace: string;
  representative: string;
  /** Link trang xác nhận đã thông báo (online.gov.vn...) — CHỈ điền sau khi được xác nhận; trống = không hiện logo */
  bctNoticeUrl: string;
  /** Ảnh logo "Đã thông báo" do hệ thống cấp (trống = ảnh mặc định của online.gov.vn) */
  bctLogoUrl: string;
}

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  enabled: false,
  name: 'Chum Chum Bakery',
  tagline: 'Bánh làm mỗi ngày, đặt online, nhận tại tiệm hoặc giao tận nơi',
  notice: '',
  phone: '',
  address: '',
  openTime: '08:00',
  closeTime: '21:00',
  leadMinutes: 60,
  maxDays: 7,
  allowDelivery: true,
  shippingFee: 0,
  workflowId: null,
  maxQtyPerItem: 20,
  cakeCategory: 'Gato',
  cakeEnabled: true,
  cakeLeadDays: 0,
  cakePickupFrom: '08:00',
  cakePickupTo: '16:00',
  cakeLeadHoursSmall: 4,
  cakeLeadHoursLarge: 6,
  cakePriceThreshold: 300000,
  cakeNextDayTime: '12:00',
  cakeContactUrl: 'https://www.facebook.com/tiembanhchumchum',
  snackContactUrl: 'https://www.facebook.com/LeLaTraBanh',
  cakeGroupId: null,
  cakeMaxDays: 60,
  cakeWorkflowId: null,
  preorderEnabled: false,
  preorderCategories: [],
  preorderCutoff: '18:00',
  preorderFrom: '10:00',
  preorderMaxDays: 7,
  preorderGroupId: null,
  preorderWorkflowId: null,
  payMode: 'cod',
  payTimeoutMinutes: 30,
  legalEmail: '',
  bizRegDate: '',
  bizRegPlace: '',
  representative: '',
  bctNoticeUrl: '',
  bctLogoUrl: '',
};

const KEYS = Object.keys(DEFAULT_SHOP_SETTINGS) as (keyof ShopSettings)[];

let schemaReady: Promise<void> | null = null;
export function ensureShopSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('ShopSettings') IS NULL
        CREATE TABLE ShopSettings (
          [Key] VARCHAR(50) NOT NULL PRIMARY KEY,
          [Value] NVARCHAR(2000) NULL,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopSettings_UpdatedAt DEFAULT SYSUTCDATETIME()
        );
      IF COL_LENGTH('PosMenuItems', 'ShopHidden') IS NULL
        ALTER TABLE PosMenuItems ADD ShopHidden BIT NOT NULL CONSTRAINT DF_PosMenuItems_ShopHidden DEFAULT 0;`)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const clampInt = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

/** Danh sách tên danh mục: mảng (từ màn cài đặt) hoặc chuỗi JSON (từ CSDL) */
function nameList(v: unknown): string[] {
  let list: unknown = v;
  if (typeof v === 'string') {
    try {
      list = JSON.parse(v || '[]');
    } catch {
      list = [];
    }
  }
  return Array.isArray(list) ? Array.from(new Set(list.map((x) => String(x).trim()).filter(Boolean))) : [];
}

/** Chuẩn hoá cấu hình (cả khi đọc DB lẫn khi lưu) */
export function normalizeShopSettings(raw: Partial<Record<keyof ShopSettings, unknown>>): ShopSettings {
  const d = DEFAULT_SHOP_SETTINGS;
  const str = (v: unknown, def: string, max: number) => (v == null ? def : String(v).trim().slice(0, max));
  const bool = (v: unknown, def: boolean) => (v == null ? def : v === true || v === 'true' || v === '1' || v === 1);
  const openTime = TIME_RE.test(String(raw.openTime)) ? String(raw.openTime) : d.openTime;
  let closeTime = TIME_RE.test(String(raw.closeTime)) ? String(raw.closeTime) : d.closeTime;
  if (closeTime <= openTime) closeTime = d.closeTime > openTime ? d.closeTime : '23:30';
  const cakePickupFrom = TIME_RE.test(String(raw.cakePickupFrom)) ? String(raw.cakePickupFrom) : d.cakePickupFrom;
  // Chưa từng lưu → link mặc định; đã lưu trống → tiệm chủ động bỏ
  const link = (v: unknown, def: string) => (v == null ? def : /^https?:\/\//i.test(String(v).trim()) ? String(v).trim().slice(0, 300) : '');
  let preorderFrom = TIME_RE.test(String(raw.preorderFrom)) ? String(raw.preorderFrom) : d.preorderFrom;
  if (preorderFrom < openTime || preorderFrom >= closeTime) preorderFrom = openTime;
  let cakePickupTo = TIME_RE.test(String(raw.cakePickupTo)) ? String(raw.cakePickupTo) : d.cakePickupTo;
  if (cakePickupTo <= cakePickupFrom) cakePickupTo = d.cakePickupTo > cakePickupFrom ? d.cakePickupTo : '23:30';
  return {
    enabled: bool(raw.enabled, d.enabled),
    name: str(raw.name, d.name, 100) || d.name,
    tagline: str(raw.tagline, d.tagline, 200),
    notice: str(raw.notice, d.notice, 500),
    phone: str(raw.phone, d.phone, 30),
    address: str(raw.address, d.address, 300),
    openTime,
    closeTime,
    leadMinutes: clampInt(raw.leadMinutes, 0, 7 * 24 * 60, d.leadMinutes),
    maxDays: clampInt(raw.maxDays, 0, 60, d.maxDays),
    allowDelivery: bool(raw.allowDelivery, d.allowDelivery),
    shippingFee: clampInt(raw.shippingFee, 0, 10_000_000, d.shippingFee),
    workflowId: Number(raw.workflowId) > 0 ? Number(raw.workflowId) : null,
    maxQtyPerItem: clampInt(raw.maxQtyPerItem, 1, 999, d.maxQtyPerItem),
    cakeCategory: str(raw.cakeCategory, d.cakeCategory, 100),
    cakeEnabled: bool(raw.cakeEnabled, d.cakeEnabled),
    cakeLeadDays: clampInt(raw.cakeLeadDays, 0, 60, d.cakeLeadDays),
    cakePickupFrom,
    cakePickupTo,
    cakeLeadHoursSmall: clampInt(raw.cakeLeadHoursSmall, 0, 72, d.cakeLeadHoursSmall),
    cakeLeadHoursLarge: clampInt(raw.cakeLeadHoursLarge, 0, 72, d.cakeLeadHoursLarge),
    cakePriceThreshold: clampInt(raw.cakePriceThreshold, 0, 100_000_000, d.cakePriceThreshold),
    cakeNextDayTime: TIME_RE.test(String(raw.cakeNextDayTime)) ? String(raw.cakeNextDayTime) : d.cakeNextDayTime,
    cakeContactUrl: link(raw.cakeContactUrl, d.cakeContactUrl),
    snackContactUrl: link(raw.snackContactUrl, d.snackContactUrl),
    cakeGroupId: Number(raw.cakeGroupId) > 0 ? Number(raw.cakeGroupId) : null,
    cakeMaxDays: Math.max(clampInt(raw.cakeMaxDays, 1, 365, d.cakeMaxDays), clampInt(raw.cakeLeadDays, 0, 60, d.cakeLeadDays)),
    cakeWorkflowId: Number(raw.cakeWorkflowId) > 0 ? Number(raw.cakeWorkflowId) : null,
    preorderEnabled: bool(raw.preorderEnabled, d.preorderEnabled),
    preorderCategories: nameList(raw.preorderCategories),
    preorderCutoff: TIME_RE.test(String(raw.preorderCutoff)) ? String(raw.preorderCutoff) : d.preorderCutoff,
    preorderFrom,
    preorderMaxDays: clampInt(raw.preorderMaxDays, 1, 60, d.preorderMaxDays),
    preorderGroupId: Number(raw.preorderGroupId) > 0 ? Number(raw.preorderGroupId) : null,
    preorderWorkflowId: Number(raw.preorderWorkflowId) > 0 ? Number(raw.preorderWorkflowId) : null,
    payMode: raw.payMode === 'both' || raw.payMode === 'transfer' ? raw.payMode : 'cod',
    payTimeoutMinutes: clampInt(raw.payTimeoutMinutes, 0, 24 * 60, d.payTimeoutMinutes),
    legalEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(raw.legalEmail || '').trim()) ? String(raw.legalEmail).trim().slice(0, 120) : '',
    bizRegDate: str(raw.bizRegDate, d.bizRegDate, 30),
    bizRegPlace: str(raw.bizRegPlace, d.bizRegPlace, 200),
    representative: str(raw.representative, d.representative, 100),
    bctNoticeUrl: /^https?:\/\//i.test(String(raw.bctNoticeUrl || '').trim()) ? String(raw.bctNoticeUrl).trim().slice(0, 500) : '',
    bctLogoUrl: /^https?:\/\//i.test(String(raw.bctLogoUrl || '').trim()) ? String(raw.bctLogoUrl).trim().slice(0, 500) : '',
  };
}

export async function getShopSettings(): Promise<ShopSettings> {
  await ensureShopSchema();
  const rows = await executeQuery<{ Key: string; Value: string | null }>('SELECT [Key], [Value] FROM ShopSettings');
  const raw: Record<string, unknown> = {};
  for (const r of rows) if (KEYS.includes(r.Key as keyof ShopSettings)) raw[r.Key] = r.Value;
  return normalizeShopSettings(raw);
}

/** Quy tắc giờ nhận của đơn đặt trước (lib/shop/preorder.ts) */
export function preorderRules(s: ShopSettings): PreorderRules {
  return {
    enabled: s.enabled && s.preorderEnabled && s.preorderCategories.length > 0,
    cutoff: s.preorderCutoff,
    from: s.preorderFrom,
    to: s.closeTime,
    maxDays: s.preorderMaxDays,
  };
}

/** Giá trị lưu vào cột Value: danh sách → JSON, còn lại → chữ */
const settingValue = (v: ShopSettings[keyof ShopSettings]) => (v == null ? null : Array.isArray(v) ? JSON.stringify(v) : String(v));

export async function saveShopSettings(input: Partial<Record<keyof ShopSettings, unknown>>, user: string) {
  const current = await getShopSettings();
  const next = normalizeShopSettings({ ...current, ...input });
  if (next.workflowId) {
    // Bắt buộc quy trình loại "Bánh đặt" đang dùng (đơn web đi qua đơn chat → việc bánh đặt)
    const { resolveWorkflowForKind } = await import('@/lib/production/workflows');
    await resolveWorkflowForKind('order', next.workflowId);
  }
  if (next.cakeWorkflowId) {
    const { resolveWorkflowForKind } = await import('@/lib/production/workflows');
    await resolveWorkflowForKind('order', next.cakeWorkflowId);
  }
  if (next.preorderWorkflowId) {
    const { resolveWorkflowForKind } = await import('@/lib/production/workflows');
    const w = await resolveWorkflowForKind('order', next.preorderWorkflowId);
    if (w.Steps.some((x) => x.stock !== 'none')) {
      throw new Error('Quy trình đơn đặt trước không được có bước tăng / giảm kho: món sẽ bị theo dõi tồn và quầy không bán được khi tồn bằng 0');
    }
  }
  if (next.preorderEnabled && !next.preorderCategories.length) throw new Error('Chọn ít nhất 1 danh mục được đặt trước');
  if (JSON.stringify(next.preorderCategories).length > 2000) throw new Error('Chọn quá nhiều danh mục được đặt trước');
  for (const k of KEYS) {
    await executeNonQuery(
      `MERGE ShopSettings AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
       WHEN MATCHED THEN UPDATE SET [Value] = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       WHEN NOT MATCHED THEN INSERT ([Key], [Value], UpdatedBy) VALUES (@K, @V, @U);`,
      {
        K: { type: sql.VarChar(50), value: k },
        V: { type: sql.NVarChar(2000), value: settingValue(next[k]) },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
  }
  return next;
}

/**
 * Quy trình đơn web (29/11 → 01/12/2026 làm lại):
 *  1. Lấy bánh cất tủ cho khách (TRỪ KHO thành phẩm — bánh rời tủ bán, POS + web cùng thấy giảm)
 *  2. Viết chữ & đóng hộp
 *  3. Đi ship (CHỈ đơn ship — đơn lấy tại CH tự bỏ qua; ảnh tự gửi Zalo khách) → app/bảng việc chuyển sang tab "Giao hàng"
 *  4. Đã giao khách
 * Mọi bước do cửa hàng làm và gắn "Tổ bán hàng" → app (chế độ tab theo tổ) hiện đơn ở tab tổ bán hàng.
 */
export const WEB_WORKFLOW_NAME = 'Đơn web (cất tủ → viết chữ → giao)';
/** Quy trình đơn web cũ tự tạo trước đây — gặp thì thay bằng quy trình mới (1 lần) và ngừng dùng bản cũ */
const LEGACY_WEB_WORKFLOW_NAMES = ['Đơn web (lấy hàng có sẵn)'];
export const SALES_GROUP_NAME = 'Tổ bán hàng';

export function webWorkflowSteps(salesGroupId: number | null): WorkflowStep[] {
  const g = salesGroupId ? { groupId: salesGroupId } : {};
  const base = { requirePhoto: false, minPhotos: 0, requireChecklist: false, notifyCustomer: false, stock: 'none' as const, optional: false };
  return [
    {
      ...base,
      key: 'stored',
      label: 'Lấy bánh cất tủ cho khách',
      phase: 'doing',
      actor: 'store',
      stock: 'out',
      hint: 'Lấy đúng bánh khách đặt ở tủ bán, cất sang tủ đơn khách (ghi mã đơn / tên khách) — bước này trừ kho thành phẩm',
      ...g,
    },
    {
      ...base,
      key: 'packed',
      label: 'Viết chữ & đóng hộp',
      phase: 'done',
      actor: 'store',
      hint: 'Viết chữ theo "Chữ trên bánh" của đơn, đóng hộp kèm phụ kiện. Đơn ship sẽ chuyển sang tab Giao hàng',
      ...g,
    },
    {
      ...shippingStep(),
      label: 'Đi ship',
      hint: 'Chụp ảnh hàng khi giao cho shipper / đi giao — ảnh tự gửi Zalo cho khách',
      ...g,
    },
    { ...base, key: 'delivered', label: 'Đã giao khách', phase: 'delivered', actor: 'store', checklist: [PAYMENT_CHECK_ITEM], ...g },
  ];
}

/**
 * Tổ bán hàng (nhóm nhân sự) của CỬA HÀNG CHÍNH — Stores.SalesGroupId (lib/stores.ts); chưa gắn thì tìm tổ có chữ
 * "bán hàng" như trước, chưa có thì tạo. Cửa hàng khác dùng storeSalesGroupId(storeId).
 */
export async function ensureSalesGroupId(user: string): Promise<number | null> {
  const { storeSalesGroupId, MAIN_STORE_ID } = await import('@/lib/stores');
  return storeSalesGroupId(MAIN_STORE_ID, user);
}

/**
 * Quy trình đang dùng cho đơn web. Chưa cấu hình / đang dùng quy trình đơn web CŨ → tạo (1 lần) quy trình mới
 * loại Bánh đặt (không đặt làm mặc định — đơn chat thường vẫn dùng quy trình bánh đặt) và ngừng dùng bản cũ.
 * Admin tự chọn quy trình khác ở Quản trị → Cửa hàng online thì giữ nguyên.
 */
export async function ensureWebWorkflowId(settings: ShopSettings, user = 'system'): Promise<number> {
  await ensureWorkflowSchema();
  const active = await listWorkflows({ kind: 'order', activeOnly: true });
  const current = settings.workflowId ? active.find((w) => w.Id === settings.workflowId) : undefined;
  if (current && !LEGACY_WEB_WORKFLOW_NAMES.includes(current.Name)) return current.Id;
  let w = active.find((x) => x.Name === WEB_WORKFLOW_NAME);
  if (!w) {
    const created = await saveWorkflow(
      {
        name: WEB_WORKFLOW_NAME,
        kind: 'order',
        description:
          'Đơn khách đặt trên web: bánh lấy từ kho thành phẩm (không làm mới). Trừ kho ở bước "Lấy bánh cất tủ cho khách". Bước "Đi ship" chỉ áp dụng cho đơn giao hàng.',
        isDefault: false,
        steps: webWorkflowSteps(await ensureSalesGroupId(user)),
      },
      user
    );
    if (!created) throw new Error('Không tạo được quy trình cho đơn web');
    w = created;
  }
  await saveShopSettings({ workflowId: w.Id }, user);
  // Ngừng dùng quy trình đơn web cũ (việc đang chạy giữ bản chụp bước cũ, không ảnh hưởng)
  if (current && current.Id !== w.Id) {
    await executeNonQuery(`UPDATE ProductionWorkflows SET IsActive = 0, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id AND IsDefault = 0`, {
      Id: { type: sql.Int, value: current.Id },
      U: { type: sql.NVarChar(100), value: user },
    }).catch(() => {});
  }
  return w.Id;
}

/** Đơn đặt trước trên web: bếp làm mới theo đơn */
export const PREORDER_WORKFLOW_NAME = 'Đặt trước trên web';

/**
 * Mọi bước để stock 'none': tăng kho sẽ làm món bắt đầu bị theo dõi tồn (lib/pos/fgSale.ts), sau đó quầy không bán được
 * món đó khi tồn bằng 0 (vd trà sữa pha theo ly).
 */
export function preorderWorkflowSteps(salesGroupId: number | null): WorkflowStep[] {
  const g = salesGroupId ? { groupId: salesGroupId } : {};
  const base = { requirePhoto: false, minPhotos: 0, requireChecklist: false, notifyCustomer: false, stock: 'none' as const, optional: false };
  return [
    { ...base, key: 'accept', label: 'Nhận việc', phase: 'doing', actor: 'kitchen', optional: true, hint: 'Bếp nhận làm món khách đặt trước' },
    { ...base, key: 'made', label: 'Đã làm xong', phase: 'done', actor: 'kitchen', hint: 'Làm mới theo đơn, bàn giao cho cửa hàng (không nhập kho thành phẩm)' },
    { ...base, key: 'packed', label: 'Đóng hộp', phase: 'received', actor: 'store', hint: 'Đóng hộp, ghi mã đơn và tên khách', ...g },
    { ...shippingStep(), label: 'Đi ship', hint: 'Chụp ảnh hàng khi giao cho shipper, ảnh tự gửi Zalo cho khách', ...g },
    { ...base, key: 'delivered', label: 'Đã giao khách', phase: 'delivered', actor: 'store', checklist: [PAYMENT_CHECK_ITEM], ...g },
  ];
}

/** Quy trình cho đơn đặt trước. Chưa chọn / quy trình đã ngừng dùng → dùng lại theo tên, chưa có thì tạo 1 lần. */
export async function ensurePreorderWorkflowId(settings: ShopSettings, user = 'system'): Promise<number> {
  await ensureWorkflowSchema();
  const active = await listWorkflows({ kind: 'order', activeOnly: true });
  const current = settings.preorderWorkflowId ? active.find((w) => w.Id === settings.preorderWorkflowId) : undefined;
  if (current) return current.Id;
  const w =
    active.find((x) => x.Name === PREORDER_WORKFLOW_NAME) ||
    (await saveWorkflow(
      {
        name: PREORDER_WORKFLOW_NAME,
        kind: 'order',
        description: 'Khách đặt trước món đang hết trên web: bếp làm mới theo đơn. Không tăng giảm kho thành phẩm. Bước "Đi ship" chỉ áp dụng cho đơn giao hàng.',
        isDefault: false,
        steps: preorderWorkflowSteps(await ensureSalesGroupId(user)),
      },
      user
    ));
  if (!w) throw new Error('Không tạo được quy trình cho đơn đặt trước');
  await saveShopSettings({ preorderWorkflowId: w.Id }, user);
  return w.Id;
}

/** Danh mục đổi tên / gộp → danh sách danh mục được đặt trước đổi theo */
export function renameInList(list: string[], from: string, to: string): string[] {
  return Array.from(new Set(list.map((c) => (c === from ? to : c))));
}

/** Thứ tự danh mục trên cửa hàng online (ShopSettings key `categoryOrder`, JSON mảng tên). Danh mục chưa có trong danh sách xếp sau. */
export const CATEGORY_ORDER_KEY = 'categoryOrder';

export async function getCategoryOrder(): Promise<string[]> {
  await ensureShopSchema();
  const r = await executeQuery<{ Value: string | null }>('SELECT [Value] FROM ShopSettings WHERE [Key] = @K', {
    K: { type: sql.VarChar(50), value: CATEGORY_ORDER_KEY },
  });
  try {
    const arr = JSON.parse(r[0]?.Value || '[]');
    return Array.isArray(arr) ? arr.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

export async function saveCategoryOrder(order: string[], user: string): Promise<string[]> {
  await ensureShopSchema();
  let list = Array.from(new Set(order.map((s) => String(s).trim()).filter(Boolean))).slice(0, 200);
  // Cột Value NVARCHAR(2000)
  while (JSON.stringify(list).length > 2000) list = list.slice(0, -1);
  await executeNonQuery(
    `MERGE ShopSettings AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET [Value] = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], [Value], UpdatedBy) VALUES (@K, @V, @U);`,
    {
      K: { type: sql.VarChar(50), value: CATEGORY_ORDER_KEY },
      V: { type: sql.NVarChar(2000), value: JSON.stringify(list) },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  return list;
}
