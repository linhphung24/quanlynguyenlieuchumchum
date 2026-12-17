'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Modal,
  SearchInput,
  Spinner,
  btnDanger,
  btnPrimary,
  btnSecondary,
  fieldCls,
  inputCls,
  labelCls,
  pageCls,
  rowIconBtn,
  rowIconBtnDanger,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { KIND_LABELS, TASK_KINDS, TaskKind } from '@/components/production/taskTypes';
import { APP_ROLES, roleLabel } from '@/lib/constants';
import { fmtDate } from '@/lib/utils';

const FEATURE = 'Menu_Workflows';

// ── Kiểu dữ liệu (khớp src/lib/production/board.ts + groups.ts) ──
type BoardStatus = 'todo' | 'doing' | 'done' | 'received' | 'delivered';
interface BoardTab {
  id: string;
  label: string;
  icon: string;
  statuses: BoardStatus[];
  due: 'any' | 'today' | 'later';
  fulfillment: 'any' | 'pickup' | 'delivery';
  kinds: TaskKind[];
  hidden?: boolean;
}
interface BoardConfig {
  /** status = tab theo bộ lọc · group = mỗi tab là 1 tổ (nhóm nhân sự) */
  mode?: 'status' | 'group' | 'flow';
  groupStatuses?: BoardStatus[];
  unassignedTab?: boolean;
  shipTab?: boolean;
  tabs: BoardTab[];
  initialTab: string;
  UpdatedBy?: string | null;
  UpdatedAt?: string | null;
}
interface GroupMember {
  userId: number;
  username: string;
  name: string;
  role: string;
  isLeader: boolean;
}
interface Group {
  Id: number;
  Name: string;
  Description: string;
  Color: string;
  IsActive: boolean;
  Members: GroupMember[];
  TaskCount: number;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}
interface CandidateUser {
  id: number;
  username: string;
  name: string;
  role: string;
}

const STATUS_LABELS: Record<BoardStatus, string> = {
  todo: 'Chưa làm',
  doing: 'Đang làm',
  done: 'Đã xong',
  received: 'CH đã nhận',
  delivered: 'Đã giao',
};
const STATUSES = Object.keys(STATUS_LABELS) as BoardStatus[];
const DUE_LABELS = {
  any: 'Mọi hạn',
  today: 'Hôm nay (cả trễ hạn, chưa hẹn)',
  later: 'Từ ngày mai',
} as const;
const FULFILL_LABELS = {
  any: 'Mọi hình thức',
  pickup: 'Lấy tại cửa hàng',
  delivery: 'Đi ship',
} as const;
/** Biểu tượng trên app (Flutter vẽ theo tên) */
const ICON_LABELS: Record<string, string> = {
  event: 'Lịch',
  store: 'Cửa hàng',
  ship: 'Xe giao hàng',
  fire: 'Ngọn lửa (đang làm)',
  check: 'Dấu tích',
  inventory: 'Thùng hàng',
  done: 'Hoàn tất',
  cake: 'Bánh gato',
  bakery: 'Bánh mì',
  clock: 'Đồng hồ',
  star: 'Ngôi sao',
  list: 'Danh sách',
  receipt: 'Hoá đơn',
  bolt: 'Tia chớp (gấp)',
  group: 'Nhóm người',
};
const GROUP_COLORS: Record<string, string> = {
  orange: '#c8773a',
  green: '#15803d',
  blue: '#1d4ed8',
  red: '#b91c1c',
  amber: '#b45309',
  teal: '#0f766e',
  pink: '#be185d',
  slate: '#475569',
};

const rid = () => Math.random().toString(36).slice(2, 7);

