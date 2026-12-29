/**
 * Các tab (cột) của bảng Công việc trên app Bếp — cấu hình ở web: Quản trị → App Bếp: tab & nhóm.
 *
 * Mỗi tab = 1 bộ lọc: trạng thái việc + hạn (hôm nay / sau hôm nay, giờ VN) + hình thức nhận + loại việc.
 * Mỗi việc rơi vào tab ĐẦU TIÊN khớp (theo thứ tự) → không việc nào hiện 2 lần. Việc không khớp tab nào
 * vào tab "Khác" (app tự thêm khi có) để không bị mất.
 * Lưu ở bảng ProductionSettings (key/value), key 'board'. Chưa cấu hình = 7 tab mặc định giống bảng Trello cũ.
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { TASK_KINDS, TaskKind } from './workflows';

export const BOARD_STATUSES = ['todo', 'doing', 'done', 'received', 'delivered'] as const;
export type BoardStatus = (typeof BOARD_STATUSES)[number];
export const BOARD_ICONS = [
  'event',
  'store',
  'ship',
  'fire',
  'check',
  'inventory',
  'done',
  'cake',
  'bakery',
  'clock',
  'star',
  'list',
  'receipt',
  'bolt',
  'group',
] as const;
export type BoardIcon = (typeof BOARD_ICONS)[number];

export interface BoardTab {
  id: string;
  label: string;
  icon: BoardIcon;
  /** Trạng thái việc thuộc tab (≥ 1) */
  statuses: BoardStatus[];
  /** any | today (hạn đến hết hôm nay, trễ hạn hoặc chưa hẹn) | later (hạn từ ngày mai) */
  due: 'any' | 'today' | 'later';
  /** any | pickup (lấy tại CH) | delivery (đi ship) */
  fulfillment: 'any' | 'pickup' | 'delivery';
  /** Loại việc; rỗng = mọi loại */
  kinds: TaskKind[];
  hidden?: boolean;
}

/**
 * status = tab theo bộ lọc (tabs ở trên)
 * group  = mỗi tab là 1 TỔ (nhóm nhân sự đang dùng, xếp theo tên) + tab "Chưa giao tổ".
 *          Việc thuộc tổ: giao cho tổ đó, hoặc giao cho 1 người thuộc tổ (người ở nhiều tổ → tổ đầu tiên).
 */
/**
 * flow   = 3 tab theo việc của TỔ người đang xem: Đang làm · Chờ nhận việc · Dự kiến (việc sẽ tới tổ ở bước sau).
 *          Người không thuộc tổ nào (vd quản lý) thấy mọi việc. Trong tab chia 3 phần ưu tiên Cao → Bình thường → Thấp.
 */
export type BoardMode = 'status' | 'group' | 'flow';
export const FLOW_TABS = [
  { id: 'flow_doing', label: 'Đang làm', icon: 'fire' as const },
  { id: 'flow_waiting', label: 'Chờ nhận việc', icon: 'list' as const },
  { id: 'flow_expected', label: 'Dự kiến', icon: 'event' as const },
];
export const UNASSIGNED_GROUP_TAB = 'g0';
export const SHIP_GROUP_TAB = 'ship_out';
export const groupTabId = (groupId: number) => `g${groupId}`;

export interface BoardConfig {
  mode?: BoardMode;
  /** Chế độ tổ: trạng thái việc được hiện (mặc định chưa làm, đang làm, đã xong) */
  groupStatuses?: BoardStatus[];
  /** Chế độ tổ: thêm tab "Chưa giao tổ" (mặc định có) */
  unassignedTab?: boolean;
  /** Chế độ tổ: thêm tab "Giao hàng" = hàng cần ship đã làm xong, chưa giao (mặc định có) */
  shipTab?: boolean;
  tabs: BoardTab[];
  /** Tab mở sẵn khi vào app */
  initialTab: string;
  UpdatedBy?: string | null;
  UpdatedAt?: string | null;
}

export const OTHER_TAB_ID = '_other';
export const MAX_TABS = 15;

const tab = (id: string, label: string, icon: BoardIcon, statuses: BoardStatus[], extra: Partial<BoardTab> = {}): BoardTab => ({
  id,
  label,
  icon,
  statuses,
  due: 'any',
  fulfillment: 'any',
  kinds: [],
  ...extra,
});

