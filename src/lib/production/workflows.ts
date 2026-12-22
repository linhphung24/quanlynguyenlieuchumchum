/**
 * Quy trình sản xuất (Quản trị → Quy trình): danh sách bước cho từng loại việc (bánh đặt, bánh lẻ, đơn sỉ, bánh bán sẵn).
 *
 * Mỗi bước:
 *  - phase   : trạng thái việc sau khi xong bước (doing | done | received | delivered) — giữ cột Status cũ để
 *              bảng việc, đơn chat, thông báo, app cũ vẫn chạy. Phase các bước phải KHÔNG giảm dần.
 *  - actor   : ai được bấm bước này — kitchen (quyền SỬA Công việc sản xuất: thợ bánh), store (quyền XEM: quầy,
 *              trực page), manager (quyền THÊM: người giao việc).
 *  - requirePhoto / minPhotos : bắt buộc chụp ảnh (vd "Gato đã xong" phải có ảnh bánh)
 *  - requireChecklist : phải tích hết checklist trước khi qua bước
 *  - checklist : danh sách việc BẮT BUỘC của bước (cài sẵn trong quy trình). Tạo việc theo quy trình → các mục tự chép vào
 *              checklist của việc (gắn stepKey); muốn qua bước phải tích hết các mục của bước đó.
 *  - notifyCustomer : bánh đặt gắn hội thoại chat → gửi ảnh của bước này cho khách
 *  - stock   : tăng (in) / giảm (out) kho thành phẩm theo món của việc khi qua bước (bảng FgMovements)
 *  - groupId : TỔ phụ trách bước (nhóm nhân sự). App Bếp chế độ "mỗi tab 1 tổ": việc hiện ở tab tổ của bước đang chờ làm,
 *              ẩn khỏi tab tổ khác; tới bước của tổ → báo thành viên tổ.
 *  - photoPerUnit : chụp TỪNG CHIẾC (số ảnh = số bánh), mỗi ảnh thành 1 chiếc bán trên web khách (FgUnits).
 *              Bỏ trống ở quy trình Bánh bán sẵn = tự bật ở bước bắt buộc ảnh đầu tiên.
 *  - onlyDelivery : bước chỉ áp dụng cho hàng cần SHIP (hình thức nhận = giao hàng); đơn lấy tại cửa hàng tự bỏ qua
 *              (vd "Giao hàng": chụp ảnh lúc giao → gửi Zalo khách). Không tính kho, không được là bước cuối.
 *  - printLabels : xong bước → đẩy SỐ TEM cần in (= số bánh của việc, bước chụp từng chiếc thì mỗi chiếc 1 tem riêng) sang
 *              POS → In tem mã vạch ("Tem chờ in"). Bỏ trống ở Bánh lẻ / Bánh bán sẵn = tự bật ở bước "Đã xong" đầu tiên.
 *  - optional: được bỏ qua khi bấm bước sau (vd "CH đã nhận" khi bếp đưa thẳng shipper). Bước có tính kho không được tuỳ chọn.
 *
 * Việc lưu BẢN CHỤP các bước lúc tạo (ProductionTasks.Steps) → sửa quy trình không làm hỏng việc đang chạy.
 */
import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';

export const TASK_KINDS = ['order', 'retail', 'wholesale', 'ready', 'waste', 'material', 'stocktake', 'transfer'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const TASK_KIND_LABELS: Record<TaskKind, string> = {
  order: 'Bánh đặt',
  retail: 'Bánh lẻ',
  wholesale: 'Đơn sỉ',
  ready: 'Bánh bán sẵn',
  waste: 'Hủy hàng',
  material: 'Gọi nguyên liệu',
  stocktake: 'Kiểm kê cuối ca',
  transfer: 'Chuyển hàng',
};

export const STEP_PHASES = ['doing', 'done', 'received', 'delivered'] as const;
export type StepPhase = (typeof STEP_PHASES)[number];
export const PHASE_RANK: Record<string, number> = { todo: 0, doing: 1, done: 2, received: 3, delivered: 4 };
export const STEP_ACTORS = ['kitchen', 'store', 'manager'] as const;
export type StepActor = (typeof STEP_ACTORS)[number];
export const STOCK_EFFECTS = ['none', 'in', 'out'] as const;
export type StockEffect = (typeof STOCK_EFFECTS)[number];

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
  /** Hướng dẫn hiện cho nhân viên ở bước này (vd "Chụp rõ chữ trên bánh") */
  hint?: string;
  /** Tổ (ProductionGroups.Id) phụ trách bước — null = không gắn tổ */
  groupId?: number | null;
  /** Chụp từng chiếc → bán từng chiếc trên web. undefined = tự động (Bánh bán sẵn: bước bắt buộc ảnh đầu tiên) */
  photoPerUnit?: boolean;
  /** (server tính, chỉ để hiển thị) số ảnh phải chụp khi photoPerUnit = số bánh của việc */
  unitPhotos?: number;
  /** Chỉ áp dụng cho hàng cần ship (đơn lấy tại cửa hàng tự bỏ qua bước này) */
  onlyDelivery?: boolean;
  /** Checklist bắt buộc của bước (cài trong quy trình) — chép vào checklist của việc khi tạo, phải tích hết mới qua bước */
  checklist?: string[];
  /** (server tính) Id các mục checklist của việc thuộc bước này (phải tích hết trước khi qua bước) */
  checklistIds?: string[];
  /** Xong bước → đẩy tem cần in sang POS. undefined = tự động (Bánh lẻ / Bánh bán sẵn: bước "Đã xong" đầu tiên) */
  printLabels?: boolean;
  /** (server tính, chỉ để hiển thị) bước không áp dụng cho việc này — vd bước chỉ đơn ship ở đơn lấy tại CH */
  notApplicable?: boolean;
  /**
   * (server tính) Gọi nguyên liệu: bước CUỐI = người nhận xác nhận đúng số lượng (pop-up) → sinh phiếu xuất kho NVL chờ kế toán duyệt.
   * Không lưu trong quy trình — luôn là bước cuối của loại việc 'material'.
   */
  confirmQty?: boolean;
  /**
   * (server tính) Kiểm kê cuối ca: bước CUỐI = bảng kiểm kê (tồn theo dữ liệu · số thực tế · tick khớp) → "Hoàn thành".
   * Không lưu trong quy trình — luôn là bước cuối của loại việc 'stocktake'.
   */
  countStock?: boolean;
  /**
   * (server tính) Chuyển hàng: bước CUỐI = cửa hàng nhận đếm số thực nhận từng món (giống confirmQty); lệch → báo cáo lệch
   * cho quản lý. Không lưu trong quy trình — luôn là bước cuối của loại việc 'transfer'.
   */
  receiveQty?: boolean;
}

