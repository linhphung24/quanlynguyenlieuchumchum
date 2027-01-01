/**
 * Công việc sản xuất (giao việc cho bếp) — dùng cho app điện thoại "Chum Chum Bếp".
 *
 * - kind 'order'    : bánh đặt của khách. Tự sinh 1 việc / 1 đơn chat ngay khi tạo đơn.
 * - kind 'retail'   : bánh lẻ (bếp làm cho quầy). 'ready': bánh bán sẵn (gato bày tủ). Quản lý tạo tay.
 * - kind 'wholesale': đơn sỉ (quán/đại lý đặt số lượng lớn). Quản lý tạo tay, có tên/SĐT/địa chỉ khách + giờ trả.
 *
 * QUY TRÌNH (workflows.ts): mọi việc gắn 1 quy trình lúc tạo, lưu BẢN CHỤP các bước (cột Steps) + bước đã làm
 * (StepIndex, StepLog). Chuyển việc = advanceTask → bước tiếp theo: kiểm quyền theo nhóm người làm, ảnh bắt buộc,
 * checklist; ghi kho thành phẩm (finishedGoods.ts) nếu bước có tính kho; bánh đặt gửi ảnh cho khách nếu bước có
 * "gửi khách"; xong bước cuối → đơn chat "Hoàn thành". Quản lý hoàn tác lùi 1 bước (xoá phát sinh kho của bước).
 * API cũ start/complete/receive/deliver = bước kế tiếp có trạng thái tương ứng (app Bếp ≤ 1.4 vẫn chạy).
 * Việc tạo trước khi có quy trình: dùng quy trình mặc định của loại, suy ra bước từ Status, không tính kho.
 *
 * Mức ưu tiên (Priority): 0 thấp · 1 bình thường · 2 cao · 3 gấp — sắp xếp trước giờ hẹn; việc gấp báo "GẤP".
 * Trạng thái (cột Status = phase của bước vừa làm, giống bảng Trello "GATO HÀNG ĐẶT"): todo → doing → done
 *   → received (cửa hàng đã nhận) → delivered (đã giao khách); cancelled.
 * Thay Trello: mỗi việc có checklist (cột Checklist JSON), ảnh mẫu (RefPhotos — ảnh khách gửi trước khi làm),
 *   bình luận + nhật ký hoạt động (bảng ProductionTaskComments, Kind 'comment' | 'event').
 * Hình thức nhận: bánh đặt lấy từ đơn chat (pickup|delivery), việc tạo tay lưu cột Fulfillment. Ảnh lưu cùng chỗ tệp chat (lib/chat/files) để có URL công khai gửi Zalo.
 */
import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { AI_LIKE } from '@/lib/searchText';
import { normalizeProductName } from '@/lib/productMatch';
import { logAudit } from '@/lib/audit';
import { emitChat } from '@/lib/chat/bus';
import { readUpload, saveUpload, StoredFile, extOf, kindOf, mimeOfExt, imageSize } from '@/lib/chat/files';
import { sendPhotosToCustomer } from '@/lib/chat/sendToCustomer';
import { addTrelloComment } from '@/lib/chat/trello';
import { buildOrderLines, fmtPickupTime } from '@/lib/chat/orderText';
import { notifyTask, notifyComment, notifyHelpers, notifyStepGroup, notifyUsers } from './push';
import { HELPER_SCHEMA, parseHelpers, saveHelpers } from './taskHelpers';
import { StocktakeReview, stocktakeDiffs, stocktakeState } from './stocktakeRules';
import {
  ACTOR_LABELS,
  DEFAULT_STEPS,
  PHASE_RANK,
  StepActor,
  StepPhase,
  TASK_KINDS,
  TASK_KIND_LABELS,
  TaskKind,
  WorkflowStep,
  deriveStepIndex,
  isTaskKind,
  isUnitPhotoStep,
  isLabelStep,
  nextSteps,
  resolveWorkflowForKind,
  ensureWorkflowSchema,
} from './workflows';
import { applyTaskStock, firstLine, resolveMenuItemIds, reverseTaskStock } from './finishedGoods';
import { ensureGroupSchema, requireActiveGroup } from './groups';
import { createUnitsForStep, removeUnitsForWaste, removeUnitsOfTask, unitCount } from './fgUnits';
import { cancelVoucherForTask, createVoucherForTask } from './fgVouchers';
import { createLabelJob, removePendingLabelJobs } from './labelJobs';
import { MAIN_STORE_ID, getStore, productionTargetStoreId, storeSalesGroupId } from '@/lib/stores';
import {
  applyTransferDispatch,
  applyTransferReceive,
  assertCanUndoReceive,
  clearReceive,
  discrepancyText,
  managerNames,
  parseDiscrepancy,
  requireTransferItems,
  transferStepGroups,
  undoTransferDispatch,
} from './transfers';

/** Cửa hàng đang dùng (không gửi / không hợp lệ → cửa hàng chính). */
async function activeStoreId(v: unknown): Promise<number> {
  const id = Number(v) || MAIN_STORE_ID;
  const s = await getStore(id);
  if (!s) throw new Error('Không tìm thấy cửa hàng / kho');
  if (!s.IsActive) throw new Error(`"${s.Name}" đã ngừng dùng`);
  return id;
}

/** Bản chụp quy trình với mọi bước giao cho 1 tổ (việc theo cửa hàng: hủy hàng, kiểm kê). */
function withStepGroup<W extends { Steps: WorkflowStep[] }>(w: W, groupId: number | null): W {
  if (!groupId) return w;
  return { ...w, Steps: w.Steps.map((s) => ({ ...s, groupId })) };
}

/**
 * Kho chịu phát sinh của bước có tính kho:
 *  - hủy hàng / kiểm kê: kho của việc
 *  - việc làm bánh (có bước tăng kho): bánh nằm ở kho nhận bánh của bếp (cửa hàng chung chỗ xưởng → kho cửa hàng,
 *    cửa hàng ở xa → kho xưởng) — cả bước tăng lẫn bước giảm (giao khách tại nơi làm)
 *  - việc chỉ giảm kho (đơn web lấy bánh có sẵn): kho của việc
 */
async function stockStoreOf(t: ProductionTask): Promise<number> {
  if (t.Kind === 'waste' || t.Kind === 'stocktake') return t.StoreId;
  if (t.Steps.some((s) => s.stock === 'in')) return productionTargetStoreId(t.StoreId);
  return t.StoreId;
}

/** "" / null / 0 → bỏ nhóm; số → kiểm tra nhóm đang dùng. undefined = không đổi. */
async function parseGroupId(v: unknown): Promise<{ Id: number; Name: string } | null | undefined> {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!v || !Number.isFinite(n) || n <= 0) return null;
  return requireActiveGroup(n);
}

export { TASK_KINDS, TASK_KIND_LABELS };
export type { TaskKind };
export const TASK_STATUSES = ['todo', 'doing', 'done', 'received', 'delivered', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITY_LABELS = ['Thấp', 'Bình thường', 'Cao', 'Gấp'] as const;
export const DEFAULT_PRIORITY = 1;
export function normalizePriority(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(3, Math.max(0, n)) : DEFAULT_PRIORITY;
}
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'Chưa làm',
  doing: 'Đang làm',
  done: 'Đã xong',
  received: 'Cửa hàng đã nhận',
  delivered: 'Đã giao khách',
  cancelled: 'Đã huỷ',
};

export const MAX_TASK_PHOTOS = 10;
/** Ảnh 1 bước quy trình — bước "chụp từng chiếc" cần 1 ảnh / bánh nên cho nhiều hơn */
export const MAX_STEP_PHOTOS = 40;

export interface TaskItem {
  name: string;
  /** Gọi nguyên liệu: số lượng GỌI. Bánh: số lượng làm */
  qty: number;
  /** Gọi nguyên liệu: Products.Id (kho nguyên liệu) */
  productId?: number | null;
  /** Gọi nguyên liệu: số lượng THỰC NHẬN người nhận xác nhận (ghi vào phiếu xuất kho) */
  receivedQty?: number | null;
  /** Kiểm kê cuối ca: `qty` = tồn theo dữ liệu lúc chốt ca, `countedQty` = số đếm thực tế (null = chưa kiểm) */
  countedQty?: number | null;
  /** Đơn vị: hộp, lốc, kg, cái... (đơn sỉ ghi "Crep sầu: 5 hộp") */
  unit?: string;
  note?: string;
  menuItemId?: number | null;
  /** Chuyển hàng: các lô (ngày làm) đã xuất khỏi kho đi — lib/production/transfers.ts */
  lots?: { at: string; qty: number }[];
  /** Chuyển hàng: chiếc bày từng chiếc (FgUnits) đã chuyển sang kho đến */
  unitIds?: number[];
}

export interface TaskPhoto {
  id: string;
  url: string;
  name: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  doneBy?: string | null;
  doneAt?: string | null;
  /** Mục bắt buộc chép từ checklist của bước quy trình (WorkflowStep.checklist) — phải tích mới qua bước này */
  stepKey?: string | null;
  stepLabel?: string | null;
}
export const MAX_CHECKLIST = 50;

const newChecklistId = () => Math.random().toString(36).slice(2, 10);

/** Checklist bắt buộc của các bước quy trình → mục checklist của việc (gắn stepKey). */
export function checklistFromSteps(steps: WorkflowStep[]): ChecklistItem[] {
  const out: ChecklistItem[] = [];
  for (const s of steps) {
    for (const text of s.checklist || []) out.push({ id: newChecklistId(), text, done: false, stepKey: s.key, stepLabel: s.label });
  }
  return out.slice(0, MAX_CHECKLIST);
}

let schemaReady: Promise<void> | null = null;
export function ensureTaskSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = executeNonQuery(`
      IF OBJECT_ID('ProductionTasks') IS NULL
      BEGIN
        CREATE TABLE ProductionTasks (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Code VARCHAR(30) NOT NULL CONSTRAINT UQ_ProductionTasks_Code UNIQUE,
          Kind VARCHAR(20) NOT NULL,
          ChatOrderId INT NULL,
          Title NVARCHAR(255) NOT NULL,
          Detail NVARCHAR(MAX) NULL,
          Items NVARCHAR(MAX) NULL,
          DueAt DATETIME2 NULL,
          AssignedTo NVARCHAR(100) NULL,
          Status VARCHAR(20) NOT NULL CONSTRAINT DF_ProductionTasks_Status DEFAULT 'todo',
          Photos NVARCHAR(MAX) NULL,
          StartedBy NVARCHAR(100) NULL,
          StartedAt DATETIME2 NULL,
          CompletedBy NVARCHAR(100) NULL,
          CompletedAt DATETIME2 NULL,
          CustomerNotifiedAt DATETIME2 NULL,
          NotifyError NVARCHAR(500) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionTasks_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
        CREATE INDEX IX_ProductionTasks_Status_Due ON ProductionTasks (Status, DueAt);
      END
      IF COL_LENGTH('ProductionTasks', 'Priority') IS NULL
        ALTER TABLE ProductionTasks ADD Priority TINYINT NOT NULL CONSTRAINT DF_ProductionTasks_Priority DEFAULT 1;
      IF COL_LENGTH('ProductionTasks', 'ReceivedBy') IS NULL
        ALTER TABLE ProductionTasks ADD ReceivedBy NVARCHAR(100) NULL, ReceivedAt DATETIME2 NULL,
          DeliveredBy NVARCHAR(100) NULL, DeliveredAt DATETIME2 NULL;
      IF COL_LENGTH('ProductionTasks', 'Fulfillment') IS NULL
        ALTER TABLE ProductionTasks ADD Fulfillment VARCHAR(20) NULL; -- pickup | delivery (việc tạo tay)
      IF COL_LENGTH('ProductionTasks', 'PartnerName') IS NULL
        ALTER TABLE ProductionTasks ADD PartnerName NVARCHAR(255) NULL, PartnerPhone NVARCHAR(30) NULL, PartnerAddress NVARCHAR(500) NULL;
      IF COL_LENGTH('ProductionTasks', 'Checklist') IS NULL
        ALTER TABLE ProductionTasks ADD Checklist NVARCHAR(MAX) NULL, RefPhotos NVARCHAR(MAX) NULL;
      IF COL_LENGTH('ProductionTasks', 'WorkflowId') IS NULL
        ALTER TABLE ProductionTasks ADD WorkflowId INT NULL, WorkflowName NVARCHAR(150) NULL, Steps NVARCHAR(MAX) NULL,
          StepIndex INT NULL, StepLog NVARCHAR(MAX) NULL;
      -- Người sửa THÔNG TIN việc / đơn lần cuối (UpdatedBy đổi cả khi làm bước quy trình)
      IF COL_LENGTH('ProductionTasks', 'EditedBy') IS NULL
        ALTER TABLE ProductionTasks ADD EditedBy NVARCHAR(100) NULL, EditedAt DATETIME2 NULL;
      -- Việc Hủy hàng: 'expired' (tự tạo lúc quét hàng hết hạn buổi tối) | 'damaged' (hàng hỏng, tạo tay)
      IF COL_LENGTH('ProductionTasks', 'WasteType') IS NULL
        ALTER TABLE ProductionTasks ADD WasteType VARCHAR(20) NULL;
      -- Gọi nguyên liệu: phiếu xuất kho NVL sinh khi người nhận xác nhận (chờ kế toán duyệt)
      IF COL_LENGTH('ProductionTasks', 'InvoiceId') IS NULL
        ALTER TABLE ProductionTasks ADD InvoiceId INT NULL, InvoiceCode NVARCHAR(50) NULL, InvoiceError NVARCHAR(500) NULL;
      -- Kiểm kê cuối ca: ca POS đã chốt sinh ra việc (1 việc / ca)
      IF COL_LENGTH('ProductionTasks', 'ShiftId') IS NULL
        ALTER TABLE ProductionTasks ADD ShiftId INT NULL;
      -- Kiểm kê lệch: cách xử lý của quản lý (JSON, stocktakeReview.ts)
      IF COL_LENGTH('ProductionTasks', 'StocktakeReview') IS NULL
        ALTER TABLE ProductionTasks ADD StocktakeReview NVARCHAR(MAX) NULL;
      IF OBJECT_ID('ChatOrders') IS NOT NULL AND COL_LENGTH('ChatOrders', 'CakeMessage') IS NULL
        ALTER TABLE ChatOrders ADD CakeMessage NVARCHAR(1000) NULL;
      IF OBJECT_ID('ChatOrders') IS NOT NULL AND COL_LENGTH('ChatOrders', 'Accessories') IS NULL
        ALTER TABLE ChatOrders ADD Accessories NVARCHAR(2000) NULL;
      IF OBJECT_ID('ChatOrders') IS NOT NULL AND COL_LENGTH('ChatOrders', 'WorkflowId') IS NULL
        ALTER TABLE ChatOrders ADD WorkflowId INT NULL;
      -- Bánh tặng: người được tặng (người nhận bánh khác người đặt)
      IF OBJECT_ID('ChatOrders') IS NOT NULL AND COL_LENGTH('ChatOrders', 'GiftRecipient') IS NULL
        ALTER TABLE ChatOrders ADD GiftRecipient NVARCHAR(255) NULL, GiftPhone NVARCHAR(20) NULL, GiftNote NVARCHAR(500) NULL;
      -- Đơn web: 'design' = bánh đặt theo mẫu (bếp làm mới), NULL = bánh có sẵn
      IF OBJECT_ID('ChatOrders') IS NOT NULL AND COL_LENGTH('ChatOrders', 'ShopKind') IS NULL
        ALTER TABLE ChatOrders ADD ShopKind VARCHAR(20) NULL;
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ProductionTasks_Order')
        CREATE UNIQUE INDEX UX_ProductionTasks_Order ON ProductionTasks (ChatOrderId) WHERE ChatOrderId IS NOT NULL;
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ProductionTasks_Shift')
        EXEC('CREATE UNIQUE INDEX UX_ProductionTasks_Shift ON ProductionTasks (ShiftId) WHERE ShiftId IS NOT NULL');
      IF OBJECT_ID('ProductionTaskComments') IS NULL
      BEGIN
        CREATE TABLE ProductionTaskComments (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          TaskId INT NOT NULL,
          Kind VARCHAR(10) NOT NULL, -- comment | event
          UserName NVARCHAR(100) NOT NULL,
          Body NVARCHAR(MAX) NOT NULL,
          Photos NVARCHAR(MAX) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionTaskComments_CreatedAt DEFAULT SYSUTCDATETIME()
        );
        CREATE INDEX IX_ProductionTaskComments_Task ON ProductionTaskComments (TaskId, Id);
      END`)
      // Người hỗ trợ việc
      .then(() => executeNonQuery(HELPER_SCHEMA))
      // Nhóm nhân sự (giao việc theo nhóm) + cột ProductionTasks.AssignedGroupId
      .then(() => ensureGroupSchema())
      // Quy trình: tạo mặc định + chạy di chuyển dữ liệu 1 lần (bước Giao hàng, bánh lẻ không ảnh)
      .then(() => ensureWorkflowSchema())
      // Cột thanh toán đơn web (PayMethod, PaidAt...) — SELECT_TASK đọc qua JOIN ChatOrders
      .then(() => import('@/lib/shop/payment').then((m) => m.ensurePaymentColumns()))
      // Chuyến ship qua hãng vận chuyển — SELECT_TASK đọc chuyến gần nhất (OUTER APPLY DeliveryBookings)
      .then(() => import('@/lib/delivery/schema').then((m) => m.ensureDeliverySchema()))
      // Nhiều cửa hàng: StoreId (cửa hàng / kho của việc), FromStoreId + Discrepancy (chuyển hàng) — lib/stores.ts
      .then(() => import('@/lib/stores').then((m) => m.ensureStoreColumns('ProductionTasks')))
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/** 1 dòng lịch sử bước quy trình đã làm. */
export interface StepLogEntry {
  key: string;
  label: string;
  by: string;
  at: string;
  photos?: TaskPhoto[];
  note?: string;
  /** Bước tuỳ chọn bị bỏ qua để tới bước này */
  skipped?: string[];
  /** Phát sinh kho thành phẩm, vd ["+2 Bông lan trứng muối"] */
  stock?: string[];
}

/** Bước cuối còn áp dụng cho việc (bỏ bước chỉ đơn ship ở đơn lấy tại CH). */
function lastApplicableIndex(steps: WorkflowStep[]) {
  for (let i = steps.length - 1; i >= 0; i--) if (!steps[i].notApplicable) return i;
  return steps.length - 1;
}