export const DEFAULT_BOARD: BoardConfig = {
  tabs: [
    tab('later', 'Hôm sau', 'event', ['todo'], { due: 'later' }),
    tab('pickup', 'Tại CH · hôm nay', 'store', ['todo'], {
      fulfillment: 'pickup',
    }),
    tab('ship', 'Đi ship · hôm nay', 'ship', ['todo'], {
      fulfillment: 'delivery',
    }),
    tab('doing', 'Đang làm', 'fire', ['doing']),
    // Hàng cần ship đã làm xong (chưa giao) → tab Giao hàng, đứng trước "Đã xong" / "CH đã nhận"
    tab('shipping', 'Giao hàng', 'ship', ['done', 'received'], { fulfillment: 'delivery' }),
    tab('done', 'Đã xong', 'check', ['done']),
    tab('received', 'CH đã nhận', 'inventory', ['received']),
    tab('delivered', 'Đã giao', 'done', ['delivered']),
  ],
  initialTab: 'pickup',
  mode: 'status',
  groupStatuses: ['todo', 'doing', 'done'],
  unassignedTab: true,
  shipTab: true,
};

let ready: Promise<void> | null = null;
export function ensureSettingsTable(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('ProductionSettings') IS NULL
        CREATE TABLE ProductionSettings (
          [Key] VARCHAR(50) NOT NULL PRIMARY KEY,
          Value NVARCHAR(MAX) NULL,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/** Kiểm tra + chuẩn hoá cấu hình gửi lên (ném lỗi tiếng Việt). */
export function normalizeBoard(input: any): BoardConfig {
  const raw: any[] = Array.isArray(input?.tabs) ? input.tabs : [];
  if (!raw.length) throw new Error('Cần ít nhất 1 tab');
  if (raw.length > MAX_TABS) throw new Error(`Tối đa ${MAX_TABS} tab`);
  const seen = new Set<string>();
  const tabs = raw.map((t, i): BoardTab => {
    const label = String(t?.label || '')
      .trim()
      .slice(0, 40);
    if (!label) throw new Error(`Tab thứ ${i + 1} chưa có tên`);
    let id = String(t?.id || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 30);
    if (!id || id === OTHER_TAB_ID || seen.has(id)) id = `tab${i + 1}_${Math.random().toString(36).slice(2, 6)}`;
    seen.add(id);
    const statuses = (Array.isArray(t?.statuses) ? t.statuses : []).filter((s: any) => BOARD_STATUSES.includes(s));
    if (!statuses.length) throw new Error(`Tab "${label}" chưa chọn trạng thái việc`);
    const kinds = (Array.isArray(t?.kinds) ? t.kinds : []).filter((k: any) => TASK_KINDS.includes(k));
    return {
      id,
      label,
      icon: BOARD_ICONS.includes(t?.icon) ? t.icon : 'list',
      statuses: Array.from(new Set(statuses)) as BoardStatus[],
      due: t?.due === 'today' || t?.due === 'later' ? t.due : 'any',
      fulfillment: t?.fulfillment === 'pickup' || t?.fulfillment === 'delivery' ? t.fulfillment : 'any',
      kinds: Array.from(new Set(kinds)) as TaskKind[],
      hidden: t?.hidden === true,
    };
  });
  if (tabs.every((t) => t.hidden)) throw new Error('Phải hiện ít nhất 1 tab');
  const visible = tabs.filter((t) => !t.hidden);
  const initialTab = visible.some((t) => t.id === input?.initialTab) ? String(input.initialTab) : visible[0].id;
  const mode: BoardMode = input?.mode === 'group' || input?.mode === 'flow' ? input.mode : 'status';
  const gs = (Array.isArray(input?.groupStatuses) ? input.groupStatuses : DEFAULT_BOARD.groupStatuses!).filter((s: any) =>
    BOARD_STATUSES.includes(s)
  );
  if (mode === 'group' && !gs.length) throw new Error('Chế độ theo tổ: chọn ít nhất 1 trạng thái việc');
  return {
    mode,
    groupStatuses: Array.from(new Set(gs)) as BoardStatus[],
    unassignedTab: input?.unassignedTab !== false,
    shipTab: input?.shipTab !== false,
    tabs,
    initialTab,
  };
}

export async function getBoardConfig(): Promise<BoardConfig> {
  await ensureSettingsTable();
  const rows = await executeQuery<any>(`SELECT Value, UpdatedBy, UpdatedAt FROM ProductionSettings WHERE [Key] = 'board'`);
  if (!rows[0]?.Value) return DEFAULT_BOARD;
  try {
    return {
      ...normalizeBoard(JSON.parse(rows[0].Value)),
      UpdatedBy: rows[0].UpdatedBy,
      UpdatedAt: rows[0].UpdatedAt,
    };
  } catch {
    return DEFAULT_BOARD;
  }
}

export async function saveBoardConfig(input: any, user: string): Promise<BoardConfig> {
  const cfg = normalizeBoard(input);
  await ensureSettingsTable();
  await executeNonQuery(
    `MERGE ProductionSettings AS t USING (SELECT 'board' AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('board', @V, @U, SYSUTCDATETIME());`,
    {
      V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(cfg) },
      U: { type: sql.NVarChar(100), value: user },
    }
  );
  return getBoardConfig();
}

export async function resetBoardConfig() {
  await ensureSettingsTable();
  await executeNonQuery(`DELETE FROM ProductionSettings WHERE [Key] = 'board'`);
  return DEFAULT_BOARD;
}

/** Hết ngày hôm nay theo giờ VN (UTC+7), dạng mốc thời gian UTC. */
function endOfTodayVN(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 3600 * 1000);
  return Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() + 1) - 7 * 3600 * 1000;
}