/** Quản trị → App Bếp: tab trên điện thoại + nhóm nhân sự để giao việc theo nhóm. */
export default function KitchenAppPage() {
  const [view, setView] = useState<'tabs' | 'groups' | 'members' | 'alerts'>('tabs');
  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-1 text-sm">
          {(
            [
              ['tabs', 'Tab trên điện thoại', 'grid'],
              ['groups', 'Nhóm nhân sự', 'users'],
              ['members', 'Lọc nhân sự theo nhóm', 'filter'],
              ['alerts', 'Nhắc nhở nhóm Zalo', 'bell'],
            ] as const
          ).map(([k, label, icon]) => (
            <button
              key={k}
              onClick={() => setView(k)}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 border-b-2 ${
                view === k ? 'border-[#c8773a] text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon name={icon} /> {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-auto">
        {view === 'tabs' ? (
          <BoardTabsEditor />
        ) : view === 'groups' ? (
          <GroupsEditor />
        ) : view === 'members' ? (
          <MembersFilterView />
        ) : (
          <GroupAlertsEditor />
        )}
      </div>
    </div>
  );
}

// ═════════════════════════ Tab trên điện thoại ═════════════════════════

function BoardTabsEditor() {
  const { toast, hasPermission, user } = useApp();
  const api = useChatApi();
  const canEdit = user?.Role === 'admin' || hasPermission(FEATURE, 'edit');
  const [cfg, setCfg] = useState<BoardConfig | null>(null);
  const [defaults, setDefaults] = useState<BoardConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);

  const load = useCallback(async () => {
    try {
      const [d, g] = await Promise.all([
        api<{ board: BoardConfig; defaults: BoardConfig }>('/api/production/board'),
        api<{ groups: Group[] }>('/api/production/groups').catch(() => ({
          groups: [] as Group[],
        })),
      ]);
      setCfg(d.board);
      setDefaults(d.defaults);
      setGroups(g.groups);
      setDirty(false);
    } catch (e: any) {
      toast('Không tải được cấu hình tab: ' + e.message, 'error');
    }
  }, [api, toast]);
  useEffect(() => {
    load();
  }, [load]);

  if (!cfg) return <Spinner />;

  const update = (next: BoardConfig) => {
    setCfg(next);
    setDirty(true);
  };
  const setTab = (i: number, patch: Partial<BoardTab>) =>
    update({
      ...cfg,
      tabs: cfg.tabs.map((t, j) => (j === i ? { ...t, ...patch } : t)),
    });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= cfg.tabs.length) return;
    const tabs = [...cfg.tabs];
    [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
    update({ ...cfg, tabs });
  };
  const remove = (i: number) => {
    if (cfg.tabs.length <= 1) return toast('Cần ít nhất 1 tab', 'error');
    update({ ...cfg, tabs: cfg.tabs.filter((_, j) => j !== i) });
  };
  const add = () => {
    const id = 'tab_' + rid();
    update({
      ...cfg,
      tabs: [
        ...cfg.tabs,
        {
          id,
          label: 'Tab mới',
          icon: 'list',
          statuses: ['todo'],
          due: 'any',
          fulfillment: 'any',
          kinds: [],
        },
      ],
    });
    setOpen(id);
  };
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async () => {
    setSaving(true);
    try {
      const d = await api<{ board: BoardConfig }>('/api/production/board', {
        method: 'PUT',
        body: {
          mode: cfg.mode || 'status',
          groupStatuses: cfg.groupStatuses,
          unassignedTab: cfg.unassignedTab,
          shipTab: cfg.shipTab,
          tabs: cfg.tabs,
          initialTab: cfg.initialTab,
        },
      });
      setCfg(d.board);
      setDirty(false);
      toast('Đã lưu — app Bếp nhận tab mới ở lần tải danh sách tới', 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const reset = async () => {
    if (!confirm('Đặt lại về 7 tab mặc định?')) return;
    try {
      await api('/api/production/board', { method: 'DELETE' });
      toast('Đã đặt lại tab mặc định', 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const visible = cfg.tabs.filter((t) => !t.hidden);
  const mode = cfg.mode || 'status';
  const groupStatuses = cfg.groupStatuses || ['todo', 'doing', 'done'];
  const activeGroups = groups.filter((g) => g.IsActive);

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="text-[12px] text-slate-500 max-w-2xl leading-relaxed">
          Chế độ &quot;Theo trạng thái&quot;: mỗi tab là 1 bộ lọc việc theo <b>trạng thái</b>, <b>hạn</b>, <b>hình thức nhận</b> và{' '}
          <b>loại việc</b>. Một việc chỉ nằm ở <b>tab đầu tiên khớp</b> (theo thứ tự dưới đây) — nên đặt tab hẹp (vd &quot;Hôm sau&quot;)
          lên trước tab rộng. Việc không khớp tab nào sẽ hiện ở tab &quot;Khác&quot; trên app.
          {cfg.UpdatedBy && (
            <div className="mt-1">
              Sửa lần cuối: {cfg.UpdatedBy}
              {cfg.UpdatedAt ? ` · ${fmtDate(String(cfg.UpdatedAt))}` : ''}
            </div>
          )}
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            {dirty && <span className="text-[11px] text-amber-700">Có thay đổi chưa lưu</span>}
            <button className={btnSecondary} onClick={reset} disabled={saving}>
              <Icon name="undo" /> Mặc định
            </button>
            <button className={btnPrimary} onClick={save} disabled={saving || !dirty}>
              <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        )}
      </div>

      {/* Cách chia tab */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-2">
        <div className={labelCls}>Cách chia tab trên điện thoại</div>
        <div className="flex flex-wrap gap-4">
          {(
            [
              ['flow', 'Đang làm · Chờ nhận việc · Dự kiến', 'Mỗi người chỉ thấy việc của tổ mình; Dự kiến = việc sẽ tới tổ ở bước sau. Mỗi tab chia 3 phần ưu tiên Cao → Bình thường → Thấp.'],
              ['group', 'Mỗi tab là 1 tổ', 'Tab = các nhóm nhân sự (tổ). Người mở app thấy sẵn tab tổ của mình.'],
              ['status', 'Theo trạng thái / hạn', 'Tab là các bộ lọc tự đặt bên dưới (Hôm sau, Tại CH hôm nay, Đang làm...).'],
            ] as const
          ).map(([k, l, hint]) => (
            <label key={k} className="flex items-start gap-2 max-w-sm cursor-pointer">
              <input
                type="radio"
                className="mt-0.5"
                disabled={!canEdit}
                checked={mode === k}
                onChange={() => update({ ...cfg, mode: k })}
              />
              <span>
                <span className="font-medium text-slate-800">{l}</span>
                <span className="block text-slate-500">{hint}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="text-slate-500 border-t border-slate-100 pt-2">
          Thứ tự việc trong mỗi tab: việc chưa xong lên trước; <b>bánh đặt</b> xếp theo <b>ưu tiên cao → thấp</b> (cùng mức thì giờ cần sớm
          trước); việc khác xếp theo <b>giờ cần sớm nhất lên đầu</b>, chưa hẹn giờ xuống cuối.
        </div>
      </div>

      {mode === 'flow' && (
        <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-2">
          <div className={labelCls}>Xem trước trên điện thoại</div>
          <div className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-0.5">
            {['Đang làm', 'Chờ nhận việc', 'Dự kiến'].map((l, i) => (
              <span
                key={l}
                className={`px-3 py-1.5 whitespace-nowrap border-b-2 ${i === 0 ? 'border-[#c8773a] text-[#c8773a] font-medium' : 'border-transparent text-slate-600'}`}
              >
                {l}
              </span>
            ))}
          </div>
          <ul className="list-disc pl-5 text-slate-500 leading-relaxed space-y-0.5">
            <li>
              Tổ đang giữ việc = tổ được chọn khi lên việc (việc chưa xong) → tổ của bước quy trình đang chờ → tổ của người được giao.
            </li>
            <li>
              <b>Đang làm</b>: tổ mình đã bắt tay (đã làm bước trước đó hoặc người làm thuộc tổ). <b>Chờ nhận việc</b>: việc đã tới tổ mình nhưng chưa ai nhận.{' '}
              <b>Dự kiến</b>: việc còn ở tổ khác, có bước sau thuộc tổ mình (hoặc giao tổ / giao chính mình).
            </li>
            <li>Người không thuộc tổ nào (vd quản lý) thấy mọi việc. Mỗi tab chia 3 phần: ưu tiên Cao (gồm Gấp) → Bình thường → Thấp.</li>
          </ul>
          {!activeGroups.length && <div className="text-amber-700">Chưa có tổ nào — tạo ở mục &quot;Nhóm nhân sự&quot;.</div>}
        </div>
      )}

      {mode === 'group' && (
        <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-3">
          <div>
            <div className={labelCls}>Xem trước trên điện thoại</div>
            <div className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-0.5">
              {activeGroups.map((g, i) => (
                <span
                  key={g.Id}
                  className={`px-3 py-1.5 whitespace-nowrap border-b-2 ${i === 0 ? 'border-[#c8773a] text-[#c8773a] font-medium' : 'border-transparent text-slate-600'}`}
                >
                  {g.Name}
                </span>
              ))}
              {cfg.shipTab !== false && (
                <span className="px-3 py-1.5 whitespace-nowrap border-b-2 border-transparent text-slate-600">Giao hàng</span>
              )}
              {(cfg.unassignedTab !== false || !activeGroups.length) && (
                <span className="px-3 py-1.5 whitespace-nowrap border-b-2 border-transparent text-slate-600">Chưa giao tổ</span>
              )}
            </div>
            {!activeGroups.length && (
              <div className="mt-2 text-amber-700">Chưa có tổ nào — tạo ở mục &quot;Nhóm nhân sự&quot; phía trên.</div>
            )}
            <div className="mt-2 text-slate-500 leading-relaxed">
              Việc chưa làm / đang làm hiện ở tổ được chọn khi lên việc; sau đó theo tổ của bước quy trình đang chờ. Việc thuộc tổ khi được giao cho tổ đó, hoặc giao cho 1 người trong tổ (người ở nhiều tổ → tổ xếp trước theo tên). Tab mở sẵn =
              tổ của người đang đăng nhập. Tổ xếp theo tên — muốn đổi thứ tự thì đặt tên có số đầu (vd &quot;1. Tổ gato&quot;).
            </div>
          </div>
          <fieldset disabled={!canEdit} className="space-y-2">
            <div>
              <label className={labelCls}>Hiện việc ở trạng thái</label>
              <div className="flex flex-wrap gap-3">
                {STATUSES.map((s) => (
                  <label key={s} className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={groupStatuses.includes(s)}
                      onChange={() =>
                        update({
                          ...cfg,
                          groupStatuses: toggle(groupStatuses, s),
                        })
                      }
                    />
                    {STATUS_LABELS[s]}
                  </label>
                ))}
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={cfg.unassignedTab !== false}
                onChange={(e) => update({ ...cfg, unassignedTab: e.target.checked })}
              />
              Thêm tab &quot;Chưa giao tổ&quot; (việc chưa giao tổ / người nào)
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={cfg.shipTab !== false}
                onChange={(e) => update({ ...cfg, shipTab: e.target.checked })}
              />
              Thêm tab &quot;Giao hàng&quot; (hàng cần ship đã làm xong, chưa giao khách)
            </label>
          </fieldset>
        </div>
      )}

      {mode === 'status' && (
        <>
          {/* Xem trước thanh tab trên điện thoại */}
          <div className="bg-white border border-slate-200 rounded-lg p-3">
            <div className={labelCls}>Xem trước trên điện thoại</div>
            <div className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-0.5">
              {visible.map((t) => (
                <span
                  key={t.id}
                  className={`px-3 py-1.5 text-xs whitespace-nowrap border-b-2 ${
                    t.id === cfg.initialTab ? 'border-[#c8773a] text-[#c8773a] font-medium' : 'border-transparent text-slate-600'
                  }`}
                >
                  {t.label}
                </span>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="text-slate-500">Tab mở sẵn khi vào app:</span>
              <select
                className={`${fieldCls} w-56`}
                value={cfg.initialTab}
                disabled={!canEdit}
                onChange={(e) => update({ ...cfg, initialTab: e.target.value })}
              >
                {visible.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {cfg.tabs.map((t, i) => {
              const expanded = open === t.id;
              const summary = [
                t.statuses.map((s) => STATUS_LABELS[s]).join(', '),
                t.due !== 'any' ? DUE_LABELS[t.due] : '',
                t.fulfillment !== 'any' ? FULFILL_LABELS[t.fulfillment] : '',
                t.kinds.length ? t.kinds.map((k) => KIND_LABELS[k]).join(', ') : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <div key={t.id} className={t.hidden ? 'bg-slate-50' : ''}>
                  <div className="px-3 py-2 flex items-center gap-2">
                    <span className="w-6 text-center text-[11px] text-slate-400">{i + 1}</span>
                    <button className="flex-1 min-w-0 text-left" onClick={() => setOpen(expanded ? null : t.id)}>
                      <div className={`text-sm font-medium ${t.hidden ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                        {t.label} <span className="text-[11px] font-normal text-slate-400">· {ICON_LABELS[t.icon] || t.icon}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{summary}</div>
                    </button>
                    {t.id === cfg.initialTab && <Badge tone="amber">Mở sẵn</Badge>}
                    {t.hidden && <Badge>Đang ẩn</Badge>}
                    {canEdit && (
                      <>
                        <button className={rowIconBtn} title="Lên" onClick={() => move(i, -1)} disabled={i === 0}>
                          ▲
                        </button>
                        <button className={rowIconBtn} title="Xuống" onClick={() => move(i, 1)} disabled={i === cfg.tabs.length - 1}>
                          ▼
                        </button>
                        <button className={rowIconBtn} title={t.hidden ? 'Hiện' : 'Ẩn'} onClick={() => setTab(i, { hidden: !t.hidden })}>
                          <Icon name="eye" />
                        </button>
                        <button className={rowIconBtnDanger} title="Xoá tab" onClick={() => remove(i)}>
                          <Icon name="trash" />
                        </button>
                      </>
                    )}
                    <button className={rowIconBtn} onClick={() => setOpen(expanded ? null : t.id)} title="Sửa">
                      <Icon name="edit" />
                    </button>
                  </div>
                  {expanded && (
                    <fieldset disabled={!canEdit} className="px-10 pb-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className={labelCls}>Tên tab</label>
                        <input className={fieldCls} value={t.label} maxLength={40} onChange={(e) => setTab(i, { label: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelCls}>Biểu tượng</label>
                        <select className={fieldCls} value={t.icon} onChange={(e) => setTab(i, { icon: e.target.value })}>
                          {Object.entries(ICON_LABELS).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className={labelCls}>Trạng thái việc (chọn ít nhất 1)</label>
                        <div className="flex flex-wrap gap-3">
                          {STATUSES.map((s) => (
                            <label key={s} className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={t.statuses.includes(s)}
                                onChange={() => setTab(i, { statuses: toggle(t.statuses, s) })}
                              />
                              {STATUS_LABELS[s]}
                            </label>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className={labelCls}>Hạn (giờ Việt Nam)</label>
                        <select
                          className={fieldCls}
                          value={t.due}
                          onChange={(e) =>
                            setTab(i, {
                              due: e.target.value as BoardTab['due'],
                            })
                          }
                        >
                          {Object.entries(DUE_LABELS).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Hình thức nhận</label>
                        <select
                          className={fieldCls}
                          value={t.fulfillment}
                          onChange={(e) =>
                            setTab(i, {
                              fulfillment: e.target.value as BoardTab['fulfillment'],
                            })
                          }
                        >
                          {Object.entries(FULFILL_LABELS).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className={labelCls}>Loại việc (không chọn = mọi loại)</label>
                        <div className="flex flex-wrap gap-3">
                          {TASK_KINDS.map((k) => (
                            <label key={k} className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={t.kinds.includes(k)}
                                onChange={() => setTab(i, { kinds: toggle(t.kinds, k) })}
                              />
                              {KIND_LABELS[k]}
                            </label>
                          ))}
                        </div>
                      </div>
                    </fieldset>
                  )}
                </div>
              );
            })}
          </div>
          {canEdit && (
            <div className="flex items-center gap-2">
              <button className={btnSecondary} onClick={add} disabled={cfg.tabs.length >= 15}>
                <Icon name="plus" /> Thêm tab
              </button>
              {defaults && <span className="text-[11px] text-slate-400">Mặc định: {defaults.tabs.map((t) => t.label).join(' · ')}</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ═════════════════════════ Nhóm nhân sự ═════════════════════════

interface GroupDraft {
  id: number | null;
  name: string;
  description: string;
  color: string;
  isActive: boolean;
  members: { userId: number; isLeader: boolean }[];
}
const toDraft = (g: Group): GroupDraft => ({
  id: g.Id,
  name: g.Name,
  description: g.Description,
  color: g.Color,
  isActive: g.IsActive,
  members: g.Members.map((m) => ({ userId: m.userId, isLeader: m.isLeader })),
});
const blank = (): GroupDraft => ({
  id: null,
  name: '',
  description: '',
  color: 'orange',
  isActive: true,
  members: [],
});

function GroupsEditor() {
  const { toast } = useApp();
  const api = useChatApi();
  const [groups, setGroups] = useState<Group[]>([]);
  const [users, setUsers] = useState<CandidateUser[]>([]);
  const [rights, setRights] = useState({
    create: false,
    edit: false,
    delete: false,
    createUser: false,
  });
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<GroupDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const [newUser, setNewUser] = useState(false);

  const load = useCallback(
    async (selectId?: number | null) => {
      setLoading(true);
      try {
        const d = await api<{
          groups: Group[];
          users: CandidateUser[];
          rights: typeof rights;
        }>('/api/production/groups?manage=1');
        setGroups(d.groups);
        setUsers(d.users);
        setRights(d.rights);
        const pick = d.groups.find((g) => g.Id === selectId) || (selectId === undefined ? d.groups[0] : undefined);
        if (pick) setDraft(toDraft(pick));
        setDirty(false);
      } catch (e: any) {
        toast('Không tải được nhóm: ' + e.message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [api, toast]
  );
  useEffect(() => {
    load();
  }, [load]);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const current = groups.find((g) => g.Id === draft?.id) || null;
  const editable = draft ? (draft.id ? rights.edit : rights.create) : false;

  const change = (patch: Partial<GroupDraft>) => {
    if (!draft) return;
    setDraft({ ...draft, ...patch });
    setDirty(true);
  };
  const select = (g: Group | null) => {
    if (dirty && !confirm('Bỏ thay đổi chưa lưu?')) return;
    setDraft(g ? toDraft(g) : blank());
    setDirty(false);
    setQ('');
  };

  /** userId → tên các nhóm (đang dùng, khác nhóm đang sửa) mà người đó đã là thành viên */
  const otherGroupsOf = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const g of groups) {
      if (!g.IsActive || g.Id === draft?.id) continue;
      for (const mem of g.Members) m.set(mem.userId, [...(m.get(mem.userId) || []), g.Name]);
    }
    return m;
  }, [groups, draft?.id]);

  const candidates = useMemo(() => {
    if (!draft) return [];
    const inGroup = new Set(draft.members.map((m) => m.userId));
    const s = q.trim().toLowerCase();
    return users
      .filter(
        (u) =>
          !inGroup.has(u.id) &&
          (!onlyFree || !otherGroupsOf.has(u.id)) &&
          (!s || `${u.name} ${u.username} ${roleLabel(u.role)}`.toLowerCase().includes(s))
      )
      .slice(0, 30);
  }, [draft, users, q, onlyFree, otherGroupsOf]);

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast('Nhập tên nhóm', 'error');
    setSaving(true);
    try {
      const body = {
        name: draft.name,
        description: draft.description,
        color: draft.color,
        isActive: draft.isActive,
        members: draft.members,
      };
      const d = await api<{ group: Group }>(draft.id ? `/api/production/groups/${draft.id}` : '/api/production/groups', {
        method: draft.id ? 'PUT' : 'POST',
        body,
      });
      toast(draft.id ? 'Đã lưu nhóm' : 'Đã tạo nhóm', 'success');
      await load(d.group.Id);
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!draft?.id || !confirm(`Xoá nhóm "${draft.name}"? Nhóm đã có việc sẽ chỉ chuyển sang ngừng dùng.`)) return;
    try {
      const r = await api<{ deactivated: boolean }>(`/api/production/groups/${draft.id}`, { method: 'DELETE' });
      toast(r.deactivated ? 'Nhóm đã có việc — đã chuyển sang ngừng dùng' : 'Đã xoá nhóm', 'success');
      setDraft(null);
      await load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  /** Tạo tài khoản mới (qua /api/users — cần quyền Thêm ở Người dùng) rồi thêm luôn vào nhóm đang sửa. */
  const onUserCreated = async (username: string) => {
    setNewUser(false);
    try {
      const d = await api<{ users: CandidateUser[] }>('/api/production/groups?manage=1');
      setUsers(d.users);
      const u = d.users.find((x) => x.username.toLowerCase() === username.toLowerCase());
      if (u && draft) {
        setDraft({
          ...draft,
          members: [...draft.members, { userId: u.id, isLeader: false }],
        });
        setDirty(true);
        toast(`Đã thêm ${u.name} vào nhóm — bấm Lưu để ghi`, 'success');
      }
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  if (loading && !groups.length) return <Spinner />;

  return (
    <div className="flex h-full min-h-0">
      {/* Danh sách nhóm */}
      <div className="w-72 shrink-0 border-r border-slate-200 bg-white flex flex-col">
        <div className="p-3 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">{groups.length} nhóm</span>
          {rights.create && (
            <button className={btnPrimary} onClick={() => select(null)}>
              <Icon name="plus" /> Nhóm mới
            </button>
          )}
        </div>
        <div className="flex-1 overflow-auto">
          {!groups.length && (
            <div className="p-4 text-xs text-slate-400">
              Chưa có nhóm. Tạo nhóm (vd &quot;Bếp gato&quot;, &quot;Bếp bánh lẻ&quot;) rồi thêm nhân sự.
            </div>
          )}
          {groups.map((g) => (
            <button
              key={g.Id}
              onClick={() => select(g)}
              className={`w-full text-left px-3 py-2.5 border-b border-slate-100 ${draft?.id === g.Id ? 'bg-[#fdf6ec] shadow-[inset_3px_0_0_#c8773a]' : 'hover:bg-slate-50'}`}
            >
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    background: GROUP_COLORS[g.Color] || GROUP_COLORS.orange,
                  }}
                />
                <span className={`text-sm font-medium truncate ${g.IsActive ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                  {g.Name}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 pl-[18px]">
                {g.Members.length} người
                {g.TaskCount ? ` · ${g.TaskCount} việc đang mở` : ''}
                {!g.IsActive && ' · ngừng dùng'}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Sửa nhóm */}
      <div className="flex-1 overflow-auto">
        {!draft ? (
          <div className="p-6 text-sm text-slate-400">Chọn 1 nhóm bên trái để sửa.</div>
        ) : (
          <div className="p-4 max-w-3xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">{draft.id ? `Nhóm: ${current?.Name || draft.name}` : 'Nhóm mới'}</h2>
              <div className="flex items-center gap-2">
                {dirty && <span className="text-[11px] text-amber-700">Có thay đổi chưa lưu</span>}
                {draft.id && rights.delete && (
                  <button className={btnDanger} onClick={remove}>
                    <Icon name="trash" /> Xoá
                  </button>
                )}
                {editable && (
                  <button className={btnPrimary} onClick={save} disabled={saving || (!dirty && !!draft.id)}>
                    <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu'}
                  </button>
                )}
              </div>
            </div>
            {current?.UpdatedBy && (
              <div className="text-[11px] text-slate-500">
                Sửa lần cuối: {current.UpdatedBy}
                {current.UpdatedAt ? ` · ${fmtDate(String(current.UpdatedAt))}` : ''}
              </div>
            )}

            <fieldset
              disabled={!editable}
              className="bg-white border border-slate-200 rounded-lg p-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs"
            >
              <div>
                <label className={labelCls}>Tên nhóm *</label>
                <input
                  className={fieldCls}
                  value={draft.name}
                  maxLength={100}
                  placeholder="vd: Bếp gato"
                  onChange={(e) => change({ name: e.target.value })}
                />
              </div>
              <div>
                <label className={labelCls}>Màu</label>
                <div className="flex items-center gap-1.5 h-8">
                  {Object.entries(GROUP_COLORS).map(([k, c]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => change({ color: k })}
                      className={`w-5 h-5 rounded-full ${draft.color === k ? 'ring-2 ring-offset-1 ring-slate-400' : ''}`}
                      style={{ background: c }}
                      title={k}
                    />
                  ))}
                </div>
              </div>
              <div className="md:col-span-2">
                <label className={labelCls}>Mô tả</label>
                <input
                  className={fieldCls}
                  value={draft.description}
                  maxLength={500}
                  placeholder="Nhóm làm việc gì, ca nào..."
                  onChange={(e) => change({ description: e.target.value })}
                />
              </div>
              {draft.id && (
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={draft.isActive} onChange={(e) => change({ isActive: e.target.checked })} />
                  Đang dùng (bỏ tích = không chọn được khi giao việc)
                </label>
              )}
            </fieldset>

            <div className="bg-white border border-slate-200 rounded-lg">
              <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                <span className="text-sm font-medium text-slate-800">Thành viên ({draft.members.length})</span>
                {editable && rights.createUser && (
                  <button className={btnSecondary} onClick={() => setNewUser(true)}>
                    <Icon name="user" /> Thêm nhân sự mới
                  </button>
                )}
              </div>
              {!draft.members.length && (
                <div className="px-3 py-3 text-xs text-slate-400">Chưa có thành viên — chọn ở danh sách bên dưới.</div>
              )}
              {draft.members.map((m) => {
                const u = userById.get(m.userId);
                return (
                  <div key={m.userId} className="px-3 py-2 border-b border-slate-100 flex items-center gap-2 text-sm">
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-slate-900 truncate">{u?.name || `#${m.userId}`}</div>
                      <div className="text-[11px] text-slate-500">
                        {u?.username} · {roleLabel(u?.role)}
                      </div>
                    </div>
                    <label className="text-xs inline-flex items-center gap-1 text-slate-600">
                      <input
                        type="checkbox"
                        disabled={!editable}
                        checked={m.isLeader}
                        onChange={(e) =>
                          change({
                            members: draft.members.map((x) => (x.userId === m.userId ? { ...x, isLeader: e.target.checked } : x)),
                          })
                        }
                      />
                      Trưởng nhóm
                    </label>
                    {editable && (
                      <button
                        className={rowIconBtnDanger}
                        title="Bỏ khỏi nhóm"
                        onClick={() =>
                          change({
                            members: draft.members.filter((x) => x.userId !== m.userId),
                          })
                        }
                      >
                        <Icon name="x" />
                      </button>
                    )}
                  </div>
                );
              })}
              {editable && (
                <div className="p-3 space-y-2">
                  <div className="flex items-center gap-3">
                    <input
                      className={fieldCls}
                      value={q}
                      placeholder="Tìm nhân sự để thêm vào nhóm (tên, tài khoản, vai trò)"
                      onChange={(e) => setQ(e.target.value)}
                    />
                    <label className="text-xs inline-flex items-center gap-1 text-slate-600 whitespace-nowrap">
                      <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
                      Chỉ người chưa có nhóm
                    </label>
                  </div>
                  <div className="max-h-60 overflow-auto divide-y divide-slate-100 border border-slate-100 rounded">
                    {!candidates.length && <div className="px-3 py-2 text-xs text-slate-400">Không còn tài khoản phù hợp</div>}
                    {candidates.map((u) => (
                      <button
                        key={u.id}
                        className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-50 flex items-center gap-2"
                        onClick={() =>
                          change({
                            members: [...draft.members, { userId: u.id, isLeader: false }],
                          })
                        }
                      >
                        <Icon name="plus" />
                        <span className="flex-1 truncate">
                          {u.name}
                          {otherGroupsOf.has(u.id) && (
                            <span className="ml-2 text-[11px] text-amber-700">đã ở: {otherGroupsOf.get(u.id)!.join(', ')}</span>
                          )}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {u.username} · {roleLabel(u.role)}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Thành viên đăng nhập app Bếp thấy việc giao cho nhóm ở &quot;Việc của tôi&quot; và nhận thông báo. Tài khoản cần quyền
                    Công việc sản xuất (Phân quyền) để dùng app.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {newUser && <NewUserModal onClose={() => setNewUser(false)} onCreated={onUserCreated} />}
    </div>
  );
}

// ═════════════════════════ Lọc nhân sự theo nhóm ═════════════════════════

/** Xem nhân sự đã / chưa vào nhóm nào, lọc theo nhóm, vai trò, tên. */
function MembersFilterView() {
  const { toast } = useApp();
  const api = useChatApi();
  const [groups, setGroups] = useState<Group[]>([]);
  const [users, setUsers] = useState<CandidateUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  /** all | in = đã vào ≥1 nhóm | none = chưa vào nhóm nào | multi = ở ≥ 2 nhóm | <groupId> */
  const [groupFilter, setGroupFilter] = useState<string>('in');
  const [role, setRole] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d = await api<{ groups: Group[]; users: CandidateUser[] }>('/api/production/groups?manage=1');
        setGroups(d.groups);
        setUsers(d.users);
      } catch (e: any) {
        toast('Không tải được nhân sự: ' + e.message, 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [api, toast]);

  const visibleGroups = useMemo(() => groups.filter((g) => showInactive || g.IsActive), [groups, showInactive]);
  /** userId → các nhóm (kèm trưởng nhóm) */
  const membership = useMemo(() => {
    const m = new Map<number, { group: Group; isLeader: boolean }[]>();
    for (const g of visibleGroups) for (const mem of g.Members) m.set(mem.userId, [...(m.get(mem.userId) || []), { group: g, isLeader: mem.isLeader }]);
    return m;
  }, [visibleGroups]);

  const roles = useMemo(() => Array.from(new Set(users.map((u) => u.role))).filter(Boolean).sort(), [users]);
  const counts = useMemo(() => {
    const inAny = users.filter((u) => membership.has(u.id)).length;
    return { all: users.length, in: inAny, none: users.length - inAny, multi: users.filter((u) => (membership.get(u.id)?.length || 0) >= 2).length };
  }, [users, membership]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return users.filter((u) => {
      const ms = membership.get(u.id) || [];
      if (groupFilter === 'in' && !ms.length) return false;
      if (groupFilter === 'none' && ms.length) return false;
      if (groupFilter === 'multi' && ms.length < 2) return false;
      if (/^\d+$/.test(groupFilter) && !ms.some((x) => x.group.Id === Number(groupFilter))) return false;
      if (role && u.role !== role) return false;
      if (s && !`${u.name} ${u.username} ${roleLabel(u.role)} ${ms.map((x) => x.group.Name).join(' ')}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [users, membership, q, groupFilter, role]);

  if (loading) return <Spinner />;

  const chip = (key: string, label: string, n: number) => (
    <button
      key={key}
      onClick={() => setGroupFilter(key)}
      className={`px-3 h-8 rounded-lg text-xs font-semibold border ${
        groupFilter === key ? 'bg-[#1a0f07] text-white border-[#1a0f07]' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
      }`}
    >
      {label} <span className="opacity-70">({n})</span>
    </button>
  );

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {chip('in', 'Đã vào nhóm', counts.in)}
        {chip('none', 'Chưa vào nhóm nào', counts.none)}
        {chip('multi', 'Ở từ 2 nhóm', counts.multi)}
        {chip('all', 'Tất cả', counts.all)}
        <select
          className={`${inputCls} w-48`}
          value={/^\d+$/.test(groupFilter) ? groupFilter : ''}
          onChange={(e) => setGroupFilter(e.target.value || 'in')}
        >
          <option value="">— Theo nhóm —</option>
          {visibleGroups.map((g) => (
            <option key={g.Id} value={g.Id}>
              {g.Name} ({g.Members.length}){g.IsActive ? '' : ' · ngừng dùng'}
            </option>
          ))}
        </select>
        <select className={`${inputCls} w-40`} value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Mọi vai trò</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </select>
        <label className="text-xs inline-flex items-center gap-1 text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Tính cả nhóm ngừng dùng
        </label>
        <div className="ml-auto">
          <SearchInput value={q} onChange={setQ} placeholder="Tên, tài khoản, nhóm..." />
        </div>
      </div>

      <div className="bg-white rounded-2xl overflow-auto">
        <table className="w-full text-sm">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} text-left`}>Nhân sự</th>
              <th className={`${thCls} text-left`}>Vai trò</th>
              <th className={`${thCls} text-left`}>Nhóm</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length && (
              <tr>
                <td colSpan={3} className="px-3 py-6 text-center text-xs text-slate-400">
                  Không có nhân sự phù hợp
                </td>
              </tr>
            )}
            {rows.map((u) => {
              const ms = membership.get(u.id) || [];
              return (
                <tr key={u.id} className="border-b border-slate-100">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-900">{u.name}</div>
                    <div className="text-[11px] text-slate-500">{u.username}</div>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">{roleLabel(u.role)}</td>
                  <td className="px-3 py-2">
                    {!ms.length ? (
                      <span className="text-xs text-slate-400">Chưa vào nhóm</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {ms.map(({ group, isLeader }) => (
                          <span
                            key={group.Id}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 ${
                              group.IsActive ? 'text-slate-800' : 'text-slate-400 line-through'
                            }`}
                          >
                            <span className="w-2 h-2 rounded-full" style={{ background: GROUP_COLORS[group.Color] || GROUP_COLORS.orange }} />
                            {group.Name}
                            {isLeader && <span className="text-[#c8773a]">· trưởng</span>}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-slate-400">Thêm / bỏ thành viên ở tab &quot;Nhóm nhân sự&quot;.</div>
    </div>
  );
}

// ═════════════════════════ Nhắc nhở nhóm Zalo chung ═════════════════════════

interface GroupAlertConfig {
  enabled: boolean;
  threadId: number | null;
  shipReminder: boolean;
  remindBeforeMin: number;
  repeatMin: number;
  overdue: boolean;
  overdueScope: 'delivery' | 'all';
  status?: { at: string; ok: boolean; message: string } | null;
}
interface ZaloGroupOption {
  threadId: number;
  name: string;
  accountName: string;
  accountStatus: string;
}

function GroupAlertsEditor() {
  const { toast } = useApp();
  const api = useChatApi();
  const [cfg, setCfg] = useState<GroupAlertConfig | null>(null);
  const [zaloGroups, setZaloGroups] = useState<ZaloGroupOption[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'run'>('');

  const load = useCallback(async () => {
    try {
      const d = await api<{ config: GroupAlertConfig; zaloGroups: ZaloGroupOption[]; canEdit: boolean }>('/api/production/group-alerts');
      setCfg(d.config);
      setZaloGroups(d.zaloGroups);
      setCanEdit(d.canEdit);
      setDirty(false);
    } catch (e: any) {
      toast('Không tải được cấu hình: ' + e.message, 'error');
    }
  }, [api, toast]);
  useEffect(() => {
    load();
  }, [load]);

  if (!cfg) return <Spinner />;
  const change = (p: Partial<GroupAlertConfig>) => {
    setCfg({ ...cfg, ...p });
    setDirty(true);
  };

  const save = async () => {
    setBusy('save');
    try {
      await api('/api/production/group-alerts', { method: 'PUT', body: cfg });
      toast('Đã lưu nhắc nhở nhóm Zalo', 'success');
      await load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy('');
    }
  };
  const test = async () => {
    if (!cfg.threadId) return toast('Chọn nhóm Zalo trước', 'error');
    setBusy('test');
    try {
      await api('/api/production/group-alerts', { method: 'POST', body: { action: 'test', threadId: cfg.threadId } });
      toast('Đã gửi tin thử vào nhóm', 'success');
      await load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy('');
    }
  };
  const runNow = async () => {
    setBusy('run');
    try {
      const d = await api<{ result: { sent: number; message: string } }>('/api/production/group-alerts', { method: 'POST', body: { action: 'run' } });
      toast(d.result.sent ? `Đã gửi: ${d.result.message}` : `Không có tin mới (${d.result.message})`, d.result.sent ? 'success' : 'info');
      await load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="p-4 max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Nhắc nhở vào nhóm Zalo chung</h2>
          <div className="text-[11px] text-slate-500">
            Gửi bằng tài khoản Zalo cá nhân đã kết nối ở Chat. Nhóm phải có trong Hộp thư (đã có tin nhắn hoặc đã đồng bộ).
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && <span className="text-[11px] text-amber-700">Có thay đổi chưa lưu</span>}
          {canEdit && (
            <button className={btnPrimary} onClick={save} disabled={!!busy || !dirty}>
              <Icon name="save" /> {busy === 'save' ? 'Đang lưu...' : 'Lưu'}
            </button>
          )}
        </div>
      </div>

      <fieldset disabled={!canEdit} className="bg-white rounded-2xl p-4 space-y-4 text-xs">
        <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-900">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => change({ enabled: e.target.checked })} />
          Bật gửi nhắc nhở vào nhóm Zalo
        </label>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2 items-end">
          <div>
            <label className={labelCls}>Nhóm Zalo chung *</label>
            <select
              className={fieldCls}
              value={cfg.threadId ?? ''}
              onChange={(e) => change({ threadId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">— Chọn nhóm —</option>
              {zaloGroups.map((g) => (
                <option key={g.threadId} value={g.threadId}>
                  {g.name} · {g.accountName}
                  {g.accountStatus && g.accountStatus !== 'active' ? ` (${g.accountStatus})` : ''}
                </option>
              ))}
            </select>
            {!zaloGroups.length && (
              <div className="text-[11px] text-amber-700 mt-1">
                Chưa có nhóm Zalo nào trong Hộp thư — kết nối Zalo cá nhân ở Cài đặt kênh chat rồi nhắn 1 tin trong nhóm.
              </div>
            )}
          </div>
          <button className={btnSecondary} onClick={test} disabled={!!busy || !cfg.threadId}>
            <Icon name="send" /> {busy === 'test' ? 'Đang gửi...' : 'Gửi tin thử'}
          </button>
        </div>

        <div className="border-t border-slate-100 pt-3 space-y-2">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-900">
            <input type="checkbox" checked={cfg.shipReminder} onChange={(e) => change({ shipReminder: e.target.checked })} />
            Nhắc đơn giao hàng (đi ship) trước giờ khách nhận
          </label>
          <div className="flex flex-wrap items-center gap-2 pl-6 text-slate-700">
            Bắt đầu nhắc trước
            <input
              type="number"
              min={15}
              className={`${inputCls} w-20`}
              value={cfg.remindBeforeMin}
              onChange={(e) => change({ remindBeforeMin: Number(e.target.value) })}
            />
            phút, sau đó cứ
            <input
              type="number"
              min={10}
              className={`${inputCls} w-20`}
              value={cfg.repeatMin}
              onChange={(e) => change({ repeatMin: Number(e.target.value) })}
            />
            phút nhắc lại 1 lần
          </div>
          <div className="pl-6 text-[11px] text-slate-500">
            Dừng nhắc khi việc đã xong quy trình / đã giao, tài xế hãng ship đã lấy hàng, hoặc tới giờ khách nhận. Đổi giờ nhận → nhắc lại từ
            đầu.
          </div>
        </div>

        <div className="border-t border-slate-100 pt-3 space-y-2">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-900">
            <input type="checkbox" checked={cfg.overdue} onChange={(e) => change({ overdue: e.target.checked })} />
            Báo tổ không hoàn thành đúng hạn
          </label>
          <div className="flex flex-wrap items-center gap-3 pl-6 text-slate-700">
            <label className="inline-flex items-center gap-1">
              <input type="radio" checked={cfg.overdueScope === 'delivery'} onChange={() => change({ overdueScope: 'delivery' })} />
              Chỉ đơn giao hàng
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="radio" checked={cfg.overdueScope === 'all'} onChange={() => change({ overdueScope: 'all' })} />
              Mọi việc có hạn
            </label>
          </div>
          <div className="pl-6 text-[11px] text-slate-500">
            Tới giờ hạn mà việc chưa xong quy trình → gửi 1 tin, gom theo tổ đang giữ bước chờ làm (tổ của bước quy trình, không có thì tổ được
            giao).
          </div>
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-3 text-xs">
        <div className="text-slate-500">
          {cfg.status ? (
            <span className={cfg.status.ok ? 'text-emerald-700' : 'text-rose-700'}>
              Lần gửi gần nhất {new Date(cfg.status.at).toLocaleString('vi-VN')}: {cfg.status.message}
            </span>
          ) : (
            'Chưa gửi lần nào'
          )}
        </div>
        {canEdit && (
          <button className={btnSecondary} onClick={runNow} disabled={!!busy || dirty || !cfg.enabled}>
            <Icon name="refresh" /> {busy === 'run' ? 'Đang quét...' : 'Quét & gửi ngay'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Thêm tài khoản nhân sự mới — gọi /api/users như trang Người dùng (server kiểm tra quyền Thêm). */
function NewUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: (username: string) => void }) {
  const { toast, user } = useApp();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('thobanh');
  const [saving, setSaving] = useState(false);
  const roles = APP_ROLES.filter((r) => r !== 'admin' || user?.Role === 'admin');

  const submit = async () => {
    if (!fullName.trim() || !username.trim()) return toast('Nhập họ tên và tên đăng nhập', 'error');
    if (password.length < 6) return toast('Mật khẩu ít nhất 6 ký tự', 'error');
    setSaving(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user: {
            Id: 0,
            Username: username.trim(),
            FullName: fullName.trim(),
            Role: role,
            ChatAccountIds: null,
          },
          password,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.error) throw new Error(d.error || `Lỗi ${res.status}`);
      toast('Đã tạo tài khoản ' + username.trim(), 'success');
      onCreated(username.trim());
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Thêm nhân sự mới"
      subtitle="Tạo tài khoản đăng nhập (web + app Bếp) rồi thêm vào nhóm"
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={submit} disabled={saving}>
            <Icon name="save" /> {saving ? 'Đang tạo...' : 'Tạo & thêm vào nhóm'}
          </button>
        </>
      }
    >
      <div className="p-5 grid grid-cols-1 gap-3 text-xs">
        <div>
          <label className={labelCls}>Họ tên *</label>
          <input className={fieldCls} value={fullName} onChange={(e) => setFullName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className={labelCls}>Tên đăng nhập *</label>
          <input className={fieldCls} value={username} onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))} />
        </div>
        <div>
          <label className={labelCls}>Mật khẩu * (≥ 6 ký tự)</label>
          <input className={fieldCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Vai trò</label>
          <select className={fieldCls} value={role} onChange={(e) => setRole(e.target.value)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Modal>
  );
}