function finishedAtOf(r: any, log: StepLogEntry[]): string | null {
  const last = log.length ? log[log.length - 1].at : null;
  const v = last || r.DeliveredAt || r.ReceivedAt || r.CompletedAt || r.UpdatedAt || null;
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function mapTask(r: any) {
  const kind = (isTaskKind(r.Kind) ? r.Kind : 'retail') as TaskKind;
  const snapshot = parseJson<WorkflowStep[]>(r.Steps, []);
  // Việc tạo trước khi có quy trình: dùng quy trình mặc định, suy ra bước hiện tại từ trạng thái
  const baseSteps = snapshot.length ? snapshot : DEFAULT_STEPS[kind];
  // Bước "chụp từng chiếc": số ảnh bắt buộc = số bánh của việc (tính lại mỗi lần đọc — sửa số lượng vẫn đúng)
  const units = unitCount(parseJson<TaskItem[]>(r.Items, []));
  const checklist = parseJson<ChecklistItem[]>(r.Checklist, []);
  const delivery = (r.OrderDeliveryMethod || r.Fulfillment || 'pickup') === 'delivery';
  const steps = baseSteps.map((raw, i) => {
    // notApplicable là cờ tính lại mỗi lần đọc (hình thức nhận có thể đổi khi sửa việc)
    const { notApplicable: _na, ...s } = raw;
    const xu: WorkflowStep = isUnitPhotoStep(baseSteps, i, kind)
      ? { ...s, requirePhoto: true, photoPerUnit: true, minPhotos: Math.max(1, units), unitPhotos: units }
      : s;
    // Xong bước → đẩy tem cần in sang POS (tự bật ở bước "Đã xong" của Bánh lẻ / Bánh bán sẵn)
    const xl: WorkflowStep = isLabelStep(baseSteps, i, kind) ? { ...xu, printLabels: true } : xu;
    // Mục checklist bắt buộc của bước (chép từ quy trình lúc tạo việc)
    const ids = checklist.filter((c) => c.stepKey === s.key).map((c) => c.id);
    const x: WorkflowStep = ids.length ? { ...xl, checklistIds: ids } : xl;
    // Gọi nguyên liệu: bước cuối = xác nhận số lượng (pop-up) → phiếu xuất kho NVL
    const y: WorkflowStep =
      kind === 'material' && i === baseSteps.length - 1
        ? { ...x, confirmQty: true, requirePhoto: true, minPhotos: Math.max(1, x.minPhotos || 1) }
        : kind === 'stocktake' && i === baseSteps.length - 1
        ? { ...x, countStock: true, stock: 'none' as const }
        : // Chuyển hàng: bước cuối = cửa hàng nhận đếm số thực nhận (dùng chung ô "số thực nhận" của gọi NVL)
        kind === 'transfer' && i === baseSteps.length - 1
        ? { ...x, confirmQty: true, receiveQty: true, stock: 'in' as const, requirePhoto: true, minPhotos: Math.max(1, x.minPhotos || 1) }
        : x;
    // Bước chỉ đơn ship ở đơn lấy tại cửa hàng → không áp dụng (tự bỏ qua)
    return y.onlyDelivery && !delivery ? { ...y, notApplicable: true } : y;
  });
  const stepIndex = r.StepIndex != null ? Number(r.StepIndex) : deriveStepIndex(steps, r.Status);
  const lastApplicable = lastApplicableIndex(steps);
  const nextApplicable = steps.slice(stepIndex + 1).find((s) => !s.notApplicable);
  const stepLog = parseJson<StepLogEntry[]>(r.StepLog, []);
  const isFinished = stepIndex >= lastApplicable;
  const stocktakeReview = kind === 'stocktake' ? parseJson<StocktakeReview | null>(r.StocktakeReview, null) : null;
  return {
    Id: Number(r.Id),
    Code: r.Code as string,
    Kind: r.Kind as TaskKind,
    WorkflowId: r.WorkflowId != null ? Number(r.WorkflowId) : null,
    WorkflowName: (r.WorkflowName as string) || (snapshot.length ? null : 'Quy trình mặc định'),
    Steps: steps,
    HasStepSnapshot: snapshot.length > 0,
    /** Chỉ số bước đã làm gần nhất (-1 = chưa làm bước nào) */
    StepIndex: stepIndex,
    StepLog: stepLog,
    /** Bước bấm được tiếp theo (bước kế + các bước sau nếu bước kế là tuỳ chọn) */
    NextSteps: r.Status === 'cancelled' ? [] : nextSteps(steps, stepIndex),
    IsFinished: isFinished,
    /** Lúc xong bước CUỐI của quy trình (null = chưa xong) — app chuyển việc sang màn "Đã hoàn thành" */
    FinishedAt: isFinished && r.Status !== 'cancelled' ? finishedAtOf(r, stepLog) : null,
    /** Tổ phụ trách bước đang chờ làm (hết bước → tổ của bước cuối) — app chia tab theo tổ */
    StepGroupId: (nextApplicable ?? steps[steps.length - 1])?.groupId ?? null,
    ChatOrderId: r.ChatOrderId != null ? Number(r.ChatOrderId) : null,
    Title: r.Title as string,
    /** Việc Hủy hàng: 'expired' (hết hạn, tự tạo) | 'damaged' (hỏng, tạo tay) */
    WasteType: (r.WasteType as 'expired' | 'damaged' | null) || null,
    /** Kiểm kê cuối ca: ca POS sinh ra việc */
    ShiftId: r.ShiftId != null ? Number(r.ShiftId) : null,
    /** Kiểm kê: trạng thái xử lý lệch + quyết định của quản lý (stocktakeRules.ts) */
    StocktakeState: kind === 'stocktake' ? stocktakeState(parseJson<TaskItem[]>(r.Items, []), isFinished, stocktakeReview) : null,
    StocktakeReview: stocktakeReview,
    /** Cửa hàng / kho của việc (chuyển hàng: kho ĐẾN) — lib/stores.ts */
    StoreId: r.StoreId != null ? Number(r.StoreId) : 1,
    StoreName: (r.StoreName as string) || null,
    /** Chuyển hàng: kho ĐI */
    FromStoreId: r.FromStoreId != null ? Number(r.FromStoreId) : null,
    FromStoreName: (r.FromStoreName as string) || null,
    /** Chuyển hàng: báo cáo lệch khi nhận (+ xử lý của quản lý) */
    Discrepancy: kind === 'transfer' ? parseDiscrepancy(r.Discrepancy) : null,
    /** Gọi nguyên liệu: phiếu xuất kho NVL đã sinh (chờ kế toán duyệt) / lỗi khi sinh phiếu */
    InvoiceId: r.InvoiceId != null ? Number(r.InvoiceId) : null,
    InvoiceCode: (r.InvoiceCode as string) || null,
    InvoiceStatus: (r.InvoiceStatus as string) || null,
    InvoiceError: (r.InvoiceError as string) || null,
    Priority: r.Priority != null ? Number(r.Priority) : DEFAULT_PRIORITY,
    Detail: (r.Detail as string) || '',
    Items: parseJson<TaskItem[]>(r.Items, []),
    DueAt: r.DueAt as Date | null,
    AssignedTo: (r.AssignedTo as string) || null,
    /** Người hỗ trợ (gọi thêm từ tổ / tầng khác) — taskHelpers.ts */
    Helpers: parseJson<{ n: string }[]>(r.Helpers, []).map((h) => h.n),
    /** Nhóm được giao (mọi thành viên thấy + nhận thông báo) */
    AssignedGroupId: r.AssignedGroupId != null ? Number(r.AssignedGroupId) : null,
    AssignedGroupName: (r.AssignedGroupName as string) || null,
    Status: r.Status as TaskStatus,
    Photos: parseJson<TaskPhoto[]>(r.Photos, []),
    RefPhotos: parseJson<TaskPhoto[]>(r.RefPhotos, []),
    Checklist: checklist,
    CommentCount: Number(r.CommentCount) || 0,
    StartedBy: r.StartedBy || null,
    StartedAt: r.StartedAt || null,
    CompletedBy: r.CompletedBy || null,
    CompletedAt: r.CompletedAt || null,
    ReceivedBy: r.ReceivedBy || null,
    ReceivedAt: r.ReceivedAt || null,
    DeliveredBy: r.DeliveredBy || null,
    DeliveredAt: r.DeliveredAt || null,
    CustomerNotifiedAt: r.CustomerNotifiedAt || null,
    NotifyError: r.NotifyError || null,
    CreatedBy: r.CreatedBy,
    CreatedAt: r.CreatedAt,
    UpdatedBy: r.UpdatedBy || null,
    UpdatedAt: r.UpdatedAt || null,
    EditedBy: r.EditedBy || null,
    EditedAt: r.EditedAt || null,
    /** Thông tin đơn chat (bánh đặt) để quản lý sửa: giá từng bánh, phí ship, cọc, chữ trên bánh, phụ kiện */
    Order:
      r.ChatOrderId != null
        ? {
            Items: parseJson<
              { menuItemId?: number | null; name: string; qty: number; price: number; note?: string; discount?: number; discountPercent?: number }[]
            >(r.OrderItems, []),
            /** Bánh tặng: người được tặng nhận bánh tại địa chỉ giao (null = không phải bánh tặng) */
            Gift: r.OrderGiftRecipient
              ? { recipient: String(r.OrderGiftRecipient), phone: (r.OrderGiftPhone as string) || '', note: (r.OrderGiftNote as string) || '' }
              : null,
            CakeMessage: (r.OrderCakeMessage as string) || '',
            Accessories: (r.OrderAccessories as string) || '',
            ShippingFee: Number(r.OrderShippingFee) || 0,
            Deposit: Number(r.OrderDeposit) || 0,
            Discount: Number(r.OrderDiscount) || 0,
            PointsDiscount: Number(r.OrderPointsDiscount) || 0,
            Total: Number(r.OrderTotal) || 0,
            Note: (r.OrderNote as string) || '',
            CreatedBy: (r.OrderCreatedBy as string) || null,
            /** Đơn web: 'transfer' = chuyển khoản QR, 'cod' = trả khi nhận; null = đơn không qua web */
            PayMethod: (r.OrderPayMethod as 'cod' | 'transfer' | null) || null,
            PaidAt: r.OrderPaidAt || null,
            PaidAmount: Number(r.OrderPaidAmount) || 0,
            /** Đơn web: 'design' = bánh đặt theo mẫu (bếp làm mới); null = bánh có sẵn / đơn chat */
            ShopKind: (r.OrderShopKind as string) || null,
            /** Kênh của đơn: web | facebook | zalo_oa | zalo_personal | ... (đơn tạo tay = kênh hội thoại hoặc null) */
            Channel: (r.OrderChannel as string) || null,
          }
        : null,
    // Khách: bánh đặt lấy từ đơn chat, đơn sỉ lấy từ cột Partner*
    OrderCode: r.OrderCode || null,
    OrderStatus: r.OrderStatus || null,
    CustomerName: r.OrderCustomerName || r.PartnerName || null,
    Phone: r.OrderPhone || r.PartnerPhone || null,
    Address: r.OrderAddress || r.PartnerAddress || null,
    DeliveryMethod: (r.OrderDeliveryMethod || r.Fulfillment || 'pickup') as 'pickup' | 'delivery',
    HasThread: r.ThreadId != null,
    /** Chuyến ship gần nhất qua hãng vận chuyển (Ahamove / Lalamove) — null = chưa gọi ship */
    Ship:
      r.ShipId != null
        ? {
            Id: Number(r.ShipId),
            Provider: r.ShipProvider as 'ahamove' | 'lalamove',
            Status: r.ShipStatus as string,
            ShareLink: (r.ShipLink as string) || null,
            DriverName: (r.ShipDriverName as string) || null,
            DriverPhone: (r.ShipDriverPhone as string) || null,
            DriverPlate: (r.ShipDriverPlate as string) || null,
            Fee: r.ShipFee != null ? Number(r.ShipFee) : null,
            FeePayer: (r.ShipFeePayer as string) || null,
            Cod: Number(r.ShipCod) || 0,
          }
        : null,
  };
}
export type ProductionTask = ReturnType<typeof mapTask>;

const SELECT_TASK = `
  SELECT t.*, o.OrderCode, o.Status AS OrderStatus, o.CustomerName AS OrderCustomerName, o.Phone AS OrderPhone,
         o.Address AS OrderAddress, o.DeliveryMethod AS OrderDeliveryMethod, o.ThreadId,
         o.Items AS OrderItems, o.CakeMessage AS OrderCakeMessage, o.Accessories AS OrderAccessories,
         o.ShippingFee AS OrderShippingFee, o.Deposit AS OrderDeposit, o.Discount AS OrderDiscount,
         o.PointsDiscount AS OrderPointsDiscount, o.Total AS OrderTotal, o.Note AS OrderNote, o.CreatedBy AS OrderCreatedBy,
         o.PayMethod AS OrderPayMethod, o.PaidAt AS OrderPaidAt, o.PaidAmount AS OrderPaidAmount, o.ShopKind AS OrderShopKind, o.Channel AS OrderChannel,
         o.GiftRecipient AS OrderGiftRecipient, o.GiftPhone AS OrderGiftPhone, o.GiftNote AS OrderGiftNote,
         (SELECT COUNT(*) FROM ProductionTaskComments c WHERE c.TaskId = t.Id AND c.Kind = 'comment') AS CommentCount,
         pg.Name AS AssignedGroupName,
         (SELECT h.UserName AS n FROM ProductionTaskHelpers h WHERE h.TaskId = t.Id ORDER BY h.AddedAt, h.UserName FOR JSON PATH) AS Helpers,
         (SELECT ISNULL(inv.ApprovalStatus, 'approved') FROM Invoices inv WHERE inv.Id = t.InvoiceId) AS InvoiceStatus,
         sb.ShipId, sb.ShipProvider, sb.ShipStatus, sb.ShipLink, sb.ShipDriverName, sb.ShipDriverPhone, sb.ShipDriverPlate,
         sb.ShipFee, sb.ShipFeePayer, sb.ShipCod,
         sto.Name AS StoreName, sfrom.Name AS FromStoreName
  FROM ProductionTasks t
  LEFT JOIN ChatOrders o ON o.Id = t.ChatOrderId
  LEFT JOIN Stores sto ON sto.Id = t.StoreId
  LEFT JOIN Stores sfrom ON sfrom.Id = t.FromStoreId
  LEFT JOIN ProductionGroups pg ON pg.Id = t.AssignedGroupId
  OUTER APPLY (
    SELECT TOP 1 b.Id AS ShipId, b.Provider AS ShipProvider, b.Status AS ShipStatus, b.ShareLink AS ShipLink,
           b.DriverName AS ShipDriverName, b.DriverPhone AS ShipDriverPhone, b.DriverPlate AS ShipDriverPlate,
           b.Fee AS ShipFee, b.FeePayer AS ShipFeePayer, b.Cod AS ShipCod
    FROM DeliveryBookings b WHERE b.TaskId = t.Id ORDER BY b.Id DESC
  ) sb`;

async function nextTaskCode() {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const prefix = `CV-${vn.toISOString().slice(2, 10).replace(/-/g, '')}-`;
  const count = await executeScalar<number>('SELECT COUNT(*) FROM ProductionTasks WHERE Code LIKE @P', {
    P: { type: sql.VarChar(30), value: prefix + '%' },
  });
  return prefix + String((count || 0) + 1).padStart(3, '0');
}

export async function getTask(id: number): Promise<ProductionTask | null> {
  await ensureTaskSchema();
  const rows = await executeQuery<any>(`${SELECT_TASK} WHERE t.Id = @Id`, { Id: { type: sql.Int, value: id } });
  return rows[0] ? mapTask(rows[0]) : null;
}

/** Việc chưa giao / chưa huỷ có hạn (DueAt, UTC) nằm trong [from, to] — dùng cho nhắc nhở nhóm Zalo (groupAlerts.ts). */
export async function listOpenTasksDueBetween(from: Date, to: Date): Promise<ProductionTask[]> {
  await ensureTaskSchema();
  const rows = await executeQuery<any>(
    `${SELECT_TASK} WHERE t.Status IN ('todo','doing','done','received') AND t.DueAt IS NOT NULL
       AND t.DueAt >= @From AND t.DueAt <= @To ORDER BY t.DueAt, t.Id`,
    { From: { type: sql.DateTime2, value: from }, To: { type: sql.DateTime2, value: to } }
  );
  return rows.map(mapTask);
}

export interface ListTaskFilter {
  /** open = todo+doing; board = mọi việc chưa giao + đã giao trong 7 ngày (màn bảng theo cột);
   *  finished = việc đã xong bước CUỐI quy trình trong `days` ngày gần nhất (mới xong trước) */
  status?: TaskStatus | 'open' | 'active' | 'board' | 'finished' | 'all';
  /** status=finished: số ngày gần nhất (mặc định 3) */
  days?: number;
  kind?: TaskKind;
  assignedTo?: string;
  /** Lọc việc theo hạn (DueAt) hoặc ngày tạo nếu chưa hẹn, giờ VN, dạng YYYY-MM-DD */
  from?: string;
  to?: string;
  limit?: number;
  /** Chỉ việc của đơn chat thuộc kênh này (vd 'web' = đơn đặt trên cửa hàng online; 'online' = mọi đơn web + chat) */
  channel?: string;
  /** Chỉ việc theo hình thức nhận (bánh đặt lấy theo đơn chat) */
  fulfillment?: 'pickup' | 'delivery';
  /** Tìm theo tên việc, nội dung, mã, khách, tên món, bình luận, tên loại việc (không phân biệt dấu) */
  q?: string;
  /** Chỉ việc của cửa hàng / kho này (chuyển hàng: kho đi HOẶC kho đến) */
  storeId?: number;
}

export async function listTasks(f: ListTaskFilter = {}) {
  await ensureTaskSchema();
  const where: string[] = [];
  const params: Record<string, { type: any; value: any }> = {};
  const status = f.status || 'open';
  if (status === 'open') where.push(`t.Status IN ('todo','doing')`);
  // active = chưa giao, chưa huỷ (trang Đặt hàng online của POS)
  else if (status === 'active') where.push(`t.Status IN ('todo','doing','done','received')`);
  else if (status === 'board') {
    where.push(`(t.Status IN ('todo','doing','done','received')
      OR (t.Status = 'delivered' AND t.DeliveredAt >= DATEADD(DAY, -7, SYSUTCDATETIME())))`);
  }
  else if (status === 'finished') {
    // Lọc thô trong SQL (bước cuối luôn cập nhật UpdatedAt), lọc đúng "đã xong bước cuối" sau khi map
    where.push(`t.Status IN ('done','received','delivered') AND t.UpdatedAt >= DATEADD(DAY, -@Days, SYSUTCDATETIME())`);
    params.Days = { type: sql.Int, value: finishedDays(f.days) };
  }
  else if (status !== 'all') {
    where.push('t.Status = @St');
    params.St = { type: sql.VarChar(20), value: status };
  }
  if (f.storeId) {
    where.push('(t.StoreId = @Store OR t.FromStoreId = @Store)');
    params.Store = { type: sql.Int, value: f.storeId };
  }
  if (f.channel === 'online') {
    // Đặt hàng online = mọi việc gắn đơn (web + đơn chat Messenger / Zalo)
    where.push('t.ChatOrderId IS NOT NULL AND o.Id IS NOT NULL');
  } else if (f.channel) {
    where.push('o.Channel = @Ch');
    params.Ch = { type: sql.VarChar(20), value: f.channel };
  }
  if (f.fulfillment) {
    where.push(`ISNULL(o.DeliveryMethod, ISNULL(t.Fulfillment, 'pickup')) ${f.fulfillment === 'delivery' ? '=' : '<>'} 'delivery'`);
  }
  if (f.kind) {
    where.push('t.Kind = @K');
    params.K = { type: sql.VarChar(20), value: f.kind };
  }
  if (f.assignedTo) {
    // Việc của tôi = giao cho tôi | tôi hỗ trợ | chưa giao ai | giao cho nhóm có tôi (chưa có người cụ thể)
    where.push(`(t.AssignedTo = @A OR EXISTS (SELECT 1 FROM ProductionTaskHelpers h WHERE h.TaskId = t.Id AND h.UserName = @A) OR (t.AssignedTo IS NULL AND (t.AssignedGroupId IS NULL OR t.AssignedGroupId IN (
      SELECT m.GroupId FROM ProductionGroupMembers m JOIN Users u ON u.Id = m.UserId WHERE u.Username = @A OR u.FullName = @A))))`);
    params.A = { type: sql.NVarChar(100), value: f.assignedTo };
  }
  const q = String(f.q || '').trim().slice(0, 100);
  if (q) {
    // Không phân biệt hoa thường / dấu; thoát ký tự đặc biệt của LIKE
    const like = `%${q.replace(/[\[\]%_]/g, (c) => `[${c}]`)}%`;
    const ci = `${AI_LIKE} @Q`;
    const cols = ['t.Title', 't.Detail', 't.Code', 't.Items', 't.PartnerName', 't.PartnerPhone',
      'o.OrderCode', 'o.CustomerName', 'o.Phone', 'o.CakeMessage', 'o.Note', 'o.Items'];
    const conds = cols.map((c) => `${c} ${ci}`);
    conds.push(`EXISTS (SELECT 1 FROM ProductionTaskComments c WHERE c.TaskId = t.Id AND c.Kind = 'comment' AND c.Body ${ci})`);
    // Tên loại việc ("bánh đặt", "banh le", "huy hang"...)
    const nq = normalizeProductName(q);
    const kinds = TASK_KINDS.filter((k) => nq && normalizeProductName(TASK_KIND_LABELS[k]).includes(nq));
    if (kinds.length) conds.push(`t.Kind IN (${kinds.map((k) => `'${k}'`).join(',')})`);
    where.push(`(${conds.join(' OR ')})`);
    params.Q = { type: sql.NVarChar(210), value: like };
  }
  // So sánh theo giờ VN: DueAt/CreatedAt lưu UTC
  const dayExpr = `CAST(DATEADD(HOUR, 7, COALESCE(t.DueAt, t.CreatedAt)) AS DATE)`;
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) {
    where.push(`${dayExpr} >= @From`);
    params.From = { type: sql.Date, value: f.from };
  }
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) {
    where.push(`${dayExpr} <= @To`);
    params.To = { type: sql.Date, value: f.to };
  }
  const limit = Math.min(Math.max(Number(f.limit) || (status === 'board' || status === 'finished' ? 500 : 200), 1), 500);
  const rows = await executeQuery<any>(
    `${SELECT_TASK.replace('SELECT', `SELECT TOP ${limit}`)}
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY ${
       status === 'finished'
         ? 't.UpdatedAt DESC, t.Id DESC'
         : `CASE WHEN t.Status IN ('todo','doing') THEN 0 ELSE 1 END,
              CASE WHEN t.DueAt IS NULL THEN 1 ELSE 0 END, t.DueAt, t.Priority DESC, t.Id DESC`
     }`,
    params
  );
  const tasks = rows.map(mapTask);
  if (status !== 'finished') return tasks;
  const cut = Date.now() - finishedDays(f.days) * 86400_000;
  return tasks
    .filter((t) => t.FinishedAt && new Date(t.FinishedAt).getTime() >= cut)
    .sort((a, b) => String(b.FinishedAt).localeCompare(String(a.FinishedAt)));
}

