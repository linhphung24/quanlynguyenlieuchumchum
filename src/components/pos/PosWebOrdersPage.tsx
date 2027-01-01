'use client';

/**
 * POS → Đơn đặt hàng: mọi đơn khách đặt online — cửa hàng web (ChatOrders.Channel = 'web') + đơn tạo từ Chat
 * (Messenger / Zalo OA / Zalo cá nhân) + đơn nhân viên tạo ngay tại trang này (nút "Tạo đơn" → ChatOrderModal), chia 2 tab
 * "Lấy tại cửa hàng" / "Đi ship". Mỗi đơn là 1 việc theo quy trình đơn web (lib/shop/settings.ts → webWorkflowSteps):
 *   Lấy bánh cất tủ cho khách (trừ kho thành phẩm) → Viết chữ & đóng hộp → [Đi ship — chỉ đơn ship] → Đã giao khách.
 * Đơn bánh đặt theo mẫu (ChatOrders.ShopKind = 'design') đi theo quy trình làm bánh của bếp (tổ "Sản xuất tầng 2", ưu tiên
 * Cao) → khi bếp chưa xong nằm ở nhóm "Chờ hoàn thành" đầu danh sách.
 * Đơn chat đi theo quy trình đã chọn khi tạo (mặc định Bánh đặt — bếp làm) → khi bếp chưa xong cũng nằm ở "Chờ hoàn thành".
 * Bấm bước dùng chung engine Công việc bếp (/api/production/tasks/:id PATCH advance, StepModal khi cần ảnh / tính kho).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Spinner, fmtMoney, SearchInput, pageCls, toolbarCls } from '@/components/shared/ui';
import TaskDrawer from '@/components/production/TaskDrawer';
import CallShipModal from '@/components/delivery/CallShipModal';
import { SHIP_STATUS_LABELS } from '@/components/delivery/DeliverySection';
import StepModal, { StepResult } from '@/components/production/StepModal';
import { Task, TaskRights, WorkerGroup, WorkflowStep, canDoStep, currentStepLabel, fmtDue, fmtItem, fmtShort } from '@/components/production/taskTypes';
import { tBtnPrimary, tBtnSecondary, tBtnDanger, tIconBtn, tInput } from './posUi';
import DateInput from '@/components/shared/DateInput';
import ChatOrderModal from '@/components/chat/ChatOrderModal';

const FEATURE = 'Menu_ProductionTasks';
type Tab = 'pickup' | 'delivery';
type View = 'active' | 'delivered' | 'cancelled';
type ChannelFilter = 'all' | 'web' | 'chat';

const CHANNEL_LABELS: Record<string, string> = {
  web: 'Web',
  facebook: 'Messenger',
  zalo_oa: 'Zalo OA',
  zalo_personal: 'Zalo',
};
const channelOf = (t: Task) => t.Order?.Channel || '';
const isWeb = (t: Task) => channelOf(t) === 'web';

const pad = (n: number) => String(n).padStart(2, '0');
const dayStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Bếp CHƯA làm xong (việc còn todo / doing): bánh đặt theo mẫu / món đặt trước trên web hoặc đơn từ Chat → nhóm "Chờ hoàn thành" riêng.
 *  Đơn web bánh có sẵn thì bước đầu do quầy làm → nhóm theo bước như thường. */
const isDesignMaking = (t: Task) => (!!t.Order?.ShopKind || !isWeb(t)) && (t.Status === 'todo' || t.Status === 'doing');
const MAKING_KEY = '_design_making';

/** Việc đang chờ làm bước nào — để nhóm đơn theo bước trong tab */
function waitingStep(t: Task): WorkflowStep | null {
  return t.NextSteps[0] || null;
}

