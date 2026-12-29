'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { printStocktake } from './stocktakePrint';
import { printTransfer, transferFromTask } from './transferPrint';
import PeoplePicker, { usePeople } from './PeoplePicker';
import StocktakeReviewSection from './StocktakeReviewSection';
import ViolationsSection, { type ViolationDraft } from './ViolationsSection';
import DeliverySection from '@/components/delivery/DeliverySection';
import { Badge, Icon, Spinner, btnDanger, btnPrimary, btnSecondary, fieldCls, rowIconBtnDanger, textareaCls } from '@/components/shared/ui';
import {
  ACTOR_LABELS,
  KIND_LABELS,
  PRIORITY_LABELS,
  SHORTAGE_LABELS,
  SURPLUS_LABELS,
  Task,
  TaskComment,
  TaskPhoto,
  TaskRights,
  WorkflowStep,
  canDoStep,
  currentStepLabel,
  fmtDue,
  fmtItem,
  fmtShort,
  hasCustomer,
  isOverdue,
  kindTone,
  priorityCls,
  toLocalInput,
  WorkerGroup,
} from './taskTypes';

/** Khung chi tiết việc bên phải: thông tin, quy trình (các bước), ảnh mẫu, checklist, ảnh thành phẩm, bình luận + nhật ký. */
export default function TaskDrawer({
  taskId,
  workers,
  groups = [],
  rights,
  me,
  onClose,
  onChanged,
  onStep,
}: {
  taskId: number;
  workers: string[];
  groups?: WorkerGroup[];
  rights: TaskRights;
  me: string;
  onClose: () => void;
  onChanged: (t: Task | null) => void;
  /** Làm 1 bước quy trình (bảng việc mở hộp chụp ảnh nếu bước cần) */
  onStep: (t: Task, s: WorkflowStep) => void;
}) {
  const canEdit = rights.edit;
  const canCreate = rights.create;
  const { toast } = useApp();
  const api = useChatApi();
  const [task, setTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const [violationDraft, setViolationDraft] = useState<ViolationDraft | null>(null);

  const load = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([
        api<{ task: Task }>(`/api/production/tasks/${taskId}`),
        api<{ comments: TaskComment[] }>(`/api/production/tasks/${taskId}/comments`),
      ]);
      setTask(t.task);
      setComments(c.comments);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, taskId, toast]);

  useEffect(() => {
    setTask(null);
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (viewer ? setViewer(null) : onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, viewer]);

  const applied = (t: Task) => {
    setTask(t);
    onChanged(t);
    api<{ comments: TaskComment[] }>(`/api/production/tasks/${taskId}/comments`)
      .then((c) => setComments(c.comments))
      .catch(() => {});
  };

  const patch = async (body: Record<string, unknown>, success?: string) => {
    setBusy(true);
    try {
      const d = await api<{ task: Task }>(`/api/production/tasks/${taskId}`, { method: 'PATCH', body });
      applied(d.task);
      if (success) toast(success, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const t = task;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="w-full max-w-xl h-full bg-white shadow-xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {t ? (
              <>
                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                  <span className="tabular-nums text-slate-400">{t.Code}</span>
                  {t.OrderCode && <span className="tabular-nums text-slate-500">· {t.OrderCode}</span>}
                  <Badge tone={kindTone(t.Kind)}>{KIND_LABELS[t.Kind]}</Badge>
                  <Badge tone={t.Status === 'cancelled' ? 'red' : t.Status === 'todo' ? 'neutral' : 'green'}>{currentStepLabel(t)}</Badge>
                </div>
                <h2 className="text-base font-extrabold text-[#1a0f07] mt-1">{t.Title}</h2>
              </>
            ) : (
              <h2 className="text-sm text-slate-400">Đang tải...</h2>
            )}
          </div>
          <button onClick={onClose} className="h-9 w-9 shrink-0 rounded-lg text-slate-600 hover:bg-slate-100 flex items-center justify-center" title="Đóng" aria-label="Đóng">
            <Icon name="x" />
          </button>
        </div>

        {!t ? (
          <div className="flex-1 flex items-center justify-center text-xs">
            <Spinner />
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto custom-scrollbar text-[13px]">
              <Section title="Thông tin">
                <Info t={t} workers={workers} groups={groups} canCreate={canCreate} busy={busy} patch={patch} />
              </Section>

              <WorkflowSection t={t} onView={setViewer} />

              <ViolationsSection key={`v${t.Id}`} task={t} draft={violationDraft} onDraftDone={() => setViolationDraft(null)} />

              {(t.Kind === 'order' || t.Kind === 'wholesale') && t.DeliveryMethod === 'delivery' && (
                <DeliverySection
                  taskId={t.Id}
                  canBook={t.Status !== 'cancelled' && !t.IsFinished}
                  onChanged={() => {
                    api<{ task: Task }>(`/api/production/tasks/${t.Id}`)
                      .then((r) => applied(r.task))
                      .catch(() => {});
                  }}
                />
              )}

              {t.Kind === 'material' && (
                <Section title="Nguyên liệu gọi và phiếu xuất kho">
                  <table className="w-full mb-2">
                    <thead className="text-slate-400">
                      <tr>
                        <th className="text-left font-normal py-1">Nguyên liệu</th>
                        <th className="text-right font-normal">Gọi</th>
                        <th className="text-right font-normal">Thực nhận</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {t.Items.map((i, k) => (
                        <tr key={k}>
                          <td className="py-1">{i.name}</td>
                          <td className="text-right tabular-nums">
                            {i.qty} {i.unit || ''}
                          </td>
                          <td className={`text-right tabular-nums ${i.receivedQty != null && Number(i.receivedQty) !== Number(i.qty) ? 'text-amber-700 font-semibold' : ''}`}>
                            {i.receivedQty != null ? `${i.receivedQty} ${i.unit || ''}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {t.InvoiceCode ? (
                    <div className="rounded p-2 border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                      <span>
                        Phiếu xuất kho <b className="tabular-nums">{t.InvoiceCode}</b>
                      </span>
                      <Badge tone={t.InvoiceStatus === 'approved' ? 'green' : t.InvoiceStatus === 'rejected' ? 'red' : t.InvoiceStatus ? 'amber' : 'neutral'}>
                        {t.InvoiceStatus === 'approved' ? 'Kế toán đã duyệt' : t.InvoiceStatus === 'rejected' ? 'Kế toán từ chối' : t.InvoiceStatus ? 'Chờ kế toán duyệt' : 'Phiếu đã bị xoá'}
                      </Badge>
                    </div>
                  ) : t.InvoiceError ? (
                    <div className="rounded p-2 border border-rose-200 bg-rose-50 text-rose-700 flex items-center justify-between gap-2">
                      <span>Chưa lập được phiếu xuất kho: {t.InvoiceError}</span>
                      {canCreate && (
                        <button className={btnSecondary} disabled={busy} onClick={() => patch({ action: 'material_invoice' }, 'Đã lập phiếu xuất kho')}>
                          Lập lại
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-slate-500">Phiếu xuất kho tự lập khi người nhận xác nhận đúng số lượng.</p>
                  )}
                  {t.Detail && <div className="mt-2 whitespace-pre-wrap text-slate-700 bg-slate-50 rounded p-2.5 border border-slate-100">{t.Detail}</div>}
                </Section>
              )}

              {t.Kind === 'transfer' && (
                <Section title={`Chuyển từ ${t.FromStoreName || '?'} tới ${t.StoreName || '?'}`}>
                  <TransferSection t={t} canResolve={canCreate} busy={busy} patch={patch} />
                </Section>
              )}

              {t.Kind === 'stocktake' && (
                <Section title="Bảng kiểm kê thành phẩm">
                  {t.Detail && <div className="mb-2 whitespace-pre-wrap text-slate-600">{t.Detail}</div>}
                  <table className="w-full">
                    <thead className="text-slate-400">
                      <tr>
                        <th className="text-left font-normal py-1">Món</th>
                        <th className="text-right font-normal">Theo dữ liệu</th>
                        <th className="text-right font-normal">Thực tế</th>
                        <th className="text-right font-normal">Chênh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {t.Items.map((i, k) => {
                        const d = i.countedQty != null ? Math.round((Number(i.countedQty) - Number(i.qty)) * 1000) / 1000 : null;
                        return (
                          <tr key={k}>
                            <td className="py-1">{i.name}</td>
                            <td className="text-right tabular-nums">
                              {i.qty} {i.unit || ''}
                            </td>
                            <td className="text-right tabular-nums">{i.countedQty != null ? i.countedQty : '—'}</td>
                            <td className={`text-right tabular-nums ${d ? 'text-rose-700 font-semibold' : d === 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {d == null ? '' : d === 0 ? 'Khớp' : `${d > 0 ? '+' : ''}${d}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!t.IsFinished && <p className="mt-2 text-slate-500">Tổ bán hàng đếm thực tế rồi bấm "Hoàn thành kiểm kê" ở bước quy trình.</p>}
                  <StocktakeReviewSection key={t.Id} task={t} canResolve={canCreate} onApplied={applied} onViolation={setViolationDraft} />
                  <div className="mt-2">
                    <button
                      className={btnSecondary}
                      onClick={() => !printStocktake(t) && toast('Trình duyệt chặn cửa sổ in, hãy cho phép pop-up', 'error')}
                    >
                      <Icon name="print" /> {t.IsFinished ? 'In biên bản kiểm kê' : 'In phiếu kiểm kê (đếm trên giấy)'}
                    </button>
                  </div>
                </Section>
              )}

              {t.Kind !== 'material' && t.Kind !== 'stocktake' && t.Kind !== 'transfer' && (t.Items.length > 0 || t.Detail) && (
                <Section title={t.Kind === 'order' ? 'Nội dung đơn' : 'Món và ghi chú'}>
                  {t.Kind !== 'order' && t.Items.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 mb-2">
                      {t.Items.map((i, k) => (
                        <li key={k}>
                          {fmtItem(i)}
                          {i.note ? <span className="text-slate-500">, {i.note}</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.Detail && <div className="whitespace-pre-wrap text-slate-700 bg-slate-50 rounded p-2.5 border border-slate-100">{t.Detail}</div>}
                </Section>
              )}

              <RefPhotos t={t} canEdit canDelete={canCreate} onView={setViewer} onApplied={applied} />

              <Checklist
                t={t}
                canEdit={canEdit && t.Status !== 'cancelled'}
                canTick={t.Status !== 'cancelled'}
                canManage={canCreate && t.Status !== 'cancelled'}
                busy={busy}
                patch={patch}
              />

              {t.Photos.length > 0 && (
                <Section title={`Ảnh thành phẩm · ${t.CompletedBy || ''} · ${fmtShort(t.CompletedAt)}`}>
                  <PhotoGrid photos={t.Photos} onView={setViewer} />
                  {t.Kind === 'order' && (
                    <div className={`mt-2 rounded p-2 border ${t.NotifyError ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                      {t.NotifyError ? (
                        <div className="flex items-center justify-between gap-2">
                          <span>Chưa gửi được ảnh cho khách: {t.NotifyError}</span>
                          {canEdit && t.HasThread && (
                            <button className={btnSecondary} disabled={busy} onClick={() => patch({ action: 'resend' }, 'Đã gửi lại ảnh cho khách')}>
                              Gửi lại
                            </button>
                          )}
                        </div>
                      ) : t.CustomerNotifiedAt ? (
                        `Đã gửi ảnh cho khách lúc ${fmtShort(t.CustomerNotifiedAt)}`
                      ) : (
                        'Đơn không gắn hội thoại chat. Bạn tự gửi ảnh cho khách'
                      )}
                    </div>
                  )}
                </Section>
              )}

              <Comments taskId={t.Id} comments={comments} me={me} canDeleteAll={canCreate} onView={setViewer} onChanged={setComments} />
            </div>

            <Actions t={t} rights={rights} busy={busy} patch={patch} onStep={(s) => onStep(t, s)} />
          </>
        )}
      </div>

      {viewer && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={(e) => (e.stopPropagation(), setViewer(null))}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viewer} alt="" className="max-w-full max-h-full object-contain" />
        </div>
      )}
    </div>
  );
}

function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3 border-b border-slate-100">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm text-[#1a0f07] font-extrabold">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

function PhotoGrid({ photos, onView, onRemove }: { photos: TaskPhoto[]; onView: (u: string) => void; onRemove?: (p: TaskPhoto) => void }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {photos.map((p) => (
        <div key={p.id} className="relative aspect-square group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url} alt="" className="w-full h-full object-cover rounded border border-slate-200 cursor-zoom-in" onClick={() => onView(p.url)} loading="lazy" />
          {onRemove && (
            <button
              className="absolute top-1 right-1 h-6 w-6 rounded bg-white/90 text-slate-600 hover:text-rose-700 hidden group-hover:flex items-center justify-center"
              onClick={() => onRemove(p)}
              title="Xoá ảnh"
            >
              <Icon name="trash" size={12} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Info({
  t,
  workers,
  groups,
  canCreate,
  busy,
  patch,
}: {
  t: Task;
  workers: string[];
  groups: WorkerGroup[];
  canCreate: boolean;
  busy: boolean;
  patch: (b: Record<string, unknown>, s?: string) => void;
}) {
  const [due, setDue] = useState(toLocalInput(t.DueAt));
  useEffect(() => setDue(toLocalInput(t.DueAt)), [t.DueAt]);
  const open = t.Status === 'todo' || t.Status === 'doing';
  const row = (label: string, v: React.ReactNode) => (
    <div className="flex items-baseline gap-3 py-1.5">
      <span className="w-24 shrink-0 text-slate-600">{label}</span>
      <span className="flex-1 min-w-0">{v}</span>
    </div>
  );
  const people = usePeople();
  const workerList = t.AssignedTo && !workers.includes(t.AssignedTo) ? [t.AssignedTo, ...workers] : workers;
  return (
    <div>
      {t.CustomerName && row('Khách', <>{t.CustomerName}{t.Phone ? <span className="text-slate-500"> · {t.Phone}</span> : null}</>)}
      {hasCustomer(t.Kind) && row('Nhận hàng', t.DeliveryMethod === 'delivery' ? `Đi ship${t.Address ? ' · ' + t.Address : ''}` : 'Khách lấy tại cửa hàng')}
      {row(
        'Hạn',
        canCreate && open ? (
          <div className="flex gap-1.5">
            <input className={fieldCls} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            {due !== toLocalInput(t.DueAt) && (
              <button className={btnSecondary} disabled={busy} onClick={() => patch({ action: 'update', dueAt: due ? new Date(due).toISOString() : null }, 'Đã đổi hạn')}>
                Lưu
              </button>
            )}
          </div>
        ) : (
          <span className={isOverdue(t) ? 'text-rose-600 font-semibold' : ''}>{fmtDue(t.DueAt)}</span>
        )
      )}
      {row(
        'Ưu tiên',
        canCreate && t.Status !== 'cancelled' ? (
          <div className="flex gap-1 flex-wrap">
            {PRIORITY_LABELS.map((l, p) => (
              <button
                key={l}
                disabled={busy}
                onClick={() => p !== t.Priority && patch({ action: 'update', priority: p }, `Ưu tiên: ${l}`)}
                className={`px-2.5 h-8 rounded-lg border text-xs ${t.Priority === p ? priorityCls(p) + ' font-semibold ring-1 ring-current' : 'border-slate-200 text-slate-500 hover:border-slate-400'}`}
              >
                {l}
              </button>
            ))}
          </div>
        ) : (
          <span className={`px-1.5 py-0.5 rounded border text-xs ${priorityCls(t.Priority)}`}>{PRIORITY_LABELS[t.Priority]}</span>
        )
      )}
      {row(
        'Người làm',
        canCreate && open ? (
          <select className={fieldCls} value={t.AssignedTo || ''} disabled={busy} onChange={(e) => patch({ action: 'update', assignedTo: e.target.value }, 'Đã giao việc')}>
            <option value="">Chưa giao</option>
            {workerList.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        ) : (
          t.AssignedTo || <span className="text-slate-400">Chưa giao</span>
        )
      )}
      {(groups.length > 0 || t.AssignedGroupId) &&
        row(
          'Nhóm',
          canCreate && open ? (
            <select
              className={fieldCls}
              value={t.AssignedGroupId || ''}
              disabled={busy}
              onChange={(e) => patch({ action: 'update', assignedGroupId: Number(e.target.value) || null }, 'Đã giao cho nhóm')}
            >
              <option value="">Không giao nhóm</option>
              {t.AssignedGroupId && !groups.some((g) => g.id === t.AssignedGroupId) && (
                <option value={t.AssignedGroupId}>{t.AssignedGroupName || `Nhóm #${t.AssignedGroupId}`}</option>
              )}
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.members.length} người)
                </option>
              ))}
            </select>
          ) : (
            t.AssignedGroupName || <span className="text-slate-400">Không</span>
          )
        )}
      {row(
        'Hỗ trợ',
        canCreate && t.Status !== 'cancelled' && !t.IsFinished ? (
          <PeoplePicker
            value={t.Helpers || []}
            options={people.workers}
            data={people}
            disabled={busy}
            addLabel="Gọi người hỗ trợ"
            onChange={(helpers) => patch({ action: 'update', helpers }, 'Đã cập nhật người hỗ trợ')}
          />
        ) : (
          t.Helpers?.join(', ') || <span className="text-slate-400">Không</span>
        )
      )}
      {row('Tạo bởi', `${t.CreatedBy} · ${fmtShort(t.CreatedAt)}`)}
    </div>
  );
}

function RefPhotos({
  t,
  canEdit,
  canDelete,
  onView,
  onApplied,
}: {
  t: Task;
  canEdit: boolean;
  canDelete: boolean;
  onView: (u: string) => void;
  onApplied: (t: Task) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    setUploading(true);
    try {
      const fd = new FormData();
      imgs.forEach((f) => fd.append('photos', f, f.name || 'mau.jpg'));
      const d = await api<{ task: Task }>(`/api/production/tasks/${t.Id}/ref-photos`, { method: 'POST', body: fd });
      onApplied(d.task);
      toast('Đã thêm ảnh mẫu', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };
  const remove = async (p: TaskPhoto) => {
    if (!window.confirm('Xoá ảnh mẫu này?')) return;
    try {
      const d = await api<{ task: Task }>(`/api/production/tasks/${t.Id}/ref-photos?photoId=${encodeURIComponent(p.id)}`, { method: 'DELETE' });
      onApplied(d.task);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  if (!t.RefPhotos.length && !canEdit) return null;
  return (
    <Section
      title="Ảnh mẫu"
      right={
        canEdit && t.RefPhotos.length < 10 ? (
          <button className="text-xs text-[#c8773a] hover:underline inline-flex items-center gap-1" disabled={uploading} onClick={() => input.current?.click()}>
            <Icon name="plus" size={11} /> {uploading ? 'Đang tải...' : 'Thêm ảnh'}
          </button>
        ) : null
      }
    >
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (canEdit) upload(Array.from(e.dataTransfer.files));
        }}
      >
        {t.RefPhotos.length ? (
          <PhotoGrid photos={t.RefPhotos} onView={onView} onRemove={canDelete ? remove : undefined} />
        ) : (
          <div className="text-xs text-slate-400 border border-dashed border-slate-200 rounded p-3 text-center">
            Chưa có ảnh mẫu. Kéo thả ảnh khách gửi vào đây
          </div>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          upload(Array.from(e.target.files || []));
          e.target.value = '';
        }}
      />
    </Section>
  );
}

function Checklist({
  t,
  canEdit,
  canTick,
  canManage,
  busy,
  patch,
}: {
  t: Task;
  canEdit: boolean;
  /** Tích mục bắt buộc của quy trình (ai xem được việc — vd quầy làm bước của mình) */
  canTick: boolean;
  /** Sửa / xoá mục bắt buộc của quy trình (quản lý) */
  canManage: boolean;
  busy: boolean;
  patch: (b: Record<string, unknown>) => void;
}) {
  const [text, setText] = useState('');
  const done = t.Checklist.filter((c) => c.done).length;
  if (!t.Checklist.length && !canEdit) return null;
  const add = () => {
    if (!text.trim()) return;
    patch({ action: 'checklist', op: 'add', text: text.trim() });
    setText('');
  };
  return (
    <Section title={`Checklist${t.Checklist.length ? ` · ${done}/${t.Checklist.length}` : ''}`}>
      {t.Checklist.length > 0 && (
        <div className="h-1.5 rounded-full bg-slate-100 mb-2 overflow-hidden">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(done / t.Checklist.length) * 100}%` }} />
        </div>
      )}
      <div className="space-y-0.5">
        {t.Checklist.map((c) => (
          <div key={c.id} className="flex items-center gap-2 group py-0.5">
            <input
              type="checkbox"
              checked={c.done}
              disabled={!(c.stepKey ? canTick : canEdit) || busy}
              onChange={() => patch({ action: 'checklist', op: 'toggle', itemId: c.id, done: !c.done })}
            />
            <span className={`flex-1 ${c.done ? 'line-through text-slate-400' : ''}`}>
              {c.text}
              {c.stepKey && (
                <span className="ml-1.5 text-xs font-semibold text-[#8a4f22] whitespace-nowrap" title="Mục bắt buộc của quy trình, phải tích mới qua bước này">
                  bắt buộc · {c.stepLabel || c.stepKey}
                </span>
              )}
            </span>
            {c.done && c.doneBy && <span className="text-xs text-slate-400">{c.doneBy}</span>}
            {(c.stepKey ? canManage : canEdit) && (
              <button className={`${rowIconBtnDanger} opacity-0 group-hover:opacity-100`} disabled={busy} onClick={() => patch({ action: 'checklist', op: 'remove', itemId: c.id })}>
                <Icon name="x" size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      {canEdit && (
        <div className="flex gap-1.5 mt-1.5">
          <input className={fieldCls} placeholder="Thêm mục cần làm (Enter)" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <button className={btnSecondary} disabled={busy || !text.trim()} onClick={add}>
            Thêm
          </button>
        </div>
      )}
    </Section>
  );
}

function Comments({
  taskId,
  comments,
  me,
  canDeleteAll,
  onView,
  onChanged,
}: {
  taskId: number;
  comments: TaskComment[];
  me: string;
  canDeleteAll: boolean;
  onView: (u: string) => void;
  onChanged: (c: TaskComment[]) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [showEvents, setShowEvents] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const send = async () => {
    if (!text.trim() && !files.length) return;
    setSending(true);
    try {
      let body: FormData | { body: string };
      if (files.length) {
        const fd = new FormData();
        fd.append('body', text.trim());
        files.forEach((f) => fd.append('photos', f, f.name || 'anh.jpg'));
        body = fd;
      } else body = { body: text.trim() };
      const d = await api<{ comment: TaskComment }>(`/api/production/tasks/${taskId}/comments`, { method: 'POST', body });
      onChanged([d.comment, ...comments]);
      setText('');
      setFiles([]);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };
  const remove = async (c: TaskComment) => {
    if (!window.confirm('Xoá bình luận này?')) return;
    try {
      await api(`/api/production/tasks/${taskId}/comments?commentId=${c.Id}`, { method: 'DELETE' });
      onChanged(comments.filter((x) => x.Id !== c.Id));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const shown = showEvents ? comments : comments.filter((c) => c.Kind === 'comment');
  return (
    <Section
      title="Bình luận & hoạt động"
      right={
        <label className="flex items-center gap-1 text-xs text-slate-500">
          <input type="checkbox" checked={showEvents} onChange={(e) => setShowEvents(e.target.checked)} /> Hiện hoạt động
        </label>
      }
    >
      <div
        className="border border-slate-200 rounded-md p-2 mb-3 focus-within:border-[#c8773a]"
        onPaste={(e) => {
          const imgs = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
          if (imgs.length) setFiles((f) => [...f, ...imgs].slice(0, 10));
        }}
      >
        <textarea
          className={`${textareaCls} !border-0 !p-0 resize-none`}
          rows={2}
          placeholder="Viết bình luận... (Ctrl+Enter để gửi, dán ảnh được)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && send()}
        />
        {previews.length > 0 && (
          <div className="flex gap-1.5 flex-wrap my-1.5">
            {previews.map((u, i) => (
              <div key={u} className="relative w-14 h-14">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="w-full h-full object-cover rounded" />
                <button className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-slate-700 text-white flex items-center justify-center" onClick={() => setFiles((f) => f.filter((_, j) => j !== i))}>
                  <Icon name="x" size={9} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between">
          <button className="text-slate-400 hover:text-slate-700" title="Đính kèm ảnh" onClick={() => input.current?.click()}>
            <Icon name="image" />
          </button>
          <button className={btnPrimary} disabled={sending || (!text.trim() && !files.length)} onClick={send}>
            <Icon name="send" /> Gửi
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const imgs = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
            setFiles((f) => [...f, ...imgs].slice(0, 10));
            e.target.value = '';
          }}
        />
      </div>
      <div className="space-y-2.5">
        {shown.map((c) =>
          c.Kind === 'event' ? (
            <div key={c.Id} className="text-xs text-slate-500 flex gap-2">
              <Icon name="history" size={11} />
              <div className="flex-1">
                <span className="font-semibold text-slate-600">{c.UserName}</span> {c.Body}
                <span className="text-slate-400"> · {fmtShort(c.CreatedAt)}</span>
                {c.Photos.length > 0 && (
                  <div className="mt-1 w-2/3">
                    <PhotoGrid photos={c.Photos} onView={onView} />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div key={c.Id} className="flex gap-2 group">
              <div className="h-7 w-7 rounded-full bg-[#fdf6ec] text-[#c8773a] font-semibold flex items-center justify-center shrink-0 text-xs">
                {(c.UserName || '?').trim().split(/\s+/).pop()?.[0]?.toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs">
                  <span className="font-semibold text-slate-700">{c.UserName}</span>
                  <span className="text-slate-400"> · {fmtShort(c.CreatedAt)}</span>
                  {(c.UserName === me || canDeleteAll) && (
                    <button className="ml-2 text-slate-400 hover:text-rose-600 hidden group-hover:inline" onClick={() => remove(c)}>
                      Xoá
                    </button>
                  )}
                </div>
                {c.Body && <div className="bg-slate-50 border border-slate-100 rounded-md px-2.5 py-1.5 mt-0.5 whitespace-pre-wrap break-words">{c.Body}</div>}
                {c.Photos.length > 0 && (
                  <div className="mt-1.5">
                    <PhotoGrid photos={c.Photos} onView={onView} />
                  </div>
                )}
              </div>
            </div>
          )
        )}
        {!shown.length && <div className="text-xs text-slate-400">Chưa có bình luận</div>}
      </div>
    </Section>
  );
}

function Actions({
  t,
  rights,
  busy,
  patch,
  onStep,
}: {
  t: Task;
  rights: TaskRights;
  busy: boolean;
  patch: (b: Record<string, unknown>, s?: string) => void;
  onStep: (s: WorkflowStep) => void;
}) {
  const btns: React.ReactNode[] = [];
  // Bước kế tiếp của quy trình: bước chính (cam) + bước sau nó nếu bước kế được bỏ qua
  t.NextSteps.forEach((s, i) => {
    const allowed = canDoStep(rights, s);
    btns.push(
      <button
        key={s.key}
        className={i === t.NextSteps.length - 1 ? btnPrimary : btnSecondary}
        disabled={busy || !allowed}
        title={allowed ? s.hint || '' : `Bước này do ${ACTOR_LABELS[s.actor].toLowerCase()} xác nhận`}
        onClick={() => onStep(s)}
      >
        <Icon name={s.requirePhoto ? 'camera' : 'check'} /> {s.label}
      </button>
    );
  });
  if (t.StepIndex >= 0 && t.Status !== 'cancelled' && rights.create && !t.StocktakeReview)
    btns.unshift(
      <button
        key="undo"
        className={btnSecondary}
        disabled={busy}
        onClick={() => window.confirm(`Hoàn tác bước "${t.Steps[t.StepIndex]?.label}"? Phát sinh kho thành phẩm của bước (nếu có) sẽ bị xoá.`) && patch({ action: 'undo' }, 'Đã hoàn tác 1 bước')}
      >
        <Icon name="undo" /> Hoàn tác
      </button>
    );
  if (t.Kind !== 'order' && (t.Status === 'todo' || t.Status === 'doing') && rights.create)
    btns.unshift(
      <button
        key="cancel"
        className={btnDanger}
        disabled={busy}
        onClick={() => window.confirm('Huỷ việc này?') && patch({ action: 'cancel' }, 'Đã huỷ việc')}
      >
        Huỷ việc
      </button>
    );
  if (!btns.length) return null;
  return <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap justify-end gap-2 bg-white">{btns}</div>;
}

/** Quy trình của việc dạng các bước dọc: đã làm (ai, lúc nào, ảnh, kho), bước hiện tại, bước tiếp theo. */
function WorkflowSection({ t, onView }: { t: Task; onView: (u: string) => void }) {
  const logByKey = new Map(t.StepLog.map((e) => [e.key, e]));
  return (
    <Section title={`Quy trình${t.WorkflowName ? ' · ' + t.WorkflowName : ''}`}>
      <ol className="relative">
        {t.Steps.map((s, i) => {
          if (s.notApplicable) return null; // bước chỉ đơn ship ở đơn lấy tại CH
          const done = i <= t.StepIndex;
          const entry = logByKey.get(s.key);
          const skipped = done && !entry && t.StepLog.length > 0;
          const next = t.NextSteps.some((x) => x.key === s.key);
          return (
            <li key={s.key} className="flex gap-3 pb-3 last:pb-0">
              <div className="flex flex-col items-center">
                <span
                  className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${
                    done ? (skipped ? 'bg-slate-200 text-slate-500' : 'bg-[#1a0f07] text-white') : next ? 'border-2 border-[#c8773a] text-[#c8773a] bg-white' : 'border border-slate-300 text-slate-400 bg-white'
                  }`}
                >
                  {done && !skipped ? <Icon name="check" size={12} /> : i + 1}
                </span>
                {i < t.Steps.length - 1 && <span className={`w-px flex-1 mt-1 ${i < t.StepIndex ? 'bg-[#c8773a]' : 'bg-slate-200'}`} />}
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`font-semibold ${done ? 'text-slate-800' : next ? 'text-[#8a4f22]' : 'text-slate-500'}`}>{s.label}</span>
                  {s.requirePhoto && (
                    <span className="text-slate-400" title="Bắt buộc ảnh">
                      <Icon name="camera" size={11} />
                    </span>
                  )}
                  {s.stock === 'in' && <span className="text-xs text-emerald-700">+kho</span>}
                  {s.stock === 'out' && <span className="text-xs text-rose-700">−kho</span>}
                  {s.optional && !done && <span className="text-xs text-slate-400">(có thể bỏ qua)</span>}
                  {skipped && <span className="text-xs text-slate-400">đã bỏ qua</span>}
                </div>
                {entry ? (
                  <div className="text-xs text-slate-500 mt-0.5">
                    {entry.by} · {fmtShort(entry.at)}
                    {entry.note ? ` · ${entry.note}` : ''}
                    {entry.stock?.length ? <span className="text-emerald-700"> · kho {entry.stock.join(', ')}</span> : null}
                  </div>
                ) : (
                  !done && (
                    <div className="text-xs text-slate-400 mt-0.5">
                      {ACTOR_LABELS[s.actor]}
                      {s.hint ? ` · ${s.hint}` : ''}
                    </div>
                  )
                )}
                {entry?.photos?.length ? (
                  <div className="mt-1.5 w-3/4">
                    <PhotoGrid photos={entry.photos} onView={onView} />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

/** Chuyển hàng: bảng gửi / nhận theo lô, báo cáo lệch + quản lý xử lý, in biên bản giao nhận. */
function TransferSection({
  t,
  canResolve,
  busy,
  patch,
}: {
  t: Task;
  canResolve: boolean;
  busy: boolean;
  patch: (body: Record<string, unknown>, success?: string) => Promise<void>;
}) {
  const { toast } = useApp();
  const d = t.Discrepancy;
  const short = d?.lines.some((l) => l.received < l.sent) ?? false;
  const surplus = d?.lines.some((l) => l.received > l.sent) ?? false;
  const [shortage, setShortage] = useState('loss');
  const [surplusMode, setSurplusMode] = useState('source');
  const [note, setNote] = useState('');
  const fmtLot = (at: string) => {
    const x = new Date(at);
    return Number.isNaN(x.getTime()) ? at : `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}`;
  };
  return (
    <>
      <table className="w-full mb-2">
        <thead className="text-slate-400">
          <tr>
            <th className="text-left font-normal py-1">Món</th>
            <th className="text-right font-normal">Gửi</th>
            <th className="text-right font-normal">Nhận</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {t.Items.map((i, k) => {
            const diff = i.receivedQty != null && Number(i.receivedQty) !== Number(i.qty);
            return (
              <tr key={k}>
                <td className="py-1">
                  {i.name}
                  {i.lots && i.lots.length > 0 && (
                    <div className="text-xs text-slate-400">Lô: {i.lots.map((l) => `${l.qty} làm ${fmtLot(l.at)}`).join(', ')}</div>
                  )}
                </td>
                <td className="text-right tabular-nums align-top py-1">
                  {i.qty} {i.unit || ''}
                </td>
                <td className={`text-right tabular-nums align-top py-1 ${diff ? 'text-rose-700 font-semibold' : ''}`}>
                  {i.receivedQty != null ? `${i.receivedQty} ${i.unit || ''}` : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {t.Detail && <div className="mb-2 whitespace-pre-wrap text-slate-700 bg-slate-50 rounded p-2.5 border border-slate-100">{t.Detail}</div>}

      {d && (
        <div className={`rounded p-2.5 border mb-2 ${d.resolved ? 'border-slate-200 bg-slate-50' : 'border-rose-200 bg-rose-50'}`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <b className={d.resolved ? 'text-slate-700' : 'text-rose-700'}>Báo cáo lệch</b>
            <Badge tone={d.resolved ? 'green' : 'red'}>{d.resolved ? 'Đã xử lý' : 'Chờ quản lý xử lý'}</Badge>
          </div>
          <ul className="list-disc pl-4">
            {d.lines.map((l, k) => (
              <li key={k}>
                {l.name}: gửi {l.sent} → nhận {l.received} ({l.received > l.sent ? '+' : ''}
                {Math.round((l.received - l.sent) * 1000) / 1000})
              </li>
            ))}
          </ul>
          <p className="mt-1 text-slate-600">
            {d.reportedBy} · {fmtShort(d.reportedAt)}
            {d.note ? `, ${d.note}` : ''}
          </p>
          {d.resolved ? (
            <p className="mt-1 text-slate-700">
              Xử lý: {d.resolved.by} · {fmtShort(d.resolved.at)}
              {d.resolved.shortage ? ` · thiếu: ${SHORTAGE_LABELS[d.resolved.shortage] || d.resolved.shortage}` : ''}
              {d.resolved.surplus ? ` · thừa: ${SURPLUS_LABELS[d.resolved.surplus] || d.resolved.surplus}` : ''}
              {d.resolved.note ? `, ${d.resolved.note}` : ''}
            </p>
          ) : canResolve ? (
            <div className="mt-2 space-y-2">
              {short && (
                <label className="block">
                  <span className="text-slate-500">Phần thiếu</span>
                  <select className={fieldCls} value={shortage} onChange={(e) => setShortage(e.target.value)}>
                    {Object.entries(SHORTAGE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {surplus && (
                <label className="block">
                  <span className="text-slate-500">Phần thừa</span>
                  <select className={fieldCls} value={surplusMode} onChange={(e) => setSurplusMode(e.target.value)}>
                    {Object.entries(SURPLUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <textarea
                className={textareaCls}
                rows={2}
                placeholder="Kết luận / người chịu trách nhiệm (bắt buộc)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className={btnPrimary}
                disabled={busy || !note.trim()}
                onClick={() =>
                  patch(
                    { action: 'resolve_discrepancy', shortage: short ? shortage : undefined, surplus: surplus ? surplusMode : undefined, note: note.trim() },
                    'Đã xử lý báo cáo lệch'
                  )
                }
              >
                <Icon name="check" /> Xử lý lệch
              </button>
            </div>
          ) : (
            <p className="mt-1 text-slate-500">Quản lý sẽ xem và xử lý.</p>
          )}
        </div>
      )}

      <button
        className={btnSecondary}
        onClick={() => !printTransfer(transferFromTask(t)) && toast('Trình duyệt chặn cửa sổ in, hãy cho phép pop-up', 'error')}
      >
        <Icon name="print" /> In biên bản giao nhận
      </button>
    </>
  );
}