const finishedDays = (d?: number) => Math.min(Math.max(Math.floor(Number(d) || 3), 1), 90);

function cleanItems(items: TaskItem[] | undefined) {
  return (items || [])
    .map((i) => ({
      name: String(i?.name || '').trim(),
      qty: Number(i?.qty) || 0,
      unit: String(i?.unit || '').trim().slice(0, 30) || undefined,
      note: String(i?.note || '').trim() || undefined,
      menuItemId: i?.menuItemId ? Number(i.menuItemId) : null,
      ...(i?.productId ? { productId: Number(i.productId) } : {}),
    }))
    .filter((i) => i.name && i.qty > 0);
}

export interface CreateTaskInput {
  kind?: TaskKind;
  /** Cửa hàng của việc (mặc định cửa hàng chính). Bánh làm cho cửa hàng ở xa → bếp nhập kho xưởng. Chuyển hàng: kho ĐẾN. */
  storeId?: number | null;
  /** Chuyển hàng: kho ĐI */
  fromStoreId?: number | null;
  /** Quy trình (Quản trị → Quy trình sản xuất). Không gửi = quy trình mặc định của loại việc (app cũ). */
  workflowId?: number | null;
  /** pickup | delivery */
  deliveryMethod?: string;
  title?: string;
  detail?: string;
  items?: TaskItem[];
  dueAt?: string | null;
  assignedTo?: string | null;
  /** Giao cho nhóm nhân sự (Quản trị → App Bếp: tab & nhóm) */
  assignedGroupId?: number | null;
  /** Người hỗ trợ (tổ / tầng bất kỳ) */
  helpers?: string[];
  priority?: number;
  /** Đơn sỉ / bánh đặt */
  customerName?: string;
  phone?: string;
  address?: string;
  /** Hủy hàng: 'expired' (hệ thống quét hàng hết hạn) | 'damaged' (mặc định — hàng hỏng chưa tới hạn). Lý do ghi ở `detail`. */
  wasteType?: string;
  /** Chỉ bánh đặt (tạo đơn chat + thẻ Trello như trên web) */
  cakeMessage?: string;
  accessories?: string;
  shippingFee?: number;
  deposit?: number;
}

/**
 * Bánh đặt lên tay trong app (khách gọi điện / đặt tại quầy, không qua chat):
 * tạo đơn chat (mã DHO, thẻ Trello, điểm khách hàng như web) → chuyển "Đã xác nhận" → tự sinh việc → đặt ưu tiên.
 */
async function createOrderTask(input: CreateTaskInput, user: string) {
  const customerName = String(input.customerName || '').trim();
  if (!customerName) throw new Error('Bánh đặt cần tên khách');
  const items = (input.items || [])
    .map((i: any) => ({
      menuItemId: i?.menuItemId ? Number(i.menuItemId) : null,
      name: String(i?.name || '').trim(),
      qty: Number(i?.qty) || 0,
      price: Math.max(0, Number(i?.price) || 0),
      note: i?.note,
    }))
    .filter((i) => i.name && i.qty > 0);
  if (!items.length) throw new Error('Bánh đặt cần ít nhất 1 bánh');
  const due = input.dueAt ? new Date(input.dueAt) : null;
  if (!due || isNaN(due.getTime())) throw new Error('Bánh đặt cần ngày giờ nhận');
  const workflow = await resolveWorkflowForKind('order', input.workflowId);
  const group = await parseGroupId(input.assignedGroupId); // kiểm tra TRƯỚC khi tạo đơn
  const { createChatOrder, updateChatOrderStatus } = await import('@/lib/chat/orders');
  const order = await createChatOrder(
    {
      customerName,
      phone: input.phone || '',
      address: input.address || '',
      deliveryMethod: input.deliveryMethod === 'delivery' ? 'delivery' : 'pickup',
      deliveryAt: due.toISOString(),
      items,
      shippingFee: Number(input.shippingFee) || 0,
      deposit: Number(input.deposit) || 0,
      note: input.detail || '',
      cakeMessage: input.cakeMessage || '',
      accessories: input.accessories ?? '',
      sendConfirmation: false,
      workflowId: workflow.Id,
    },
    user
  );
  await updateChatOrderStatus(order.id, 'confirmed', user); // → ensureTaskForOrder
  const taskId = await executeScalar<number>('SELECT Id FROM ProductionTasks WHERE ChatOrderId = @O', {
    O: { type: sql.Int, value: order.id },
  });
  if (!taskId) throw new Error(`Đã tạo đơn ${order.code} nhưng chưa sinh được việc — kiểm tra lại ở Đơn chat`);
  const priority = normalizePriority(input.priority ?? DEFAULT_PRIORITY);
  const assignedTo = String(input.assignedTo || '').trim() || null;
  if (priority !== DEFAULT_PRIORITY || assignedTo || group) {
    await executeNonQuery('UPDATE ProductionTasks SET Priority = @Pr, AssignedTo = @A, AssignedGroupId = @G WHERE Id = @Id', {
      Id: { type: sql.Int, value: taskId },
      Pr: { type: sql.TinyInt, value: priority },
      A: { type: sql.NVarChar(100), value: assignedTo },
      G: { type: sql.Int, value: group?.Id ?? null },
    });
    if (group) await logTaskEvent(taskId, user, `giao cho nhóm ${group.Name}`);
    // Thông báo "việc mới" đã gửi lúc sinh việc (chưa có ưu tiên / người làm) → gửi lại, cùng tag nên thay thông báo cũ
    if (priority >= 3) void notifyTask(taskId, 'urgent', user);
    else if (assignedTo || group) void notifyTask(taskId, 'assigned', user);
  }
  return getTask(taskId);
}

export const itemText = (i: TaskItem) => `${i.qty}${i.unit ? ' ' + i.unit : ''} ${i.name}`;

/** Bánh lẻ / bánh bán sẵn = làm cho cửa hàng: chỉ món trong Menu bán. */
const isStoreKind = (k: TaskKind) => k === 'retail' || k === 'ready';
/** Loại việc chỉ nhận món trong Menu bán (bánh lẻ, bánh bán sẵn, hủy hàng). */
const needsMenuItems = (k: TaskKind) => isStoreKind(k) || k === 'waste';

/**
 * Bánh lẻ / bánh bán sẵn: mọi món phải có trong Menu bán (đang bán) — tên + đơn vị tính lấy theo menu.
 * Món gõ tay khớp đúng tên menu (bỏ dấu) vẫn nhận; còn lại báo lỗi.
 */
async function requireMenuItems(items: TaskItem[]): Promise<TaskItem[]> {
  if (!items.length) throw new Error('Chọn ít nhất 1 món từ menu kèm số lượng');
  const resolved = await resolveMenuItemIds(items);
  const ids = Array.from(new Set(resolved.map((i) => i.menuItemId).filter((x): x is number => !!x)));
  const menu = new Map<number, { Name: string; Unit: string }>();
  if (ids.length) {
    const rows = await executeQuery<any>(
      `SELECT Id, Name, Unit FROM PosMenuItems WHERE IsActive = 1 AND Id IN (${ids.map((_, i) => '@M' + i).join(',')})`,
      Object.fromEntries(ids.map((id, i) => ['M' + i, { type: sql.Int, value: id }]))
    );
    for (const r of rows) menu.set(Number(r.Id), { Name: r.Name, Unit: r.Unit || '' });
  }
  const outside = resolved.filter((i) => !i.menuItemId || !menu.has(i.menuItemId)).map((i) => i.name);
  if (outside.length) throw new Error(`Chỉ được chọn món trong menu — không có: ${outside.join(', ')}`);
  return resolved.map((i) => {
    const m = menu.get(i.menuItemId!)!;
    return { ...i, name: m.Name, unit: m.Unit || undefined };
  });
}

/** Việc tạo tay: bánh lẻ, bánh bán sẵn, đơn sỉ (bánh đặt → createOrderTask). Luôn gắn 1 quy trình. */
/**
 * Bánh lẻ / bánh bán sẵn: MỖI VIỆC = 1 MÓN. Gửi nhiều món → tạo nhiều việc (kiểm tra hết các món trước, sai 1 món thì không tạo việc nào).
 * Loại khác: 1 việc như cũ.
 */
export async function createManualTasks(input: CreateTaskInput, user: string) {
  await ensureTaskSchema();
  const helpers = await parseHelpers(input.helpers); // kiểm tra TRƯỚC khi tạo việc
  const tasks = await createTasksOnly(input, user);
  if (!helpers?.length) return tasks;
  const out = [];
  for (const t of tasks) {
    if (t) await changeHelpers(t, helpers, user);
    out.push(t ? await getTask(t.Id) : t);
  }
  return out;
}

/** Đổi người hỗ trợ + nhật ký + báo người mới được gọi. Trả true nếu có thay đổi. `next` = undefined → giữ nguyên. */
async function changeHelpers(t: ProductionTask, next: string[] | undefined, user: string): Promise<boolean> {
  if (!next) return false;
  if (next.length === t.Helpers.length && next.every((n) => t.Helpers.includes(n))) return false;
  if (t.IsFinished || t.Status === 'cancelled') throw new Error('Việc đã xong, không đổi người hỗ trợ được');
  const { added, removed } = await saveHelpers(t.Id, t.Helpers, next, user);
  const text = [added.length ? `gọi hỗ trợ: ${added.join(', ')}` : '', removed.length ? `bỏ hỗ trợ: ${removed.join(', ')}` : '']
    .filter(Boolean)
    .join('; ');
  await logTaskEvent(t.Id, user, text);
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(t.Id), `${t.Code}: ${text}`);
  if (added.length) void notifyHelpers(t.Id, added, user);
  return true;
}

async function createTasksOnly(input: CreateTaskInput, user: string) {
  if (input.kind === 'retail' || input.kind === 'ready') {
    const items = await requireMenuItems(cleanItems(input.items));
    if (items.length > 1) {
      const out = [];
      for (const it of items) out.push(await createManualTask({ ...input, items: [it], title: '' }, user));
      return out;
    }
  }
  return [await createManualTask(input, user)];
}

export async function createManualTask(input: CreateTaskInput, user: string) {
  await ensureTaskSchema();
  if (input.kind === 'order') return createOrderTask(input, user);
  if (input.kind === 'waste') return createWasteTask(input, user);
  if (input.kind === 'material') return createMaterialTask(input, user);
  if (input.kind === 'stocktake')
    return createStocktakeTask({ shiftId: null, note: String(input.detail || '').trim(), storeId: Number(input.storeId) || MAIN_STORE_ID }, user);
  if (input.kind === 'transfer') return createTransferTask(input, user);
  const kind: TaskKind = input.kind === 'wholesale' || input.kind === 'ready' ? input.kind : 'retail';
  const workflow = await resolveWorkflowForKind(kind, input.workflowId);
  const group = await parseGroupId(input.assignedGroupId);
  const items = isStoreKind(kind)
    ? await requireMenuItems(cleanItems(input.items))
    : await resolveMenuItemIds(cleanItems(input.items));
  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  const due = dueAt && !isNaN(dueAt.getTime()) ? dueAt : null;
  if (isStoreKind(kind) && !due) throw new Error(`${TASK_KIND_LABELS[kind]} cần giờ hoàn thành`);
  const customerName = String(input.customerName || '').trim().slice(0, 255);
  const phone = String(input.phone || '').trim().slice(0, 30);
  const address = String(input.address || '').trim().slice(0, 500);

  let title = String(input.title || '').trim();
  if (kind === 'wholesale') {
    if (!customerName) throw new Error('Đơn sỉ cần tên khách / đơn vị đặt');
    if (!items.length) throw new Error('Đơn sỉ cần ít nhất 1 món kèm số lượng');
    if (!due) throw new Error('Đơn sỉ cần giờ trả hàng');
    title = title || `Sỉ · ${customerName}`;
  } else {
    title = title || items.map(itemText).join(', ');
    if (!title) throw new Error('Vui lòng nhập tên công việc hoặc ít nhất 1 món');
  }

  const id = await insertTask({
    kind,
    orderId: null,
    title: title.slice(0, 255),
    detail: String(input.detail || '').trim(),
    items,
    dueAt: due,
    assignedTo: String(input.assignedTo || '').trim() || null,
    assignedGroupId: group?.Id ?? null,
    priority: normalizePriority(input.priority ?? DEFAULT_PRIORITY),
    partner: kind === 'wholesale' ? { name: customerName, phone: phone || null, address: address || null } : null,
    fulfillment: input.deliveryMethod === 'delivery' ? 'delivery' : 'pickup',
    workflow,
    user,
    storeId: await activeStoreId(input.storeId),
  });
  const task = await getTask(id);
  await logAudit(
    user,
    user,
    'CREATE',
    'ProductionTasks',
    String(id),
    `Giao việc ${TASK_KIND_LABELS[kind]} ${task?.Code}: ${title} (ưu tiên ${PRIORITY_LABELS[task?.Priority ?? 1]}, quy trình "${workflow.Name}")`
  );
  await logTaskEvent(id, user, `đã tạo việc · quy trình "${workflow.Name}"${group ? ` · giao cho nhóm ${group.Name}` : ''}`);
  void notifyTask(id, 'new', user);
  return task;
}

/**
 * Việc Hủy hàng (1 việc / lần, nhiều món): hàng hỏng chưa tới hạn (tạo tay trên app, bắt buộc lý do) hoặc hàng hết hạn
 * (lib/production/wasteTasks.ts tự tạo buổi tối). Mặc định giao Tổ bán hàng, hạn = ngay bây giờ (hết hạn: tối nay).
 * Kho thành phẩm chỉ bị trừ khi làm bước giảm kho của quy trình → ghi sổ huỷ hàng.
 */
export async function createWasteTask(input: CreateTaskInput, user: string) {
  await ensureTaskSchema();
  const { ensureWasteSetup } = await import('./wasteTasks');
  await ensureWasteSetup(user);
  const storeId = await activeStoreId(input.storeId);
  // Hủy hàng do tổ bán hàng của CỬA HÀNG có hàng hủy làm
  const salesGroupId = await storeSalesGroupId(storeId, user);
  const wasteType = input.wasteType === 'expired' ? 'expired' : 'damaged';
  const workflow = await resolveWorkflowForKind('waste', input.workflowId);
  // Hết hạn (hệ thống quét kho): món có thể đã ngừng bán nhưng vẫn còn tồn → không bắt "đang bán"
  const items =
    wasteType === 'expired'
      ? (await resolveMenuItemIds(cleanItems(input.items))).filter((i) => i.menuItemId)
      : await requireMenuItems(cleanItems(input.items));
  if (!items.length) throw new Error('Chọn món cần hủy kèm số lượng');
  const reason = String(input.detail || '').trim();
  if (wasteType === 'damaged' && !reason) throw new Error('Ghi lý do hủy (vd: bánh bị móp, rơi vỡ, chảy kem...)');
  const group =
    (await parseGroupId(input.assignedGroupId)) ?? (salesGroupId ? await parseGroupId(salesGroupId).catch(() => null) : null);
  const dueAt = input.dueAt ? new Date(input.dueAt) : new Date();
  const title = (
    String(input.title || '').trim() ||
    `${wasteType === 'expired' ? 'Hủy hàng hết hạn' : 'Hủy hàng hỏng'} · ${items.map(itemText).join(', ')}`
  ).slice(0, 255);
  const id = await insertTask({
    kind: 'waste',
    orderId: null,
    title,
    detail: reason,
    items,
    dueAt: isNaN(dueAt.getTime()) ? new Date() : dueAt,
    assignedTo: String(input.assignedTo || '').trim() || null,
    assignedGroupId: group?.Id ?? null,
    priority: normalizePriority(input.priority ?? 2),
    fulfillment: null,
    workflow: withStepGroup(workflow, salesGroupId),
    user,
    storeId,
  });
  await executeNonQuery('UPDATE ProductionTasks SET WasteType = @W WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
    W: { type: sql.VarChar(20), value: wasteType },
  });
  const task = await getTask(id);
  await logAudit(
    user,
    user,
    'CREATE',
    'ProductionTasks',
    String(id),
    `Tạo việc hủy hàng ${wasteType === 'expired' ? 'hết hạn' : 'hỏng'} ${task?.Code}: ${items.map(itemText).join(', ')}${reason ? ` — ${firstLine(reason)}` : ''}`
  );
  await logTaskEvent(id, user, `đã tạo việc hủy hàng · quy trình "${workflow.Name}"${group ? ` · giao cho ${group.Name}` : ''}`);
  void notifyTask(id, 'new', user);
  return task;
}