interface BoardTaskLike {
  Id?: number;
  Kind: string;
  Status: string;
  DueAt: Date | string | null;
  DeliveryMethod: string;
  Priority?: number;
  DeliveredAt?: Date | string | null;
  AssignedTo?: string | null;
  /** Người hỗ trợ */
  Helpers?: string[];
  AssignedGroupId?: number | null;
  /** Tổ phụ trách bước đang chờ làm (WorkflowStep.groupId) */
  StepGroupId?: number | null;
  StepIndex?: number;
  Steps?: { groupId?: number | null; notApplicable?: boolean }[];
  StepLog?: { by: string }[];
  IsFinished?: boolean;
}

const time = (v: Date | string | null | undefined) => (v ? new Date(v).getTime() : null);
const STATUS_RANK: Record<string, number> = {
  doing: 0,
  todo: 0,
  done: 1,
  received: 1,
  delivered: 2,
};

/**
 * Thứ tự việc trong 1 tab (app làm y hệt ở tasks_screen.dart → compareBoardTasks):
 * việc chưa xong trước việc đã xong; rồi GIỜ CẦN LẤY sớm nhất lên đầu (chưa hẹn giờ xuống cuối),
 * cùng giờ → ưu tiên cao trước. Đã giao: giao mới nhất lên đầu.
 */
export function compareBoardTasks(a: BoardTaskLike, b: BoardTaskLike) {
  const sr = (STATUS_RANK[a.Status] ?? 1) - (STATUS_RANK[b.Status] ?? 1);
  if (sr) return sr;
  if (a.Status === 'delivered' && b.Status === 'delivered') return (time(b.DeliveredAt) ?? 0) - (time(a.DeliveredAt) ?? 0);
  const ad = time(a.DueAt);
  const bd = time(b.DueAt);
  if (ad !== bd) return ad == null ? 1 : bd == null ? -1 : ad - bd;
  const pr = (b.Priority ?? 1) - (a.Priority ?? 1);
  if (pr) return pr;
  return (a.Id ?? 0) - (b.Id ?? 0);
}

export interface BoardGroupLike {
  Id: number;
  Name: string;
  Members: { name: string; isLeader?: boolean }[];
}

/**
 * Chế độ theo tổ: tab = tổ. Trả tab (id, label, icon) + gắn BoardTab cho việc; việc không thuộc trạng thái đã chọn bị bỏ.
 * Việc thuộc tổ theo thứ tự:
 *  1. hàng cần SHIP đã làm xong, chưa giao → tab "Giao hàng" (nếu bật shipTab)
 *  2. việc chưa làm / đang làm có tổ được CHỌN khi tạo/giao việc → tab tổ đó
 *  3. tổ của BƯỚC đang chờ làm (quy trình gắn tổ) → tổ được giao → tổ của người được giao
 * initialTab = tổ của người đang xem (tổ mình làm trưởng trước, rồi tổ đầu tiên).
 */