export default function PosWebOrdersPage() {
  const { toast, hasPermission, user } = useApp();
  const api = useChatApi();
  const role = (user?.Role || '').toLowerCase();
  const isAdmin = role === 'admin';
  const me = user?.FullName || user?.Username || '';
  const canCancel = isAdmin || role === 'manager' || hasPermission('Menu_ChatOrders', 'edit');
  const canCreateOrder = isAdmin || role === 'manager' || hasPermission('Menu_ChatOrders', 'create') || hasPermission(FEATURE, 'create');
  const [creating, setCreating] = useState(false);

  const [tab, setTab] = useState<Tab>('pickup');
  const [view, setView] = useState<View>('active');
  const [from, setFrom] = useState(() => dayStr(new Date(Date.now() - 6 * 86400000)));
  const [to, setTo] = useState(() => dayStr(new Date(Date.now() + 7 * 86400000)));
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState<ChannelFilter>('all');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [rights, setRights] = useState<TaskRights>({
    view: true,
    create: isAdmin || hasPermission(FEATURE, 'create'),
    edit: isAdmin || hasPermission(FEATURE, 'edit'),
  });
  const [openId, setOpenId] = useState<number | null>(null);
  const [stepping, setStepping] = useState<{ task: Task; step: WorkflowStep } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [shipId, setShipId] = useState<number | null>(null);
  const [workers, setWorkers] = useState<string[]>([]);
  const [groups, setGroups] = useState<WorkerGroup[]>([]);
  const seq = useRef(0);
  const knownIds = useRef<Set<number> | null>(null);

  const load = useCallback(
    async (silent = false) => {
      const my = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({ channel: 'online', status: view, limit: '500' });
        if (view !== 'active') {
          qs.set('from', from);
          qs.set('to', to);
        }
        const d = await api<{ tasks: Task[]; rights?: TaskRights }>(`/api/production/tasks?${qs}`);
        if (my !== seq.current) return;
        // Báo đơn online mới (chỉ ở danh sách đang xử lý, từ lần tải thứ 2)
        if (view === 'active') {
          const prev = knownIds.current;
          if (prev) {
            const fresh = d.tasks.filter((t) => !prev.has(t.Id));
            if (fresh.length) toast(`Có ${fresh.length} đơn online mới: ${fresh.map((t) => t.OrderCode || t.Code).join(', ')}`, 'info');
          }
          knownIds.current = new Set(d.tasks.map((t) => t.Id));
        }
        setTasks(d.tasks);
        if (d.rights) setRights(d.rights);
      } catch (e) {
        if (!silent) toast((e as Error).message, 'error');
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    [api, view, from, to, toast]
  );

  useEffect(() => {
    if (view !== 'active') knownIds.current = null;
    load();
    const t = setInterval(() => load(true), 30000);
    const onFocus = () => load(true);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [load, view]);

  useEffect(() => {
    api<{ workers: { name: string }[]; groups?: WorkerGroup[]; onShift?: string[] }>('/api/production/workers')
      .then((d) => {
        // Người đang trong ca (đã chấm công vào) lên đầu danh sách
        const on = new Set(d.onShift || []);
        setWorkers(d.workers.map((w) => w.name).sort((a, b) => Number(on.has(b)) - Number(on.has(a))));
        setGroups(d.groups || []);
      })
      .catch(() => {});
  }, [api]);

  const filtered = useMemo(() => {
    const q = foldText(search.trim());
    const list = channel === 'all' ? tasks : tasks.filter((t) => (channel === 'web' ? isWeb(t) : !isWeb(t)));
    if (!q) return list;
    return list.filter((t) =>
      [t.OrderCode, t.Code, t.CustomerName, t.Phone, t.Address, t.Order?.CakeMessage, ...t.Items.map((i) => i.name)]
        .filter(Boolean)
        .some((s) => foldText(String(s)).includes(q))
    );
  }, [tasks, search, channel]);

  const byTab = useMemo(() => {
    const m: Record<Tab, Task[]> = { pickup: [], delivery: [] };
    for (const t of filtered) m[t.DeliveryMethod === 'delivery' ? 'delivery' : 'pickup'].push(t);
    const due = (t: Task) => (t.DueAt ? new Date(t.DueAt).getTime() : Number.MAX_SAFE_INTEGER);
    for (const k of ['pickup', 'delivery'] as Tab[]) {
      m[k].sort((a, b) =>
        view === 'active' ? due(a) - due(b) || a.Id - b.Id : String(b.DeliveredAt || b.CreatedAt).localeCompare(String(a.DeliveredAt || a.CreatedAt))
      );
    }
    return m;
  }, [filtered, view]);

  /** Nhóm đơn đang xử lý theo bước đang chờ (Lấy bánh cất tủ / Viết chữ & đóng hộp / Đi ship / Chờ khách nhận) */
  const sections = useMemo(() => {
    const list = byTab[tab];
    if (view !== 'active') return [{ key: 'all', label: '', tasks: list }];
    const order: string[] = [];
    const map = new Map<string, { key: string; label: string; tasks: Task[] }>();
    for (const t of list) {
      const s = waitingStep(t);
      const making = isDesignMaking(t);
      const key = making ? MAKING_KEY : s?.key || '_done';
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: making ? 'Bếp đang làm' : s ? `Chờ: ${s.label}` : 'Xong các bước',
          tasks: [],
        });
        order.push(key);
      }
      map.get(key)!.tasks.push(t);
    }
    // Xếp nhóm theo thứ tự bước trong quy trình; "Chờ hoàn thành" (bếp đang làm) đứng đầu
    const rank = (key: string) => {
      if (key === MAKING_KEY) return -1;
      const t = map.get(key)!.tasks[0];
      const i = t.Steps.findIndex((s) => s.key === key);
      return i < 0 ? 99 : i;
    };
    return order.sort((a, b) => rank(a) - rank(b)).map((k) => map.get(k)!);
  }, [byTab, tab, view]);

  const replaceTask = useCallback(
    (t: Task) => setTasks((list) => (view === 'active' && (t.Status === 'delivered' || t.Status === 'cancelled') ? list.filter((x) => x.Id !== t.Id) : list.map((x) => (x.Id === t.Id ? t : x)))),
    [view]
  );

  const runStep = useCallback(
    async (t: Task, step: WorkflowStep) => {
      if (!canDoStep(rights, step)) return toast(`Bước "${step.label}" không thuộc quyền của tài khoản này`, 'error');
      if (step.requirePhoto || step.requireChecklist || !!step.checklistIds?.length || step.stock !== 'none') return setStepping({ task: t, step });
      const final = t.Steps[t.Steps.length - 1]?.key === step.key;
      if (final && !window.confirm(`Xác nhận "${step.label}" cho đơn ${t.OrderCode || t.Code}?\nĐơn sẽ chuyển "Hoàn thành" và tích điểm cho khách.`)) return;
      setBusyId(t.Id);
      try {
        const d = await api<{ task: Task }>(`/api/production/tasks/${t.Id}`, { method: 'PATCH', body: { action: 'advance', stepKey: step.key } });
        replaceTask(d.task);
        toast(`${t.OrderCode || t.Code}: ${step.label}`, 'success');
      } catch (e) {
        toast((e as Error).message, 'error');
        load(true);
      } finally {
        setBusyId(null);
      }
    },
    [api, load, replaceTask, rights, toast]
  );

  const cancelOrder = async (t: Task) => {
    if (!t.ChatOrderId) return;
    if (!window.confirm(`Huỷ đơn ${t.OrderCode}?\nBánh đang giữ cho đơn được trả lại để bán (POS + web).`)) return;
    setBusyId(t.Id);
    try {
      await api(`/api/chat/orders/${t.ChatOrderId}`, { method: 'PATCH', body: { status: 'cancelled' } });
      toast(`Đã huỷ đơn ${t.OrderCode}`, 'success');
      load(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  /** Xác nhận tay đã nhận chuyển khoản (SMS ngân hàng không về, vd OCB không báo giao dịch < 50.000đ) */
  const confirmPay = async (t: Task) => {
    if (!t.ChatOrderId || !t.Order) return;
    const due = Math.max(0, t.Order.Total - t.Order.Deposit);
    if (!window.confirm(`Xác nhận đã nhận đủ ${fmtMoney(due)} đ chuyển khoản cho đơn ${t.OrderCode}?
Kiểm tra app ngân hàng trước khi xác nhận.`)) return;
    setBusyId(t.Id);
    try {
      await api(`/api/chat/orders/${t.ChatOrderId}`, { method: 'POST', body: { action: 'confirm-payment' } });
      toast(`Đơn ${t.OrderCode}: đã ghi nhận thanh toán`, 'success');
      load(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const onStepDone = (r: StepResult) => {
    setStepping(null);
    replaceTask(r.task);
    if (r.notifyError) toast(`Đã xong bước nhưng CHƯA gửi được ảnh cho khách: ${r.notifyError}`, 'error');
    else if (r.stockWarnings?.length) toast(`Đã xong bước. Không tính kho thành phẩm cho: ${r.stockWarnings.join(', ')} (không có trong Menu bán)`, 'info');
    else toast(`${r.task.OrderCode || r.task.Code}: ${currentStepLabel(r.task)}`, 'success');
  };

  const count = (k: Tab) => byTab[k].length;

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          {canCreateOrder && (
            <button className={tBtnPrimary} onClick={() => setCreating(true)}>
              <span className="flex items-center gap-2">
                <Icon name="plus" size={16} /> Tạo đơn
              </span>
            </button>
          )}
          <div className="flex p-1 gap-1 rounded-2xl bg-[#eae1d6]">
            {(
            [
              ['pickup', 'Lấy tại cửa hàng', 'store'],
              ['delivery', 'Đi ship', 'truck'],
            ] as const
          ).map(([k, label, icon]) => (
            <button
              key={k}
              aria-pressed={tab === k}
              className={`min-h-10 px-3 rounded-xl text-sm font-bold touch-manipulation text-[#1a0f07] ${tab === k ? 'bg-white' : 'hover:bg-[#f4efe8]'}`}
              onClick={() => setTab(k)}
            >
              <span className="flex items-center gap-2 whitespace-nowrap">
                <Icon name={icon} size={16} /> {label}
                <span className={`min-w-[22px] px-1.5 rounded-full text-xs ${tab === k ? 'bg-[#1a0f07] text-white' : 'bg-white'}`}>{count(k)}</span>
              </span>
            </button>
          ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className={tInput} value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)} title="Nguồn đơn">
            <option value="all">Mọi nguồn</option>
            <option value="web">Đặt trên web</option>
            <option value="chat">Đơn từ Chat / tạo tay</option>
          </select>
          <select className={tInput} value={view} onChange={(e) => setView(e.target.value as View)}>
            <option value="active">Đang xử lý</option>
            <option value="delivered">Đã giao</option>
            <option value="cancelled">Đã huỷ</option>
          </select>
          {view !== 'active' && (
            <>
              <DateInput className={tInput} value={from} onChange={(e) => setFrom(e.target.value)} title="Giờ nhận từ ngày" />
              <DateInput className={tInput} value={to} onChange={(e) => setTo(e.target.value)} title="Đến ngày" />
            </>
          )}
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã đơn, khách, SĐT, món..." className="w-56" size="touch" />
          <button className={`${tIconBtn} border border-slate-300 bg-white text-slate-600`} title="Tải lại" onClick={() => load()}>
            <Icon name="refresh" size={18} />
          </button>
        </div>
      </div>

      <div className="flex-none md:flex-1 md:overflow-y-auto custom-scrollbar px-4 md:px-5 pb-5">
        {loading && !tasks.length ? (
          <div className="h-40 flex items-center justify-center text-xs">
            <Spinner />
          </div>
        ) : !byTab[tab].length ? (
          <div className="h-40 flex flex-col items-center justify-center text-sm text-slate-400 gap-2">
            <Icon name={tab === 'delivery' ? 'truck' : 'store'} size={28} />
            {view === 'active' ? 'Không có đơn đặt hàng nào đang chờ xử lý' : 'Không có đơn trong khoảng ngày đã chọn'}
          </div>
        ) : (
          <div className="space-y-5">
            {sections.map((sec) => (
              <section key={sec.key}>
                {sec.label && (
                  <h3 className="text-base font-extrabold text-[#1a0f07] mb-2">
                    {sec.label} <span className="font-semibold text-[#7a6656]">{sec.tasks.length}</span>
                  </h3>
                )}
                <div className="grid gap-3 grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3">
                  {sec.tasks.map((t) => (
                    <OrderCard
                      key={t.Id}
                      t={t}
                      busy={busyId === t.Id}
                      rights={rights}
                      canCancel={canCancel && view === 'active' && t.StepIndex < 0}
                      onOpen={() => setOpenId(t.Id)}
                      onStep={(s) => runStep(t, s)}
                      onCancel={() => cancelOrder(t)}
                      canConfirmPay={canCancel && t.Status !== 'cancelled'}
                      onConfirmPay={() => confirmPay(t)}
                      onCallShip={() => setShipId(t.Id)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {openId != null && (
        <TaskDrawer
          taskId={openId}
          workers={workers}
          groups={groups}
          rights={rights}
          me={me}
          onClose={() => setOpenId(null)}
          onChanged={(t) => (t ? replaceTask(t) : load(true))}
          onStep={runStep}
        />
      )}
      {stepping && <StepModal task={stepping.task} step={stepping.step} onClose={() => setStepping(null)} onDone={onStepDone} />}
      {creating && (
        <ChatOrderModal
          prefill={{}}
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            if (r.trelloError) toast(`Đã tạo đơn ${r.code} nhưng lỗi Trello: ${r.trelloError}`, 'error');
            else toast(`Đã tạo đơn ${r.code}`, 'success');
            // Đơn tự tạo không cần báo "đơn online mới"
            knownIds.current = null;
            load(true);
          }}
        />
      )}
      {shipId != null && (
        <CallShipModal
          taskId={shipId}
          onClose={() => setShipId(null)}
          onDone={() => {
            setShipId(null);
            load(true);
          }}
        />
      )}
    </div>
  );
}

function OrderCard({
  t,
  busy,
  rights,
  canCancel,
  onOpen,
  onStep,
  onCancel,
  canConfirmPay,
  onConfirmPay,
  onCallShip,
}: {
  t: Task;
  busy: boolean;
  rights: TaskRights;
  canCancel: boolean;
  onOpen: () => void;
  onStep: (s: WorkflowStep) => void;
  onCancel: () => void;
  canConfirmPay: boolean;
  onConfirmPay: () => void;
  onCallShip: () => void;
}) {
  const pay = t.Order?.PayMethod || null;
  const awaitingPay = pay === 'transfer' && !t.Order?.PaidAt;
  const next = t.Status === 'cancelled' ? null : t.NextSteps.find((s) => canDoStep(rights, s)) || null;
  const overdue = t.Status !== 'delivered' && t.Status !== 'cancelled' && !!t.DueAt && new Date(t.DueAt).getTime() < Date.now();
  const steps = t.Steps.filter((s) => !s.notApplicable);
  const doneCount = steps.filter((s) => t.Steps.indexOf(s) <= t.StepIndex).length;
  const cake = t.Order?.CakeMessage?.trim();
  const ship = t.Ship || null;
  const shipActive = !!ship && ['booking', 'assigning', 'accepted', 'picked_up'].includes(ship.Status);
  // Gọi ship khi bánh đã làm xong (bước "Đã xong" trở đi), đơn ship chưa có chuyến đang chạy
  const canShip = t.DeliveryMethod === 'delivery' && t.Status !== 'cancelled' && !t.IsFinished && !shipActive && ['done', 'received'].includes(t.Status);

  return (
    <div className={`bg-white rounded-2xl border-2 ${overdue ? 'border-[#e08b84]' : 'border-transparent'} flex flex-col`}>
      <button className="text-left p-4 flex-1 hover:bg-[#faf6f1] rounded-2xl" onClick={onOpen}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="tabular-nums text-sm font-semibold text-[#8a4f22]">{t.OrderCode || t.Code}</span>
              {t.Order && (
                <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  {channelOf(t) ? CHANNEL_LABELS[channelOf(t)] || channelOf(t) : 'Trực tiếp'}
                </span>
              )}
              {t.Status === 'cancelled' && <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">Đã huỷ</span>}
              {pay === 'transfer' &&
                (t.Order?.PaidAt ? (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Đã chuyển khoản</span>
                ) : (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                    Chờ chuyển khoản{t.Order && t.Order.Deposit > 0 ? ` · thiếu ${fmtMoney(t.Order.Total - t.Order.Deposit)} đ` : ''}
                  </span>
                ))}
              {pay === 'cod' && <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">Trả khi nhận</span>}
              {t.Order?.ShopKind === 'design' && (
                <span className="text-xs px-1.5 py-0.5 rounded bg-[#fdf6ec] text-[#a35f2c] border border-[#f0dcc6]">Bánh theo mẫu</span>
              )}
              {t.Order?.ShopKind === 'preorder' && <span className="text-xs px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">Đặt trước</span>}
            </div>
            <div className="mt-1 font-semibold text-base text-slate-800 truncate">{t.CustomerName || 'Khách online'}</div>
            {t.Phone && (
              <a href={`tel:${t.Phone}`} onClick={(e) => e.stopPropagation()} className="text-sm text-slate-600 hover:text-[#c8773a]">
                {t.Phone}
              </a>
            )}
          </div>
          <div className="text-right shrink-0">
            <div className={`text-sm font-semibold ${overdue ? 'text-rose-600' : 'text-slate-700'}`}>
              {t.Status === 'delivered' ? `Giao ${fmtShort(t.DeliveredAt)}` : fmtDue(t.DueAt)}
            </div>
            {t.Order && <div className="text-sm tabular-nums text-slate-700 mt-0.5">{fmtMoney(t.Order.Total)} đ</div>}
          </div>
        </div>

        {t.DeliveryMethod === 'delivery' && t.Address && (
          <div className="mt-2 text-sm text-slate-600 flex gap-1.5">
            <span className="shrink-0 mt-0.5 text-slate-400">
              <Icon name="truck" size={14} />
            </span>
            <span className="line-clamp-2">{t.Address}</span>
          </div>
        )}

        <ul className="mt-2 text-sm text-slate-700 space-y-0.5">
          {t.Items.map((i, k) => (
            <li key={k}>
              {fmtItem(i)}
              {i.note && <span className="text-xs text-slate-500">, {i.note}</span>}
            </li>
          ))}
        </ul>

        {cake && (
          <div className="mt-2 text-sm px-2.5 py-1.5 rounded-lg bg-[#ffe7c7] text-[#6b3a10]">
            <span className="font-semibold mr-1">Chữ trên bánh:</span>
            {cake}
          </div>
        )}
        {t.RefPhotos.length > 0 && (
          <div className="mt-2 flex gap-1.5">
            {t.RefPhotos.slice(0, 4).map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p.id} src={p.url} alt="" className="w-12 h-12 rounded object-cover border border-slate-200" />
            ))}
          </div>
        )}

        {/* Tiến độ các bước */}
        <div className="mt-3 flex items-center gap-1">
          {steps.map((s) => {
            const done = t.Steps.indexOf(s) <= t.StepIndex;
            return <span key={s.key} title={s.label} className={`h-1.5 flex-1 rounded-full ${done ? 'bg-[#c8773a]' : 'bg-slate-200'}`} />;
          })}
        </div>
        <div className="mt-1 text-xs text-slate-500">
          {currentStepLabel(t)} · {doneCount}/{steps.length} bước
          {isDesignMaking(t) && ` · ${t.AssignedGroupName || 'bếp'} đang làm${t.Priority >= 2 ? ' · ưu tiên cao' : ''}`}
        </div>
        {t.NotifyError && <div className="mt-1 text-xs text-rose-600">Chưa gửi được ảnh cho khách: {t.NotifyError}</div>}
        {ship && (
          <div
            className={`mt-2 text-xs rounded-lg px-2.5 py-1.5 border ${
              shipActive ? 'border-blue-200 bg-blue-50 text-blue-800' : ship.Status === 'completed' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            <b>{ship.Provider === 'ahamove' ? 'Ahamove' : 'Lalamove'}</b> · {SHIP_STATUS_LABELS[ship.Status] || ship.Status}
            {ship.DriverName && ` · ${ship.DriverName}`}
            {ship.DriverPhone && ` · ${ship.DriverPhone}`}
            {ship.DriverPlate && ` · ${ship.DriverPlate}`}
            {ship.Fee != null && ` · phí ${fmtMoney(ship.Fee)}đ`}
          </div>
        )}
      </button>

      {(next || canCancel || canShip || (awaitingPay && canConfirmPay)) && (
        <div className="px-4 pb-4 flex flex-wrap gap-2">
          {canShip && (
            <button className={tBtnSecondary} disabled={busy} onClick={onCallShip}>
              Gọi ship
            </button>
          )}
          {next && (
            <button className={`${tBtnPrimary} flex-1`} disabled={busy} onClick={() => onStep(next)}>
              {busy ? '...' : next.label}
            </button>
          )}
          {awaitingPay && canConfirmPay && (
            <button className={tBtnSecondary} disabled={busy} onClick={onConfirmPay}>
              Đã nhận tiền
            </button>
          )}
          {canCancel && (
            <button className={tBtnDanger} disabled={busy} onClick={onCancel}>
              Huỷ đơn
            </button>
          )}
        </div>
      )}
    </div>
  );
}