/** Bước "Giao hàng" (chỉ đơn ship): chụp ảnh lúc giao, ảnh tự gửi Zalo cho khách. */
export const SHIPPING_STEP_KEY = 'shipping';
export function shippingStep(): WorkflowStep {
  return {
    key: SHIPPING_STEP_KEY,
    label: 'Giao hàng',
    phase: 'received',
    actor: 'store',
    requirePhoto: true,
    minPhotos: 1,
    requireChecklist: false,
    notifyCustomer: true,
    stock: 'none',
    optional: false,
    onlyDelivery: true,
    hint: 'Đơn ship: chụp ảnh hàng khi giao cho shipper — ảnh tự gửi Zalo cho khách xem và phản hồi',
  };
}

/** Bước có chụp từng chiếc không (xem WorkflowStep.photoPerUnit). */
export function isUnitPhotoStep(steps: WorkflowStep[], idx: number, kind: TaskKind) {
  const s = steps[idx];
  if (!s) return false;
  if (s.photoPerUnit !== undefined) return !!s.photoPerUnit;
  return kind === 'ready' && s.requirePhoto && steps.findIndex((x) => x.requirePhoto) === idx;
}

/** Loại việc có thể đẩy tem in (làm ra bánh bán được). */
export const LABEL_KINDS: TaskKind[] = ['retail', 'ready', 'order', 'wholesale'];

/** Bước có đẩy tem cần in không (xem WorkflowStep.printLabels). */
export function isLabelStep(steps: WorkflowStep[], idx: number, kind: TaskKind) {
  const s = steps[idx];
  if (!s || !LABEL_KINDS.includes(kind)) return false;
  if (s.printLabels !== undefined) return !!s.printLabels;
  return (kind === 'ready' || kind === 'retail') && s.phase === 'done' && steps.findIndex((x) => x.phase === 'done') === idx;
}

export const MAX_STEP_CHECKLIST = 20;

/** Chuẩn hoá checklist của 1 bước: bỏ dòng trống / trùng, tối đa MAX_STEP_CHECKLIST mục, mỗi mục ≤ 300 ký tự. */
export function normalizeStepChecklist(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\r?\n/) : [];
  const out: string[] = [];
  for (const x of list) {
    const t = String(x ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, MAX_STEP_CHECKLIST);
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
  CreatedBy: string | null;
  CreatedAt: Date | null;
  UpdatedBy: string | null;
  UpdatedAt: Date | null;
}

const step = (s: Partial<WorkflowStep> & Pick<WorkflowStep, 'key' | 'label' | 'phase' | 'actor'>): WorkflowStep => ({
  requirePhoto: false,
  minPhotos: 0,
  requireChecklist: false,
  notifyCustomer: false,
  stock: 'none',
  optional: false,
  ...s,
});

/** Checklist bước "Đã giao khách" của đơn khách (Bánh đặt / Đơn web). Đơn đã chuyển khoản đủ thì hệ thống tự tích
 *  + tự hoàn thành bước (tasks.ts → autoFinishPaidOrderTask). */
export const PAYMENT_CHECK_ITEM = 'Kiểm tra đã nhận tiền của khách hàng';

