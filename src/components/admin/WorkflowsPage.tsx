'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { Segmented } from '@/components/shared/controls';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Spinner, btnDanger, btnIcon, btnPrimary, btnSecondary, fieldCls, labelCls, pageCls, rowIconBtn, rowIconBtnDanger, textareaCls, toolbarCls } from '@/components/shared/ui';
import {
  ACTOR_LABELS,
  KIND_LABELS,
  PHASE_LABELS,
  STOCK_LABELS,
  StepActor,
  StepPhase,
  StockEffect,
  TASK_KINDS,
  TaskKind,
  Workflow,
  WorkflowStep,
  fmtShort,
  kindTone,
} from '@/components/production/taskTypes';

const FEATURE = 'Menu_Workflows';
const PHASES: StepPhase[] = ['doing', 'done', 'received', 'delivered'];
const PHASE_RANK: Record<StepPhase, number> = { doing: 1, done: 2, received: 3, delivered: 4 };
const ACTORS: StepActor[] = ['kitchen', 'store', 'manager'];
const STOCKS: StockEffect[] = ['none', 'in', 'out'];
/** Loại việc đẩy tem in được (khớp LABEL_KINDS ở lib/production/workflows.ts) */
const LABEL_KINDS: TaskKind[] = ['retail', 'ready', 'order', 'wholesale'];

const KIND_HINT: Record<TaskKind, string> = {
  order: 'Đơn đặt bánh của khách, từ Chat hoặc nhập tay.',
  retail: 'Bếp làm bánh lẻ cho quầy bán (bông lan, cookie...).',
  wholesale: 'Đơn sỉ cho quán, đại lý, có giờ trả hàng.',
  ready: 'Bánh gato làm sẵn bày tủ bán.',
  transfer:
    'Chuyển bánh từ xưởng tới cửa hàng. Bước cuối luôn là cửa hàng nhận đếm số và chụp ảnh. Nhận lệch thì ghi lý do, quản lý xử lý.',
  material:
    'Bếp gọi nguyên liệu, tổ kho soạn và bàn giao. Bước cuối luôn là người gọi xác nhận số lượng, sau đó phiếu xuất kho tự lập chờ kế toán duyệt.',
  stocktake:
    'Tự tạo khi chốt ca, giao tổ bán hàng đếm bánh. Kết quả chỉ ghi nhận, kho không tự đổi.',
  waste: 'Tự tạo mỗi tối cho bánh tới hạn, hoặc nhân viên tạo khi bánh hỏng. Bước giảm kho ghi vào sổ huỷ hàng.',
};

interface Draft {
  id: number | null;
  name: string;
  kind: TaskKind;
  description: string;
  isDefault: boolean;
  isActive: boolean;
  steps: (WorkflowStep & { _id: string })[];
}

const rid = () => Math.random().toString(36).slice(2, 9);
const newStep = (phase: StepPhase = 'doing'): WorkflowStep & { _id: string } => ({
  _id: rid(),
  key: '',
  label: '',
  phase,
  actor: phase === 'received' || phase === 'delivered' ? 'store' : 'kitchen',
  requirePhoto: false,
  minPhotos: 0,
  requireChecklist: false,
  notifyCustomer: false,
  stock: 'none',
  optional: false,
  hint: '',
});

const toDraft = (w: Workflow): Draft => ({
  id: w.Id,
  name: w.Name,
  kind: w.Kind,
  description: w.Description || '',
  isDefault: w.IsDefault,
  isActive: w.IsActive,
  steps: w.Steps.map((s) => ({ ...s, hint: s.hint || '', _id: rid() })),
});

const blankDraft = (kind: TaskKind): Draft => ({
  id: null,
  name: '',
  kind,
  description: '',
  isDefault: false,
  isActive: true,
  steps: [
    { ...newStep('doing'), label: 'Nhận việc', optional: true },
    { ...newStep('done'), label: 'Làm xong', requirePhoto: true, minPhotos: 1 },
  ],
});