/**
 * Chuyển hàng thành phẩm giữa 2 kho (xưởng → cửa hàng, cửa hàng → cửa hàng) — không giấy tờ, xem lib/production/transfers.ts.
 * StoreId = kho ĐẾN, FromStoreId = kho ĐI. Bước xuất giao tổ bán hàng kho đi, bước nhận giao tổ bán hàng kho đến.
 */
export async function createTransferTask(input: CreateTaskInput, user: string) {
  await ensureTaskSchema();
  const fromId = await activeStoreId(input.fromStoreId);
  const toId = await activeStoreId(input.storeId);
  if (fromId === toId) throw new Error('Kho đi và kho đến phải khác nhau');
  const [from, to] = await Promise.all([getStore(fromId), getStore(toId)]);
  if (to?.Kind === 'production') throw new Error('Chỉ chuyển hàng ĐẾN cửa hàng (không chuyển về xưởng)');
  const workflow = await resolveWorkflowForKind('transfer', input.workflowId);
  const items = await requireTransferItems(cleanItems(input.items));
  const steps = await transferStepGroups(workflow.Steps, fromId, toId, user);
  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  const due = dueAt && !isNaN(dueAt.getTime()) ? dueAt : null;
  const detail = String(input.detail || '').trim();
  const title = (
    String(input.title || '').trim() || `Chuyển hàng ${from?.Name} → ${to?.Name} · ${items.map(itemText).join(', ')}`
  ).slice(0, 255);
  const id = await insertTask({
    kind: 'transfer',
    orderId: null,
    title,
    detail,
    items,
    dueAt: due,
    assignedTo: String(input.assignedTo || '').trim() || null,
    assignedGroupId: null,
    priority: normalizePriority(input.priority ?? 1),
    fulfillment: null,
    workflow: { ...workflow, Steps: steps },
    user,
    storeId: toId,
    fromStoreId: fromId,
  });
  const task = await getTask(id);
  await logAudit(user, user, 'CREATE', 'ProductionTasks', String(id), `Tạo phiếu chuyển hàng ${task?.Code}: ${from?.Name} → ${to?.Name} · ${items.map(itemText).join(', ')}`);
  await logTaskEvent(id, user, `đã tạo phiếu chuyển hàng ${from?.Name} → ${to?.Name} · quy trình "${workflow.Name}"`);
  void notifyTask(id, 'new', user);
  return task;
}

/** Quản lý xử lý báo cáo lệch của phiếu chuyển hàng (ghi điều chỉnh kho + nhật ký việc). */
export async function resolveTransferTask(id: number, input: { shortage?: string; surplus?: string; note?: string }, user: string) {
  const { resolveTransferDiscrepancy } = await import('./transfers');
  const r = await resolveTransferDiscrepancy(id, input, user);
  await logTaskEvent(id, user, `đã xử lý báo cáo lệch: ${r.text}`);
  return getTask(id);
}

/**
 * Báo gọi nguyên liệu (bếp → kho NVL): 1 việc / lần gọi, nhiều NVL (chỉ NVL trong danh mục kho).
 * Bước kho do Tổ kho làm (thông báo cho tổ kho); bước cuối người gọi chụp ảnh + xác nhận số lượng → phiếu xuất kho chờ duyệt.
 */
export async function createMaterialTask(input: CreateTaskInput, user: string) {
  await ensureTaskSchema();
  const { ensureMaterialSetup, requireMaterialItems } = await import('./materialRequest');
  await ensureMaterialSetup(user);
  const workflow = await resolveWorkflowForKind('material', input.workflowId);
  const items = (await requireMaterialItems(cleanItems(input.items))).map((i) => ({ ...i, menuItemId: null }));
  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  const due = dueAt && !isNaN(dueAt.getTime()) ? dueAt : null;
  const detail = String(input.detail || '').trim();
  const title = (String(input.title || '').trim() || `Gọi NVL · ${items.map(itemText).join(', ')}`).slice(0, 255);
  const id = await insertTask({
    kind: 'material',
    orderId: null,
    title,
    detail,
    items,
    dueAt: due,
    assignedTo: null, // không giao cho người cụ thể: báo cả Tổ kho (tổ của bước)
    assignedGroupId: null,
    priority: normalizePriority(input.priority ?? DEFAULT_PRIORITY),
    fulfillment: null,
    workflow,
    user,
  });
  const task = await getTask(id);
  await logAudit(user, user, 'CREATE', 'ProductionTasks', String(id), `Báo gọi nguyên liệu ${task?.Code}: ${items.map(itemText).join(', ')}`);
  await logTaskEvent(id, user, `đã gọi nguyên liệu · quy trình "${workflow.Name}"`);
  void notifyTask(id, 'new', user);
  return task;
}

/** Quản lý lập lại phiếu xuất kho NVL khi lần tự lập bị lỗi (vd kỳ đã khoá sổ, NVL bị ngừng dùng). */
export async function retryMaterialInvoice(id: number, user: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if (t.Kind !== 'material') throw new Error('Chỉ áp dụng cho việc Gọi nguyên liệu');
  if (!t.IsFinished || t.Status === 'cancelled') throw new Error('Người nhận chưa xác nhận số lượng');
  if (t.InvoiceId && t.InvoiceStatus) throw new Error(`Đã có phiếu xuất ${t.InvoiceCode}`);
  const { createMaterialExportInvoice } = await import('./materialRequest');
  const receiver = t.StepLog.length ? t.StepLog[t.StepLog.length - 1].by : user;
  const r = await createMaterialExportInvoice(t, receiver);
  if (r.error) throw new Error(r.error);
  await logTaskEvent(id, user, `lập lại phiếu xuất kho ${r.code} (chờ kế toán duyệt)`);
  return getTask(id);
}

/** "kiểm 12 món: 10 khớp, 2 lệch (Bông lan 5 → 4, Su kem 3 → 4)" */
export function stocktakeSummary(items: TaskItem[]) {
  const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
  const counted = items.filter((i) => i.countedQty != null);
  const diff = counted.filter((i) => Number(i.countedQty) !== Number(i.qty));
  return (
    `kiểm ${counted.length} món: ${counted.length - diff.length} khớp` +
    (diff.length ? `, ${diff.length} lệch (${diff.map((i) => `${i.name} ${fmt(Number(i.qty))} → ${fmt(Number(i.countedQty))}`).join(', ')})` : '')
  );
}

/**
 * Kiểm kê thành phẩm (loại 'stocktake', xem lib/production/stocktake.ts). shiftId = ca POS vừa chốt (1 việc / ca);
 * null = quản lý tạo tay. Tồn theo dữ liệu chụp lúc tạo. Không có món theo dõi tồn → ca: bỏ qua (null), tạo tay: báo lỗi.
 */
export async function createStocktakeTask(input: { shiftId: number | null; note?: string; storeId?: number | null }, user: string) {
  await ensureTaskSchema();
  const { ensureStocktakeSetup, stocktakeLines } = await import('./stocktake');
  let shift: any = null;
  let storeId = await activeStoreId(input.storeId);
  if (input.shiftId) {
    const exists = await executeQuery<any>('SELECT Id FROM ProductionTasks WHERE ShiftId = @S', { S: { type: sql.Int, value: input.shiftId } });
    if (exists.length) return getTask(Number(exists[0].Id));
    [shift] = await executeQuery<any>('SELECT Id, ShiftCode, CashierName, ClosedBy, ClosedAt, StoreId FROM PosShifts WHERE Id = @S', {
      S: { type: sql.Int, value: input.shiftId },
    });
    if (!shift) throw new Error('Không tìm thấy ca bán hàng');
    storeId = Number(shift.StoreId) || MAIN_STORE_ID;
  }
  await ensureStocktakeSetup(user);
  const salesGroupId = await storeSalesGroupId(storeId, user);
  const items = await stocktakeLines(storeId);
  if (!items.length) {
    if (shift) return null;
    throw new Error('Chưa có món nào theo dõi tồn kho thành phẩm để kiểm kê');
  }
  const workflow = await resolveWorkflowForKind('stocktake', null);
  const group = salesGroupId ? await parseGroupId(salesGroupId).catch(() => null) : null;
  const closedAt = shift?.ClosedAt ? new Date(shift.ClosedAt) : null;
  // ClosedAt lưu GETDATE() (giờ VN) → driver trả như UTC: đọc theo UTC
  const hm = closedAt ? `${String(closedAt.getUTCHours()).padStart(2, '0')}:${String(closedAt.getUTCMinutes()).padStart(2, '0')} ${String(closedAt.getUTCDate()).padStart(2, '0')}/${String(closedAt.getUTCMonth() + 1).padStart(2, '0')}` : '';
  const title = (shift ? `Kiểm kê cuối ca ${shift.ShiftCode}` : 'Kiểm kê thành phẩm').slice(0, 255);
  const detail = [
    shift ? `Ca ${shift.ShiftCode}${shift.CashierName ? ` · thu ngân ${shift.CashierName}` : ''}${hm ? ` · chốt lúc ${hm}` : ''}${shift.ClosedBy ? ` bởi ${shift.ClosedBy}` : ''}` : '',
    `Số "Theo dữ liệu" = tồn kho thành phẩm lúc ${shift ? 'chốt ca' : 'tạo phiếu'}. Đếm thực tế từng món: khớp thì tick, lệch thì nhập số đếm được.`,
    String(input.note || '').trim(),
  ]
    .filter(Boolean)
    .join('\n');
  const id = await insertTask({
    kind: 'stocktake',
    orderId: null,
    title,
    detail,
    items,
    dueAt: new Date(),
    assignedTo: null,
    assignedGroupId: group?.Id ?? null,
    priority: 2,
    fulfillment: null,
    workflow: withStepGroup(workflow, salesGroupId),
    user,
    storeId,
  });
  if (shift) {
    try {
      await executeNonQuery('UPDATE ProductionTasks SET ShiftId = @S WHERE Id = @Id', {
        Id: { type: sql.Int, value: id },
        S: { type: sql.Int, value: shift.Id },
      });
    } catch (e: any) {
      const code = e?.number ?? e?.originalError?.info?.number;
      if (code === 2601 || code === 2627) {
        // Máy khác vừa tạo việc cho ca này → bỏ việc trùng
        await executeNonQuery('DELETE FROM ProductionTasks WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
        const [ex] = await executeQuery<any>('SELECT Id FROM ProductionTasks WHERE ShiftId = @S', { S: { type: sql.Int, value: shift.Id } });
        return ex ? getTask(Number(ex.Id)) : null;
      }
      throw e;
    }
  }
  const task = await getTask(id);
  await logAudit(user, user, 'CREATE', 'ProductionTasks', String(id), `Tạo việc kiểm kê ${task?.Code}: ${title} (${items.length} món)`);
  await logTaskEvent(id, user, `đã tạo phiếu kiểm kê ${items.length} món${group ? ` · giao cho ${group.Name}` : ''}`);
  void notifyTask(id, 'new', user);
  return task;
}

async function insertTask(t: {
  kind: TaskKind;
  orderId: number | null;
  title: string;
  detail: string;
  items: TaskItem[];
  dueAt: Date | null;
  assignedTo: string | null;
  assignedGroupId?: number | null;
  priority?: number;
  partner?: { name: string; phone: string | null; address: string | null } | null;
  fulfillment?: 'pickup' | 'delivery' | null;
  workflow: { Id: number; Name: string; Steps: WorkflowStep[] };
  user: string;
  /** Cửa hàng / kho của việc (mặc định cửa hàng chính). Chuyển hàng: kho đến */
  storeId?: number | null;
  fromStoreId?: number | null;
}): Promise<number> {
  // Checklist bắt buộc của các bước quy trình → checklist của việc
  const seedChecklist = checklistFromSteps(t.workflow.Steps || []);
  let code = await nextTaskCode();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const id = await executeScalar<number>(
        `INSERT INTO ProductionTasks (Code, Kind, ChatOrderId, Title, Detail, Items, DueAt, AssignedTo, Priority,
           PartnerName, PartnerPhone, PartnerAddress, Fulfillment, WorkflowId, WorkflowName, Steps, StepIndex, CreatedBy, AssignedGroupId,
           StoreId, FromStoreId, Checklist)
         OUTPUT INSERTED.Id VALUES (@Code, @K, @O, @T, @D, @I, @Due, @A, @Pr, @PN, @PP, @PA, @F, @W, @WN, @WS, -1, @U, @G, @Store, @FromStore, @CL)`,
        {
          CL: { type: sql.NVarChar(sql.MAX), value: seedChecklist.length ? JSON.stringify(seedChecklist) : null },
          Store: { type: sql.Int, value: Number(t.storeId) || MAIN_STORE_ID },
          FromStore: { type: sql.Int, value: t.fromStoreId ? Number(t.fromStoreId) : null },
          Code: { type: sql.VarChar(30), value: code },
          K: { type: sql.VarChar(20), value: t.kind },
          O: { type: sql.Int, value: t.orderId },
          T: { type: sql.NVarChar(255), value: t.title },
          D: { type: sql.NVarChar(sql.MAX), value: t.detail || null },
          I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(t.items) },
          Due: { type: sql.DateTime2, value: t.dueAt },
          A: { type: sql.NVarChar(100), value: t.assignedTo },
          G: { type: sql.Int, value: t.assignedGroupId ?? null },
          Pr: { type: sql.TinyInt, value: t.priority ?? DEFAULT_PRIORITY },
          PN: { type: sql.NVarChar(255), value: t.partner?.name || null },
          PP: { type: sql.NVarChar(30), value: t.partner?.phone || null },
          PA: { type: sql.NVarChar(500), value: t.partner?.address || null },
          F: { type: sql.VarChar(20), value: t.fulfillment || null },
          W: { type: sql.Int, value: t.workflow.Id },
          WN: { type: sql.NVarChar(150), value: t.workflow.Name.slice(0, 150) },
          WS: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(t.workflow.Steps) },
          U: { type: sql.NVarChar(100), value: t.user },
        }
      );
      if (!id) throw new Error('Không tạo được công việc');
      return id;
    } catch (e: any) {
      const n = e?.number ?? e?.originalError?.info?.number;
      if (n !== 2601 && n !== 2627) throw e;
      // Trùng việc của cùng 1 đơn (index UX_ProductionTasks_Order) → trả việc đã có
      if (t.orderId) {
        const existing = await executeScalar<number>('SELECT Id FROM ProductionTasks WHERE ChatOrderId = @O', {
          O: { type: sql.Int, value: t.orderId },
        });
        if (existing) return existing;
      }
      code = code.replace(/\d{3}$/, String(Math.floor(100 + Math.random() * 900)));
    }
  }
  throw new Error('Không tạo được mã công việc, thử lại');
}

/**
 * Bảo đảm đơn chat có 1 việc làm bánh (idempotent). Gọi khi đơn chuyển "Đã xác nhận"/"Đang làm".
 * Việc đã huỷ trước đó (đơn bị huỷ rồi mở lại) được mở lại về "Chưa làm".
 */