/** Quy trình mặc định — tạo sẵn lần đầu, và dùng cho việc cũ chưa gắn quy trình. */
export const DEFAULT_STEPS: Record<TaskKind, WorkflowStep[]> = {
  order: [
    step({ key: 'start', label: 'Nhận việc', phase: 'doing', actor: 'kitchen', optional: true }),
    step({
      key: 'baked',
      label: 'Gato đã xong',
      phase: 'done',
      actor: 'kitchen',
      requirePhoto: true,
      minPhotos: 1,
      notifyCustomer: true,
      stock: 'in',
      hint: 'Chụp rõ mặt bánh và chữ trên bánh — ảnh tự gửi khách xem và chốt',
    }),
    step({ key: 'received', label: 'Cửa hàng đã nhận', phase: 'received', actor: 'store', optional: true }),
    shippingStep(),
    step({ key: 'delivered', label: 'Đã giao khách', phase: 'delivered', actor: 'store', stock: 'out', checklist: [PAYMENT_CHECK_ITEM] }),
  ],
  retail: [
    step({ key: 'start', label: 'Nhận việc', phase: 'doing', actor: 'kitchen', optional: true }),
    // Bánh lẻ (đơn nhỏ lẻ): KHÔNG chụp ảnh
    step({ key: 'baked', label: 'Làm xong', phase: 'done', actor: 'kitchen' }),
    step({
      key: 'received',
      label: 'Quầy đã nhận',
      phase: 'received',
      actor: 'store',
      stock: 'in',
      hint: 'Đếm đủ số lượng trước khi bấm — số này cộng vào kho thành phẩm',
    }),
  ],
  wholesale: [
    step({ key: 'start', label: 'Nhận việc', phase: 'doing', actor: 'kitchen', optional: true }),
    step({
      key: 'baked',
      label: 'Đã làm xong',
      phase: 'done',
      actor: 'kitchen',
      requirePhoto: true,
      minPhotos: 1,
      stock: 'in',
      hint: 'Chụp toàn bộ hàng của đơn (đủ số lượng, đóng gói)',
    }),
    step({ key: 'received', label: 'Cửa hàng đã nhận', phase: 'received', actor: 'store', optional: true }),
    shippingStep(),
    step({ key: 'delivered', label: 'Đã giao khách sỉ', phase: 'delivered', actor: 'store', stock: 'out' }),
  ],
  ready: [
    step({ key: 'start', label: 'Nhận việc', phase: 'doing', actor: 'kitchen', optional: true }),
    step({
      key: 'baked',
      label: 'Bánh đã xong',
      phase: 'done',
      actor: 'kitchen',
      requirePhoto: true,
      minPhotos: 1,
      photoPerUnit: true,
      hint: 'Chụp riêng từng chiếc bánh — mỗi ảnh hiện lên web cho khách chọn đặt',
    }),
    step({
      key: 'displayed',
      label: 'Đã bày quầy',
      phase: 'received',
      actor: 'store',
      stock: 'in',
      hint: 'Bánh lên tủ bán — cộng vào kho thành phẩm',
    }),
  ],
  // Gọi nguyên liệu (bếp → kho nguyên liệu): kho soạn + bàn giao, người gọi chụp ảnh + xác nhận số lượng → phiếu xuất kho NVL
  // (chờ kế toán duyệt). Không đụng kho thành phẩm. Tổ kho được gắn khi tạo việc lần đầu (lib/production/materialRequest.ts).
  material: [
    step({ key: 'picking', label: 'Kho nhận & soạn hàng', phase: 'doing', actor: 'store', optional: true }),
    step({
      key: 'handed',
      label: 'Kho đã bàn giao',
      phase: 'done',
      actor: 'store',
      hint: 'Giao đủ nguyên liệu cho người gọi rồi bấm — người gọi sẽ nhận thông báo để kiểm và xác nhận',
    }),
    step({
      key: 'confirmed',
      label: 'Người nhận xác nhận',
      phase: 'received',
      actor: 'store',
      requirePhoto: true,
      minPhotos: 1,
      hint: 'Chụp ảnh nguyên liệu đã nhận, kiểm đúng số lượng rồi xác nhận — hệ thống tự lập phiếu xuất kho chờ kế toán duyệt',
    }),
  ],
  // Kiểm kê cuối ca (tự tạo khi chốt ca POS, giao Tổ bán hàng): đếm từng món thành phẩm, so với tồn theo dữ liệu lúc chốt ca.
  // Chỉ ghi nhận kết quả (không tự điều chỉnh kho thành phẩm).
  stocktake: [
    step({
      key: 'counted',
      label: 'Hoàn thành kiểm kê',
      phase: 'done',
      actor: 'store',
      hint: 'Đếm từng món trong tủ: khớp thì tick "Khớp", lệch thì nhập số thực tế. Đủ hết các dòng mới bấm Hoàn thành',
    }),
  ],
  // Chuyển hàng giữa các kho thành phẩm (xưởng → cửa hàng, cửa hàng ↔ cửa hàng) — lib/production/transfers.ts.
  // Bước giảm kho = trừ kho đi; bước CUỐI (tăng kho) = cửa hàng nhận đếm số thực nhận, cộng kho đến đúng số đó.
  // Tổ của bước lấy theo cửa hàng (tổ kho đi / tổ kho đến), không theo quy trình.
  transfer: [
    step({
      key: 'dispatch',
      label: 'Soạn & xuất hàng',
      phase: 'doing',
      actor: 'store',
      requirePhoto: true,
      minPhotos: 1,
      stock: 'out',
      hint: 'Soạn đủ hàng, chụp ảnh toàn bộ hàng lên xe rồi bấm — số lượng trừ khỏi kho đi',
    }),
    step({
      key: 'received',
      label: 'Cửa hàng nhận hàng',
      phase: 'done',
      actor: 'store',
      requirePhoto: true,
      minPhotos: 1,
      stock: 'in',
      hint: 'Đếm từng món, nhập số thực nhận, chụp ảnh hàng đã nhận. Lệch số thì ghi lý do — hệ thống báo quản lý',
    }),
  ],
  // Hủy hàng (hết hạn — tự tạo lúc ~21h, hoặc hỏng — tạo tay): bước giảm kho ghi vào sổ hủy hàng (FgMovements kind 'waste')
  waste: [
    step({
      key: 'collect',
      label: 'Gom hàng & chụp ảnh',
      phase: 'doing',
      actor: 'store',
      requirePhoto: true,
      minPhotos: 1,
      hint: 'Gom đủ số bánh cần hủy, chụp rõ toàn bộ hàng hủy (nhìn thấy số lượng)',
    }),
    step({
      key: 'disposed',
      label: 'Đã hủy hàng',
      phase: 'done',
      actor: 'store',
      stock: 'out',
      hint: 'Bỏ hàng đi rồi mới bấm — số lượng trừ khỏi kho thành phẩm, ghi vào sổ hủy hàng',
    }),
  ],
};

