// Kiểu dữ liệu + tiện ích dùng chung cho bảng Công việc bếp (web). Khớp với src/lib/production/tasks.ts và app mobile_tasks.

export type TaskStatus = 'todo' | 'doing' | 'done' | 'received' | 'delivered' | 'cancelled';
import type { StocktakeReview, StocktakeState } from '@/lib/production/stocktakeRules';

export type TaskKind = 'order' | 'retail' | 'wholesale' | 'ready' | 'waste' | 'material' | 'stocktake' | 'transfer';
/** Nhóm nhân sự (GET /api/production/workers → groups) */
export interface WorkerGroup {
  id: number;
  name: string;
  members: string[];
}
export const TASK_KINDS: TaskKind[] = ['order', 'retail', 'wholesale', 'ready', 'waste', 'material', 'stocktake', 'transfer'];

export interface TaskItem {
  name: string;
  qty: number;
  unit?: string;
  note?: string;
  menuItemId?: number | null;
  /** Gọi nguyên liệu: Products.Id + số thực nhận người nhận xác nhận */
  productId?: number | null;
  receivedQty?: number | null;
  /** Kiểm kê cuối ca: qty = tồn theo dữ liệu, countedQty = số đếm thực tế */
  countedQty?: number | null;
  /** Chuyển hàng: các lô (ngày làm) đã xuất + chiếc bày đã chuyển */
  lots?: { at: string; qty: number }[];
  unitIds?: number[];
}

/** Chuyển hàng: báo cáo lệch khi nhận (+ quản lý xử lý) — khớp src/lib/production/transfers.ts */
export interface TransferDiscrepancy {
  reportedBy: string;
  reportedAt: string;
  note: string;
  lines: { name: string; unit?: string; menuItemId?: number | null; sent: number; received: number }[];
  resolved?: { by: string; at: string; shortage?: string; surplus?: string; note: string } | null;
}
export const SHORTAGE_LABELS: Record<string, string> = {
  loss: 'Hao hụt / hỏng khi vận chuyển (ghi sổ hủy ở kho đi)',
  return: 'Kho đi chưa gửi đủ, số thiếu trả lại kho đi',
  found: 'Cửa hàng đếm sót, cộng thêm vào kho đến',
};
export const SURPLUS_LABELS: Record<string, string> = {
  source: 'Kho đi gửi thừa, trừ thêm kho đi',
  dest: 'Cửa hàng đếm nhầm, trừ lại kho đến',
};

