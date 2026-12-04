'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Modal, btnPrimary, btnSecondary, fieldCls, labelCls } from '@/components/shared/ui';
import { Task, WorkflowStep, fmtItem } from './taskTypes';

const MAX = 10;

export interface StepResult {
  task: Task;
  notifyError: string | null;
  stockWarnings: string[];
  /** Bàn giao một phần: phần bánh còn lại đã tách sang việc này */
  split?: { id: number; code: string; units: number } | null;
}

/**
 * Xác nhận xong 1 bước quy trình: ảnh (bắt buộc nếu bước yêu cầu — chọn tệp, kéo thả, Ctrl+V), ghi chú,
 * nhắc trước việc gửi ảnh cho khách / tăng giảm kho thành phẩm.
 */
export default function StepModal({
  task,
  step,
  onClose,
  onDone,
}: {
  task: Task;
  step: WorkflowStep;
  onClose: () => void;
  onDone: (r: StepResult) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  // Gọi nguyên liệu — bước xác nhận: số THỰC NHẬN từng dòng (mặc định = số gọi)
  const [received, setReceived] = useState<string[]>(() => task.Items.map((i) => String(i.receivedQty ?? i.qty)));
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const minPhotos = step.requirePhoto ? Math.max(1, step.minPhotos) : 0;
  // Bước chụp từng chiếc: 1 ảnh / bánh → cho phép nhiều ảnh hơn (server tối đa 40)
  const maxFiles = Math.min(40, Math.max(MAX, minPhotos));
  const notify = step.notifyCustomer && task.Kind === 'order';
  const checklistLeft = step.requireChecklist ? task.Checklist.filter((c) => !c.done).length : 0;
  const skipped = task.Steps.slice(task.StepIndex + 1, task.Steps.findIndex((s) => s.key === step.key));

  const add = (list: FileList | File[] | null) => {
    const imgs = Array.from(list || []).filter((f) => f.type.startsWith('image/'));
    if (imgs.length) setFiles((cur) => [...cur, ...imgs].slice(0, maxFiles));
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => add(e.clipboardData?.files || null);
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Chụp từng chiếc mà chưa đủ bánh (vd đặt 10, mới xong 7): bàn giao trước số đã chụp, phần còn lại tách việc mới
  const canPartial = !!step.photoPerUnit && task.Kind !== 'order' && !task.ChatOrderId;
  const partial = canPartial && files.length >= 1 && files.length < minPhotos;

  const submit = async () => {
    if (files.length < minPhotos && !partial) return toast(`Bước "${step.label}" cần ít nhất ${minPhotos} ảnh`, 'error');
    if (checklistLeft) return toast(`Còn ${checklistLeft} mục checklist chưa tích`, 'error');
    let receivedQty: number[] | null = null;
    if (step.confirmQty) {
      receivedQty = received.map((v) => Number(String(v).replace(',', '.')));
      const bad = receivedQty.findIndex((q) => !Number.isFinite(q) || q < 0);
      if (bad >= 0) return toast(`Số lượng nhận của "${task.Items[bad].name}" không hợp lệ`, 'error');
      if (!receivedQty.some((q) => q > 0)) return toast('Chưa nhận nguyên liệu nào', 'error');
      const lines = task.Items.map((it, i) => {
        const diff = receivedQty![i] !== Number(it.qty) ? `  (gọi ${it.qty})` : '';
        return `• ${it.name}: ${receivedQty![i]} ${it.unit || ''}${diff}`;
      }).join('\n');
      if (
        !window.confirm(
          `XÁC NHẬN ĐÃ NHẬN ĐÚNG SỐ LƯỢNG NGUYÊN LIỆU:

${lines}

Bấm OK để hoàn tất — hệ thống tự lập phiếu xuất kho, chờ kế toán duyệt.`
        )
      )
        return;
    }
    if (
      partial &&
      !window.confirm(
        `Bàn giao trước ${files.length}/${minPhotos} chiếc?\n${minPhotos - files.length} chiếc còn lại sẽ tách thành 1 việc mới ở bước "${step.label}" để làm tiếp.`
      )
    )
      return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('stepKey', step.key);
      if (note.trim()) fd.append('note', note.trim());
      if (partial) fd.append('partial', '1');
      if (receivedQty) fd.append('receivedQty', JSON.stringify(receivedQty));
      files.forEach((f) => fd.append('photos', f, f.name || 'anh.jpg'));
      const d = await api<StepResult>(`/api/production/tasks/${task.Id}/advance`, { method: 'POST', body: fd });
      if (d.split) toast(`Đã bàn giao ${files.length} chiếc — ${d.split.units} chiếc còn lại ở việc ${d.split.code}`, 'success');
      onDone(d);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`${step.label} · ${task.OrderCode || task.Code}`}
      subtitle={task.WorkflowName ? `Quy trình: ${task.WorkflowName}` : undefined}
      onClose={() => !saving && onClose()}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={submit} disabled={saving || (files.length < minPhotos && !partial) || checklistLeft > 0}>
            <Icon name="check" />{' '}
            {saving
              ? files.length
                ? 'Đang tải ảnh...'
                : 'Đang lưu...'
              : partial
              ? `Bàn giao trước ${files.length}/${minPhotos} chiếc`
              : step.confirmQty
              ? 'Xác nhận đã nhận đủ'
              : notify
              ? `${step.label} & gửi khách`
              : `Xác nhận: ${step.label}`}
          </button>
        </>
      }
    >
      <div
        className="p-5 space-y-3 text-xs"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.files);
        }}
      >
        {step.hint && <div className="rounded-md bg-[#fdf6ec] border border-[#efd9bf] text-[#8a4f22] px-3 py-2">{step.hint}</div>}

        {step.confirmQty && (
          <div>
            <label className={labelCls}>Số lượng thực nhận (sửa nếu kho giao khác số gọi)</label>
            <div className="border border-slate-200 rounded divide-y divide-slate-100">
              {task.Items.map((it, i) => {
                const q = Number(String(received[i]).replace(',', '.'));
                const diff = Number.isFinite(q) && q !== Number(it.qty);
                return (
                  <div key={i} className="px-3 py-1.5 flex items-center gap-3">
                    <span className="flex-1">{it.name}</span>
                    <span className="text-slate-400">gọi {it.qty}</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      className={`${fieldCls} !w-24 text-right font-mono ${diff ? '!border-amber-500' : ''}`}
                      value={received[i]}
                      onChange={(e) => setReceived((r) => r.map((x, j) => (j === i ? e.target.value : x)))}
                    />
                    <span className="w-10 text-slate-500">{it.unit || ''}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Xác nhận xong là hết quy trình — tự lập phiếu xuất kho nguyên liệu chờ kế toán duyệt.</p>
          </div>
        )}

        <ul className="space-y-1 text-slate-600">
          {skipped.length > 0 && (
            <li className="flex gap-2">
              <Icon name="arrowRight" /> Bỏ qua: {skipped.map((s) => `"${s.label}"`).join(', ')}
            </li>
          )}
          {notify && (
            <li className="flex gap-2">
              <Icon name="send" />
              {task.HasThread ? 'Ảnh sẽ tự gửi vào hội thoại của khách để khách xem và chốt' : 'Đơn không gắn hội thoại chat — cần gửi ảnh cho khách thủ công'}
            </li>
          )}
          {step.stock !== 'none' && (
            <li className="flex gap-2">
              <Icon name="box" />
              <span>
                {step.stock === 'in' ? 'Cộng vào' : 'Trừ khỏi'} kho thành phẩm: {task.Items.length ? task.Items.map(fmtItem).join(', ') : 'không có món'}
              </span>
            </li>
          )}
          {step.requireChecklist && (
            <li className={`flex gap-2 ${checklistLeft ? 'text-rose-700' : 'text-emerald-700'}`}>
              <Icon name="check" /> {checklistLeft ? `Còn ${checklistLeft} mục checklist chưa tích` : 'Đã tích hết checklist'}
            </li>
          )}
        </ul>

        <div>
          <label className={labelCls}>
            Ảnh {minPhotos ? `(bắt buộc ${minPhotos > 1 ? `ít nhất ${minPhotos}` : ''} ảnh)` : '(không bắt buộc)'}
          </label>
          {step.photoPerUnit && (
            <p className="mb-2 text-[12px] text-[#8a4f22] bg-[#fdf6ec] border border-[#e8c9a8] rounded px-2 py-1.5">
              Chụp riêng TỪNG chiếc: {minPhotos} bánh = {minPhotos} ảnh (đã có {files.length}). Mỗi ảnh hiện lên web cho khách chọn đúng chiếc.
              {canPartial && ' Chưa xong đủ bánh thì chụp số đã xong rồi bàn giao trước — phần còn lại tự tách thành việc mới.'}
            </p>
          )}
          <div className="grid grid-cols-4 gap-2">
            {previews.map((u, i) => (
              <div key={u} className="relative aspect-square">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="w-full h-full object-cover rounded border border-slate-200" />
                <button
                  className="absolute top-1 right-1 h-6 w-6 rounded bg-white/90 text-slate-600 flex items-center justify-center"
                  onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}
                  title="Bỏ ảnh"
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            ))}
            {files.length < MAX && (
              <button
                className={`aspect-square rounded border-2 border-dashed flex flex-col items-center justify-center gap-1 text-[11px] hover:border-[#c8773a] hover:text-[#c8773a] ${
                  files.length < minPhotos ? 'border-[#c8773a] text-[#c8773a]' : 'border-slate-300 text-slate-400'
                }`}
                onClick={() => input.current?.click()}
              >
                <Icon name="camera" size={20} />
                Thêm ảnh
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-2">Chọn ảnh, kéo thả vào đây hoặc dán (Ctrl+V). Tối đa {MAX} ảnh.</p>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
        </div>
        <div>
          <label className={labelCls}>Ghi chú (không bắt buộc)</label>
          <input className={fieldCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: thiếu 2 cái, bù chiều nay" />
        </div>
      </div>
    </Modal>
  );
}