/** Lỗi kiểm tra phía trình duyệt (server kiểm tra lại y hệt). */
function validate(d: Draft): string | null {
  if (!d.name.trim()) return 'Nhập tên quy trình';
  if (!d.steps.length) return 'Quy trình cần ít nhất 1 bước';
  for (let i = 0; i < d.steps.length; i++) {
    const s = d.steps[i];
    if (!s.label.trim()) return `Bước ${i + 1} chưa có tên`;
    if (i > 0 && PHASE_RANK[s.phase] < PHASE_RANK[d.steps[i - 1].phase]) return `Bước "${s.label}" có trạng thái lùi so với bước trước`;
  }
  const ins = d.steps.filter((s) => s.stock === 'in');
  const outs = d.steps.filter((s) => s.stock === 'out');
  if (ins.length > 1 || outs.length > 1) return 'Chỉ có tối đa 1 bước tăng kho và 1 bước giảm kho';
  if (ins.length && outs.length && d.steps.indexOf(outs[0]) < d.steps.indexOf(ins[0])) return 'Bước giảm kho phải đứng sau bước tăng kho';
  return null;
}

/** Quản trị → Quy trình sản xuất: mỗi loại việc có 1+ quy trình, mỗi quy trình là chuỗi bước cấu hình được. */
export default function WorkflowsPage() {
  const { toast, hasPermission, user } = useApp();
  const api = useChatApi();
  const isAdmin = user?.Role === 'admin';
  const canCreate = isAdmin || hasPermission(FEATURE, 'create');
  const canEdit = isAdmin || hasPermission(FEATURE, 'edit');
  const canDelete = isAdmin || hasPermission(FEATURE, 'delete');

  const [list, setList] = useState<Workflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<TaskKind>('order');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [groups, setGroups] = useState<{ Id: number; Name: string }[]>([]);
  useEffect(() => {
    api<{ groups: { Id: number; Name: string }[] }>('/api/production/groups')
      .then((d) => setGroups(d.groups || []))
      .catch(() => setGroups([]));
  }, [api]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api<{ workflows: Workflow[] }>('/api/production/workflows');
      setList(d.workflows);
      return d.workflows;
    } catch (e) {
      toast((e as Error).message, 'error');
      return [];
    } finally {
      setLoading(false);
    }
  }, [api, toast]);

  useEffect(() => {
    load().then((ws) => {
      const first = ws.find((w) => w.Kind === 'order' && w.IsDefault) || ws[0];
      if (first) {
        setKind(first.Kind);
        setDraft(toDraft(first));
      }
    });
  }, [load]);

  const ofKind = useMemo(() => list.filter((w) => w.Kind === kind), [list, kind]);
  const editable = draft ? (draft.id ? canEdit : canCreate) : false;

  const confirmLeave = () => !dirty || window.confirm('Quy trình đang sửa chưa lưu. Bỏ thay đổi?');
  const open = (w: Workflow) => {
    if (draft?.id === w.Id || !confirmLeave()) return;
    setDraft(toDraft(w));
    setDirty(false);
  };
  const pickKind = (k: TaskKind) => {
    if (k === kind || !confirmLeave()) return;
    setKind(k);
    const w = list.find((x) => x.Kind === k && x.IsDefault) || list.find((x) => x.Kind === k);
    setDraft(w ? toDraft(w) : null);
    setDirty(false);
  };
  const createNew = (copyFrom?: Workflow) => {
    if (!confirmLeave()) return;
    setDraft(
      copyFrom
        ? { ...toDraft(copyFrom), id: null, name: `${copyFrom.Name} (bản sao)`, isDefault: false }
        : blankDraft(kind)
    );
    setDirty(true);
  };

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };
  const changeStep = (i: number, patch: Partial<WorkflowStep>) =>
    change({ steps: draft!.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const moveStep = (i: number, dir: -1 | 1) => {
    const steps = [...draft!.steps];
    const j = i + dir;
    if (j < 0 || j >= steps.length) return;
    [steps[i], steps[j]] = [steps[j], steps[i]];
    change({ steps });
  };

  const save = async () => {
    if (!draft) return;
    const err = validate(draft);
    if (err) return toast(err, 'error');
    setSaving(true);
    try {
      const body = {
        name: draft.name.trim(),
        kind: draft.kind,
        description: draft.description,
        isDefault: draft.isDefault,
        isActive: draft.isActive,
        steps: draft.steps.map(({ _id, ...s }) => s),
      };
      const d = await api<{ workflow: Workflow }>(draft.id ? `/api/production/workflows/${draft.id}` : '/api/production/workflows', {
        method: draft.id ? 'PUT' : 'POST',
        body,
      });
      toast(draft.id ? 'Đã lưu. Việc mới sẽ theo các bước này' : 'Đã tạo quy trình', 'success');
      await load();
      setKind(d.workflow.Kind);
      setDraft(toDraft(d.workflow));
      setDirty(false);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft?.id) return;
    const w = list.find((x) => x.Id === draft.id);
    const used = (w?.TaskCount ?? 0) > 0;
    if (!window.confirm(used ? `Đã có ${w?.TaskCount} việc theo quy trình này nên chỉ ngừng dùng được. Việc cũ vẫn chạy như trước. Tiếp tục?` : `Xoá quy trình "${draft.name}"?`)) return;
    try {
      const r = await api<{ archived: boolean }>(`/api/production/workflows/${draft.id}`, { method: 'DELETE' });
      toast(r.archived ? 'Đã ngừng dùng quy trình' : 'Đã xoá quy trình', 'success');
      const ws = await load();
      const next = ws.find((x) => x.Kind === kind && x.IsDefault) || ws.find((x) => x.Kind === kind);
      setDraft(next ? toDraft(next) : null);
      setDirty(false);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const err = draft ? validate(draft) : null;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          {canCreate && (
            <button className={btnPrimary} onClick={() => createNew()}>
              <Icon name="plus" /> Quy trình mới
            </button>
          )}
          <button className={btnIcon} title="Tải lại" onClick={() => load()}>
            <Icon name="refresh" />
          </button>
        </div>
        <div className="max-w-full">
          <Segmented
            value={kind}
            onChange={pickKind}
            label="Loại việc"
            options={TASK_KINDS.map((k) => [
              k,
              <>
                {KIND_LABELS[k]} <span className="font-normal opacity-70">{list.filter((w) => w.Kind === k && w.IsActive).length}</span>
              </>,
            ])}
          />
        </div>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* Danh sách quy trình của loại việc */}
        <aside className="w-72 shrink-0 border-r border-slate-200 bg-white overflow-y-auto custom-scrollbar hidden md:block">
          <p className="px-4 py-3 text-xs text-slate-500 border-b border-slate-100">{KIND_HINT[kind]}</p>
          {loading && !list.length ? (
            <div className="py-10 text-xs">
              <Spinner />
            </div>
          ) : (
            ofKind.map((w) => (
              <button
                key={w.Id}
                onClick={() => open(w)}
                className={`w-full text-left px-4 py-3 border-b border-slate-100 text-xs ${
                  draft?.id === w.Id ? 'bg-[#fdf6ec] shadow-[inset_3px_0_0_#c8773a]' : 'hover:bg-slate-50'
                } ${w.IsActive ? '' : 'opacity-60'}`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-800 truncate">{w.Name}</span>
                  {w.IsDefault && <Badge tone="amber">Mặc định</Badge>}
                  {!w.IsActive && <Badge>Ngừng dùng</Badge>}
                </div>
                <div className="text-xs text-slate-500 mt-1 line-clamp-2">{w.Steps.map((s) => s.label).join(', ')}</div>
                <div className="text-xs text-slate-400 mt-1">{w.TaskCount ? `${w.TaskCount} việc đã dùng` : 'Chưa có việc dùng'}</div>
              </button>
            ))
          )}
          {!loading && !ofKind.length && <p className="px-4 py-6 text-xs text-slate-400">Chưa có quy trình</p>}
        </aside>

        {/* Soạn quy trình */}
        <main className="flex-1 overflow-y-auto custom-scrollbar">
          {!draft ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">Chọn hoặc tạo quy trình</div>
          ) : (
            <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-5 text-xs">
              {/* Chọn nhanh trên điện thoại */}
              <select className={`${fieldCls} md:hidden`} value={draft.id ?? ''} onChange={(e) => {
                const w = list.find((x) => x.Id === Number(e.target.value));
                if (w) open(w);
              }}>
                {!draft.id && <option value="">(Quy trình mới)</option>}
                {ofKind.map((w) => (
                  <option key={w.Id} value={w.Id}>
                    {w.Name}
                  </option>
                ))}
              </select>

              <section className="bg-white rounded-2xl p-5 space-y-3">
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <label className={labelCls}>Tên quy trình *</label>
                    <input className={fieldCls} value={draft.name} disabled={!editable} onChange={(e) => change({ name: e.target.value })} placeholder="VD: Gato sinh nhật có viết chữ" />
                  </div>
                  <div>
                    <label className={labelCls}>Dùng cho</label>
                    <select
                      className={fieldCls}
                      value={draft.kind}
                      disabled={!editable || (!!draft.id && (list.find((w) => w.Id === draft.id)?.TaskCount ?? 0) > 0)}
                      onChange={(e) => change({ kind: e.target.value as TaskKind })}
                    >
                      {TASK_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Mô tả (khi nào dùng quy trình này)</label>
                  <textarea className={textareaCls} rows={2} value={draft.description} disabled={!editable} onChange={(e) => change({ description: e.target.value })} />
                </div>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={draft.isDefault} disabled={!editable || !draft.isActive} onChange={(e) => change({ isDefault: e.target.checked })} />
                    Chọn sẵn khi lên việc {KIND_LABELS[draft.kind]}
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={draft.isActive} disabled={!editable} onChange={(e) => change({ isActive: e.target.checked, isDefault: e.target.checked && draft.isDefault })} />
                    Đang dùng
                  </label>
                </div>
              </section>

              {/* Sơ đồ nhanh */}
              <FlowStrip steps={draft.steps} />

              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] text-[#1a0f07] font-extrabold">Các bước ({draft.steps.length})</h3>
                  <span className="text-xs text-[#7a6656]">Trước bước 1 là &quot;Chưa làm&quot;</span>
                </div>
                {draft.steps.map((s, i) => (
                  <StepEditor
                    key={s._id}
                    index={i}
                    step={s}
                    count={draft.steps.length}
                    kind={draft.kind}
                    groups={groups}
                    autoUnit={draft.kind === 'ready' && s.photoPerUnit === undefined && s.requirePhoto && draft.steps.findIndex((x) => x.requirePhoto) === i}
                    autoLabel={(draft.kind === 'ready' || draft.kind === 'retail') && s.printLabels === undefined && s.phase === 'done' && draft.steps.findIndex((x) => x.phase === 'done') === i}
                    editable={editable}
                    onChange={(p) => changeStep(i, p)}
                    onMove={(d) => moveStep(i, d)}
                    onRemove={() => change({ steps: draft.steps.filter((_, j) => j !== i) })}
                  />
                ))}
                {editable && draft.steps.length < 12 && (
                  <button
                    className="w-full h-10 rounded-lg border-2 border-dashed border-slate-300 text-slate-500 hover:border-[#1a0f07] hover:text-[#1a0f07] flex items-center justify-center gap-1.5"
                    onClick={() => change({ steps: [...draft.steps, newStep(draft.steps[draft.steps.length - 1]?.phase || 'doing')] })}
                  >
                    <Icon name="plus" /> Thêm bước
                  </button>
                )}
              </section>

              {err && editable && (
                <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-800 px-3 py-2 flex items-center gap-2">
                  <Icon name="alert" /> {err}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pb-6">
                <div className="text-xs text-slate-400">
                  {draft.id && list.find((w) => w.Id === draft.id)?.UpdatedAt
                    ? `Sửa lần cuối: ${list.find((w) => w.Id === draft.id)?.UpdatedBy || ''} · ${fmtShort(list.find((w) => w.Id === draft.id)?.UpdatedAt || null)}`
                    : 'Sửa quy trình chỉ áp dụng cho việc tạo sau khi lưu. Việc đang chạy giữ các bước cũ.'}
                </div>
                <div className="flex gap-2">
                  {draft.id && canCreate && (
                    <button className={btnSecondary} onClick={() => createNew(list.find((w) => w.Id === draft.id))}>
                      <Icon name="copy" /> Nhân bản
                    </button>
                  )}
                  {draft.id && canDelete && (
                    <button className={btnDanger} onClick={remove}>
                      <Icon name="trash" /> Xoá
                    </button>
                  )}
                  {editable && (
                    <button className={btnPrimary} onClick={save} disabled={saving || !dirty}>
                      <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu quy trình'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

/** Sơ đồ ngang: Chưa làm → bước 1 → bước 2 ... kèm dấu ảnh / kho. */
function FlowStrip({ steps }: { steps: WorkflowStep[] }) {
  return (
    <div className="bg-white rounded-2xl px-4 py-3 overflow-x-auto custom-scrollbar">
      <div className="flex items-center gap-1.5 min-w-max">
        <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-xs">Chưa làm</span>
        {steps.map((s, i) => (
          <React.Fragment key={i}>
            <span className={`text-slate-300 ${s.optional ? 'opacity-60' : ''}`}>
              <Icon name="arrowRight" size={12} />
            </span>
            <span
              className={`px-2.5 py-1 rounded-full border text-xs inline-flex items-center gap-1 ${
                s.optional ? 'border-dashed border-slate-300 text-slate-500' : 'border-[#e8c9a8] bg-[#fdf6ec] text-[#8a4f22]'
              }`}
              title={`${PHASE_LABELS[s.phase]} · ${ACTOR_LABELS[s.actor]}`}
            >
              {s.label || `Bước ${i + 1}`}
              {s.requirePhoto && <Icon name="camera" size={11} />}
              {s.photoPerUnit && <span className="text-[#8a4f22] font-semibold">từng chiếc</span>}
              {s.onlyDelivery && <span className="text-slate-500 font-semibold">chỉ đơn ship</span>}
              {s.printLabels && <span className="text-[#8a4f22] font-semibold">in tem</span>}
              {!!s.checklist?.length && <span className="text-slate-600 font-semibold">{s.checklist.length} mục</span>}
              {s.stock === 'in' && <span className="text-emerald-700 font-semibold">+kho</span>}
              {s.stock === 'out' && <span className="text-rose-700 font-semibold">−kho</span>}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function Toggle({ checked, disabled, onChange, children, title }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: React.ReactNode; title?: string }) {
  return (
    <label className={`flex items-center gap-1.5 ${disabled ? 'opacity-50' : ''}`} title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

function StepEditor({
  index,
  step: s,
  count,
  kind,
  groups,
  autoUnit,
  autoLabel,
  editable,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  step: WorkflowStep;
  count: number;
  kind: TaskKind;
  groups: { Id: number; Name: string }[];
  /** Bánh bán sẵn chưa chọn rõ: bước bắt buộc ảnh đầu tiên tự chụp từng chiếc */
  autoUnit: boolean;
  /** Bánh lẻ / Bánh bán sẵn chưa chọn rõ: bước "Đã xong" đầu tiên tự đẩy tem cần in */
  autoLabel: boolean;
  editable: boolean;
  onChange: (p: Partial<WorkflowStep>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const last = index === count - 1;
  const perUnit = s.photoPerUnit ?? autoUnit;
  const label = s.printLabels ?? autoLabel;
  return (
    <div className="bg-white border border-slate-200 rounded-lg">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100">
        <span className="h-6 w-6 rounded-full bg-[#1a0f07] text-white text-xs font-semibold flex items-center justify-center shrink-0">{index + 1}</span>
        <input
          className={`${fieldCls} font-semibold`}
          placeholder="Tên bước, VD: Gato đã xong"
          value={s.label}
          disabled={!editable}
          onChange={(e) => onChange({ label: e.target.value })}
        />
        {editable && (
          <div className="flex items-center shrink-0">
            <button className={rowIconBtn} disabled={index === 0} onClick={() => onMove(-1)} title="Lên trên">
              <Icon name="arrowUp" />
            </button>
            <button className={rowIconBtn} disabled={last} onClick={() => onMove(1)} title="Xuống dưới">
              <Icon name="arrowDown" />
            </button>
            <button className={rowIconBtnDanger} disabled={count <= 1} onClick={onRemove} title="Xoá bước">
              <Icon name="trash" />
            </button>
          </div>
        )}
      </div>
      <div className="p-3 grid gap-3 md:grid-cols-4">
        <div>
          <label className={labelCls}>Xong bước thì việc sang cột</label>
          <select className={fieldCls} value={s.phase} disabled={!editable} onChange={(e) => onChange({ phase: e.target.value as StepPhase })}>
            {PHASES.map((p) => (
              <option key={p} value={p}>
                {PHASE_LABELS[p]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Ai xác nhận</label>
          <select className={fieldCls} value={s.actor} disabled={!editable} onChange={(e) => onChange({ actor: e.target.value as StepActor })}>
            {ACTORS.map((a) => (
              <option key={a} value={a}>
                {ACTOR_LABELS[a]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Kho thành phẩm</label>
          <select
            className={fieldCls}
            value={s.stock}
            disabled={!editable}
            onChange={(e) => onChange({ stock: e.target.value as StockEffect, optional: e.target.value === 'none' ? s.optional : false })}
          >
            {STOCKS.map((k) => (
              <option key={k} value={k}>
                {STOCK_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Tổ phụ trách</label>
          <select
            className={fieldCls}
            value={s.groupId || ''}
            disabled={!editable}
            onChange={(e) => onChange({ groupId: Number(e.target.value) || null })}
            title="App Bếp (chế độ mỗi tab 1 tổ): tới bước này việc hiện ở tab của tổ, ẩn ở tổ khác, và báo thành viên tổ"
          >
            <option value="">Không gắn tổ</option>
            {s.groupId && !groups.some((g) => g.Id === s.groupId) && <option value={s.groupId}>Tổ #{s.groupId} (ngừng dùng)</option>}
            {groups.map((g) => (
              <option key={g.Id} value={g.Id}>
                {g.Name}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-4 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Toggle checked={s.requirePhoto} disabled={!editable} onChange={(v) => onChange({ requirePhoto: v, minPhotos: v ? Math.max(1, s.minPhotos) : 0 })}>
            Bắt buộc chụp ảnh
          </Toggle>
          {s.requirePhoto && (
            <label className="flex items-center gap-1.5">
              tối thiểu
              <input
                type="number"
                min={1}
                max={10}
                className={`${fieldCls} !w-14 !h-7 text-center`}
                value={s.minPhotos || 1}
                disabled={!editable}
                onChange={(e) => onChange({ minPhotos: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })}
              />
              ảnh
            </label>
          )}
          {(kind === 'ready' || kind === 'retail') && (
            <Toggle
              checked={perUnit}
              disabled={!editable}
              onChange={(v) => onChange(v ? { photoPerUnit: true, requirePhoto: true, minPhotos: Math.max(1, s.minPhotos) } : { photoPerUnit: false })}
              title="Số ảnh bắt buộc = số bánh của việc; mỗi ảnh thành 1 chiếc trên web khách để khách chọn đúng chiếc"
            >
              Chụp từng chiếc (hiện lên web cho khách chọn){autoUnit && s.photoPerUnit === undefined ? ' · tự bật' : ''}
            </Toggle>
          )}
          <Toggle checked={s.requireChecklist} disabled={!editable} onChange={(v) => onChange({ requireChecklist: v })}>
            Phải tích hết checklist
          </Toggle>
          {LABEL_KINDS.includes(kind) && (
            <Toggle
              checked={label}
              disabled={!editable}
              onChange={(v) => onChange({ printLabels: v })}
              title="Xong bước → số tem (= số bánh của việc; bước chụp từng chiếc thì mỗi chiếc 1 tem riêng) hiện ở POS → In tem mã vạch → Tem chờ in"
            >
              Đẩy tem cần in sang quầy{autoLabel && s.printLabels === undefined ? ' · tự bật' : ''}
            </Toggle>
          )}
          {(kind === 'order' || kind === 'wholesale') && (
            <Toggle
              checked={s.notifyCustomer}
              disabled={!editable || !s.requirePhoto}
              onChange={(v) => onChange({ notifyCustomer: v })}
              title="Chỉ bước có chụp ảnh. Ảnh tự gửi vào hội thoại chat của đơn; không có hội thoại thì gửi Zalo theo SĐT khách"
            >
              Gửi ảnh cho khách (chat / Zalo theo SĐT)
            </Toggle>
          )}
          {kind !== 'retail' && kind !== 'ready' && (
            <Toggle
              checked={!!s.onlyDelivery && !last}
              disabled={!editable || last}
              onChange={(v) => onChange({ onlyDelivery: v, ...(v ? { stock: 'none' as StockEffect } : {}) })}
              title={last ? 'Bước cuối không được là bước chỉ đơn ship' : 'Đơn lấy tại cửa hàng tự bỏ qua bước này (vd "Giao hàng")'}
            >
              Chỉ đơn ship
            </Toggle>
          )}
          <Toggle
            checked={s.optional && !last}
            disabled={!editable || last || s.stock !== 'none'}
            onChange={(v) => onChange({ optional: v })}
            title={s.stock !== 'none' ? 'Bước có tính kho không được bỏ qua' : last ? 'Bước cuối không bỏ qua được' : ''}
          >
            Được bỏ qua
          </Toggle>
        </div>
        <div className="md:col-span-4">
          <input
            className={fieldCls}
            placeholder="Hướng dẫn cho nhân viên ở bước này (VD: Chụp rõ chữ trên bánh)"
            value={s.hint || ''}
            disabled={!editable}
            onChange={(e) => onChange({ hint: e.target.value })}
          />
        </div>
        <div className="md:col-span-4">
          <StepChecklistEditor items={s.checklist || []} editable={editable} onChange={(checklist) => onChange({ checklist })} />
        </div>
      </div>
    </div>
  );
}

const MAX_STEP_CHECKLIST = 20; // khớp lib/production/workflows.ts

/** Checklist bắt buộc của bước: tạo việc theo quy trình → chép vào checklist của việc, phải tích hết mới qua bước. */
function StepChecklistEditor({ items, editable, onChange }: { items: string[]; editable: boolean; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('');
  const add = (raw = text) => {
    const lines = raw
      .split(/\r?\n/)
      .map((x) => x.trim().replace(/\s+/g, ' '))
      .filter((x) => x && !items.includes(x));
    if (!lines.length) return setText('');
    onChange([...items, ...lines].slice(0, MAX_STEP_CHECKLIST));
    setText('');
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  if (!editable && !items.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[12px] font-semibold text-slate-700 inline-flex items-center gap-1.5">
          <Icon name="check" size={13} /> Checklist bắt buộc ở bước này{items.length ? ` (${items.length})` : ''}
        </span>
        <span className="text-xs text-slate-400">Phải tích hết mới qua được bước này</span>
      </div>
      {items.length > 0 && (
        <ol className="space-y-0.5 mb-1.5">
          {items.map((it, i) => (
            // key theo vị trí: key có nội dung làm input bị dựng lại mỗi lần gõ → mất focus
            <li key={i} className="flex items-center gap-2 group text-sm">
              <span className="w-5 text-right text-xs text-slate-400">{i + 1}.</span>
              {editable ? (
                <input
                  className={`${fieldCls} !h-7`}
                  value={it}
                  onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))}
                  onBlur={(e) => !e.target.value.trim() && onChange(items.filter((_, k) => k !== i))}
                />
              ) : (
                <span className="flex-1 text-slate-700">{it}</span>
              )}
              {editable && (
                <span className="flex items-center shrink-0">
                  <button className={rowIconBtn} disabled={i === 0} onClick={() => move(i, -1)} title="Lên trên">
                    <Icon name="arrowUp" size={12} />
                  </button>
                  <button className={rowIconBtn} disabled={i === items.length - 1} onClick={() => move(i, 1)} title="Xuống dưới">
                    <Icon name="arrowDown" size={12} />
                  </button>
                  <button className={rowIconBtnDanger} onClick={() => onChange(items.filter((_, k) => k !== i))} title="Bỏ mục">
                    <Icon name="x" size={12} />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {editable && items.length < MAX_STEP_CHECKLIST && (
        <div className="flex gap-1.5">
          <input
            className={`${fieldCls} !h-8`}
            placeholder="VD: Kiểm tra chữ trên bánh. Enter để thêm"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
            onPaste={(e) => {
              // Dán nhiều dòng = thêm nhiều mục
              const t = e.clipboardData.getData('text');
              if (/\n/.test(t)) {
                e.preventDefault();
                add(t);
              }
            }}
          />
          <button className={btnSecondary} disabled={!text.trim()} onClick={() => add()}>
            <Icon name="plus" /> Thêm
          </button>
        </div>
      )}
    </div>
  );
}