export function assignGroupTabs<T extends BoardTaskLike>(tasks: T[], cfg: BoardConfig, groups: BoardGroupLike[], viewer?: string) {
  const statuses = cfg.groupStatuses?.length ? cfg.groupStatuses : DEFAULT_BOARD.groupStatuses!;
  const tabs = groups.map((g) => ({
    id: groupTabId(g.Id),
    label: g.Name,
    icon: 'group' as BoardIcon,
  }));
  const shipTab = cfg.shipTab !== false;
  if (shipTab) tabs.push({ id: SHIP_GROUP_TAB, label: 'Giao hàng', icon: 'ship' });
  if (cfg.unassignedTab !== false || !tabs.length)
    tabs.push({
      id: UNASSIGNED_GROUP_TAB,
      label: 'Chưa giao tổ',
      icon: 'list',
    });
  const ids = new Set(groups.map((g) => g.Id));
  const firstGroupOf = (name?: string | null) => (name ? groups.find((g) => g.Members.some((m) => m.name === name)) : undefined);
  const isShipping = (t: BoardTaskLike) => t.DeliveryMethod === 'delivery' && (t.Status === 'done' || t.Status === 'received');
  const out = tasks
    .filter((t) => statuses.includes(t.Status as BoardStatus) || (shipTab && isShipping(t)))
    .map((t) => {
      let id: string;
      const open = t.Status === 'todo' || t.Status === 'doing';
      if (shipTab && isShipping(t)) id = SHIP_GROUP_TAB;
      else if (open && t.AssignedGroupId && ids.has(t.AssignedGroupId)) id = groupTabId(t.AssignedGroupId);
      else if (t.StepGroupId && ids.has(t.StepGroupId)) id = groupTabId(t.StepGroupId);
      else if (t.AssignedGroupId && ids.has(t.AssignedGroupId)) id = groupTabId(t.AssignedGroupId);
      else {
        const g = firstGroupOf(t.AssignedTo);
        id = g ? groupTabId(g.Id) : UNASSIGNED_GROUP_TAB;
      }
      if (!tabs.some((x) => x.id === id)) id = OTHER_TAB_ID;
      return { ...t, BoardTab: id };
    })
    .sort(compareBoardTasks);
  const mine = (viewer && groups.find((g) => g.Members.some((m) => m.name === viewer && m.isLeader))) || firstGroupOf(viewer);
  return {
    tabs,
    initialTab: mine ? groupTabId(mine.Id) : tabs[0].id,
    tasks: out,
  };
}

export function matchTab(t: BoardTaskLike, tab: BoardTab, endToday: number) {
  if (!tab.statuses.includes(t.Status as BoardStatus)) return false;
  if (tab.kinds.length && !tab.kinds.includes(t.Kind as TaskKind)) return false;
  if (tab.fulfillment !== 'any' && (t.DeliveryMethod === 'delivery' ? 'delivery' : 'pickup') !== tab.fulfillment) return false;
  if (tab.due !== 'any') {
    const due = t.DueAt ? new Date(t.DueAt).getTime() : null;
    const later = due != null && due >= endToday;
    if (tab.due === 'later' ? !later : later) return false;
  }
  return true;
}

/** Tab giao hàng: chỉ hàng ĐI SHIP đã làm xong / CH đã nhận (chưa giao). */
export function isShipTab(tab: BoardTab) {
  return (
    tab.fulfillment === 'delivery' &&
    tab.statuses.length > 0 &&
    tab.statuses.every((s) => s === 'done' || s === 'received')
  );
}

/** Gắn `BoardTab` (id tab, hoặc '_other') cho từng việc theo cấu hình. */
export function assignBoardTabs<T extends BoardTaskLike>(tasks: T[], cfg: BoardConfig): (T & { BoardTab: string })[] {
  const tabs = cfg.tabs.filter((t) => !t.hidden);
  const end = endOfTodayVN();
  return tasks
    .map((t) => ({
      ...t,
      BoardTab: tabs.find((tab) => matchTab(t, tab, end))?.id ?? OTHER_TAB_ID,
    }))
    .sort(compareBoardTasks);
}


/** Mức ưu tiên → phần trong tab chế độ flow: 2 = Cao (Cao + Gấp), 1 = Bình thường, 0 = Thấp. */
export const priorityBucket = (p: number | undefined) => ((p ?? 1) >= 2 ? 2 : (p ?? 1) <= 0 ? 0 : 1);