export const DEFAULT_NAMES: Record<TaskKind, string> = {
  order: 'Bánh đặt (gato theo đơn)',
  retail: 'Bánh lẻ (bếp → quầy)',
  wholesale: 'Đơn sỉ',
  ready: 'Bánh bán sẵn (bày tủ)',
  waste: 'Hủy hàng (hết hạn / hỏng)',
  material: 'Báo gọi nguyên liệu (bếp → kho)',
  stocktake: 'Kiểm kê thành phẩm cuối ca',
  transfer: 'Chuyển hàng (xưởng → cửa hàng)',
};

export const isTaskKind = (v: unknown): v is TaskKind => TASK_KINDS.includes(v as TaskKind);

/** Chèn bước Giao hàng trước bước "Đã giao" đầu tiên (nếu chưa có bước chỉ đơn ship và việc chưa tới đó). */
function withShippingStep(steps: WorkflowStep[], doneIndex = -1): WorkflowStep[] | null {
  if (steps.some((s) => s.onlyDelivery || s.key === SHIPPING_STEP_KEY)) return null;
  const at = steps.findIndex((s) => s.phase === 'delivered');
  if (at <= 0 || at <= doneIndex || PHASE_RANK[steps[at - 1].phase] > PHASE_RANK.received) return null;
  return [...steps.slice(0, at), shippingStep(), ...steps.slice(at)];
}

/** Bánh lẻ không chụp ảnh. Trả null nếu không có gì đổi. */
function withoutPhotos(steps: WorkflowStep[]): WorkflowStep[] | null {
  if (!steps.some((s) => s.requirePhoto || s.minPhotos)) return null;
  return steps.map((s) => ({ ...s, requirePhoto: false, minPhotos: 0 }));
}

/**
 * Chạy 1 lần (cờ ở ProductionSettings key `migr_ship_retail`, 30/11/2026):
 *  - quy trình + việc đang chạy Bánh đặt / Đơn sỉ: thêm bước "Giao hàng" (chỉ đơn ship) trước bước "Đã giao"
 *    (việc đang chạy chỉ chèn khi chưa tới bước đó)
 *  - quy trình + việc đang chạy Bánh lẻ: bỏ bắt buộc chụp ảnh
 * Admin sửa lại sau đó không bị ghi đè.
 */
/**
 * Chạy 1 lần (cờ `migr_pay_check`, 22/12/2026): thêm mục checklist PAYMENT_CHECK_ITEM vào bước "Đã giao" (phase
 * delivered, bước cuối) của mọi quy trình Bánh đặt (gồm quy trình đơn web) + việc Bánh đặt gắn đơn đang chạy.
 */
