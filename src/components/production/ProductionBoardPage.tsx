'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, SearchInput, Spinner, btnIcon, btnPrimary, btnSecondary, inputCls, pageCls, toolbarCls } from '@/components/shared/ui';
import {
  COLUMNS,
  ColumnId,
  KIND_LABELS,
  PRIORITY_LABELS,
  TASK_KINDS,
  Task,
  TaskRights,
  WorkflowStep,
  canDoStep,
  columnOf,
  currentStepLabel,
  fmtDue,
  fmtItem,
  hasCustomer,
  isOverdue,
  kindTone,
  priorityCls,
  WorkerGroup,
} from './taskTypes';
import TaskDrawer from './TaskDrawer';
import CreateTaskModal from './CreateTaskModal';
import MaterialRequestModal from './MaterialRequestModal';
import TransferModal from './TransferModal';
import FinishedTasksModal from './FinishedTasksModal';
import StepModal, { StepResult } from './StepModal';

const FEATURE = 'Menu_ProductionTasks';
const TODO_COLUMNS: ColumnId[] = ['later', 'pickup', 'ship'];

/**
 * Bảng Công việc bếp (thay Trello): 7 cột như bảng "GATO HÀNG ĐẶT". Mỗi việc chạy theo QUY TRÌNH gắn lúc tạo
 * (Quản trị → Quy trình sản xuất): kéo thẻ sang cột = làm bước kế tiếp có trạng thái đó; bước cần ảnh mở hộp chụp ảnh.
 * Cột chưa làm (Hôm sau / Tại CH / Đi ship) tự xếp theo hạn + hình thức nhận, không kéo vào được.
 */