export async function ensureTaskForOrder(orderId: number, user: string, opts?: { priority?: number; groupId?: number | null }) {
  await ensureTaskSchema();
  const rows = await executeQuery<any>('SELECT * FROM ChatOrders WHERE Id = @Id', { Id: { type: sql.Int, value: orderId } });
  const o = rows[0];
  if (!o) return null;
  const existing = await executeQuery<any>('SELECT Id, Status FROM ProductionTasks WHERE ChatOrderId = @O', {
    O: { type: sql.Int, value: orderId },
  });
  if (existing[0]) {
    if (existing[0].Status === 'cancelled') {
      await executeNonQuery(
        `UPDATE ProductionTasks SET Status = 'todo', StepIndex = CASE WHEN Steps IS NULL THEN NULL ELSE -1 END, StepLog = NULL,
           StartedBy = NULL, StartedAt = NULL, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
        {
          Id: { type: sql.Int, value: existing[0].Id },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
      await logTaskEvent(Number(existing[0].Id), user, 'mở lại việc (đơn được mở lại)');
      void notifyTask(Number(existing[0].Id), 'new', user);
    }
    return Number(existing[0].Id);
  }
  const deliveryAt = o.DeliveryAt ? new Date(o.DeliveryAt) : null;
  // Quy trình chọn lúc tạo đơn (ChatOrders.WorkflowId); quy trình đó bị ngừng dùng → lấy mặc định
  const workflow = await resolveWorkflowForKind('order', o.WorkflowId || null).catch(() => resolveWorkflowForKind('order'));
  const id = await insertTask({
    kind: 'order',
    orderId,
    title: `${o.OrderCode} · ${o.CustomerName}`.slice(0, 255),
    detail: orderTaskDetail(o),
    items: await orderTaskItems(o),
    dueAt: deliveryAt,
    assignedTo: null,
    assignedGroupId: opts?.groupId ?? null,
    priority: opts?.priority != null ? Math.min(3, Math.max(0, Math.round(opts.priority))) : undefined,
    workflow,
    user,
  });
  await logAudit(user, user, 'CREATE', 'ProductionTasks', String(id), `Tự giao việc làm bánh cho đơn ${o.OrderCode} (quy trình "${workflow.Name}")`);
  await logTaskEvent(id, user, `đã lên đơn ${o.OrderCode} · quy trình "${workflow.Name}"`);
  void notifyTask(id, 'new', user);
  return id;
}

/** Nội dung việc bếp của 1 đơn chat (mẫu đơn của tiệm + ghi chú nội bộ). */
function orderTaskDetail(o: any) {
  const items = parseJson<any[]>(o.Items, []);
  const deliveryAt = o.DeliveryAt ? new Date(o.DeliveryAt) : null;
  const detail = buildOrderLines({
    customerName: o.CustomerName || '',
    phone: o.Phone || '',
    deliveryAt,
    deliveryMethod: o.DeliveryMethod || 'pickup',
    address: o.Address || '',
    items: items.map((i) => ({
      name: i.name,
      qty: Number(i.qty) || 0,
      price: Number(i.price) || 0,
      note: i.note,
      discount: Number(i.discount) || 0,
      discountPercent: Number(i.discountPercent) || 0,
    })),
    cakeMessage: o.CakeMessage || '',
    giftRecipient: o.GiftRecipient || '',
    giftPhone: o.GiftPhone || '',
    giftNote: o.GiftNote || '',
    shippingFee: Number(o.ShippingFee) || 0,
    discount: Number(o.Discount) || 0,
    pointsDiscount: Number(o.PointsDiscount) || 0,
    total: Number(o.Total) || 0,
    deposit: Number(o.Deposit) || 0,
    accessories: o.Accessories || '',
  }).join('\n');
  const internalNote = o.Note ? `\n\nGhi chú nội bộ: ${o.Note}` : '';
  return detail + internalNote;
}

function orderTaskItems(o: any) {
  const items = parseJson<any[]>(o.Items, []);
  return resolveMenuItemIds(cleanItems(items.map((i) => ({ name: i.name, qty: i.qty, note: i.note, menuItemId: i.menuItemId }))));
}

/** Đơn chat bị huỷ → huỷ việc chưa xong (hoàn phát sinh kho thành phẩm của việc nếu có). */
export async function cancelTaskForOrder(orderId: number, user: string) {
  await ensureTaskSchema();
  const r = await executeQuery<any>(
    `UPDATE ProductionTasks SET Status = 'cancelled', UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     OUTPUT INSERTED.Id WHERE ChatOrderId = @O AND Status IN ('todo','doing')`,
    { O: { type: sql.Int, value: orderId }, U: { type: sql.NVarChar(100), value: user } }
  );
  for (const x of r) {
    const n = await reverseTaskStock(Number(x.Id)).catch(() => 0);
    await removeUnitsOfTask(Number(x.Id), user).catch(() => 0);
    await removePendingLabelJobs(Number(x.Id));
    await logTaskEvent(Number(x.Id), user, `huỷ việc (đơn bị huỷ)${n ? ' — hoàn phát sinh kho thành phẩm' : ''}`);
  }
}

/**
 * Đơn chat chuyển "Hoàn thành" ở web → việc đã qua bước bếp làm xong được đưa tới bước CUỐI của quy trình
 * (ghi kho cho các bước còn lại, không đòi ảnh). Việc chưa xong giữ nguyên.
 */
export async function deliverTaskForOrder(orderId: number, user: string) {
  await ensureTaskSchema();
  const id = await executeScalar<number>('SELECT Id FROM ProductionTasks WHERE ChatOrderId = @O', { O: { type: sql.Int, value: orderId } });
  if (!id) return;
  const t = await getTask(Number(id));
  if (!t || t.Status === 'cancelled' || t.IsFinished || (PHASE_RANK[t.Status] ?? 0) < PHASE_RANK.done) return;
  await moveToStep(t, t.Steps.length - 1, { user, forced: true, note: 'đơn chat chuyển "Hoàn thành"' });
}

/** Đơn của khách đã thanh toán đủ: chuyển khoản đã về (PaidAt) hoặc đã cọc ≥ tổng tiền. */
function isOrderPaid(t: ProductionTask) {
  const o = t.Order;
  if (!o) return false;
  return !!o.PaidAt || (o.Total > 0 && o.Deposit >= o.Total);
}

/**
 * Bánh đặt gắn đơn khách (Bánh đặt / Đơn web), CHỈ đơn đi ship: khách đã chuyển khoản đủ và việc chỉ còn bước CUỐI ("Đã giao khách")
 * → hệ thống tự làm bước cuối, nhân viên không cần bấm xác nhận. Bước tuỳ chọn còn lại phía trước KHÔNG bị bỏ qua
 * (có thể có checklist) — phải làm xong mới tới lượt tự hoàn thành. Gọi sau mỗi lần qua bước và khi tiền về.
 * Không ném lỗi. Trả true nếu đã tự hoàn thành.
 */
export async function autoFinishPaidOrderTask(taskId: number, by: string): Promise<boolean> {
  try {
    const t = await getTask(taskId);
    if (!t || t.Kind !== 'order' || !t.ChatOrderId || t.Status === 'cancelled' || t.IsFinished) return false;
    // Chỉ đơn đi ship: đơn lấy tại cửa hàng vẫn để nhân viên bấm "Đã giao khách" khi khách tới lấy
    if (t.DeliveryMethod !== 'delivery') return false;
    if (t.OrderStatus === 'cancelled' || !isOrderPaid(t)) return false;
    const lastIdx = lastApplicableIndex(t.Steps);
    const remaining = t.Steps.map((s, i) => ({ s, i })).filter(({ s, i }) => i > t.StepIndex && !s.notApplicable);
    if (remaining.length !== 1 || remaining[0].i !== lastIdx || t.Steps[lastIdx].phase !== 'delivered') return false;
    const final = t.Steps[lastIdx];
    const sys = 'Hệ thống (đã chuyển khoản)';
    // Tích sẵn checklist của bước cuối (vd "Kiểm tra đã nhận tiền của khách hàng") — tiền đã về tài khoản
    if (t.Checklist.some((c) => c.stepKey === final.key && !c.done)) {
      const at = new Date().toISOString();
      const cl = t.Checklist.map((c) => (c.stepKey === final.key && !c.done ? { ...c, done: true, doneBy: sys, doneAt: at } : c));
      await executeNonQuery('UPDATE ProductionTasks SET Checklist = @C WHERE Id = @Id', {
        Id: { type: sql.Int, value: t.Id },
        C: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(cl) },
      });
    }
    const again = await getTask(taskId);
    if (!again || again.Status === 'cancelled' || again.IsFinished) return !!again?.IsFinished;
    await moveToStep(again, lastIdx, { user: sys, forced: true, note: 'khách đã chuyển khoản đủ — tự hoàn thành' });
    // Đơn chat → "Hoàn thành" (tích điểm khách); việc đã xong nên deliverTaskForOrder không chạy lại
    if (t.OrderStatus !== 'done') {
      const { updateChatOrderStatus } = await import('@/lib/chat/orders');
      await updateChatOrderStatus(t.ChatOrderId, 'done', sys);
    }
    emitChat({ type: 'order', orderId: t.ChatOrderId });
    return true;
  } catch (e) {
    console.error('[production] tự hoàn thành đơn đã thanh toán lỗi', e);
    return false;
  }
}

/**
 * Hãng vận chuyển (Ahamove / Lalamove) báo giao thành công → đưa việc tới bước CUỐI (không đòi ảnh, ghi kho các bước
 * còn lại như "Hoàn thành" đơn chat). Bánh đặt: đơn chat → "Hoàn thành" (tích điểm), việc chạy theo deliverTaskForOrder.
 * Trả true nếu việc được đưa tới bước cuối. Không làm gì với việc đã huỷ / đã xong.
 */
export async function finishTaskByCarrier(taskId: number, user: string, note: string) {
  await ensureTaskSchema();
  const t = await getTask(taskId);
  if (!t || t.Status === 'cancelled' || t.IsFinished) return false;
  if (t.ChatOrderId && t.OrderStatus !== 'done' && t.OrderStatus !== 'cancelled') {
    const { updateChatOrderStatus } = await import('@/lib/chat/orders');
    await updateChatOrderStatus(t.ChatOrderId, 'done', user);
  }
  const again = await getTask(taskId);
  if (!again || again.Status === 'cancelled' || again.IsFinished) return !!again?.IsFinished;
  await moveToStep(again, lastApplicableIndex(again.Steps), { user, forced: true, note });
  return true;
}

/** Nhận việc / bắt đầu làm (API cũ) = bước kế tiếp có trạng thái "Đang làm". */
export async function startTask(id: number, user: string, canActor?: (a: StepActor) => boolean) {
  const r = await advanceTask(id, { phase: 'doing', canActor }, user, '');
  return r.task;
}

export interface UpdateTaskPatch {
  assignedTo?: string | null;
  /** null / 0 = bỏ nhóm */
  assignedGroupId?: number | null;
  /** Danh sách người hỗ trợ MỚI (không gửi = giữ nguyên, [] = bỏ hết) */
  helpers?: string[];
  dueAt?: string | null;
  title?: string;
  detail?: string;
  priority?: number;
}

export async function updateTask(id: number, patch: UpdateTaskPatch, user: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  const sets: string[] = [];
  const params: Record<string, { type: any; value: any }> = {
    Id: { type: sql.Int, value: id },
    U: { type: sql.NVarChar(100), value: user },
  };
  const changes: string[] = [];
  if (patch.priority !== undefined) {
    const p = normalizePriority(patch.priority);
    if (p !== t.Priority) {
      sets.push('Priority = @Pr');
      params.Pr = { type: sql.TinyInt, value: p };
      changes.push(`ưu tiên ${PRIORITY_LABELS[t.Priority] ?? t.Priority} → ${PRIORITY_LABELS[p]}`);
    }
  }
  if (patch.assignedTo !== undefined) {
    const a = String(patch.assignedTo || '').trim() || null;
    sets.push('AssignedTo = @A');
    params.A = { type: sql.NVarChar(100), value: a };
    if (a !== t.AssignedTo) changes.push(a ? `giao cho ${a}` : 'bỏ người làm');
  }
  const group = await parseGroupId(patch.assignedGroupId);
  if (group !== undefined && (group?.Id ?? null) !== t.AssignedGroupId) {
    sets.push('AssignedGroupId = @G');
    params.G = { type: sql.Int, value: group?.Id ?? null };
    changes.push(group ? `giao cho nhóm ${group.Name}` : `bỏ nhóm ${t.AssignedGroupName || ''}`.trim());
  }
  if (patch.dueAt !== undefined) {
    const d = patch.dueAt ? new Date(patch.dueAt) : null;
    const due = d && !isNaN(d.getTime()) ? d : null;
    sets.push('DueAt = @Due');
    params.Due = { type: sql.DateTime2, value: due };
    if ((due?.getTime() ?? null) !== (t.DueAt ? new Date(t.DueAt).getTime() : null)) {
      changes.push(due ? `đổi hạn sang ${fmtPickupTime(due)}` : 'bỏ hạn');
    }
  }
  if (patch.title !== undefined && t.Kind !== 'order') {
    const title = String(patch.title).trim();
    if (!title) throw new Error('Tên công việc không được trống');
    sets.push('Title = @T');
    params.T = { type: sql.NVarChar(255), value: title.slice(0, 255) };
  }
  if (patch.detail !== undefined && t.Kind !== 'order') {
    sets.push('Detail = @D');
    params.D = { type: sql.NVarChar(sql.MAX), value: String(patch.detail).trim() || null };
  }
  const helpersChanged = await changeHelpers(t, await parseHelpers(patch.helpers), user);
  if (!sets.length) return helpersChanged ? getTask(id) : t;
  await executeNonQuery(
    `UPDATE ProductionTasks SET ${sets.join(', ')}, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME(), EditedBy = @U, EditedAt = SYSUTCDATETIME() WHERE Id = @Id`,
    params
  );
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(id), `Sửa công việc ${t.Code}${changes.length ? ': ' + changes.join('; ') : ''}`);
  await logTaskEvent(id, user, changes.length ? changes.join('; ') : 'sửa nội dung việc');
  const open = t.Status === 'todo' || t.Status === 'doing';
  const newAssignee = params.A?.value as string | null | undefined;
  if (open && ((newAssignee && newAssignee !== t.AssignedTo) || (group && group.Id !== t.AssignedGroupId))) {
    void notifyTask(id, 'assigned', user);
  } else if (open && params.Pr && params.Pr.value === 3) {
    // Vừa nâng lên GẤP → báo lại cho bếp
    void notifyTask(id, 'urgent', user);
  }
  return getTask(id);
}

export interface EditTaskInput extends UpdateTaskPatch {
  workflowId?: number | null;
  items?: (TaskItem & { price?: number })[];
  customerName?: string;
  phone?: string;
  address?: string;
  deliveryMethod?: string;
  /** Chỉ bánh đặt (sửa vào đơn chat) */
  cakeMessage?: string;
  accessories?: string;
  shippingFee?: number;
  deposit?: number;
}

const itemsSummary = (items: TaskItem[]) => items.map(itemText).join(', ') || '(trống)';

/** Đã làm bước có tính kho thành phẩm → không đổi sản phẩm / quy trình nữa (kho đã ghi theo danh sách cũ). */
function stockAlreadyApplied(t: ProductionTask) {
  return t.HasStepSnapshot && t.Steps.slice(0, t.StepIndex + 1).some((s) => s.stock && s.stock !== 'none');
}

/**
 * Quản lý sửa toàn bộ thông tin việc (app Bếp: màn "Sửa việc"). Bánh đặt sửa vào đơn chat rồi đồng bộ lại việc.
 * - Sản phẩm: không sửa được sau khi đã làm bước có tính kho thành phẩm.
 * - Quy trình: chỉ đổi được khi CHƯA làm bước nào.
 * Mọi thay đổi ghi nhật ký việc dạng "trường: cũ → mới" + AuditLog; cột EditedBy/EditedAt = người sửa lần cuối.
 */
export async function editTask(id: number, input: EditTaskInput, user: string) {
  await ensureTaskSchema();
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if (t.Status === 'cancelled') throw new Error('Việc đã huỷ, không sửa được');
  if (t.Kind === 'material') throw new Error('Phiếu gọi nguyên liệu không sửa được — huỷ và gọi lại');
  if (t.Kind === 'stocktake') throw new Error('Phiếu kiểm kê không sửa được');
  if (t.Kind === 'transfer') throw new Error('Phiếu chuyển hàng không sửa được — huỷ và tạo lại (khi chưa xuất hàng)');
  const changes: string[] = [];
  const sets: string[] = [];
  const params: Record<string, { type: any; value: any }> = {
    Id: { type: sql.Int, value: id },
    U: { type: sql.NVarChar(100), value: user },
  };

  // ── Quy trình ──
  let workflow: { Id: number; Name: string; Steps: WorkflowStep[] } | null = null;
  if (input.workflowId && Number(input.workflowId) !== t.WorkflowId) {
    if (t.StepIndex >= 0 || t.StepLog.length) {
      throw new Error('Việc đã bắt đầu làm theo quy trình cũ — hoàn tác hết các bước rồi mới đổi quy trình');
    }
    workflow = await resolveWorkflowForKind(t.Kind, Number(input.workflowId));
    sets.push('WorkflowId = @W', 'WorkflowName = @WN', 'Steps = @WS', 'StepIndex = -1', 'StepLog = NULL');
    params.W = { type: sql.Int, value: workflow.Id };
    params.WN = { type: sql.NVarChar(150), value: workflow.Name.slice(0, 150) };
    params.WS = { type: sql.NVarChar(sql.MAX), value: JSON.stringify(workflow.Steps) };
    // Đổi quy trình: bỏ mục bắt buộc của quy trình cũ, chép mục của quy trình mới (giữ mục tự thêm)
    const cl = [...t.Checklist.filter((c) => !c.stepKey), ...checklistFromSteps(workflow.Steps)].slice(0, MAX_CHECKLIST);
    sets.push('Checklist = @CL');
    params.CL = { type: sql.NVarChar(sql.MAX), value: cl.length ? JSON.stringify(cl) : null };
    changes.push(`quy trình: ${t.WorkflowName || '(mặc định)'} → ${workflow.Name}`);
  }

  const itemsChanging = input.items !== undefined;
  if (itemsChanging && stockAlreadyApplied(t)) {
    const a = itemsSummary(t.Items);
    const b = itemsSummary(cleanItems(input.items));
    if (a !== b) throw new Error('Đã làm bước có tính kho thành phẩm — không đổi sản phẩm được nữa (hoàn tác bước đó trước)');
  }

  if (t.Kind === 'order' && t.ChatOrderId) {
    // ── Bánh đặt: sửa đơn chat, rồi dựng lại tiêu đề / nội dung / sản phẩm / hạn của việc từ đơn ──
    const { updateChatOrderInfo } = await import('@/lib/chat/orders');
    const r = await updateChatOrderInfo(
      t.ChatOrderId,
      {
        customerName: input.customerName,
        phone: input.phone,
        address: input.address,
        deliveryMethod: input.deliveryMethod,
        deliveryAt: input.dueAt,
        items: input.items?.map((i) => ({
          menuItemId: i.menuItemId ?? null,
          name: i.name,
          qty: i.qty,
          price: Number(i.price) || 0,
          note: i.note,
        })),
        shippingFee: input.shippingFee,
        deposit: input.deposit,
        note: input.detail,
        cakeMessage: input.cakeMessage,
        accessories: input.accessories,
        workflowId: workflow?.Id,
      },
      user
    );
    changes.push(...r.changes);
    const o = r.order;
    sets.push('Title = @T', 'Detail = @D', 'Items = @I', 'DueAt = @Due');
    params.T = { type: sql.NVarChar(255), value: `${o.OrderCode} · ${o.CustomerName}`.slice(0, 255) };
    params.D = { type: sql.NVarChar(sql.MAX), value: orderTaskDetail(o) };
    params.I = { type: sql.NVarChar(sql.MAX), value: JSON.stringify(await orderTaskItems(o)) };
    params.Due = { type: sql.DateTime2, value: o.DeliveryAt ? new Date(o.DeliveryAt) : null };
  } else {
    // ── Việc tạo tay ──
    let items = t.Items;
    if (itemsChanging) {
      items = needsMenuItems(t.Kind)
        ? await requireMenuItems(cleanItems(input.items))
        : await resolveMenuItemIds(cleanItems(input.items));
      if (isStoreKind(t.Kind) && items.length > 1) throw new Error('Mỗi việc chỉ 1 món — món khác hãy tạo việc mới');
      if (t.Kind === 'wholesale' && !items.length) throw new Error('Đơn sỉ cần ít nhất 1 món kèm số lượng');
      const a = itemsSummary(t.Items);
      const b = itemsSummary(items);
      if (a !== b) {
        sets.push('Items = @I');
        params.I = { type: sql.NVarChar(sql.MAX), value: JSON.stringify(items) };
        changes.push(`sản phẩm: ${a} → ${b}`);
      }
    }
    if (input.title !== undefined) {
      // Để trống → như lúc tạo: đơn sỉ "Sỉ · <khách>", còn lại lấy theo danh sách món
      const title = String(input.title).trim();
      const next = (
        title ||
        (t.Kind === 'wholesale' ? `Sỉ · ${String(input.customerName ?? t.CustomerName ?? '').trim()}` : items.map(itemText).join(', '))
      ).slice(0, 255);
      if (!next) throw new Error('Vui lòng nhập tên công việc hoặc ít nhất 1 món');
      if (next !== t.Title) {
        sets.push('Title = @T');
        params.T = { type: sql.NVarChar(255), value: next };
        changes.push(`tên việc: ${t.Title} → ${next}`);
      }
    }
    if (input.detail !== undefined) {
      const d = String(input.detail).trim();
      if (d !== (t.Detail || '')) {
        sets.push('Detail = @D');
        params.D = { type: sql.NVarChar(sql.MAX), value: d || null };
        changes.push('sửa ghi chú');
      }
    }
    if (t.Kind === 'wholesale') {
      const field = (key: 'customerName' | 'phone' | 'address', col: string, p: string, old: string | null, label: string, max: number) => {
        if (input[key] === undefined) return;
        const v = String(input[key] || '').trim().slice(0, max);
        if (key === 'customerName' && !v) throw new Error('Đơn sỉ cần tên khách / đơn vị đặt');
        if (v !== (old || '')) {
          sets.push(`${col} = @${p}`);
          params[p] = { type: sql.NVarChar(max), value: v || null };
          changes.push(`${label}: ${old || '(trống)'} → ${v || '(trống)'}`);
        }
      };
      field('customerName', 'PartnerName', 'PN', t.CustomerName, 'khách', 255);
      field('phone', 'PartnerPhone', 'PP', t.Phone, 'SĐT', 30);
      field('address', 'PartnerAddress', 'PA', t.Address, 'địa chỉ', 500);
    }
    if (input.deliveryMethod !== undefined && t.Kind !== 'retail' && t.Kind !== 'ready') {
      const m = input.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
      if (m !== t.DeliveryMethod) {
        sets.push('Fulfillment = @F');
        params.F = { type: sql.VarChar(20), value: m };
        changes.push(`hình thức nhận: ${m === 'delivery' ? 'lấy tại CH → đi ship' : 'đi ship → lấy tại CH'}`);
      }
    }
    if (input.dueAt !== undefined) {
      const d = input.dueAt ? new Date(input.dueAt) : null;
      const due = d && !isNaN(d.getTime()) ? d : null;
      if (!due && t.Kind === 'wholesale') throw new Error('Đơn sỉ cần giờ trả hàng');
      if ((due?.getTime() ?? null) !== (t.DueAt ? new Date(t.DueAt).getTime() : null)) {
        sets.push('DueAt = @Due');
        params.Due = { type: sql.DateTime2, value: due };
        changes.push(due ? `hạn: ${t.DueAt ? fmtPickupTime(new Date(t.DueAt)) : '(chưa hẹn)'} → ${fmtPickupTime(due)}` : 'bỏ hạn');
      }
    }
  }

  // ── Chung: ưu tiên, người làm ──
  if (input.priority !== undefined) {
    const p = normalizePriority(input.priority);
    if (p !== t.Priority) {
      sets.push('Priority = @Pr');
      params.Pr = { type: sql.TinyInt, value: p };
      changes.push(`ưu tiên: ${PRIORITY_LABELS[t.Priority] ?? t.Priority} → ${PRIORITY_LABELS[p]}`);
    }
  }
  let newAssignee: string | null | undefined;
  if (input.assignedTo !== undefined) {
    const a = String(input.assignedTo || '').trim() || null;
    if (a !== t.AssignedTo) {
      sets.push('AssignedTo = @A');
      params.A = { type: sql.NVarChar(100), value: a };
      changes.push(a ? `người làm: ${t.AssignedTo || '(chưa giao)'} → ${a}` : `bỏ người làm (${t.AssignedTo})`);
      newAssignee = a;
    }
  }
  const group = await parseGroupId(input.assignedGroupId);
  let newGroup = false;
  if (group !== undefined && (group?.Id ?? null) !== t.AssignedGroupId) {
    sets.push('AssignedGroupId = @G');
    params.G = { type: sql.Int, value: group?.Id ?? null };
    changes.push(group ? `nhóm: ${t.AssignedGroupName || '(chưa giao)'} → ${group.Name}` : `bỏ nhóm ${t.AssignedGroupName || ''}`.trim());
    newGroup = !!group;
  }

  const helpersChanged = await changeHelpers(t, await parseHelpers(input.helpers), user);
  if (!changes.length) return helpersChanged ? getTask(id) : t;
  await executeNonQuery(
    `UPDATE ProductionTasks SET ${sets.join(', ')}, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME(), EditedBy = @U, EditedAt = SYSUTCDATETIME()
     WHERE Id = @Id`,
    params
  );
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(id), `Sửa công việc ${t.Code}: ${changes.join('; ')}`.slice(0, 4000));
  await logTaskEvent(id, user, `sửa thông tin:\n• ${changes.join('\n• ')}`);
  const open = t.Status === 'todo' || t.Status === 'doing';
  if (open) {
    if (newAssignee || newGroup) void notifyTask(id, 'assigned', user);
    else if (params.Pr?.value === 3) void notifyTask(id, 'urgent', user);
    else if (params.I || params.Due || params.W) void notifyTask(id, 'changed', user);
  }
  if (t.ChatOrderId) emitChat({ type: 'order', orderId: t.ChatOrderId });
  return getTask(id);
}

export async function cancelTask(id: number, user: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if (t.Kind === 'order') throw new Error('Việc của bánh đặt tự huỷ theo đơn — hãy huỷ đơn ở mục Đơn chat');
  if (t.Status !== 'todo' && t.Status !== 'doing') throw new Error(`Việc đang "${TASK_STATUS_LABELS[t.Status]}", không huỷ được`);
  await executeNonQuery(`UPDATE ProductionTasks SET Status = 'cancelled', UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
    Id: { type: sql.Int, value: id },
    U: { type: sql.NVarChar(100), value: user },
  });
  const reversed = await reverseTaskStock(id).catch(() => 0);
  await removeUnitsOfTask(id, user).catch(() => 0);
  await removePendingLabelJobs(id);
  if (t.Kind === 'transfer') await undoTransferDispatch(t, user).catch(() => 0);
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(id), `Huỷ công việc ${t.Code}`);
  await logTaskEvent(id, user, `huỷ việc${reversed ? ' — hoàn phát sinh kho thành phẩm' : ''}`);
  return getTask(id);
}