// ── Quy trình (khớp src/lib/production/workflows.ts) ──
export type StepPhase = 'doing' | 'done' | 'received' | 'delivered';
export type StepActor = 'kitchen' | 'store' | 'manager';
export type StockEffect = 'none' | 'in' | 'out';
export interface WorkflowStep {
  key: string;
  label: string;
  phase: StepPhase;
  actor: StepActor;
  requirePhoto: boolean;
  minPhotos: number;
  requireChecklist: boolean;
  notifyCustomer: boolean;
  stock: StockEffect;
  optional: boolean;
  hint?: string;
  /** Tổ (nhóm nhân sự) phụ trách bước — app Bếp chế độ "mỗi tab 1 tổ" */
  groupId?: number | null;
  /** Chụp từng chiếc (số ảnh = số bánh), mỗi ảnh bán trên web khách. undefined = tự động ở Bánh bán sẵn */
  photoPerUnit?: boolean;
  /** Server tính: số ảnh phải chụp ở bước chụp từng chiếc */
  unitPhotos?: number;
  /** Chỉ áp dụng cho hàng cần ship (đơn lấy tại CH tự bỏ qua) */
  onlyDelivery?: boolean;
  /** Checklist bắt buộc của bước (cài trong quy trình), chép vào checklist của việc khi tạo */
  checklist?: string[];
  /** Server tính: Id các mục checklist của việc thuộc bước này */
  checklistIds?: string[];
  /** Xong bước → đẩy tem cần in sang POS → In tem mã vạch. undefined = tự bật ở bước "Đã xong" của Bánh lẻ / Bánh bán sẵn */
  printLabels?: boolean;
  /** Server tính: bước không áp dụng cho việc này (chỉ đơn ship ở đơn lấy tại CH) */
  notApplicable?: boolean;
  /** Server tính: Gọi nguyên liệu — bước cuối xác nhận số lượng (pop-up) → phiếu xuất kho NVL chờ duyệt */
  confirmQty?: boolean;
  /** Server tính: Kiểm kê cuối ca — bước cuối là bảng kiểm kê (theo dữ liệu · thực tế · khớp) */
  countStock?: boolean;
  /** Server tính: Chuyển hàng — bước cuối cửa hàng đếm số thực nhận (cho phép 0, lệch phải ghi lý do) */
  receiveQty?: boolean;
}
export interface Workflow {
  Id: number;
  Name: string;
  Kind: TaskKind;
  Description: string;
  IsDefault: boolean;
  IsActive: boolean;
  Steps: WorkflowStep[];
  TaskCount?: number;
  UpdatedBy?: string | null;
  UpdatedAt?: string | null;
}
export interface StepLogEntry {
  key: string;
  label: string;
  by: string;
  at: string;
  photos?: TaskPhoto[];
  note?: string;
  skipped?: string[];
  stock?: string[];
}
export const PHASE_LABELS: Record<StepPhase, string> = { doing: 'Đang làm', done: 'Đã xong', received: 'CH đã nhận', delivered: 'Đã giao khách' };
export const ACTOR_LABELS: Record<StepActor, string> = { kitchen: 'Bếp (thợ bánh)', store: 'Cửa hàng / quầy', manager: 'Quản lý' };
export const STOCK_LABELS: Record<StockEffect, string> = { none: 'Không tính kho', in: 'Tăng kho thành phẩm', out: 'Giảm kho thành phẩm' };

/** Quyền trên Công việc sản xuất → bấm được bước của nhóm nào (giống server lib/production/actorRights.ts). */
export interface TaskRights {
  view: boolean;
  create: boolean;
  edit: boolean;
}
export const canDoStep = (r: TaskRights, s: WorkflowStep) => (s.actor === 'manager' ? r.create : s.actor === 'kitchen' ? r.edit : r.view);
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
  /** Mục bắt buộc chép từ checklist của bước quy trình — phải tích mới qua bước đó */
  stepKey?: string | null;
  stepLabel?: string | null;
}

export interface TaskShip {
  Id: number;
  Provider: 'ahamove' | 'lalamove';
  /** booking | assigning | accepted | picked_up | completed | cancelled | failed */
  Status: string;
  ShareLink: string | null;
  DriverName: string | null;
  DriverPhone: string | null;
  DriverPlate: string | null;
  Fee: number | null;
  FeePayer: string | null;
  Cod: number;
}