/**
 * Chế độ "Đang làm · Chờ nhận việc · Dự kiến" (app làm y hệt phần chia ưu tiên ở tasks_screen.dart).
 * Tổ đang giữ việc ("owner") = tổ được chọn khi lên việc (việc chưa làm / đang làm) → tổ của bước đang chờ → tổ được giao → tổ của người được giao.
 *  - owner là tổ của người xem: tổ đã làm bước trước đó (hoặc người làm thuộc tổ) → Đang làm; chưa ai trong tổ bắt tay → Chờ nhận việc
 *  - owner là tổ khác nhưng 1 bước SAU thuộc tổ người xem (hoặc việc giao tổ / giao người xem) → Dự kiến
 *  - người hỗ trợ (Helpers): xem như người của tổ đang giữ việc
 *  - còn lại: không hiện
 * Người xem không thuộc tổ nào → mọi việc: đã làm ≥ 1 bước = Đang làm; chưa làm: hạn từ mai = Dự kiến, còn lại Chờ nhận việc.
 * Trong tab: ưu tiên Cao → Bình thường → Thấp, cùng mức theo compareBoardTasks.
 */
export function assignFlowTabs<T extends BoardTaskLike>(tasks: T[], groups: BoardGroupLike[], viewer?: string) {
  const mine = new Set(groups.filter((g) => g.Members.some((m) => m.name === viewer)).map((g) => g.Id));
  const ids = new Set(groups.map((g) => g.Id));
  const memberOf = (gid: number, name?: string | null) => !!name && groups.some((g) => g.Id === gid && g.Members.some((m) => m.name === name));
  const groupOfUser = (name?: string | null) => (name ? groups.find((g) => g.Members.some((m) => m.name === name))?.Id ?? null : null);
  const end = endOfTodayVN();
  const out: (T & { BoardTab: string })[] = [];
  for (const t of tasks) {
    if (t.IsFinished || t.Status === 'cancelled' || t.Status === 'delivered') continue;
    const idx = t.StepIndex ?? -1;
    const steps = t.Steps || [];
    const started = idx >= 0;
    let tab: string | null = null;
    if (!mine.size) {
      if (started) tab = 'flow_doing';
      else {
        const due = time(t.DueAt);
        tab = due != null && due >= end ? 'flow_expected' : 'flow_waiting';
      }
    } else {
      const open = t.Status === 'todo' || t.Status === 'doing';
      const owner =
        (open && t.AssignedGroupId && ids.has(t.AssignedGroupId) ? t.AssignedGroupId : null) ??
        (t.StepGroupId && ids.has(t.StepGroupId) ? t.StepGroupId : null) ??
        (t.AssignedGroupId && ids.has(t.AssignedGroupId) ? t.AssignedGroupId : null) ??
        groupOfUser(t.AssignedTo);
      // Người hỗ trợ xem việc như người của tổ đang giữ việc
      const helping = !!viewer && !!t.Helpers?.includes(viewer);
      if (helping && !owner) tab = started ? 'flow_doing' : 'flow_waiting';
      else if (owner && (mine.has(owner) || helping)) {
        const last = started ? steps[idx] : undefined;
        const lastBy = t.StepLog?.length ? t.StepLog[t.StepLog.length - 1].by : null;
        const byGroup =
          started &&
          ((last?.groupId != null && last.groupId === owner) ||
            (last?.groupId == null && memberOf(owner, lastBy)) ||
            (t.Status === 'doing' && memberOf(owner, t.AssignedTo)));
        tab = byGroup ? 'flow_doing' : 'flow_waiting';
      } else {
        const later = steps.slice(idx + 1).some((s) => !s.notApplicable && s.groupId != null && mine.has(s.groupId));
        if (later || (t.AssignedGroupId && mine.has(t.AssignedGroupId)) || (viewer && t.AssignedTo === viewer)) tab = 'flow_expected';
      }
    }
    if (tab) out.push({ ...t, BoardTab: tab });
  }
  out.sort((a, b) => priorityBucket(b.Priority) - priorityBucket(a.Priority) || compareBoardTasks(a, b));
  const initialTab = out.some((t) => t.BoardTab === 'flow_doing') ? 'flow_doing' : 'flow_waiting';
  return { tabs: FLOW_TABS, initialTab, tasks: out };
}