function customerPhotoMessage(t: ProductionTask, deliveryAt: Date | null, step?: WorkflowStep | null) {
  const when = fmtPickupTime(deliveryAt);
  const code = t.OrderCode || t.Code;
  if (step?.onlyDelivery || step?.phase === 'delivered') {
    return `Chum Chum gửi bạn ảnh đơn ${code} lúc giao nhé. Nhận hàng có gì chưa ổn bạn nhắn tiệm luôn ạ.`;
  }
  if (t.Kind === 'wholesale') {
    return `Hàng đơn ${code} xong rồi ạ${when ? `, tiệm giao lúc ${when}` : ''}. Bạn xem giúp tiệm đủ hàng chưa nhé.`;
  }
  return `Bánh đơn ${code} xong rồi ạ${when ? `, hẹn bạn ${when}` : ''}. Bạn xem bánh đúng ý chưa, cần sửa gì nhắn tiệm nhé.`;
}

/**
 * Gửi ảnh cho khách: hội thoại chat của đơn → không có thì Zalo theo SĐT khách (Zalo OA đã quan tâm / Zalo cá nhân tìm theo số).
 * Trả lỗi (string) thay vì ném để không làm hỏng việc hoàn thành bước.
 */
async function notifyCustomer(
  t: ProductionTask,
  stored: StoredFile[],
  user: string,
  origin: string,
  withTrello = true,
  step?: WorkflowStep | null
): Promise<string | null> {
  let threadId: number | null = null;
  let deliveryAt: Date | null = t.DueAt ? new Date(t.DueAt) : null;
  if (t.ChatOrderId) {
    const rows = await executeQuery<any>('SELECT ThreadId, DeliveryAt, TrelloCardId FROM ChatOrders WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.ChatOrderId },
    });
    const o = rows[0];
    if (!o) return 'Không tìm thấy đơn';
    if (withTrello && o.TrelloCardId) {
      const links = stored.map((f, i) => `[Ảnh ${i + 1}](${origin}${f.path})`).join(' · ');
      addTrelloComment(o.TrelloCardId, `${step?.label || 'Bánh đã làm xong'} (${user}): ${links}`);
    }
    threadId = o.ThreadId ? Number(o.ThreadId) : null;
    if (o.DeliveryAt) deliveryAt = new Date(o.DeliveryAt);
  }
  try {
    const r = await sendPhotosToCustomer({ threadId, phone: t.Phone }, stored, customerPhotoMessage(t, deliveryAt, step), user, origin);
    if (r.via !== 'thread') {
      await logTaskEvent(
        t.Id,
        user,
        `gửi ảnh cho khách qua Zalo${r.accountName ? ` "${r.accountName}"` : ''} — SĐT ${t.Phone || '?'}${r.via === 'zalo_find' ? ' (tìm theo số)' : ''}`
      );
    }
    return null;
  } catch (e: any) {
    return String(e?.message || e).slice(0, 500);
  }
}

async function saveNotifyResult(id: number, error: string | null) {
  await executeNonQuery(
    `UPDATE ProductionTasks SET NotifyError = @E,
       CustomerNotifiedAt = CASE WHEN @E IS NULL THEN SYSUTCDATETIME() ELSE CustomerNotifiedAt END
     WHERE Id = @Id`,
    { Id: { type: sql.Int, value: id }, E: { type: sql.NVarChar(500), value: error } }
  );
}

export interface PhotoUpload {
  data: Buffer;
  name: string;
  mime?: string;
}

/**
 * Hoàn thành việc (API cũ "complete") = bước kế tiếp có trạng thái "Đã xong" (vd "Gato đã xong").
 * Ảnh bắt buộc hay không do quy trình quyết định. Bánh đặt: bước có "gửi khách" → ảnh tự gửi vào hội thoại.
 */
export async function completeTask(id: number, photos: PhotoUpload[], user: string, origin: string, canActor?: (a: StepActor) => boolean) {
  const r = await advanceTask(id, { phase: 'done', photos, canActor }, user, origin);
  return { task: r.task, notifyError: r.notifyError, stockWarnings: r.stockWarnings };
}

/** Bước gửi khách đã làm gần nhất (để soạn đúng lời nhắn khi gửi lại). */
function lastNotifyStep(t: ProductionTask): WorkflowStep | null {
  for (let i = Math.min(t.StepIndex, t.Steps.length - 1); i >= 0; i--) {
    if (t.Steps[i].notifyCustomer && !t.Steps[i].notApplicable) return t.Steps[i];
  }
  return null;
}

/** Gửi lại ảnh cho khách khi lần trước lỗi (vd tài khoản Zalo mất kết nối). */
export async function resendCustomerPhotos(id: number, user: string, origin: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if ((t.Kind !== 'order' && t.Kind !== 'wholesale') || !['done', 'received', 'delivered'].includes(t.Status)) {
    throw new Error('Chỉ gửi lại được với bánh đặt / đơn sỉ đã hoàn thành');
  }
  const stored: StoredFile[] = [];
  for (const p of t.Photos) {
    const f = await readUpload(p.id);
    if (!f) continue;
    const ext = extOf(p.id);
    const dim = imageSize(f.data);
    stored.push({
      id: p.id,
      name: p.name,
      ext,
      mime: mimeOfExt(ext),
      size: f.data.length,
      kind: kindOf(f.mime, ext),
      data: f.data,
      width: dim?.width,
      height: dim?.height,
      path: p.url,
    });
  }
  if (!stored.length) throw new Error('Không còn tệp ảnh trên server');
  const err = await notifyCustomer(t, stored, user, origin, false, lastNotifyStep(t));
  await saveNotifyResult(id, err);
  if (err) throw new Error(err);
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(id), `Gửi lại ảnh bánh ${t.Code} cho khách`);
  await logTaskEvent(id, user, 'gửi lại ảnh bánh cho khách');
  return getTask(id);
}

// ───────────────────────── Chuyển bước theo quy trình ─────────────────────────

export interface AdvanceOptions {
  /** Bước muốn tới (phải nằm trong NextSteps). Không gửi = bước kế tiếp. */
  stepKey?: string;
  /** Tương thích API cũ start/complete/receive/deliver: bước kế tiếp có trạng thái này */
  phase?: StepPhase;
  photos?: PhotoUpload[];
  note?: string;
  /**
   * Bước "chụp từng chiếc" mà ảnh ít hơn số bánh: bàn giao TRƯỚC số chiếc đã chụp.
   * Phần còn lại tách thành 1 việc mới ở đúng bước đang chờ (làm tiếp sau). Không gửi = bắt buộc đủ ảnh như cũ.
   */
  partial?: boolean;
  /** Gọi nguyên liệu — bước xác nhận: số lượng THỰC NHẬN từng dòng (theo thứ tự Items). Bắt buộc ở bước confirmQty. */
  receivedQty?: number[] | null;
  /** Kiểm kê cuối ca — bước bảng kiểm kê: số ĐẾM THỰC TẾ từng dòng (theo thứ tự Items). Bắt buộc ở bước countStock. */
  countedQty?: (number | null)[] | null;
  /** Người gọi có được làm bước của nhóm này không (route tính từ ma trận quyền) */
  canActor?: (a: StepActor) => boolean;
}

/**
 * Việc cũ (tạo trước khi có quy trình) chưa lưu bản chụp bước: các bước đã qua chưa từng ghi kho thành phẩm
 * → bỏ tính kho cho cả việc để không sinh tồn âm (vd giao bánh đặt cũ trừ kho mà chưa từng cộng).
 */
function stepsToPersist(t: ProductionTask): WorkflowStep[] {
  if (t.HasStepSnapshot) return t.Steps.map(({ notApplicable: _na, confirmQty: _cq, countStock: _cs, receiveQty: _rq, checklistIds: _ci, ...s }) => s);
  const passedHadStock = t.Steps.slice(0, t.StepIndex + 1).some((s) => s.stock !== 'none');
  const steps = t.Steps.map(({ checklistIds: _ci, ...s }) => s);
  return passedHadStock ? steps.map((s) => ({ ...s, stock: 'none' as const })) : steps;
}

interface MoveOptions {
  user: string;
  photos?: TaskPhoto[];
  stored?: StoredFile[];
  note?: string;
  origin?: string;
  /** Hệ thống chạy hộ (đơn chat "Hoàn thành"): không đòi ảnh, ghi kho cả các bước ở giữa */
  forced?: boolean;
}

