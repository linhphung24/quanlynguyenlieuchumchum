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
  // Kiểm kê cuối ca: số ĐẾM THỰC TẾ từng món ('' = chưa kiểm)
  const [counted, setCounted] = useState<string[]>(() => task.Items.map((i) => (i.countedQty != null ? String(i.countedQty) : '')));
  const countVal = (i: number) => (String(counted[i]).trim() === '' ? null : Number(String(counted[i]).replace(',', '.')));
  const countLeft = step.countStock ? counted.filter((v) => String(v).trim() === '').length : 0;
  const countDiff = step.countStock ? task.Items.filter((it, i) => countVal(i) != null && countVal(i) !== Number(it.qty)).length : 0;
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const minPhotos = step.requirePhoto ? Math.max(1, step.minPhotos) : 0;
  // Bước chụp từng chiếc: 1 ảnh / bánh → cho phép nhiều ảnh hơn (server tối đa 40)
  const maxFiles = Math.min(40, Math.max(MAX, minPhotos));
  const notify = step.notifyCustomer && task.Kind === 'order';
  // Checklist của việc (tích ngay trong hộp thoại — mục bắt buộc của bước lấy từ quy trình)
  const [checklist, setChecklist] = useState(task.Checklist);
  const [ticking, setTicking] = useState<string | null>(null);
  const stepItems = checklist.filter((c) => c.stepKey === step.key);
  const checklistLeft = (step.requireChecklist ? checklist : stepItems).filter((c) => !c.done).length;
  const tick = async (id: string, done: boolean) => {
    setTicking(id);
    try {
      const d = await api<{ task: Task }>(`/api/production/tasks/${task.Id}`, {
        method: 'PATCH',
        body: { action: 'checklist', op: 'toggle', itemId: id, done },
      });
      setChecklist(d.task.Checklist);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setTicking(null);
    }
  };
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
    let countedQty: number[] | null = null;
    if (step.countStock) {
      if (countLeft) return toast(`Còn ${countLeft} món chưa kiểm — tick "Khớp" hoặc nhập số thực tế`, 'error');
      countedQty = task.Items.map((_, i) => countVal(i) as number);
      const bad = countedQty.findIndex((q) => !Number.isFinite(q) || q < 0);
      if (bad >= 0) return toast(`Số thực tế của "${task.Items[bad].name}" không hợp lệ`, 'error');
      const diffs = task.Items.map((it, i) => ({ it, q: countedQty![i] })).filter((x) => x.q !== Number(x.it.qty));
      if (diffs.length && !note.trim()) return toast('Có món lệch số — ghi chú lý do lệch trước khi hoàn thành', 'error');
      const msg = diffs.length
        ? `${diffs.length} món LỆCH:\n${diffs.map((x) => `• ${x.it.name}: dữ liệu ${x.it.qty} → thực tế ${x.q}`).join('\n')}`
        : `Tất cả ${task.Items.length} món khớp với dữ liệu.`;
      if (!window.confirm(`HOÀN THÀNH KIỂM KÊ?\n\n${msg}`)) return;
    }
    let receivedQty: number[] | null = null;
    if (step.confirmQty) {
      receivedQty = received.map((v) => Number(String(v).replace(',', '.')));
      const bad = receivedQty.findIndex((q) => !Number.isFinite(q) || q < 0);
      if (bad >= 0) return toast(`Số lượng nhận của "${task.Items[bad].name}" không hợp lệ`, 'error');
      if (step.receiveQty) {
        // Chuyển hàng: nhận lệch = báo cáo lệch gửi quản lý → bắt buộc lý do
        const diffs = task.Items.map((it, i) => ({ it, q: receivedQty![i] })).filter((x) => x.q !== Number(x.it.qty));
        if (diffs.length && !note.trim()) return toast('Số nhận khác số gửi — ghi lý do lệch vào ô ghi chú (báo cáo gửi quản lý)', 'error');
        const msg = diffs.length
          ? `BÁO CÁO LỆCH ${diffs.length} món:\n${diffs.map((x) => `• ${x.it.name}: gửi ${x.it.qty} → nhận ${x.q}`).join('\n')}\n\nViệc sẽ được đánh dấu lệch và báo quản lý xử lý.`
          : `Nhận đủ ${task.Items.length} món đúng số gửi.`;
        if (!window.confirm(`XÁC NHẬN NHẬN HÀNG?\n\n${msg}\n\nKho cửa hàng được cộng đúng số thực nhận.`)) return;
      }
    }
    if (step.confirmQty && !step.receiveQty && receivedQty) {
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
      if (countedQty) fd.append('countedQty', JSON.stringify(countedQty));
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
      width={step.countStock ? 'max-w-2xl' : undefined}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={submit} disabled={saving || (files.length < minPhotos && !partial) || checklistLeft > 0 || countLeft > 0}>
            <Icon name="check" />{' '}
            {saving
              ? files.length
                ? 'Đang tải ảnh...'
                : 'Đang lưu...'
              : partial
              ? `Bàn giao trước ${files.length}/${minPhotos} chiếc`
              : step.receiveQty
              ? 'Xác nhận nhận hàng'
              : step.confirmQty
              ? 'Xác nhận đã nhận đủ'
              : step.countStock
              ? countLeft
                ? `Còn ${countLeft} món chưa kiểm`
                : 'Hoàn thành kiểm kê'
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
            <label className={labelCls}>
              {step.receiveQty ? 'Đếm số thực nhận từng món (khác số gửi = báo cáo lệch)' : 'Số lượng thực nhận (sửa nếu kho giao khác số gọi)'}
            </label>
            <div className="border border-slate-200 rounded divide-y divide-slate-100">
              {task.Items.map((it, i) => {
                const q = Number(String(received[i]).replace(',', '.'));
                const diff = Number.isFinite(q) && q !== Number(it.qty);
                return (
                  <div key={i} className="px-3 py-1.5 flex items-center gap-3">
                    <span className="flex-1">{it.name}</span>
                    <span className="text-slate-400">
                      {step.receiveQty ? 'gửi' : 'gọi'} {it.qty}
                    </span>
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
            <p className="text-[11px] text-slate-500 mt-1">
              {step.receiveQty
                ? `Xác nhận xong: cộng kho ${task.StoreName || 'cửa hàng'} đúng số thực nhận. Lệch số → ghi lý do ở ô ghi chú, quản lý sẽ xử lý.`
                : 'Xác nhận xong là hết quy trình — tự lập phiếu xuất kho nguyên liệu chờ kế toán duyệt.'}
            </p>
          </div>
        )}

        {step.countStock && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className={labelCls + ' !mb-0'}>Kiểm kê thành phẩm</label>
              <span className={countLeft ? 'text-amber-700' : 'text-emerald-700'}>
                Đã kiểm {task.Items.length - countLeft}/{task.Items.length}
                {countDiff ? ` · ${countDiff} lệch` : ''}
              </span>
            </div>
            <div className="border border-slate-200 rounded max-h-[50vh] overflow-auto">
              <table className="w-full">
                <thead className="bg-slate-50 text-slate-500 sticky top-0">
                  <tr>
                    <th className="text-left font-medium px-3 py-1.5">Món</th>
                    <th className="text-right font-medium px-2 py-1.5 w-24">Theo dữ liệu</th>
                    <th className="text-right font-medium px-2 py-1.5 w-28">Thực tế</th>
                    <th className="text-center font-medium px-2 py-1.5 w-16">Khớp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {task.Items.map((it, i) => {
                    const q = countVal(i);
                    const matched = q != null && q === Number(it.qty);
                    const diff = q != null && !matched ? q - Number(it.qty) : 0;
                    return (
                      <tr key={i} className={q == null ? '' : matched ? 'bg-emerald-50/50' : 'bg-rose-50/60'}>
                        <td className="px-3 py-1.5">
                          {it.name}
                          {diff !== 0 && Number.isFinite(diff) && (
                            <span className="ml-2 text-rose-700 font-semibold">
                              lệch {diff > 0 ? '+' : ''}
                              {Math.round(diff * 1000) / 1000}
                            </span>
                          )}
                        </td>
                        <td className={`text-right font-mono px-2 ${Number(it.qty) < 0 ? 'text-rose-700' : ''}`}>
                          {it.qty} <span className="text-slate-400">{it.unit || ''}</span>
                        </td>
                        <td className="px-2 py-1">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                            className={`${fieldCls} !w-24 text-right font-mono ml-auto ${q != null && !matched ? '!border-rose-500' : ''}`}
                            value={counted[i]}
                            placeholder="—"
                            onChange={(e) => setCounted((r) => r.map((x, j) => (j === i ? e.target.value : x)))}
                          />
                        </td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            className="h-5 w-5 accent-[#c8773a] cursor-pointer"
                            checked={matched}
                            title="Khớp với dữ liệu"
                            onChange={(e) =>
                              setCounted((r) => r.map((x, j) => (j === i ? (e.target.checked ? String(Math.max(0, Number(it.qty))) : '') : x)))
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Khớp thì tick, lệch thì nhập số đếm được. Lệch phải ghi lý do ở ô Ghi chú. Kết quả chỉ ghi nhận — không tự điều chỉnh kho.
            </p>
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
          {(step.requireChecklist || stepItems.length > 0) && (
            <li className={`flex gap-2 ${checklistLeft ? 'text-rose-700' : 'text-emerald-700'}`}>
              <Icon name="check" /> {checklistLeft ? `Còn ${checklistLeft} mục checklist chưa tích` : 'Đã tích hết checklist'}
            </li>
          )}
        </ul>

        {(stepItems.length > 0 || (step.requireChecklist && checklist.length > 0)) && (
          <div>
            <label className={labelCls}>
              Checklist bắt buộc của bước ({(step.requireChecklist ? checklist : stepItems).filter((c) => c.done).length}/
              {(step.requireChecklist ? checklist : stepItems).length})
            </label>
            <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
              {(step.requireChecklist ? checklist : stepItems).map((c) => (
                <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={c.done}
                    disabled={ticking === c.id || saving}
                    onChange={() => tick(c.id, !c.done)}
                  />
                  <span className={`flex-1 text-sm ${c.done ? 'line-through text-slate-400' : 'text-slate-800'}`}>{c.text}</span>
                  {c.done && c.doneBy && <span className="text-[10px] text-slate-400">{c.doneBy}</span>}
                </label>
              ))}
            </div>
          </div>
        )}

        {step.printLabels && (
          <p className="text-[12px] text-[#6b3a10] bg-[#ffe7c7] rounded px-2 py-1.5">
            Xong bước sẽ đẩy {task.Items.reduce((n, i) => n + Math.max(0, Math.round(Number(i.qty) || 0)), 0)} tem sang quầy (POS → In tem
            mã vạch → Tem chờ in){step.photoPerUnit ? ' — mỗi chiếc đã chụp 1 tem riêng' : ''}.
          </p>
        )}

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
          <label className={labelCls}>{step.countStock && countDiff ? 'Lý do lệch *' : 'Ghi chú (không bắt buộc)'}</label>
          <input
            className={fieldCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={step.countStock ? 'VD: 1 bánh rơi vỡ chưa ghi huỷ, bán quên quét mã' : 'VD: thiếu 2 cái, bù chiều nay'}
          />
        </div>
      </div>
    </Modal>
  );
}