async function migratePaymentCheckOnce() {
  const claimed = await executeQuery<any>(
    `INSERT INTO ProductionSettings ([Key], Value, UpdatedBy, UpdatedAt)
     OUTPUT INSERTED.[Key]
     SELECT 'migr_pay_check', 'done', 'system', SYSUTCDATETIME()
     WHERE NOT EXISTS (SELECT 1 FROM ProductionSettings WHERE [Key] = 'migr_pay_check')`
  ).catch(() => []);
  if (!claimed.length) return;
  const deliveredStep = (steps: WorkflowStep[]) => {
    const last = steps[steps.length - 1];
    return last && last.phase === 'delivered' ? last : null;
  };
  const wfs = await executeQuery<{ Id: number; Steps: string }>(`SELECT Id, Steps FROM ProductionWorkflows WHERE Kind = 'order'`).catch(() => []);
  for (const w of wfs) {
    const steps = parseSteps(w.Steps);
    const last = deliveredStep(steps);
    if (!last || (last.checklist || []).includes(PAYMENT_CHECK_ITEM)) continue;
    last.checklist = normalizeStepChecklist([...(last.checklist || []), PAYMENT_CHECK_ITEM]);
    await executeNonQuery(`UPDATE ProductionWorkflows SET Steps = @S, UpdatedBy = 'system', UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
      Id: { type: sql.Int, value: w.Id },
      S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(steps) },
    }).catch(() => {});
  }
  const hasCols = await executeScalar<number>(
    `SELECT CASE WHEN COL_LENGTH('ProductionTasks', 'Steps') IS NOT NULL AND COL_LENGTH('ProductionTasks', 'Checklist') IS NOT NULL THEN 1 ELSE 0 END`
  ).catch(() => 0);
  if (!hasCols) return;
  const tasks = await executeQuery<{ Id: number; Steps: string | null; Checklist: string | null }>(
    `SELECT Id, Steps, Checklist FROM ProductionTasks
     WHERE Kind = 'order' AND ChatOrderId IS NOT NULL AND Status NOT IN ('delivered', 'cancelled')`
  ).catch(() => []);
  for (const t of tasks) {
    const steps = t.Steps ? parseSteps(t.Steps) : DEFAULT_STEPS.order;
    const last = deliveredStep(steps);
    if (!last) continue;
    let cl: any[] = [];
    try {
      cl = t.Checklist ? JSON.parse(t.Checklist) : [];
    } catch {
      cl = [];
    }
    if (!Array.isArray(cl) || cl.length >= 50 || cl.some((c) => c?.stepKey === last.key && c?.text === PAYMENT_CHECK_ITEM)) continue;
    cl.push({ id: Math.random().toString(36).slice(2, 10), text: PAYMENT_CHECK_ITEM, done: false, stepKey: last.key, stepLabel: last.label });
    await executeNonQuery('UPDATE ProductionTasks SET Checklist = @C WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.Id },
      C: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(cl) },
    }).catch(() => {});
  }
}

async function migrateWorkflowsOnce() {
  await executeNonQuery(`
    IF OBJECT_ID('ProductionSettings') IS NULL
      CREATE TABLE ProductionSettings ([Key] VARCHAR(50) NOT NULL PRIMARY KEY, Value NVARCHAR(MAX) NULL, UpdatedBy NVARCHAR(100) NULL, UpdatedAt DATETIME2 NULL);`);
  // "Giành" cờ trước khi chạy → chạy đúng 1 lần kể cả khi nhiều request cùng lúc
  const claimed = await executeQuery<any>(
    `INSERT INTO ProductionSettings ([Key], Value, UpdatedBy, UpdatedAt)
     OUTPUT INSERTED.[Key]
     SELECT 'migr_ship_retail', 'done', 'system', SYSUTCDATETIME()
     WHERE NOT EXISTS (SELECT 1 FROM ProductionSettings WHERE [Key] = 'migr_ship_retail')`
  ).catch(() => []);
  if (!claimed.length) return;
  const wfs = await executeQuery<{ Id: number; Kind: string; Steps: string }>('SELECT Id, Kind, Steps FROM ProductionWorkflows');
  for (const w of wfs) {
    const steps = parseSteps(w.Steps);
    const next = w.Kind === 'retail' ? withoutPhotos(steps) : w.Kind === 'order' || w.Kind === 'wholesale' ? withShippingStep(steps) : null;
    if (!next) continue;
    await executeNonQuery(`UPDATE ProductionWorkflows SET Steps = @S, UpdatedBy = 'system', UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`, {
      Id: { type: sql.Int, value: w.Id },
      S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(next) },
    });
  }
  const hasCols = await executeScalar<number>(
    `SELECT CASE WHEN COL_LENGTH('ProductionTasks', 'Steps') IS NOT NULL AND COL_LENGTH('ProductionTasks', 'StepIndex') IS NOT NULL THEN 1 ELSE 0 END`
  ).catch(() => 0);
  if (!hasCols) return;
  const tasks = await executeQuery<{ Id: number; Kind: string; Steps: string; StepIndex: number | null }>(
    `SELECT Id, Kind, Steps, StepIndex FROM ProductionTasks
     WHERE Steps IS NOT NULL AND Status NOT IN ('delivered', 'cancelled') AND Kind IN ('order', 'wholesale', 'retail')`
  ).catch(() => []);
  for (const t of tasks) {
    const steps = parseSteps(t.Steps);
    const idx = t.StepIndex == null ? -1 : Number(t.StepIndex);
    const next = t.Kind === 'retail' ? withoutPhotos(steps) : withShippingStep(steps, idx);
    if (!next) continue;
    await executeNonQuery('UPDATE ProductionTasks SET Steps = @S WHERE Id = @Id', {
      Id: { type: sql.Int, value: t.Id },
      S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(next) },
    }).catch(() => {});
  }
}

let schemaReady: Promise<void> | null = null;
export function ensureWorkflowSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await executeNonQuery(`
        IF OBJECT_ID('ProductionWorkflows') IS NULL
        BEGIN
          CREATE TABLE ProductionWorkflows (
            Id INT IDENTITY(1,1) PRIMARY KEY,
            Name NVARCHAR(150) NOT NULL,
            Kind VARCHAR(20) NOT NULL,
            Description NVARCHAR(1000) NULL,
            IsDefault BIT NOT NULL CONSTRAINT DF_ProductionWorkflows_IsDefault DEFAULT 0,
            IsActive BIT NOT NULL CONSTRAINT DF_ProductionWorkflows_IsActive DEFAULT 1,
            Steps NVARCHAR(MAX) NOT NULL,
            CreatedBy NVARCHAR(100) NULL,
            CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ProductionWorkflows_CreatedAt DEFAULT SYSUTCDATETIME(),
            UpdatedBy NVARCHAR(100) NULL,
            UpdatedAt DATETIME2 NULL
          );
        END`);
      await migrateWorkflowsOnce();
      await migratePaymentCheckOnce();
      // Mỗi loại việc luôn có ít nhất 1 quy trình mặc định
      for (const kind of TASK_KINDS) {
        const n = await executeScalar<number>('SELECT COUNT(*) FROM ProductionWorkflows WHERE Kind = @K', {
          K: { type: sql.VarChar(20), value: kind },
        });
        if (!n) {
          await executeNonQuery(
            `INSERT INTO ProductionWorkflows (Name, Kind, IsDefault, Steps, CreatedBy) VALUES (@N, @K, 1, @S, 'system')`,
            {
              N: { type: sql.NVarChar(150), value: DEFAULT_NAMES[kind] },
              K: { type: sql.VarChar(20), value: kind },
              S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(DEFAULT_STEPS[kind]) },
            }
          );
        }
      }
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

function parseSteps(s: unknown): WorkflowStep[] {
  if (!s) return [];
  try {
    const v = typeof s === 'string' ? JSON.parse(s) : s;
    return Array.isArray(v) ? (v as WorkflowStep[]) : [];
  } catch {
    return [];
  }
}

function mapWorkflow(r: any): Workflow {
  return {
    Id: Number(r.Id),
    Name: r.Name,
    Kind: r.Kind,
    Description: r.Description || '',
    IsDefault: !!r.IsDefault,
    IsActive: !!r.IsActive,
    Steps: parseSteps(r.Steps),
    TaskCount: r.TaskCount != null ? Number(r.TaskCount) : undefined,
    CreatedBy: r.CreatedBy || null,
    CreatedAt: r.CreatedAt || null,
    UpdatedBy: r.UpdatedBy || null,
    UpdatedAt: r.UpdatedAt || null,
  };
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30) || 'buoc';

/** Chuẩn hoá + kiểm tra danh sách bước. Ném lỗi tiếng Việt nếu sai. */
export function normalizeSteps(raw: unknown, kind?: TaskKind): WorkflowStep[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error('Quy trình cần ít nhất 1 bước');
  if (raw.length > 12) throw new Error('Tối đa 12 bước');
  const keys = new Set<string>();
  const steps = raw.map((r: any, i: number) => {
    const label = String(r?.label || '').trim().slice(0, 60);
    if (!label) throw new Error(`Bước ${i + 1} chưa có tên`);
    const phase = STEP_PHASES.includes(r?.phase) ? (r.phase as StepPhase) : null;
    if (!phase) throw new Error(`Bước "${label}" chưa chọn trạng thái`);
    let key = String(r?.key || '').trim() ? slug(String(r.key)) : slug(label);
    while (keys.has(key)) key = `${key}_${i + 1}`;
    keys.add(key);
    const photoPerUnit = r?.photoPerUnit === true ? true : r?.photoPerUnit === false ? false : undefined;
    const requirePhoto = !!r?.requirePhoto || photoPerUnit === true;
    const groupId = Number(r?.groupId) > 0 ? Math.floor(Number(r.groupId)) : null;
    const onlyDelivery = r?.onlyDelivery === true;
    const checklist = normalizeStepChecklist(r?.checklist);
    const printLabels = r?.printLabels === true ? true : r?.printLabels === false ? false : undefined;
    const stock: StockEffect = onlyDelivery ? 'none' : STOCK_EFFECTS.includes(r?.stock) ? r.stock : 'none';
    return {
      key,
      label,
      phase,
      actor: STEP_ACTORS.includes(r?.actor) ? (r.actor as StepActor) : 'kitchen',
      requirePhoto,
      minPhotos: requirePhoto ? Math.min(10, Math.max(1, Math.round(Number(r?.minPhotos) || 1))) : 0,
      requireChecklist: !!r?.requireChecklist,
      notifyCustomer: !!r?.notifyCustomer,
      stock,
      optional: stock === 'none' && !!r?.optional,
      hint: String(r?.hint || '').trim().slice(0, 300) || undefined,
      ...(groupId ? { groupId } : {}),
      ...(photoPerUnit !== undefined ? { photoPerUnit } : {}),
      ...(onlyDelivery ? { onlyDelivery } : {}),
      ...(checklist.length ? { checklist } : {}),
      ...(printLabels !== undefined && (!kind || LABEL_KINDS.includes(kind)) ? { printLabels } : {}),
    } as WorkflowStep;
  });
  for (let i = 1; i < steps.length; i++) {
    if (PHASE_RANK[steps[i].phase] < PHASE_RANK[steps[i - 1].phase]) {
      throw new Error(`Bước "${steps[i].label}" có trạng thái lùi so với bước trước — trạng thái phải tăng dần`);
    }
  }
  if (steps.reduce((n, s) => n + (s.checklist?.length || 0), 0) > 50) throw new Error('Tổng checklist của quy trình tối đa 50 mục');
  if (steps[steps.length - 1].optional) steps[steps.length - 1].optional = false; // bước cuối không bỏ qua được
  if (steps[steps.length - 1].onlyDelivery) throw new Error('Bước "chỉ đơn ship" không được là bước cuối — thêm bước "Đã giao khách" sau nó');
  const ins = steps.filter((s) => s.stock === 'in').length;
  const outs = steps.filter((s) => s.stock === 'out').length;
  if (ins > 1 || outs > 1) throw new Error('Mỗi quy trình chỉ có tối đa 1 bước tăng kho và 1 bước giảm kho');
  // Chỉ giảm kho (không tăng) được phép: vd giao bánh lấy sẵn trong tủ. Có cả 2 thì giảm phải sau tăng.
  // Chuyển hàng: ngược lại — giảm kho đi trước, tăng kho đến ở bước cuối (kiểm riêng trong saveWorkflow)
  if (kind !== 'transfer' && ins && outs && steps.findIndex((s) => s.stock === 'out') < steps.findIndex((s) => s.stock === 'in')) {
    throw new Error('Bước giảm kho phải đứng sau bước tăng kho');
  }
  return steps;
}

export async function listWorkflows(f: { kind?: TaskKind; activeOnly?: boolean } = {}) {
  await ensureWorkflowSchema();
  const where: string[] = [];
  const params: Record<string, { type: any; value: any }> = {};
  if (f.kind) {
    where.push('w.Kind = @K');
    params.K = { type: sql.VarChar(20), value: f.kind };
  }
  if (f.activeOnly) where.push('w.IsActive = 1');
  const rows = await executeQuery<any>(
    `SELECT w.*, (SELECT COUNT(*) FROM ProductionTasks t WHERE t.WorkflowId = w.Id) AS TaskCount
     FROM ProductionWorkflows w ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY CASE w.Kind WHEN 'order' THEN 0 WHEN 'retail' THEN 1 WHEN 'wholesale' THEN 2 WHEN 'ready' THEN 3 WHEN 'waste' THEN 4 ELSE 5 END, w.IsDefault DESC, w.Name`,
    params
  ).catch(async (e) => {
    // Bảng ProductionTasks chưa có cột WorkflowId (chưa tạo việc lần nào sau bản này)
    if (!/WorkflowId|ProductionTasks/i.test(String(e?.message))) throw e;
    const { ensureTaskSchema } = await import('./tasks');
    await ensureTaskSchema();
    return executeQuery<any>(
      `SELECT w.*, 0 AS TaskCount FROM ProductionWorkflows w ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY w.Kind, w.Name`,
      params
    );
  });
  return rows.map(mapWorkflow);
}

export async function getWorkflow(id: number): Promise<Workflow | null> {
  await ensureWorkflowSchema();
  const rows = await executeQuery<any>('SELECT * FROM ProductionWorkflows WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return rows[0] ? mapWorkflow(rows[0]) : null;
}

/**
 * Quy trình dùng cho việc mới: id chỉ định (phải đúng loại + đang dùng) hoặc quy trình mặc định của loại.
 * `required` = true → bắt buộc chọn (form tạo mới), false → lấy mặc định (đơn chat tự sinh việc, app cũ).
 */
export async function resolveWorkflowForKind(kind: TaskKind, workflowId?: number | null): Promise<Workflow> {
  await ensureWorkflowSchema();
  if (workflowId) {
    const w = await getWorkflow(Number(workflowId));
    if (!w) throw new Error('Không tìm thấy quy trình đã chọn');
    if (!w.IsActive) throw new Error(`Quy trình "${w.Name}" đã ngừng dùng`);
    if (w.Kind !== kind) throw new Error(`Quy trình "${w.Name}" dành cho ${TASK_KIND_LABELS[w.Kind]}, không dùng cho ${TASK_KIND_LABELS[kind]}`);
    if (!w.Steps.length) throw new Error(`Quy trình "${w.Name}" chưa có bước nào`);
    return w;
  }
  const rows = await executeQuery<any>(
    'SELECT TOP 1 * FROM ProductionWorkflows WHERE Kind = @K AND IsActive = 1 ORDER BY IsDefault DESC, Id',
    { K: { type: sql.VarChar(20), value: kind } }
  );
  if (!rows[0]) throw new Error(`Chưa có quy trình cho ${TASK_KIND_LABELS[kind]} — vào Quản trị → Quy trình sản xuất để tạo`);
  return mapWorkflow(rows[0]);
}

export interface SaveWorkflowInput {
  id?: number;
  name: string;
  kind: string;
  description?: string;
  isDefault?: boolean;
  isActive?: boolean;
  steps: unknown;
}

export async function saveWorkflow(input: SaveWorkflowInput, user: string) {
  await ensureWorkflowSchema();
  const name = String(input.name || '').trim().slice(0, 150);
  if (!name) throw new Error('Nhập tên quy trình');
  if (!isTaskKind(input.kind)) throw new Error('Chọn loại việc của quy trình');
  const kind = input.kind;
  const steps = normalizeSteps(input.steps, isTaskKind(input.kind) ? input.kind : undefined);
  if (kind === 'material') {
    // Không đụng kho thành phẩm; bước cuối = người nhận chụp ảnh + xác nhận số lượng (sinh phiếu xuất kho NVL)
    for (const s of steps) {
      s.stock = 'none';
      s.notifyCustomer = false;
      delete s.photoPerUnit;
      delete s.onlyDelivery;
    }
    const last = steps[steps.length - 1];
    last.requirePhoto = true;
    last.minPhotos = Math.max(1, last.minPhotos || 1);
    if (steps.length < 2) throw new Error('Quy trình Gọi nguyên liệu cần ít nhất 2 bước: kho bàn giao → người nhận xác nhận');
  }
  if (kind === 'stocktake') {
    // Chỉ ghi nhận số đếm: không tính kho, không gửi khách; bước cuối luôn là bảng kiểm kê
    for (const s of steps) {
      s.stock = 'none';
      s.notifyCustomer = false;
      delete s.photoPerUnit;
      delete s.onlyDelivery;
    }
  }
  if (kind === 'transfer') {
    // Bước cuối = nhận hàng (tăng kho đến), 1 bước giảm kho đi đứng trước. Tổ theo cửa hàng → bỏ tổ của bước.
    for (const s of steps) {
      s.notifyCustomer = false;
      delete s.photoPerUnit;
      delete s.onlyDelivery;
      delete s.groupId;
    }
    if (steps.length < 2) throw new Error('Quy trình Chuyển hàng cần ít nhất 2 bước: xuất hàng → cửa hàng nhận');
    const last = steps[steps.length - 1];
    if (last.stock !== 'in') throw new Error('Bước cuối của quy trình Chuyển hàng phải là bước TĂNG kho (cửa hàng nhận hàng)');
    const outIdx = steps.findIndex((s) => s.stock === 'out');
    if (outIdx < 0 || outIdx === steps.length - 1) throw new Error('Quy trình Chuyển hàng cần 1 bước GIẢM kho (xuất hàng) trước bước nhận');
  }
  if (kind === 'waste') {
    if (steps.some((s) => s.stock === 'in')) throw new Error('Quy trình Hủy hàng không có bước tăng kho');
    if (!steps.some((s) => s.stock === 'out')) throw new Error('Quy trình Hủy hàng cần 1 bước giảm kho (ghi sổ hủy hàng)');
  }
  const isActive = input.isActive !== false;
  const isDefault = !!input.isDefault && isActive;
  const params = {
    N: { type: sql.NVarChar(150), value: name },
    K: { type: sql.VarChar(20), value: kind },
    D: { type: sql.NVarChar(1000), value: String(input.description || '').trim().slice(0, 1000) || null },
    Def: { type: sql.Bit, value: isDefault ? 1 : 0 },
    Act: { type: sql.Bit, value: isActive ? 1 : 0 },
    S: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(steps) },
    U: { type: sql.NVarChar(100), value: user },
  };
  let id = Number(input.id) || 0;
  if (id) {
    const old = await getWorkflow(id);
    if (!old) throw new Error('Không tìm thấy quy trình');
    if (old.Kind !== kind && (old.TaskCount ?? 0) > 0) throw new Error('Không đổi loại việc của quy trình đã có việc dùng');
    await executeNonQuery(
      `UPDATE ProductionWorkflows SET Name = @N, Kind = @K, Description = @D, IsDefault = @Def, IsActive = @Act, Steps = @S,
         UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id`,
      { ...params, Id: { type: sql.Int, value: id } }
    );
    await logAudit(user, user, 'UPDATE', 'ProductionWorkflows', String(id), `Sửa quy trình "${name}" (${TASK_KIND_LABELS[kind]}, ${steps.length} bước): ${steps.map((s) => s.label).join(' → ')}`);
  } else {
    id = Number(
      await executeScalar<number>(
        `INSERT INTO ProductionWorkflows (Name, Kind, Description, IsDefault, IsActive, Steps, CreatedBy)
         OUTPUT INSERTED.Id VALUES (@N, @K, @D, @Def, @Act, @S, @U)`,
        params
      )
    );
    await logAudit(user, user, 'CREATE', 'ProductionWorkflows', String(id), `Tạo quy trình "${name}" (${TASK_KIND_LABELS[kind]}): ${steps.map((s) => s.label).join(' → ')}`);
  }
  if (isDefault) {
    await executeNonQuery('UPDATE ProductionWorkflows SET IsDefault = 0 WHERE Kind = @K AND Id <> @Id', {
      K: { type: sql.VarChar(20), value: kind },
      Id: { type: sql.Int, value: id },
    });
  }
  await ensureOneDefault(kind);
  return getWorkflow(id);
}

/** Loại việc nào cũng phải có 1 quy trình mặc định đang dùng (nếu còn quy trình đang dùng). */
async function ensureOneDefault(kind: TaskKind) {
  await executeNonQuery(
    `IF NOT EXISTS (SELECT 1 FROM ProductionWorkflows WHERE Kind = @K AND IsDefault = 1 AND IsActive = 1)
       UPDATE ProductionWorkflows SET IsDefault = 1
       WHERE Id = (SELECT TOP 1 Id FROM ProductionWorkflows WHERE Kind = @K AND IsActive = 1 ORDER BY Id)`,
    { K: { type: sql.VarChar(20), value: kind } }
  );
  await executeNonQuery('UPDATE ProductionWorkflows SET IsDefault = 0 WHERE Kind = @K AND IsActive = 0', {
    K: { type: sql.VarChar(20), value: kind },
  });
}

/** Xoá quy trình chưa có việc nào dùng; đã có việc → chỉ ngừng dùng (việc cũ giữ bản chụp các bước). */
export async function deleteWorkflow(id: number, user: string) {
  const w = (await listWorkflows()).find((x) => x.Id === id);
  if (!w) throw new Error('Không tìm thấy quy trình');
  const active = (await listWorkflows({ kind: w.Kind, activeOnly: true })).filter((x) => x.Id !== id);
  if (w.IsActive && !active.length) throw new Error(`Đây là quy trình duy nhất của ${TASK_KIND_LABELS[w.Kind]} — tạo quy trình khác trước khi xoá`);
  let archived = false;
  if ((w.TaskCount ?? 0) > 0) {
    await executeNonQuery('UPDATE ProductionWorkflows SET IsActive = 0, IsDefault = 0, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id', {
      Id: { type: sql.Int, value: id },
      U: { type: sql.NVarChar(100), value: user },
    });
    archived = true;
  } else {
    await executeNonQuery('DELETE FROM ProductionWorkflows WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  }
  await ensureOneDefault(w.Kind);
  await logAudit(user, user, archived ? 'UPDATE' : 'DELETE', 'ProductionWorkflows', String(id), `${archived ? 'Ngừng dùng' : 'Xoá'} quy trình "${w.Name}"`);
  return { archived };
}

// ───────────────────────── Tiện ích cho việc ─────────────────────────

/** Bước đã qua cuối cùng ứng với trạng thái cũ (việc tạo trước khi có quy trình). */
export function deriveStepIndex(steps: WorkflowStep[], status: string): number {
  const rank = PHASE_RANK[status] ?? 0;
  let idx = -1;
  steps.forEach((s, i) => {
    if (PHASE_RANK[s.phase] <= rank) idx = i;
  });
  return idx;
}

/** Các bước bấm được tiếp theo: bước kế + (nếu bước kế tuỳ chọn) các bước sau nó. */
export function nextSteps(steps: WorkflowStep[], stepIndex: number): WorkflowStep[] {
  const out: WorkflowStep[] = [];
  for (let i = stepIndex + 1; i < steps.length; i++) {
    if (steps[i].notApplicable) continue; // vd bước chỉ đơn ship ở đơn lấy tại CH
    out.push(steps[i]);
    if (!steps[i].optional) break;
  }
  return out;
}

export const ACTOR_LABELS: Record<StepActor, string> = {
  kitchen: 'Bếp (thợ bánh)',
  store: 'Cửa hàng / quầy',
  manager: 'Quản lý',
};
export const PHASE_LABELS: Record<StepPhase, string> = {
  doing: 'Đang làm',
  done: 'Đã xong',
  received: 'CH đã nhận',
  delivered: 'Đã giao khách',
};
