'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { Segmented } from '@/components/shared/controls';
import { useChatApi } from '@/components/chat/chatClient';
import { DEFAULT_ACCESSORIES } from '@/lib/chat/orderText';
import { Icon, Modal, btnPrimary, btnSecondary, fieldCls, labelCls, rowIconBtnDanger, textareaCls } from '@/components/shared/ui';
import { KIND_LABELS, PRIORITY_LABELS, TASK_KINDS, Task, TaskKind, UNIT_SUGGESTIONS, Workflow, WorkerGroup, priorityCls, toLocalInput } from './taskTypes';
import PeoplePicker, { usePeople } from './PeoplePicker';
import { ceilMoney } from '@/lib/utils';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

interface Row {
  name: string;
  qty: string;
  unit: string;
  price: string;
}
const emptyRow = (): Row => ({ name: '', qty: '1', unit: '', price: '' });

function at(daysFromToday: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(hour, 0, 0, 0);
  return toLocalInput(d);
}
const QUICK_DUE = [
  { label: 'Hôm nay 17h', v: () => at(0, 17) },
  { label: 'Mai 8h', v: () => at(1, 8) },
  { label: 'Mai 10h', v: () => at(1, 10) },
  { label: 'Mai 14h', v: () => at(1, 14) },
];

/** Lên việc mới: bánh đặt (tạo đơn DHO), bánh lẻ, đơn sỉ, bánh bán sẵn. BẮT BUỘC gắn quy trình. Có thể kèm ảnh mẫu. */
export default function CreateTaskModal({
  workers,
  groups = [],
  onClose,
  onCreated,
}: {
  workers: string[];
  /** Tổ (nhóm nhân sự) — chọn tổ thì việc hiện ở tab của tổ đó trên app */
  groups?: WorkerGroup[];
  onClose: () => void;
  onCreated: (t: Task | null) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [kind, setKind] = useState<TaskKind>('order');
  const [priority, setPriority] = useState(1);
  const [title, setTitle] = useState('');
  const [customer, setCustomer] = useState('');
  const [phone, setPhone] = useState('');
  const [ship, setShip] = useState(false);
  const [address, setAddress] = useState('');
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [cakeMessage, setCakeMessage] = useState('');
  const [shippingFee, setShippingFee] = useState('');
  const [deposit, setDeposit] = useState('');
  const [accessories, setAccessories] = useState(DEFAULT_ACCESSORIES);
  const [due, setDue] = useState('');
  const [assignee, setAssignee] = useState('');
  const [groupId, setGroupId] = useState(0);
  const [helpers, setHelpers] = useState<string[]>([]);
  const people = usePeople();
  const [detail, setDetail] = useState('');
  const [refFiles, setRefFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [workflowId, setWorkflowId] = useState<number | ''>('');
  const [menuNames, setMenuNames] = useState<string[]>([]);
  const [aiParse, setAiParse] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [aiNote, setAiNote] = useState('');

  useEffect(() => {
    api<{ workflows: Workflow[] }>('/api/production/workflows?active=1')
      .then((d) => setWorkflows(d.workflows))
      .catch((e) => toast('Không tải được quy trình: ' + (e as Error).message, 'error'));
    api<{ items: { Name: string }[] }>('/api/pos/menu?onlyActive=true')
      .then((d) => setMenuNames((d.items || []).map((m) => m.Name)))
      .catch(() => {});
    api<{ features?: { taskParse?: boolean } }>('/api/ai/settings')
      .then((d) => setAiParse(!!d.features?.taskParse))
      .catch(() => {});
  }, [api, toast]);

  // Đổi loại việc → chọn sẵn quy trình mặc định của loại đó
  const kindWorkflows = useMemo(() => workflows.filter((w) => w.Kind === kind), [workflows, kind]);
  useEffect(() => {
    const def = kindWorkflows.find((w) => w.IsDefault) || kindWorkflows[0];
    setWorkflowId(def ? def.Id : '');
  }, [kindWorkflows]);
  const workflow = kindWorkflows.find((w) => w.Id === workflowId) || null;
  const menuSet = useMemo(() => new Set(menuNames.map(norm)), [menuNames]);
  const tracksStock = !!workflow?.Steps.some((s) => s.stock !== 'none');
  const previews = useMemo(() => refFiles.map((f) => URL.createObjectURL(f)), [refFiles]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const isOrder = kind === 'order';
  const isSimple = kind === 'retail' || kind === 'ready' || kind === 'waste';
  const setRow = (i: number, k: keyof Row, v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const itemsTotal = rows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.price) || 0), 0);
  const money = (n: number) => ceilMoney(n).toLocaleString('vi-VN') + 'đ';

  /** Dán đơn dạng chữ → AI tách món + thông tin khách (chỉ điền form, chưa lưu) */
  const parsePaste = async () => {
    if (!pasteText.trim()) return toast('Dán nội dung đơn vào trước', 'error');
    const hasRows = rows.some((r) => r.name.trim());
    if (hasRows && !window.confirm('Thay danh sách món đang có bằng kết quả AI đọc?')) return;
    setParsing(true);
    try {
      const { parsed: p } = await api<{ parsed: any }>('/api/production/ai-parse', { method: 'POST', body: { text: pasteText, kind } });
      if (p.items?.length) {
        setRows(
          p.items.map((it: any) => ({
            name: it.name + (it.note ? ` (${it.note})` : ''),
            qty: String(it.qty),
            unit: it.unit || '',
            price: it.price ? String(it.price) : '',
          }))
        );
      }
      if (p.customerName && !customer.trim()) setCustomer(p.customerName);
      if (p.phone && !phone.trim()) setPhone(p.phone);
      if (p.delivery) setShip(p.delivery === 'delivery');
      if (p.address && !address.trim()) {
        setAddress(p.address);
        setShip(true);
      }
      if (p.dueAt) setDue(p.dueAt);
      if (isOrder && p.cakeMessage && !cakeMessage.trim()) setCakeMessage(p.cakeMessage);
      if (isOrder && p.deposit && !deposit) setDeposit(String(p.deposit));
      if (p.note && !detail.trim()) setDetail(p.note);
      const notes: string[] = [];
      if (!p.items?.length) notes.push('AI không tìm thấy món nào');
      if (p.unmatched?.length) notes.push(`Món không khớp Menu bán (kiểm tra lại tên): ${p.unmatched.join(', ')}`);
      if (p.missing?.length) notes.push(`Còn thiếu: ${p.missing.join(', ')}`);
      setAiNote(notes.join(' · '));
      setPasteOpen(false);
      toast('AI đã điền. Kiểm tra lại trước khi lưu', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setParsing(false);
    }
  };

  const submit = async () => {
    const items = rows
      .map((r) => ({ name: r.name.trim(), qty: Number(r.qty) || 0, unit: r.unit.trim() || undefined, price: Number(r.price) || 0 }))
      .filter((r) => r.name && r.qty > 0);
    if (!workflow) return toast(`Chọn quy trình cho ${KIND_LABELS[kind]} (Quản trị → Quy trình sản xuất)`, 'error');
    if (!isSimple && !customer.trim()) return toast(isOrder ? 'Nhập tên khách' : 'Nhập tên khách / đơn vị đặt', 'error');
    if (!isSimple && !items.length) return toast('Nhập ít nhất 1 món kèm số lượng', 'error');
    if (!isSimple && !due) return toast(isOrder ? 'Chọn ngày giờ nhận' : 'Chọn giờ trả hàng', 'error');
    if (!isSimple && ship && !address.trim()) return toast('Đi ship cần địa chỉ', 'error');
    if (isSimple && !title.trim() && !items.length) return toast('Nhập tên việc hoặc ít nhất 1 món', 'error');
    if (kind === 'waste' && !items.length) return toast('Chọn món cần hủy kèm số lượng', 'error');
    if (kind === 'waste' && !detail.trim()) return toast('Ghi lý do hủy (vd: bánh móp, rơi vỡ...)', 'error');
    setSaving(true);
    try {
      const d = await api<{ task: Task | null }>('/api/production/tasks', {
        method: 'POST',
        body: {
          kind,
          workflowId: workflow.Id,
          priority,
          title: title.trim(),
          customerName: customer.trim(),
          phone: phone.trim(),
          deliveryMethod: ship ? 'delivery' : 'pickup',
          address: ship ? address.trim() : '',
          items,
          dueAt: due ? new Date(due).toISOString() : null,
          assignedTo: assignee,
          assignedGroupId: groupId || null,
          helpers,
          detail: detail.trim(),
          ...(isOrder
            ? { cakeMessage: cakeMessage.trim(), shippingFee: Number(shippingFee) || 0, deposit: Number(deposit) || 0, accessories }
            : {}),
        },
      });
      if (d.task && refFiles.length) {
        try {
          const fd = new FormData();
          refFiles.forEach((f) => fd.append('photos', f, f.name || 'mau.jpg'));
          await api(`/api/production/tasks/${d.task.Id}/ref-photos`, { method: 'POST', body: fd });
        } catch (e) {
          toast('Đã lên việc nhưng chưa tải được ảnh mẫu: ' + (e as Error).message, 'error');
        }
      }
      toast(isOrder ? `Đã lên đơn ${d.task?.OrderCode || ''}` : 'Đã lên việc', 'success');
      onCreated(d.task);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Lên việc mới"
      width="max-w-3xl"
      onClose={() => !saving && onClose()}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={submit} disabled={saving}>
            <Icon name="save" /> {saving ? 'Đang lưu...' : isOrder ? 'Lên đơn bánh đặt' : 'Lên việc'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-5 text-[13px]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="max-w-full">
            <Segmented
              value={kind}
              onChange={(k: TaskKind) => setKind(k)}
              label="Loại việc"
              options={TASK_KINDS.filter((k) => k !== 'material' && k !== 'stocktake').map((k: TaskKind) => [k, KIND_LABELS[k]] as [TaskKind, string])}
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="text-slate-500 mr-1">Ưu tiên</span>
            {PRIORITY_LABELS.map((l, p) => (
              <button
                key={l}
                onClick={() => setPriority(p)}
                className={`px-2.5 h-8 rounded-lg border text-xs ${priority === p ? priorityCls(p) + ' font-semibold ring-1 ring-current' : 'border-slate-200 text-slate-500'}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-[#faf6f1] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-slate-600 font-semibold shrink-0">Quy trình *</label>
            <select
              className={`${fieldCls} !w-auto min-w-[220px] ${!workflow ? '!border-rose-400' : ''}`}
              value={workflowId}
              onChange={(e) => setWorkflowId(e.target.value ? Number(e.target.value) : '')}
            >
              {!kindWorkflows.length && <option value="">Chưa có quy trình cho {KIND_LABELS[kind]}</option>}
              {kindWorkflows.map((w) => (
                <option key={w.Id} value={w.Id}>
                  {w.Name}
                  {w.IsDefault ? ' (mặc định)' : ''}
                </option>
              ))}
            </select>
          </div>
          {workflow && (
            <div className="flex items-center gap-1 flex-wrap mt-2 text-xs">
              {workflow.Steps.map((s, i) => (
                <React.Fragment key={s.key}>
                  {i > 0 && <Icon name="arrowRight" size={10} />}
                  <span className={`px-2 py-0.5 rounded-full border bg-white ${s.optional ? 'border-dashed border-slate-300 text-slate-500' : 'border-slate-300 text-slate-700'}`}>
                    {s.label}
                    {s.requirePhoto ? ' · ảnh' : ''}
                    {s.stock === 'in' ? ' · +kho' : s.stock === 'out' ? ' · −kho' : ''}
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}
          {workflow?.Description && <p className="text-xs text-slate-500 mt-1.5">{workflow.Description}</p>}
        </div>

        {isSimple ? (
          <div>
            <label className={labelCls}>Tên việc</label>
            <input className={fieldCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Làm 20 bánh su kem bán sáng" />
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className={labelCls}>{isOrder ? 'Tên khách *' : 'Khách / đơn vị đặt *'}</label>
              <input className={fieldCls} value={customer} onChange={(e) => setCustomer(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Số điện thoại</label>
              <input className={fieldCls} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="md:col-span-2 flex items-center gap-4">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={!ship} onChange={() => setShip(false)} /> Lấy tại cửa hàng
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={ship} onChange={() => setShip(true)} /> Đi ship
              </label>
              {ship && <input className={fieldCls} placeholder="Địa chỉ giao *" value={address} onChange={(e) => setAddress(e.target.value)} />}
            </div>
          </div>
        )}

        {aiParse && !isSimple && (
          <div className="rounded-md border border-dashed border-slate-300 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Khách gửi đơn bằng chữ? Dán vào đây để AI điền giúp.</span>
              <button className={btnSecondary} onClick={() => setPasteOpen((v) => !v)}>
                <Icon name="note" /> {pasteOpen ? 'Đóng' : 'Dán đơn (AI)'}
              </button>
            </div>
            {pasteOpen && (
              <>
                <textarea
                  className={textareaCls}
                  rows={6}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={'VD:\nQuán cà phê ABC - 0912 345 678\nMai 7h giao 25 Lê Lợi\nSu kem 3 hộp\nBông lan trứng muối 20 cái'}
                />
                <button className={btnPrimary} onClick={parsePaste} disabled={parsing}>
                  {parsing ? 'AI đang đọc…' : 'AI đọc đơn'}
                </button>
              </>
            )}
            {aiNote && <p className="text-xs text-amber-700">{aiNote}</p>}
          </div>
        )}

        <div>
          <label className={labelCls}>{isOrder ? 'Bánh (giá theo đồng)' : 'Món / số lượng'}</label>
          <div className="space-y-1.5">
            {rows.map((r, i) => (
              <div key={i} className="flex flex-wrap sm:flex-nowrap gap-1.5">
                <div className="basis-full sm:basis-0 sm:flex-1 min-w-0">
                  <input
                    className={fieldCls}
                    list="menu-suggestions"
                    placeholder={isOrder ? 'Tên bánh / size' : 'Tên món (chọn từ Menu bán)'}
                    value={r.name}
                    onChange={(e) => setRow(i, 'name', e.target.value)}
                  />
                  {tracksStock && r.name.trim() && menuNames.length > 0 && !menuSet.has(norm(r.name)) && (
                    <p className="text-xs text-amber-700 mt-0.5">Không có trong Menu bán nên không tính kho thành phẩm</p>
                  )}
                </div>
                <input className={`${fieldCls} !w-20 text-right`} type="number" min={0} placeholder="SL" value={r.qty} onChange={(e) => setRow(i, 'qty', e.target.value)} />
                {isOrder ? (
                  <input className={`${fieldCls} !w-32 text-right`} type="number" min={0} step={1000} placeholder="Giá" value={r.price} onChange={(e) => setRow(i, 'price', e.target.value)} />
                ) : (
                  <input className={`${fieldCls} !w-24`} list="unit-suggestions" placeholder="ĐVT" value={r.unit} onChange={(e) => setRow(i, 'unit', e.target.value)} />
                )}
                <button className={rowIconBtnDanger} onClick={() => setRows((x) => (x.length > 1 ? x.filter((_, j) => j !== i) : [emptyRow()]))} title="Bỏ dòng">
                  <Icon name="trash" />
                </button>
              </div>
            ))}
          </div>
          <datalist id="menu-suggestions">
            {menuNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <datalist id="unit-suggestions">
            {UNIT_SUGGESTIONS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <button className="mt-1.5 text-[#8a4f22] font-semibold hover:underline inline-flex items-center gap-1" onClick={() => setRows((x) => [...x, emptyRow()])}>
            <Icon name="plus" size={12} /> Thêm dòng
          </button>
          {isOrder && itemsTotal > 0 && <span className="ml-3 text-slate-500">Tiền bánh: {money(itemsTotal)}</span>}
        </div>

        {isOrder && (
          <div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-3">
              <label className={labelCls}>Chữ trên bánh</label>
              <input className={fieldCls} value={cakeMessage} onChange={(e) => setCakeMessage(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Phí ship (đ)</label>
              <input className={fieldCls} type="number" min={0} step={1000} value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Đã cọc (đ)</label>
              <input className={fieldCls} type="number" min={0} step={1000} value={deposit} onChange={(e) => setDeposit(e.target.value)} />
            </div>
            <div className="md:col-span-3">
              <div className="flex items-center justify-between">
                <label className={labelCls}>Phụ kiện tặng kèm (mỗi dòng 1 món)</label>
                <button className="text-xs text-slate-500 hover:underline" onClick={() => setAccessories(accessories ? '' : DEFAULT_ACCESSORIES)}>
                  {accessories ? 'Không tặng' : 'Dùng mẫu mặc định'}
                </button>
              </div>
              <textarea className={textareaCls} rows={3} value={accessories} onChange={(e) => setAccessories(e.target.value)} />
            </div>
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className={labelCls}>{isOrder ? 'Ngày giờ nhận *' : kind === 'wholesale' ? 'Giờ trả hàng *' : 'Hạn làm xong'}</label>
            <input className={fieldCls} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            <div className="flex gap-1 mt-1 flex-wrap">
              {QUICK_DUE.map((q) => (
                <button key={q.label} className="px-2.5 h-8 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#1a0f07]" onClick={() => setDue(q.v())}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
          {groups.length > 0 && (
            <div>
              <label className={labelCls}>Giao cho tổ</label>
              <select className={fieldCls} value={groupId} onChange={(e) => setGroupId(Number(e.target.value) || 0)}>
                <option value={0}>Theo quy trình</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className={labelCls}>Giao cho</label>
            <select className={fieldCls} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">Chưa giao (ai cũng nhận được)</option>
              {workers.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className={labelCls}>Người hỗ trợ (chọn được người tổ, tầng khác)</span>
          <PeoplePicker value={helpers} options={people.workers} data={people} onChange={setHelpers} addLabel="Gọi người hỗ trợ" />
        </div>

        <div>
          <label className={labelCls}>{isOrder ? 'Ghi chú nội bộ (không gửi khách)' : kind === 'waste' ? 'Lý do hủy *' : 'Ghi chú'}</label>
          <textarea className={textareaCls} rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} />
        </div>

        <div>
          <label className={labelCls}>Ảnh mẫu (ảnh khách gửi để bếp làm theo)</label>
          <div className="flex gap-2 flex-wrap">
            {previews.map((u, i) => (
              <div key={u} className="relative w-20 h-20">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" className="w-full h-full object-cover rounded border border-slate-200" />
                <button
                  className="absolute top-0.5 right-0.5 h-5 w-5 rounded bg-white/90 text-slate-600 flex items-center justify-center"
                  onClick={() => setRefFiles((f) => f.filter((_, j) => j !== i))}
                >
                  <Icon name="x" size={10} />
                </button>
              </div>
            ))}
            {refFiles.length < 10 && (
              <button
                className="w-20 h-20 rounded border-2 border-dashed border-slate-300 text-slate-400 hover:border-[#1a0f07] hover:text-[#1a0f07] flex items-center justify-center"
                onClick={() => fileInput.current?.click()}
              >
                <Icon name="image" size={18} />
              </button>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const imgs = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
              setRefFiles((f) => [...f, ...imgs].slice(0, 10));
              e.target.value = '';
            }}
          />
        </div>
        {isOrder && (
          <p className="text-xs text-slate-500">
            Đơn này không gắn hội thoại nên hệ thống không nhắn tin cho khách.
          </p>
        )}
      </div>
    </Modal>
  );
}