async function moveToStep(t: ProductionTask, targetIdx: number, o: MoveOptions) {
  const user = o.user;
  const persist = stepsToPersist(t);
  const steps = persist.map((s, i) => (t.Steps[i]?.notApplicable ? { ...s, notApplicable: true } : s));
  const target = steps[targetIdx];
  // Bước không áp dụng (chỉ đơn ship ở đơn lấy tại CH) không tính là "bỏ qua"
  const between = steps.slice(t.StepIndex + 1, targetIdx).filter((s) => !s.notApplicable);
  const rank = PHASE_RANK[target.phase];
  const entry: StepLogEntry = {
    key: target.key,
    label: target.label,
    by: user,
    at: new Date().toISOString(),
    ...(o.photos?.length ? { photos: o.photos } : {}),
    ...(o.note ? { note: o.note } : {}),
    ...(between.length ? { skipped: between.map((s) => s.label) } : {}),
  };
  const sets = ['Status = @S', 'StepIndex = @Idx', 'Steps = @Steps', 'StepLog = @Log', 'UpdatedBy = @U', 'UpdatedAt = SYSUTCDATETIME()'];
  if (rank >= 1) sets.push('StartedBy = COALESCE(StartedBy, @U)', 'StartedAt = COALESCE(StartedAt, SYSUTCDATETIME())');
  if (rank >= 2) sets.push('CompletedBy = COALESCE(CompletedBy, @U)', 'CompletedAt = COALESCE(CompletedAt, SYSUTCDATETIME())');
  if (rank >= 3) sets.push('ReceivedBy = COALESCE(ReceivedBy, @U)', 'ReceivedAt = COALESCE(ReceivedAt, SYSUTCDATETIME())');
  if (rank >= 4) sets.push('DeliveredBy = COALESCE(DeliveredBy, @U)', 'DeliveredAt = COALESCE(DeliveredAt, SYSUTCDATETIME())');
  if (target.actor === 'kitchen' && !o.forced) sets.push('AssignedTo = COALESCE(AssignedTo, @U)');
  // Ảnh "thành phẩm" (hiện trên thẻ, gửi lại khách): ảnh của bước gửi khách / bước "Đã xong"
  if (o.photos?.length && (target.notifyCustomer || target.phase === 'done' || !t.Photos.length)) sets.push('Photos = @P');

  // "Giành" bước bằng điều kiện trạng thái + bước hiện tại → 2 máy bấm cùng lúc chỉ 1 máy chạy (không gửi khách / cộng kho 2 lần)
  const claimed = await executeQuery<any>(
    `UPDATE ProductionTasks SET ${sets.join(', ')} OUTPUT INSERTED.Id
     WHERE Id = @Id AND Status = @PrevS AND ISNULL(StepIndex, @PrevIdx) = @PrevIdx`,
    {
      Id: { type: sql.Int, value: t.Id },
      S: { type: sql.VarChar(20), value: target.phase },
      Idx: { type: sql.Int, value: targetIdx },
      Steps: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(persist) },
      Log: { type: sql.NVarChar(sql.MAX), value: JSON.stringify([...t.StepLog, entry]) },
      P: { type: sql.NVarChar(sql.MAX), value: o.photos?.length ? JSON.stringify(o.photos) : null },
      U: { type: sql.NVarChar(100), value: user },
      PrevS: { type: sql.VarChar(20), value: t.Status },
      PrevIdx: { type: sql.Int, value: t.StepIndex },
    }
  );
  if (!claimed.length) throw new Error('Công việc vừa được người khác cập nhật, tải lại để xem');

  // Kho thành phẩm: bước đích (+ các bước ở giữa khi hệ thống chạy hộ; bước tuỳ chọn bị bỏ qua không tính kho)
  const stockLines: string[] = [];
  const warnings = new Set<string>();
  const stockStore = await stockStoreOf(t);
  let discrepancy: { lines: string; note: string } | null = null;
  for (const s of steps.slice(t.StepIndex + 1, targetIdx + 1)) {
    if (s.stock === 'none' || s.notApplicable || (!o.forced && s !== target)) continue;
    try {
      if (t.Kind === 'transfer') {
        // Chuyển hàng: giảm = xuất khỏi kho đi (theo lô), tăng = cửa hàng nhận đúng số thực nhận
        if (s.stock === 'out') {
          const r = await applyTransferDispatch(t, s.key, user);
          stockLines.push(...r.applied.map((x) => `${x} (${t.FromStoreName || 'kho đi'})`));
          r.warnings.forEach((w) => warnings.add(w));
        } else {
          const r = await applyTransferReceive(t, s.key, user, o.note || '');
          stockLines.push(...r.applied.map((x) => `${x} (${t.StoreName || 'kho đến'})`));
          r.warnings.forEach((w) => warnings.add(w));
          if (r.discrepancy.length) discrepancy = { lines: discrepancyText(r.discrepancy), note: o.note || '' };
        }
        continue;
      }
      const r = await applyTaskStock(t, s.key, s.stock, user, stockStore);
      stockLines.push(...r.applied);
      r.warnings.forEach((w) => warnings.add(w));
    } catch (e) {
      console.error('[production] ghi kho thành phẩm lỗi', e);
      warnings.add(`lỗi ghi kho: ${(e as Error).message}`);
    }
  }
  // Hủy hàng: gỡ khỏi web các chiếc đang bày tương ứng (cũ nhất trước)
  if (t.Kind === 'waste' && steps.slice(t.StepIndex + 1, targetIdx + 1).some((s) => s.stock === 'out' && (o.forced || s === target))) {
    try {
      const resolved = await resolveMenuItemIds(t.Items);
      const n = await removeUnitsForWaste(resolved, `Hủy hàng ${t.Code}`, user, stockStore);
      if (n) stockLines.push(`gỡ ${n} chiếc khỏi web`);
    } catch (e) {
      console.error('[production] gỡ chiếc bánh hủy lỗi', e);
    }
  }
  if (stockLines.length) {
    entry.stock = stockLines;
    await executeNonQuery('UPDATE ProductionTasks SET StepLog = @Log WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.Id },
      Log: { type: sql.NVarChar(sql.MAX), value: JSON.stringify([...t.StepLog, entry]) },
    }).catch(() => {});
  }

  // Chụp từng chiếc → mỗi ảnh 1 chiếc bán trên web khách
  let createdUnits: { id: number; menuItemId: number }[] = [];
  if (o.photos?.length && isUnitPhotoStep(steps, targetIdx, t.Kind)) {
    try {
      createdUnits = await createUnitsForStep(t, target.key, o.photos, user, stockStore);
    } catch (e) {
      console.error('[production] tạo chiếc bánh bán web lỗi', e);
    }
  }
  const unitsCreated = createdUnits.length;

  // Đẩy tem cần in sang POS → In tem mã vạch (bước có printLabels; hệ thống chạy hộ thì không đẩy)
  let labelJob: { total: number; skipped: string[] } | null = null;
  if (!o.forced && isLabelStep(steps, targetIdx, t.Kind)) {
    const items = await resolveMenuItemIds(t.Items).catch(() => t.Items);
    labelJob = await createLabelJob({ ...t, Items: items }, target, stockStore, user, createdUnits);
  }

  // Gửi ảnh cho khách: bánh đặt / đơn sỉ — về hội thoại chat của đơn, không có thì Zalo theo SĐT khách
  let notifyError: string | null = null;
  const notify = target.notifyCustomer && (t.Kind === 'order' || t.Kind === 'wholesale') && !!o.stored?.length;
  if (notify) {
    notifyError = await notifyCustomer(t, o.stored!, user, o.origin || '', true, target);
    await saveNotifyResult(t.Id, notifyError);
  }

  // Đồng bộ đơn chat: bắt đầu làm → "Đang làm"; xong bước CUỐI của quy trình → "Hoàn thành" (tích điểm khách)
  if (t.ChatOrderId && !o.forced) {
    try {
      const { updateChatOrderStatus } = await import('@/lib/chat/orders');
      const final = targetIdx >= lastApplicableIndex(steps);
      if (final && t.OrderStatus !== 'done' && t.OrderStatus !== 'cancelled') {
        await updateChatOrderStatus(t.ChatOrderId, 'done', user);
      } else if (rank >= 1 && (t.OrderStatus === 'confirmed' || t.OrderStatus === 'new')) {
        await updateChatOrderStatus(t.ChatOrderId, 'making', user);
      }
    } catch (e) {
      console.error('[production] cập nhật trạng thái đơn chat lỗi', e);
    }
    emitChat({ type: 'order', orderId: t.ChatOrderId });
  }

  // Xong bước CUỐI của quy trình → tự lập phiếu xuất kho thành phẩm (lịch sử nhập hàng bán, in được mẫu 02-VT)
  let voucherCode: string | null = null;
  let materialInvoice: { code: string | null; error: string | null } | null = null;
  const isFinal = targetIdx >= lastApplicableIndex(steps);
  if (isFinal && t.Kind === 'material') {
    // Gọi nguyên liệu: hết quy trình → phiếu xuất kho NVL chờ kế toán duyệt (KHÔNG phải phiếu thành phẩm)
    const { createMaterialExportInvoice } = await import('./materialRequest');
    const fresh = await getTask(t.Id);
    materialInvoice = await createMaterialExportInvoice(fresh || t, user);
  } else if (isFinal && t.Kind !== 'waste' && t.Kind !== 'stocktake' && t.Kind !== 'transfer') {
    voucherCode = await createVoucherForTask(t, user);
  }

  const parts = [`"${target.label}"`];
  if (between.length) parts.push(`(${o.forced ? 'kèm' : 'bỏ qua'} ${between.map((s) => `"${s.label}"`).join(', ')})`);
  if (o.photos?.length) parts.push(`· ${o.photos.length} ảnh`);
  if (notify) parts.push(notifyError ? '— CHƯA gửi được ảnh cho khách' : '— đã gửi ảnh cho khách');
  if (stockLines.length) parts.push(`· kho thành phẩm ${stockLines.join(', ')}`);
  if (unitsCreated) parts.push(`· ${unitsCreated} chiếc lên web bán hàng`);
  if (labelJob?.total) parts.push(`· đẩy ${labelJob.total} tem chờ in ở quầy`);
  if (labelJob?.skipped.length) parts.push(`· không in được tem (món không có trong Menu bán): ${labelJob.skipped.join(', ')}`);
  if (warnings.size) parts.push(`· KHÔNG tính kho (món không có trong Menu bán): ${Array.from(warnings).join(', ')}`);
  if (voucherCode) parts.push(`· lập phiếu xuất thành phẩm ${voucherCode}`);
  if (materialInvoice) {
    const diff = t.Items.filter((i) => i.receivedQty != null && Number(i.receivedQty) !== Number(i.qty));
    if (diff.length) parts.push(`· nhận khác số gọi: ${diff.map((i) => `${i.name} ${i.qty} → ${i.receivedQty}`).join(', ')}`);
    parts.push(
      materialInvoice.code
        ? `· lập phiếu xuất kho ${materialInvoice.code} (chờ kế toán duyệt)`
        : `· CHƯA lập được phiếu xuất kho: ${materialInvoice.error}`
    );
  }
  // Cờ countStock bị stepsToPersist bỏ khỏi `target` → đọc từ t.Steps
  const counted = t.Kind === 'stocktake' && !!t.Steps[targetIdx]?.countStock;
  if (counted) parts.push(`· ${stocktakeSummary(t.Items)}`);
  const stockDiffs = counted ? stocktakeDiffs(t.Items) : [];
  if (discrepancy) parts.push(`· BÁO CÁO LỆCH: ${discrepancy.lines}`);
  if (o.note) parts.push(`· ${o.note}`);
  await logTaskEvent(t.Id, user, `xong bước ${parts.join(' ')}`, o.photos);
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(t.Id), `${t.Code}: xong bước ${parts.join(' ')}`);
  // Bước kế tiếp do tổ khác phụ trách → báo tổ đó
  const next = steps[targetIdx + 1];
  if (next?.groupId && next.groupId !== target.groupId && !t.AssignedTo) void notifyStepGroup(t.Id, next.groupId, next.label, user);
  // Chuyển hàng nhận lệch số → báo quản lý + người tạo phiếu chuyển
  if (discrepancy) {
    const to = Array.from(new Set([...(await managerNames()), t.CreatedBy].filter((x) => x && x !== user)));
    void notifyUsers(t.Id, to, `Báo cáo lệch chuyển hàng ${t.Code}`, `${t.StoreName || ''}: ${discrepancy.lines}${discrepancy.note ? ' — ' + discrepancy.note : ''}`);
  }
  // Kiểm kê lệch → báo quản lý vào xử lý (kho chưa đổi)
  if (stockDiffs.length) {
    const to = (await managerNames()).filter((x) => x !== user);
    const text = stockDiffs.map((d) => `${d.name} ${d.qty} → ${d.counted}`).join(', ');
    void notifyUsers(t.Id, to, `Kiểm kê lệch ${stockDiffs.length} món, cần xử lý: ${t.Title}`, `${text}${o.note ? '. Lý do: ' + o.note : ''}`);
  }
  // Gọi nguyên liệu: kho bàn giao xong → báo người gọi vào chụp ảnh + xác nhận số lượng
  if (t.Kind === 'material' && targetIdx === lastApplicableIndex(steps) - 1 && t.CreatedBy && t.CreatedBy !== user) {
    void notifyUsers(t.Id, [t.CreatedBy], `Kho đã bàn giao nguyên liệu: ${t.Title}`, 'Kiểm đủ số lượng, chụp ảnh và bấm xác nhận');
  }
  // Đơn khách đã chuyển khoản đủ + chỉ còn bước "Đã giao khách" → tự hoàn thành
  if (!o.forced && t.ChatOrderId && t.Kind === 'order' && targetIdx < lastApplicableIndex(steps)) await autoFinishPaidOrderTask(t.Id, user);
  return { task: await getTask(t.Id), notifyError, stockWarnings: Array.from(warnings), labels: labelJob?.total || 0 };
}

const splitLock = globalThis as unknown as { __taskSplitLock?: Promise<unknown> };
/** Bàn giao một phần chạy tuần tự trong process (PM2 1 instance) → 2 máy bấm cùng lúc không tách việc 2 lần. */
function withSplitLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = splitLock.__taskSplitLock ?? Promise.resolve();
  const run = prev.then(fn, fn);
  splitLock.__taskSplitLock = run.catch(() => undefined);
  return run;
}

/** Chuyển việc sang bước tiếp theo của quy trình — kiểm tra quyền, ảnh bắt buộc, checklist. */
export async function advanceTask(id: number, o: AdvanceOptions, user: string, origin: string) {
  return o.partial ? withSplitLock(() => advanceTaskInner(id, o, user, origin)) : advanceTaskInner(id, o, user, origin);
}

async function advanceTaskInner(id: number, o: AdvanceOptions, user: string, origin: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if (t.Status === 'cancelled') throw new Error('Công việc đã bị huỷ');
  const cands = t.NextSteps;
  if (!cands.length) throw new Error('Việc đã xong hết các bước của quy trình');
  let target: WorkflowStep | undefined;
  if (o.stepKey) {
    target = cands.find((s) => s.key === o.stepKey);
    if (!target) {
      const idx = t.Steps.findIndex((s) => s.key === o.stepKey);
      if (idx < 0) throw new Error('Bước này không có trong quy trình của việc');
      if (idx <= t.StepIndex) throw new Error(`Bước "${t.Steps[idx].label}" đã làm rồi`);
      throw new Error(`Phải làm bước "${cands[cands.length - 1].label}" trước`);
    }
  } else if (o.phase) {
    target = cands.find((s) => s.phase === o.phase);
    if (!target) throw new Error(`Bước tiếp theo của quy trình là "${cands[0].label}"`);
  } else {
    target = cands[0];
  }
  if (o.canActor && !o.canActor(target.actor)) {
    throw new Error(`Bước "${target.label}" do ${ACTOR_LABELS[target.actor].toLowerCase()} xác nhận — tài khoản không có quyền`);
  }
  const photos = o.photos || [];
  if (photos.length > MAX_STEP_PHOTOS) throw new Error(`Tối đa ${MAX_STEP_PHOTOS} ảnh`);
  const partial = !!o.partial && !!target.photoPerUnit && photos.length >= 1 && photos.length < Math.max(1, target.minPhotos);
  if (partial) checkCanSplit(t);
  if (target.photoPerUnit && !partial && photos.length < Math.max(1, target.minPhotos)) {
    throw new Error(
      `Bước "${target.label}": chụp riêng TỪNG chiếc — cần ${Math.max(1, target.minPhotos)} ảnh (đang có ${photos.length})` +
        (photos.length ? '. Chưa đủ bánh thì chọn "Bàn giao trước số đã chụp"' : '')
    );
  }
  if (target.requirePhoto && !partial && photos.length < Math.max(1, target.minPhotos)) {
    const n = Math.max(1, target.minPhotos);
    throw new Error(`Bước "${target.label}" bắt buộc chụp ${n > 1 ? `ít nhất ${n}` : '1'} ảnh`);
  }
  if (target.requireChecklist && t.Checklist.some((c) => !c.done)) {
    throw new Error(`Phải tích hết checklist trước bước "${target.label}"`);
  }
  // Checklist bắt buộc của bước (cài trong quy trình)
  const stepLeft = t.Checklist.filter((c) => c.stepKey === target.key && !c.done);
  if (stepLeft.length) {
    throw new Error(`Bước "${target.label}" còn ${stepLeft.length} mục checklist chưa tích: ${stepLeft.map((c) => c.text).join('; ')}`);
  }
  // Gọi nguyên liệu: xác nhận đúng số lượng từng nguyên liệu đã nhận (pop-up) — lưu vào Items trước khi qua bước
  let receivedItems: TaskItem[] | null = null;
  if (target.confirmQty) {
    const rq = Array.isArray(o.receivedQty) ? o.receivedQty : null;
    if (!rq || rq.length !== t.Items.length) throw new Error('Xác nhận số lượng thực nhận của từng nguyên liệu');
    receivedItems = t.Items.map((it, i) => {
      const q = Number(rq[i]);
      if (!Number.isFinite(q) || q < 0) throw new Error(`Số lượng nhận của "${it.name}" không hợp lệ`);
      return { ...it, receivedQty: Math.round(q * 10000) / 10000 };
    });
    if (t.Kind === 'material' && !receivedItems.some((i) => Number(i.receivedQty) > 0)) {
      throw new Error('Chưa nhận nguyên liệu nào (mọi số lượng = 0)');
    }
    // Chuyển hàng: nhận khác số gửi = BÁO CÁO LỆCH → bắt buộc ghi lý do (quản lý xem và xử lý)
    if (t.Kind === 'transfer' && receivedItems.some((i) => Number(i.receivedQty) !== Number(i.qty)) && !String(o.note || '').trim()) {
      throw new Error('Số nhận khác số gửi — ghi lý do lệch (báo cáo lệch gửi quản lý) trước khi xác nhận');
    }
  }
  // Kiểm kê cuối ca: đủ số thực tế từng món; lệch thì bắt buộc ghi chú lý do
  if (target.countStock) {
    const cq = Array.isArray(o.countedQty) ? o.countedQty : null;
    if (!cq || cq.length !== t.Items.length) throw new Error('Kiểm đủ số lượng thực tế của từng món trước khi hoàn thành');
    receivedItems = t.Items.map((it, i) => {
      const q = cq[i] as unknown;
      if (q === null || q === undefined || q === '') throw new Error(`Chưa kiểm "${it.name}"`);
      const n = Number(q);
      if (!Number.isFinite(n) || n < 0) throw new Error(`Số thực tế của "${it.name}" không hợp lệ`);
      return { ...it, countedQty: Math.round(n * 1000) / 1000 };
    });
    if (receivedItems.some((i) => i.countedQty !== Number(i.qty)) && !String(o.note || '').trim()) {
      throw new Error('Có món lệch số — ghi chú lý do lệch trước khi hoàn thành');
    }
  }
  const stored: StoredFile[] = [];
  for (const p of photos) {
    const f = await saveUpload(p.data, p.name, p.mime);
    if (f.kind !== 'image') throw new Error(`"${f.name}" không phải ảnh (chỉ nhận JPG/PNG/WEBP)`);
    stored.push(f);
  }
  // Bàn giao một phần: tách phần chưa chụp sang việc mới TRƯỚC khi qua bước (kho / chiếc web tính theo số đã chụp)
  let split: { id: number; code: string; units: number } | null = null;
  let cur = t;
  if (partial) {
    split = await splitTaskUnits(t, photos.length, user);
    cur = (await getTask(id)) || t;
  }
  if (receivedItems) {
    await executeNonQuery('UPDATE ProductionTasks SET Items = @I WHERE Id = @Id AND ISNULL(StepIndex, -1) = @Idx', {
      Id: { type: sql.Int, value: id },
      I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(receivedItems) },
      Idx: { type: sql.Int, value: t.StepIndex },
    });
    cur = { ...t, Items: receivedItems };
  }
  const r = await moveToStep(cur, cur.Steps.findIndex((s) => s.key === target!.key), {
    user,
    photos: stored.map((f) => ({ id: f.id, url: f.path, name: f.name })),
    stored,
    note: String(o.note || '').trim().slice(0, 500) || undefined,
    origin,
  });
  if (split) void notifyTask(split.id, 'new', user);
  return { ...r, split };
}

/** Bàn giao một phần chỉ cho việc tạo tay (không gắn đơn chat) và chưa ghi kho thành phẩm ở bước đã qua. */
function checkCanSplit(t: ProductionTask) {
  if (t.ChatOrderId || t.Kind === 'order') throw new Error('Bánh đặt theo đơn không bàn giao một phần được — cần chụp đủ số bánh');
  const passedStock = t.Steps.slice(0, t.StepIndex + 1).some((s) => s.stock !== 'none' && !s.notApplicable);
  if (passedStock) throw new Error('Việc đã ghi kho thành phẩm ở bước trước — không tách được, cần chụp đủ số bánh');
}

/** Chia dòng hàng theo thứ tự chiếc (giống createUnitsForStep): `n` chiếc đầu giữ lại, phần còn lại tách ra. */
function splitItems(items: TaskItem[], n: number) {
  const kept: TaskItem[] = [];
  const rest: TaskItem[] = [];
  let left = n;
  for (const i of items) {
    const q = Math.max(0, Math.round(Number(i.qty) || 0));
    const k = Math.min(q, left);
    left -= k;
    if (k > 0) kept.push({ ...i, qty: k });
    if (q - k > 0) rest.push({ ...i, qty: q - k });
  }
  return { kept, rest };
}

/**
 * Bàn giao trước `n` chiếc: việc hiện tại giữ `n` chiếc, số còn lại thành việc MỚI cùng quy trình, cùng bước đang chờ
 * (copy lịch sử bước, checklist, ảnh mẫu, người/tổ làm, hạn, ưu tiên).
 */