export interface Task {
  Id: number;
  Code: string;
  Kind: TaskKind;
  WorkflowId: number | null;
  WorkflowName: string | null;
  Steps: WorkflowStep[];
  StepIndex: number;
  StepLog: StepLogEntry[];
  NextSteps: WorkflowStep[];
  IsFinished: boolean;
  /** Lúc xong bước cuối quy trình (null = chưa xong) */
  FinishedAt?: string | null;
  ChatOrderId: number | null;
  Title: string;
  Priority: number;
  Detail: string;
  Items: TaskItem[];
  DueAt: string | null;
  AssignedTo: string | null;
  /** Người hỗ trợ (gọi thêm từ tổ / tầng khác) */
  Helpers?: string[];
  /** Nhóm nhân sự được giao (Quản trị → App Bếp: tab & nhóm) */
  AssignedGroupId?: number | null;
  AssignedGroupName?: string | null;
  Status: TaskStatus;
  Photos: TaskPhoto[];
  RefPhotos: TaskPhoto[];
  Checklist: ChecklistItem[];
  CommentCount: number;
  StartedBy: string | null;
  StartedAt: string | null;
  CompletedBy: string | null;
  CompletedAt: string | null;
  ReceivedBy: string | null;
  ReceivedAt: string | null;
  DeliveredBy: string | null;
  DeliveredAt: string | null;
  CustomerNotifiedAt: string | null;
  NotifyError: string | null;
  /** Gọi nguyên liệu: phiếu xuất kho NVL (chờ kế toán duyệt) */
  InvoiceId?: number | null;
  InvoiceCode?: string | null;
  InvoiceStatus?: string | null;
  InvoiceError?: string | null;
  /** Cửa hàng / kho của việc (chuyển hàng: kho ĐẾN) */
  StoreId?: number;
  StoreName?: string | null;
  /** Chuyển hàng: kho ĐI */
  FromStoreId?: number | null;
  FromStoreName?: string | null;
  /** Chuyển hàng: báo cáo lệch khi nhận */
  Discrepancy?: TransferDiscrepancy | null;
  /** Kiểm kê cuối ca: trạng thái xử lý lệch + quyết định của quản lý */
  StocktakeState?: StocktakeState | null;
  StocktakeReview?: StocktakeReview | null;
  CreatedBy: string;
  CreatedAt: string;
  OrderCode: string | null;
  OrderStatus: string | null;
  CustomerName: string | null;
  Phone: string | null;
  Address: string | null;
  DeliveryMethod: 'pickup' | 'delivery';
  HasThread: boolean;
  /** Chuyến ship gần nhất qua Ahamove / Lalamove (null = chưa gọi ship) */
  Ship?: TaskShip | null;
  /** Thông tin đơn chat (bánh đặt / đơn web): chữ trên bánh, tổng tiền, ghi chú */
  Order?: {
    CakeMessage: string;
    Accessories: string;
    ShippingFee: number;
    Deposit: number;
    Total: number;
    Note: string;
    PayMethod?: 'cod' | 'transfer' | null;
    PaidAt?: string | null;
    PaidAmount?: number;
    /** Đơn web: 'design' = bánh đặt theo mẫu (bếp làm mới) */
    ShopKind?: string | null;
    /** Kênh đơn: web | facebook | zalo_oa | zalo_personal ... */
    Channel?: string | null;
  } | null;
}

export interface TaskComment {
  Id: number;
  TaskId: number;
  Kind: 'comment' | 'event';
  UserName: string;
  Body: string;
  Photos: TaskPhoto[];
  CreatedAt: string;
}

export type ColumnId = 'later' | 'pickup' | 'ship' | 'doing' | 'done' | 'received' | 'delivered';

export const COLUMNS: { id: ColumnId; label: string; hint: string }[] = [
  { id: 'later', label: 'Hôm sau', hint: 'Chưa làm, hạn từ ngày mai' },
  { id: 'pickup', label: 'Tại CH · hôm nay', hint: 'Chưa làm, khách lấy tại cửa hàng hôm nay / đã trễ' },
  { id: 'ship', label: 'Đi ship · hôm nay', hint: 'Chưa làm, giao ship hôm nay / đã trễ' },
  { id: 'doing', label: 'Đang làm', hint: 'Thợ đã nhận việc' },
  { id: 'done', label: 'Đã xong', hint: 'Bếp làm xong, có ảnh' },
  { id: 'received', label: 'CH đã nhận', hint: 'Quầy đã nhận bánh từ bếp' },
  { id: 'delivered', label: 'Đã giao', hint: 'Đã giao khách (7 ngày gần nhất)' },
];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'Chưa làm',
  doing: 'Đang làm',
  done: 'Đã xong',
  received: 'CH đã nhận',
  delivered: 'Đã giao khách',
  cancelled: 'Đã huỷ',
};
export const KIND_LABELS: Record<TaskKind, string> = { order: 'Bánh đặt', retail: 'Bánh lẻ', wholesale: 'Đơn sỉ', ready: 'Bánh bán sẵn', waste: 'Hủy hàng', material: 'Gọi nguyên liệu', stocktake: 'Kiểm kê cuối ca', transfer: 'Chuyển hàng' };
export const kindTone = (k: TaskKind) => (k === 'order' ? 'amber' : k === 'wholesale' ? 'blue' : k === 'ready' ? 'green' : k === 'waste' ? 'red' : k === 'material' ? 'blue' : k === 'stocktake' ? 'amber' : k === 'transfer' ? 'blue' : 'neutral') as
    | 'amber'
    | 'blue'
    | 'green'
    | 'red'
    | 'neutral';