export default function ProductionBoardPage() {
  const { toast, hasPermission, user, stores } = useApp();
  const api = useChatApi();
  const isAdmin = user?.Role === 'admin';
  const canEdit = isAdmin || hasPermission(FEATURE, 'edit');
  const canCreate = isAdmin || hasPermission(FEATURE, 'create');
  const me = user?.FullName || user?.Username || '';

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState('');
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [showFinished, setShowFinished] = useState(false);
  const [stepping, setStepping] = useState<{ task: Task; step: WorkflowStep } | null>(null);
  const [rights, setRights] = useState<TaskRights>({ view: true, create: canCreate, edit: canEdit });
  const [dragId, setDragId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<ColumnId | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [workers, setWorkers] = useState<string[]>([]);
  const [groups, setGroups] = useState<WorkerGroup[]>([]);
  const loadSeq = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      const seq = ++loadSeq.current;
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({ status: 'board' });
        if (kind) qs.set('kind', kind);
        if (mine) qs.set('mine', '1');
        const d = await api<{ tasks: Task[]; rights?: TaskRights }>(`/api/production/tasks?${qs}`);
        if (seq === loadSeq.current) {
          setTasks(d.tasks);
          if (d.rights) setRights(d.rights);
        }
      } catch (e) {
        if (!silent) toast((e as Error).message, 'error');
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [api, kind, mine, toast]
  );

  useEffect(() => {
    load();
    const t = setInterval(() => load(true), 30000);
    const onFocus = () => load(true);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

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
    const q = search.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((t) =>
      [t.Code, t.Title, t.CustomerName, t.Phone, t.OrderCode, t.AssignedTo, t.WorkflowName, ...t.Items.map((i) => i.name)]
        .filter(Boolean)
        .some((s) => String(s).toLowerCase().includes(q))
    );
  }, [tasks, search]);

  const byColumn = useMemo(() => {
    const m: Record<ColumnId, Task[]> = { later: [], pickup: [], ship: [], doing: [], done: [], received: [], delivered: [] };
    for (const t of filtered) m[columnOf(t)].push(t);
    // Đã giao: mới nhất lên đầu
    m.delivered.sort((a, b) => String(b.DeliveredAt).localeCompare(String(a.DeliveredAt)));
    return m;
  }, [filtered]);

  const replaceTask = useCallback((t: Task) => setTasks((list) => list.map((x) => (x.Id === t.Id ? t : x))), []);

  const patch = useCallback(
    async (t: Task, action: string, success: string, extra: Record<string, unknown> = {}) => {
      setBusyId(t.Id);
      try {
        const d = await api<{ task: Task }>(`/api/production/tasks/${t.Id}`, { method: 'PATCH', body: { action, ...extra } });
        replaceTask(d.task);
        toast(success, 'success');
        return d.task;
      } catch (e) {
        toast((e as Error).message, 'error');
        load(true);
        return null;
      } finally {
        setBusyId(null);
      }
    },
    [api, load, replaceTask, toast]
  );

  /** Làm 1 bước quy trình: bước cần ảnh / checklist / tính kho → hộp xác nhận; còn lại làm luôn. */
  const runStep = useCallback(
    (t: Task, step: WorkflowStep) => {
      if (!canDoStep(rights, step)) return toast(`Bước "${step.label}" không thuộc quyền của tài khoản này`, 'error');
      if (step.requirePhoto || step.requireChecklist || !!step.checklistIds?.length || step.stock !== 'none' || step.countStock || step.confirmQty) return setStepping({ task: t, step });
      const final = t.Steps[t.Steps.length - 1]?.key === step.key;
      if (t.Kind === 'order' && final) {
        const msg = `Xác nhận "${step.label}" cho ${t.OrderCode || t.Code}?\nĐơn chat sẽ chuyển "Hoàn thành" và tích điểm cho khách.`;
        if (!window.confirm(msg)) return;
      }
      void patch(t, 'advance', `${t.OrderCode || t.Code}: ${step.label}`, { stepKey: step.key });
    },
    [patch, rights, toast]
  );

  /** Thả thẻ vào cột → bước kế tiếp có trạng thái của cột; kéo lùi đúng 1 bước = hoàn tác (quản lý). */
  const dropTo = (t: Task, col: ColumnId) => {
    if (columnOf(t) === col) return;
    const prevKey = t.StepLog.length > 1 ? t.StepLog[t.StepLog.length - 2].key : null;
    const prev = prevKey ? t.Steps.find((s) => s.key === prevKey) : null;
    const backToTodo = TODO_COLUMNS.includes(col) && t.StepIndex >= 0 && t.StepLog.length === 1;
    if ((prev && prev.phase === col) || backToTodo) {
      if (!rights.create) return toast('Chỉ quản lý được hoàn tác bước', 'error');
      const to = backToTodo ? 'Chưa làm' : prev!.label;
      if (window.confirm(`Hoàn tác bước "${t.Steps[t.StepIndex]?.label}" về "${to}"?`)) void patch(t, 'undo', 'Đã hoàn tác 1 bước');
      return;
    }
    if (TODO_COLUMNS.includes(col)) return toast('Cột chưa làm tự xếp theo hạn và hình thức nhận — đổi hạn trong chi tiết việc', 'info');
    const step = t.NextSteps.find((s) => s.phase === col);
    if (step) return runStep(t, step);
    if (!t.NextSteps.length) return toast('Việc đã xong hết các bước của quy trình', 'info');
    toast(`Bước tiếp theo của quy trình: "${t.NextSteps.map((s) => s.label).join('" hoặc "')}"`, 'info');
  };

  const onStepDone = (r: StepResult) => {
    setStepping(null);
    replaceTask(r.task);
    if (r.notifyError) toast(`Đã xong bước nhưng CHƯA gửi được ảnh cho khách: ${r.notifyError}`, 'error');
    else if (r.stockWarnings?.length) toast(`Đã xong bước. Không tính kho thành phẩm cho: ${r.stockWarnings.join(', ')} (không có trong Menu bán)`, 'info');
    else toast(`${r.task.OrderCode || r.task.Code}: ${currentStepLabel(r.task)}`, 'success');
  };

  const counts = (col: ColumnId) => {
    const list = byColumn[col];
    const alert = list.some((t) => isOverdue(t) || (t.Priority >= 3 && t.Status !== 'delivered'));
    return { n: list.length, alert };
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          {canCreate && (
            <button className={btnPrimary} onClick={() => setCreating(true)}>
              <Icon name="plus" /> Lên việc
            </button>
          )}
          <button className={btnSecondary} onClick={() => setRequesting(true)} title="Bếp gọi nguyên liệu từ kho — kho bàn giao, người nhận xác nhận, tự lập phiếu xuất kho">
            <Icon name="truck" /> Gọi nguyên liệu
          </button>
          {stores.length > 1 && (
            <button className={btnSecondary} onClick={() => setTransferring(true)} title="Chuyển bánh thành phẩm từ xưởng / cửa hàng sang cửa hàng khác — thao tác trên điện thoại, không giấy tờ">
              <Icon name="store" /> Chuyển hàng
            </button>
          )}
          <button className={btnSecondary} onClick={() => setShowFinished(true)} title="Lịch sử việc đã xong bước cuối quy trình (app điện thoại chỉ giữ 3 ngày)">
            <Icon name="check" /> Đã hoàn thành
          </button>
          <button className={btnIcon} title="Tải lại" onClick={() => load()}>
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Tất cả loại việc</option>
            {TASK_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <button
            className={`${btnSecondary} ${mine ? '!border-[#c8773a] !text-[#c8773a] !bg-[#fdf6ec]' : ''}`}
            onClick={() => setMine((v) => !v)}
            title="Việc giao cho tôi + việc chưa giao ai"
          >
            <Icon name="user" /> Của tôi
          </button>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm mã, khách, SĐT, món..." />
        </div>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar">
        {loading && !tasks.length ? (
          <div className="h-full flex items-center justify-center text-xs">
            <Spinner />
          </div>
        ) : (
          <div className="h-full flex gap-3 p-3 min-w-max">
            {COLUMNS.map((c) => {
              const { n, alert } = counts(c.id);
              return (
                <div
                  key={c.id}
                  className={`w-72 shrink-0 flex flex-col rounded-lg border bg-slate-100/80 ${
                    overCol === c.id && dragId ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-200'
                  }`}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    if (overCol !== c.id) setOverCol(c.id);
                  }}
                  onDragLeave={() => setOverCol((v) => (v === c.id ? null : v))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOverCol(null);
                    const t = tasks.find((x) => x.Id === dragId);
                    setDragId(null);
                    if (t) dropTo(t, c.id);
                  }}
                >
                  <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-200" title={c.hint}>
                    <span className="text-xs font-semibold text-slate-700">{c.label}</span>
                    <span
                      className={`text-[11px] min-w-[22px] text-center px-1.5 py-0.5 rounded-full font-semibold ${
                        alert ? 'bg-rose-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      {n}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-2">
                    {byColumn[c.id].map((t) => (
                      <TaskCard
                        key={t.Id}
                        t={t}
                        me={me}
                        busy={busyId === t.Id}
                        dragging={dragId === t.Id}
                        onOpen={() => setOpenId(t.Id)}
                        onDragStart={() => setDragId(t.Id)}
                        onDragEnd={() => {
                          setDragId(null);
                          setOverCol(null);
                        }}
                        quickSteps={t.Status === 'todo' ? [] : t.NextSteps.filter((s) => canDoStep(rights, s)).slice(0, 2)}
                        onStep={(s) => runStep(t, s)}
                      />
                    ))}
                    {!byColumn[c.id].length && <div className="text-[11px] text-slate-400 text-center py-6">Trống</div>}
                  </div>
                </div>
              );
            })}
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
      {showFinished && <FinishedTasksModal onClose={() => setShowFinished(false)} onOpen={(id) => { setShowFinished(false); setOpenId(id); }} />}
      {transferring && (
        <TransferModal
          onClose={() => setTransferring(false)}
          onCreated={(t) => {
            setTransferring(false);
            load(true);
            if (t) setOpenId(t.Id);
          }}
        />
      )}
      {requesting && (
        <MaterialRequestModal
          onClose={() => setRequesting(false)}
          onCreated={(t) => {
            setRequesting(false);
            load(true);
            if (t) setOpenId(t.Id);
          }}
        />
      )}
      {creating && (
        <CreateTaskModal
          workers={workers}
          groups={groups}
          onClose={() => setCreating(false)}
          onCreated={(t) => {
            setCreating(false);
            load(true);
            if (t) setOpenId(t.Id);
          }}
        />
      )}
      {stepping && <StepModal task={stepping.task} step={stepping.step} onClose={() => setStepping(null)} onDone={onStepDone} />}
    </div>
  );
}

function TaskCard({
  t,
  me,
  busy,
  dragging,
  onOpen,
  onDragStart,
  onDragEnd,
  quickSteps,
  onStep,
}: {
  t: Task;
  me: string;
  busy: boolean;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  quickSteps: WorkflowStep[];
  onStep: (s: WorkflowStep) => void;
}) {
  const overdue = isOverdue(t);
  const thumb = t.Photos[0] || t.RefPhotos[0];
  const checkDone = t.Checklist.filter((c) => c.done).length;
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(t.Id));
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      className={`bg-white rounded-md border shadow-sm p-2.5 cursor-pointer hover:border-[#c8773a] transition-colors ${
        t.Priority >= 3 && t.Status !== 'delivered' ? 'border-l-4 border-l-rose-500 border-slate-200' : 'border-slate-200'
      } ${dragging ? 'opacity-40' : ''} ${busy ? 'opacity-60 pointer-events-none' : ''}`}
    >
      {thumb && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb.url} alt="" className="w-full h-28 object-cover rounded mb-2 bg-slate-100" loading="lazy" />
      )}
      <div className="flex items-center gap-1.5 flex-wrap mb-1">
        <span className="text-[10px] text-slate-400 font-mono">{t.OrderCode || t.Code}</span>
        <Badge tone={kindTone(t.Kind)}>{KIND_LABELS[t.Kind]}</Badge>
        {t.Priority !== 1 && (
          <span className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${priorityCls(t.Priority)}`}>{PRIORITY_LABELS[t.Priority]}</span>
        )}
      </div>
      <div className="text-xs font-semibold text-slate-800 leading-snug line-clamp-2">{t.Kind === 'order' && t.CustomerName ? t.CustomerName : t.Title}</div>
      {t.Items.length > 0 && <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{t.Items.map(fmtItem).join(', ')}</div>}
      <div className="flex items-center gap-2 mt-1.5 text-[11px] flex-wrap">
        <span className={`inline-flex items-center gap-1 ${overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
          <Icon name="clock" size={11} /> {fmtDue(t.DueAt)}
        </span>
        {t.DeliveryMethod === 'delivery' && hasCustomer(t.Kind) && (
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Icon name="truck" size={11} /> Ship
          </span>
        )}
      </div>
      <div className="flex items-center gap-2.5 mt-1.5 text-[11px] text-slate-500">
        {t.AssignedTo && (
          <span className={`inline-flex items-center gap-1 ${t.AssignedTo === me ? 'text-[#c8773a] font-semibold' : ''}`}>
            <Icon name="user" size={11} /> {t.AssignedTo}
          </span>
        )}
        {t.AssignedGroupName && (
          <span className="inline-flex items-center gap-1">
            <Icon name="users" size={11} /> {t.AssignedGroupName}
          </span>
        )}
        {t.Checklist.length > 0 && (
          <span className={`inline-flex items-center gap-1 ${checkDone === t.Checklist.length ? 'text-emerald-700' : ''}`}>
            <Icon name="check" size={11} /> {checkDone}/{t.Checklist.length}
          </span>
        )}
        {t.CommentCount > 0 && (
          <span className="inline-flex items-center gap-1">
            <Icon name="chat" size={11} /> {t.CommentCount}
          </span>
        )}
        {t.RefPhotos.length > 0 && (
          <span className="inline-flex items-center gap-1" title="Ảnh mẫu">
            <Icon name="image" size={11} /> {t.RefPhotos.length}
          </span>
        )}
        {t.NotifyError && (
          <span className="text-rose-600" title={t.NotifyError}>
            <Icon name="alert" size={11} />
          </span>
        )}
      </div>
      <StepProgress t={t} />
      {quickSteps.length > 0 && (
        <div className="flex gap-1.5 mt-2" onClick={(e) => e.stopPropagation()}>
          {quickSteps.map((s) => (
            <button key={s.key} className={`${btnSecondary} !h-7 flex-1 !px-2 min-w-0`} onClick={() => onStep(s)} title={s.hint || s.label}>
              {s.requirePhoto && <Icon name="camera" size={12} />}
              <span className="truncate">{s.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Thanh tiến độ quy trình trên thẻ: mỗi đoạn = 1 bước, tô màu bước đã làm. */
function StepProgress({ t }: { t: Task }) {
  if (!t.Steps.length || t.Status === 'cancelled') return null;
  return (
    <div className="mt-2" title={t.WorkflowName ? `Quy trình: ${t.WorkflowName}` : undefined}>
      <div className="flex gap-0.5">
        {t.Steps.map((s, i) =>
          s.notApplicable ? null : (
            <span key={s.key} title={s.label} className={`h-1 flex-1 rounded-full ${i <= t.StepIndex ? 'bg-[#c8773a]' : 'bg-slate-200'}`} />
          )
        )}
      </div>
      <div className="text-[10px] text-slate-500 mt-1 truncate">
        {t.Steps.slice(0, t.StepIndex + 1).filter((s) => !s.notApplicable).length}/{t.Steps.filter((s) => !s.notApplicable).length} · {currentStepLabel(t)}
        {t.NextSteps[0] ? <span className="text-slate-400"> → {t.NextSteps[0].label}</span> : null}
      </div>
    </div>
  );
}