async function splitTaskUnits(t: ProductionTask, n: number, user: string) {
  const { kept, rest } = splitItems(t.Items, n);
  const restUnits = unitCount(rest);
  if (!kept.length || !restUnits) throw new Error('Số ảnh không hợp lệ để bàn giao một phần');
  const storeKind = isStoreKind(t.Kind);
  const keptTitle = storeKind ? kept.map(itemText).join(', ') : t.Title;
  const restTitle = storeKind ? rest.map(itemText).join(', ') : t.Title;
  // Chạy trong khoá tách việc (advanceTask) + "giành" theo trạng thái + bước hiện tại
  const upd = await executeQuery<any>(
    `UPDATE ProductionTasks SET Items = @I, Title = @T, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() OUTPUT INSERTED.Id
     WHERE Id = @Id AND Status = @S AND ISNULL(StepIndex, @Idx) = @Idx`,
    {
      Id: { type: sql.Int, value: t.Id },
      I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(kept) },
      T: { type: sql.NVarChar(255), value: keptTitle.slice(0, 255) },
      U: { type: sql.NVarChar(100), value: user },
      S: { type: sql.VarChar(20), value: t.Status },
      Idx: { type: sql.Int, value: t.StepIndex },
    }
  );
  if (!upd.length) throw new Error('Công việc vừa được người khác cập nhật, tải lại để xem');
  let code = await nextTaskCode();
  let newId: number | null = null;
  for (let attempt = 0; attempt < 3 && !newId; attempt++) {
    try {
      newId = await executeScalar<number>(
        `INSERT INTO ProductionTasks (Code, Kind, ChatOrderId, Title, Detail, Items, DueAt, AssignedTo, Priority,
           PartnerName, PartnerPhone, PartnerAddress, Fulfillment, WorkflowId, WorkflowName, Steps, StepIndex, StepLog, Status,
           StartedBy, StartedAt, Checklist, RefPhotos, AssignedGroupId, CreatedBy)
         OUTPUT INSERTED.Id
         SELECT @Code, Kind, NULL, @T, Detail, @I, DueAt, AssignedTo, Priority,
           PartnerName, PartnerPhone, PartnerAddress, Fulfillment, WorkflowId, WorkflowName, @Steps, @Idx, StepLog, Status,
           StartedBy, StartedAt, Checklist, RefPhotos, AssignedGroupId, @U
         FROM ProductionTasks WHERE Id = @Id`,
        {
          Id: { type: sql.Int, value: t.Id },
          Code: { type: sql.VarChar(30), value: code },
          T: { type: sql.NVarChar(255), value: restTitle.slice(0, 255) },
          I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(rest) },
          Steps: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(stepsToPersist(t)) },
          Idx: { type: sql.Int, value: t.StepIndex },
          U: { type: sql.NVarChar(100), value: user },
        }
      );
    } catch (e: any) {
      const num = e?.number ?? e?.originalError?.info?.number;
      if (num !== 2601 && num !== 2627) throw e;
      code = code.replace(/\d{3}$/, String(Math.floor(100 + Math.random() * 900)));
    }
  }
  if (!newId) {
    // Không tạo được việc phần còn lại → trả lại số lượng cũ để không mất bánh
    await executeNonQuery('UPDATE ProductionTasks SET Items = @I, Title = @T WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.Id },
      I: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(t.Items) },
      T: { type: sql.NVarChar(255), value: t.Title },
    }).catch(() => {});
    throw new Error('Không tạo được việc cho phần bánh còn lại, thử lại');
  }
  if (t.Helpers.length) await saveHelpers(newId, [], t.Helpers, user);
  const total = unitCount(t.Items);
  const text = `bàn giao trước ${unitCount(kept)}/${total} chiếc — ${restUnits} chiếc còn lại tách sang việc ${code}`;
  await logTaskEvent(t.Id, user, text);
  await logTaskEvent(newId, user, `tách từ việc ${t.Code}: ${restUnits} chiếc chưa bàn giao (${rest.map(itemText).join(', ')})`);
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(t.Id), `${t.Code}: ${text}`);
  await logAudit(user, user, 'CREATE', 'ProductionTasks', String(newId), `${code}: tách từ ${t.Code} (${rest.map(itemText).join(', ')})`);
  return { id: newId, code, units: restUnits };
}

/** Cửa hàng nhận bánh từ bếp (API cũ "receive") = bước kế tiếp có trạng thái "CH đã nhận". */
export async function receiveTask(id: number, user: string, canActor?: (a: StepActor) => boolean) {
  return (await advanceTask(id, { phase: 'received', canActor }, user, '')).task;
}

/** Đã giao khách (API cũ "deliver") = bước kế tiếp có trạng thái "Đã giao khách". */
export async function deliverTask(id: number, user: string, canActor?: (a: StepActor) => boolean) {
  return (await advanceTask(id, { phase: 'delivered', canActor }, user, '')).task;
}

/**
 * Quản lý lùi 1 bước khi bấm nhầm: về bước làm trước đó (theo lịch sử bước), xoá phát sinh kho thành phẩm của bước bị lùi.
 * Đơn chat đã "Hoàn thành" giữ nguyên (sửa ở Đơn chat nếu cần); ảnh đã gửi khách không thu hồi được.
 */
export async function undoTaskStep(id: number, user: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if (t.Status === 'cancelled') throw new Error('Công việc đã bị huỷ');
  if (t.StepIndex < 0) throw new Error('Việc chưa qua bước nào để hoàn tác');
  const steps = stepsToPersist(t);
  const cur = steps[t.StepIndex];
  const log = [...t.StepLog];
  let prevIdx: number;
  if (log.length && log[log.length - 1].key === cur.key) {
    log.pop();
    const prevKey = log.length ? log[log.length - 1].key : null;
    prevIdx = prevKey ? steps.findIndex((s) => s.key === prevKey) : -1;
  } else {
    prevIdx = t.StepIndex - 1; // việc cũ chưa có lịch sử bước
  }
  // Chuyển hàng: lệch đã được quản lý xử lý → không lùi bước nhận được
  if (t.Kind === 'transfer' && cur.stock === 'in') assertCanUndoReceive(t.Discrepancy);
  if (t.StocktakeReview) throw new Error('Kiểm kê lệch đã được quản lý xử lý, không hoàn tác được. Cần sửa tồn thì vào Kho thành phẩm');
  // Gọi nguyên liệu đã xác nhận: xoá phiếu xuất chưa duyệt (đã duyệt → chặn hoàn tác)
  let voidedInvoice: string | null = null;
  if (t.Kind === 'material' && t.IsFinished) {
    const { voidMaterialInvoiceForUndo } = await import('./materialRequest');
    voidedInvoice = await voidMaterialInvoiceForUndo(id, t.InvoiceId, user);
  }
  const prevPhase = prevIdx >= 0 ? steps[prevIdx].phase : 'todo';
  const rank = PHASE_RANK[prevPhase];
  const sets = ['Status = @S', 'StepIndex = @Idx', 'Steps = @Steps', 'StepLog = @Log', 'UpdatedBy = @U', 'UpdatedAt = SYSUTCDATETIME()'];
  if (rank < 4) sets.push('DeliveredBy = NULL', 'DeliveredAt = NULL');
  if (rank < 3) sets.push('ReceivedBy = NULL', 'ReceivedAt = NULL');
  if (rank < 2) sets.push('CompletedBy = NULL', 'CompletedAt = NULL');
  if (rank < 1) sets.push('StartedBy = NULL', 'StartedAt = NULL');
  const r = await executeQuery<any>(
    `UPDATE ProductionTasks SET ${sets.join(', ')} OUTPUT INSERTED.Id
     WHERE Id = @Id AND Status = @PrevS AND ISNULL(StepIndex, @PrevIdx) = @PrevIdx AND StocktakeReview IS NULL`,
    {
      Id: { type: sql.Int, value: id },
      S: { type: sql.VarChar(20), value: prevPhase },
      Idx: { type: sql.Int, value: prevIdx },
      Steps: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(steps) },
      Log: { type: sql.NVarChar(sql.MAX), value: log.length ? JSON.stringify(log) : null },
      U: { type: sql.NVarChar(100), value: user },
      PrevS: { type: sql.VarChar(20), value: t.Status },
      PrevIdx: { type: sql.Int, value: t.StepIndex },
    }
  );
  if (!r.length) throw new Error('Việc vừa được người khác cập nhật, tải lại để xem');
  let reversed = 0;
  let labelsRemoved = 0;
  for (const s of steps.slice(prevIdx + 1, t.StepIndex + 1)) {
    if (s.stock !== 'none') reversed += await reverseTaskStock(id, s.key).catch(() => 0);
    if (s.photoPerUnit) await removeUnitsOfTask(id, user, s.key).catch(() => 0);
    labelsRemoved += await removePendingLabelJobs(id, [s.key]);
    if (t.Kind === 'transfer' && s.stock === 'in') await clearReceive(t).catch(() => {});
    if (t.Kind === 'transfer' && s.stock === 'out') await undoTransferDispatch(t, user).catch(() => 0);
  }
  // Đang ở bước cuối (đã có phiếu xuất thành phẩm) → huỷ phiếu
  const voidedVoucher = t.IsFinished && t.Kind !== 'material' && t.Kind !== 'transfer' ? await cancelVoucherForTask(id, user) : null;
  const to = prevIdx >= 0 ? `"${steps[prevIdx].label}"` : '"Chưa làm"';
  const text = `hoàn tác bước "${cur.label}" → ${to}${reversed ? ' — đã hoàn phát sinh kho thành phẩm' : ''}${
    voidedVoucher ? ` — huỷ phiếu xuất ${voidedVoucher}` : ''
  }${voidedInvoice ? ` — xoá phiếu xuất kho ${voidedInvoice} (chưa duyệt)` : ''}${labelsRemoved ? ' — bỏ tem chờ in' : ''}`;
  await logAudit(user, user, 'UPDATE', 'ProductionTasks', String(id), `${t.Code}: ${text}`);
  await logTaskEvent(id, user, text);
  return getTask(id);
}

// ───────────────────────── Bình luận + nhật ký hoạt động ─────────────────────────

export interface TaskComment {
  Id: number;
  TaskId: number;
  Kind: 'comment' | 'event';
  UserName: string;
  Body: string;
  Photos: TaskPhoto[];
  CreatedAt: Date;
}

/** Ghi 1 dòng nhật ký (vd "nhận việc, bắt đầu làm"). Không ném lỗi — nhật ký không được làm hỏng thao tác chính. */
export async function logTaskEvent(taskId: number, user: string, text: string, photos?: TaskPhoto[]) {
  try {
    await executeNonQuery(
      `INSERT INTO ProductionTaskComments (TaskId, Kind, UserName, Body, Photos) VALUES (@T, 'event', @U, @B, @P)`,
      {
        T: { type: sql.Int, value: taskId },
        U: { type: sql.NVarChar(100), value: user },
        B: { type: sql.NVarChar(sql.MAX), value: text },
        P: { type: sql.NVarChar(sql.MAX), value: photos?.length ? JSON.stringify(photos) : null },
      }
    );
  } catch (e) {
    console.error('[production] ghi nhật ký lỗi', (e as Error).message);
  }
}

export async function listTaskComments(taskId: number): Promise<TaskComment[]> {
  await ensureTaskSchema();
  const rows = await executeQuery<any>(
    'SELECT TOP 300 * FROM ProductionTaskComments WHERE TaskId = @T ORDER BY Id DESC',
    { T: { type: sql.Int, value: taskId } }
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    TaskId: Number(r.TaskId),
    Kind: r.Kind,
    UserName: r.UserName,
    Body: r.Body,
    Photos: parseJson<TaskPhoto[]>(r.Photos, []),
    CreatedAt: r.CreatedAt,
  }));
}

async function storeImages(photos: PhotoUpload[]): Promise<TaskPhoto[]> {
  const out: TaskPhoto[] = [];
  for (const p of photos) {
    const f = await saveUpload(p.data, p.name, p.mime);
    if (f.kind !== 'image') throw new Error(`"${f.name}" không phải ảnh (chỉ nhận JPG/PNG/WEBP)`);
    out.push({ id: f.id, url: f.path, name: f.name });
  }
  return out;
}

/** Bình luận trên việc (có thể kèm ảnh). Báo cho người làm, người tạo và những người đã bình luận. */
export async function addTaskComment(taskId: number, body: string, photos: PhotoUpload[], user: string) {
  const t = await getTask(taskId);
  if (!t) throw new Error('Không tìm thấy công việc');
  const text = String(body || '').trim().slice(0, 4000);
  if (!text && !photos.length) throw new Error('Nhập nội dung bình luận');
  if (photos.length > MAX_TASK_PHOTOS) throw new Error(`Tối đa ${MAX_TASK_PHOTOS} ảnh`);
  const stored = await storeImages(photos);
  const id = await executeScalar<number>(
    `INSERT INTO ProductionTaskComments (TaskId, Kind, UserName, Body, Photos) OUTPUT INSERTED.Id VALUES (@T, 'comment', @U, @B, @P)`,
    {
      T: { type: sql.Int, value: taskId },
      U: { type: sql.NVarChar(100), value: user },
      B: { type: sql.NVarChar(sql.MAX), value: text },
      P: { type: sql.NVarChar(sql.MAX), value: stored.length ? JSON.stringify(stored) : null },
    }
  );
  void notifyComment(taskId, user, text || `đã gửi ${stored.length} ảnh`);
  return { Id: Number(id), TaskId: taskId, Kind: 'comment' as const, UserName: user, Body: text, Photos: stored, CreatedAt: new Date() };
}

/** Xoá bình luận của chính mình (quản lý xoá được mọi bình luận). Nhật ký hoạt động không xoá được. */
export async function deleteTaskComment(taskId: number, commentId: number, user: string, isManager: boolean) {
  const rows = await executeQuery<any>('SELECT UserName, Kind FROM ProductionTaskComments WHERE Id = @Id AND TaskId = @T', {
    Id: { type: sql.Int, value: commentId },
    T: { type: sql.Int, value: taskId },
  });
  const c = rows[0];
  if (!c || c.Kind !== 'comment') throw new Error('Không tìm thấy bình luận');
  if (c.UserName !== user && !isManager) throw new Error('Chỉ xoá được bình luận của mình');
  await executeNonQuery('DELETE FROM ProductionTaskComments WHERE Id = @Id', { Id: { type: sql.Int, value: commentId } });
}

// ───────────────────────── Checklist ─────────────────────────

export type ChecklistOp =
  | { op: 'add'; text: string }
  | { op: 'toggle'; itemId: string; done?: boolean }
  | { op: 'rename'; itemId: string; text: string }
  | { op: 'remove'; itemId: string };

/** Sửa checklist (đọc → sửa → ghi; có kiểm tra UpdatedAt để 2 người tích cùng lúc không đè nhau). */
export async function updateChecklist(
  id: number,
  change: ChecklistOp,
  user: string,
  perm: { canEdit: boolean; canManage: boolean } = { canEdit: true, canManage: true }
) {
  const deny = () => {
    throw new Error('Tài khoản không có quyền thực hiện thao tác này');
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    // Dấu thời gian dạng chuỗi: DATETIME2(7) chính xác hơn Date của JS, so sánh chuỗi mới khớp
    const rows = await executeQuery<any>(
      `SELECT Checklist, Status, ISNULL(CONVERT(VARCHAR(33), UpdatedAt, 126), '') AS Stamp FROM ProductionTasks WHERE Id = @Id`,
      {
      Id: { type: sql.Int, value: id },
    });
    const r = rows[0];
    if (!r) throw new Error('Không tìm thấy công việc');
    if (r.Status === 'cancelled') throw new Error('Công việc đã bị huỷ');
    const list = parseJson<ChecklistItem[]>(r.Checklist, []);
    let event = '';
    if (change.op === 'add') {
      const text = String(change.text || '').trim().slice(0, 300);
      if (!perm.canEdit) deny();
      if (!text) throw new Error('Nhập nội dung mục cần làm');
      if (list.length >= MAX_CHECKLIST) throw new Error(`Tối đa ${MAX_CHECKLIST} mục`);
      list.push({ id: newChecklistId(), text, done: false });
    } else {
      const item = list.find((i) => i.id === change.itemId);
      if (!item) throw new Error('Mục này đã bị xoá, tải lại để xem');
      // Mục bắt buộc của quy trình: ai xem được việc đều tích được (bước quầy làm), chỉ quản lý sửa / xoá
      if (change.op === 'toggle' ? !perm.canEdit && !item.stepKey : item.stepKey ? !perm.canManage : !perm.canEdit) {
        if (item.stepKey && change.op !== 'toggle') throw new Error('Mục bắt buộc của quy trình — chỉ quản lý được sửa / xoá');
        deny();
      }
      if (change.op === 'toggle') {
        item.done = change.done ?? !item.done;
        item.doneBy = item.done ? user : null;
        item.doneAt = item.done ? new Date().toISOString() : null;
        if (item.done) event = `hoàn thành mục "${item.text}"`;
      } else if (change.op === 'rename') {
        const text = String(change.text || '').trim().slice(0, 300);
        if (!text) throw new Error('Nội dung không được trống');
        item.text = text;
      } else if (change.op === 'remove') {
        list.splice(list.indexOf(item), 1);
        if (item.stepKey) event = `bỏ mục bắt buộc "${item.text}" của bước "${item.stepLabel || item.stepKey}"`;
      } else {
        throw new Error('Thao tác checklist không hợp lệ');
      }
    }
    const ok = await executeQuery<any>(
      `UPDATE ProductionTasks SET Checklist = @C, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       OUTPUT INSERTED.Id
       WHERE Id = @Id AND ISNULL(CONVERT(VARCHAR(33), UpdatedAt, 126), '') = @Prev`,
      {
        Id: { type: sql.Int, value: id },
        C: { type: sql.NVarChar(sql.MAX), value: list.length ? JSON.stringify(list) : null },
        U: { type: sql.NVarChar(100), value: user },
        Prev: { type: sql.VarChar(33), value: r.Stamp },
      }
    );
    if (ok.length) {
      if (event) await logTaskEvent(id, user, event);
      return getTask(id);
    }
  }
  throw new Error('Checklist vừa được người khác sửa, thử lại');
}

// ───────────────────────── Ảnh mẫu (khách gửi trước khi làm) ─────────────────────────

export async function addRefPhotos(id: number, photos: PhotoUpload[], user: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  if (!photos.length) throw new Error('Chọn ít nhất 1 ảnh');
  if (t.RefPhotos.length + photos.length > MAX_TASK_PHOTOS) throw new Error(`Tối đa ${MAX_TASK_PHOTOS} ảnh mẫu`);
  const stored = await storeImages(photos);
  await saveRefPhotos(id, [...t.RefPhotos, ...stored], user);
  await logTaskEvent(id, user, `thêm ${stored.length} ảnh mẫu`, stored);
  return getTask(id);
}

export async function removeRefPhoto(id: number, photoId: string, user: string) {
  const t = await getTask(id);
  if (!t) throw new Error('Không tìm thấy công việc');
  const next = t.RefPhotos.filter((p) => p.id !== photoId);
  if (next.length === t.RefPhotos.length) throw new Error('Không tìm thấy ảnh');
  await saveRefPhotos(id, next, user);
  await logTaskEvent(id, user, 'xoá 1 ảnh mẫu');
  return getTask(id);
}

async function saveRefPhotos(id: number, list: TaskPhoto[], user: string) {
  await executeNonQuery('UPDATE ProductionTasks SET RefPhotos = @P, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id', {
    Id: { type: sql.Int, value: id },
    P: { type: sql.NVarChar(sql.MAX), value: list.length ? JSON.stringify(list) : null },
    U: { type: sql.NVarChar(100), value: user },
  });
}