/** Việc có khách nhận (có bước giao / hình thức nhận) */
export const hasCustomer = (k: TaskKind) => k === 'order' || k === 'wholesale';
/** Nhãn bước hiện tại: "Gato đã xong" / "Chưa làm" */
export const currentStepLabel = (t: Task) => (t.Status === 'cancelled' ? 'Đã huỷ' : t.StepIndex >= 0 ? t.Steps[t.StepIndex]?.label || STATUS_LABELS[t.Status] : 'Chưa làm');
export const PRIORITY_LABELS = ['Thấp', 'Bình thường', 'Cao', 'Gấp'];
export const UNIT_SUGGESTIONS = ['cái', 'hộp', 'lốc', 'khay', 'kg', 'chiếc', 'bánh'];

/** Việc thuộc cột nào — giống app: chưa làm → theo hạn (sau hôm nay = "Hôm sau") rồi theo hình thức nhận. */
export function columnOf(t: Task): ColumnId {
  if (t.Status === 'doing' || t.Status === 'done' || t.Status === 'received' || t.Status === 'delivered') return t.Status;
  if (t.DueAt) {
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (new Date(t.DueAt) >= endOfToday) return 'later';
  }
  return t.DeliveryMethod === 'delivery' ? 'ship' : 'pickup';
}

export const isOpen = (t: Task) => t.Status === 'todo' || t.Status === 'doing';
export const isOverdue = (t: Task) => isOpen(t) && !!t.DueAt && new Date(t.DueAt).getTime() < Date.now();

const pad = (n: number) => String(n).padStart(2, '0');

/** "Hôm nay 14:30" / "Mai 09:00" / "T6 21/11 08:00" */
export function fmtDue(d: string | null) {
  if (!d) return 'Chưa hẹn giờ';
  const x = new Date(d);
  const today = new Date();
  const day = (v: Date) => new Date(v.getFullYear(), v.getMonth(), v.getDate()).getTime();
  const diff = Math.round((day(x) - day(today)) / 86400000);
  const time = `${pad(x.getHours())}:${pad(x.getMinutes())}`;
  if (diff === 0) return `Hôm nay ${time}`;
  if (diff === 1) return `Mai ${time}`;
  if (diff === -1) return `Hôm qua ${time}`;
  const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][x.getDay()];
  return `${wd} ${pad(x.getDate())}/${pad(x.getMonth() + 1)} ${time}`;
}

export function fmtShort(d: string | null) {
  if (!d) return '';
  const x = new Date(d);
  return `${pad(x.getDate())}/${pad(x.getMonth() + 1)} ${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

/** Giá trị cho <input type="datetime-local"> theo giờ máy. */
export function toLocalInput(d: string | Date | null) {
  if (!d) return '';
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

export const fmtItem = (i: TaskItem) => `${Number(i.qty).toLocaleString('vi-VN')}${i.unit ? ' ' + i.unit : ' ×'} ${i.name}`;

export function priorityCls(p: number) {
  if (p >= 3) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (p === 2) return 'bg-amber-50 text-amber-800 border-amber-200';
  if (p === 0) return 'bg-slate-50 text-slate-500 border-slate-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}
