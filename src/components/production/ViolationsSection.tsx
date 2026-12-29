'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Modal, btnPrimary, btnSecondary, fieldCls, fmtMoney, labelCls, textareaCls } from '@/components/shared/ui';
import { targetsLabel, totalPenalty, type ViolationTarget } from '@/lib/production/violationTargets';
import PeoplePicker, { usePeople } from './PeoplePicker';
import { fmtShort, type Task } from './taskTypes';

interface Violation {
  Id: number;
  Content: string;
  Penalty: number | null;
  Status: 'open' | 'disputed' | 'final' | 'cancelled';
  StatusLabel: string;
  Targets: ViolationTarget[];
  FinalTargets: ViolationTarget[];
  CreatedBy: string;
  CreatedAt: string;
  CommentCount: number;
}
const TONE = { open: 'amber', disputed: 'red', final: 'green', cancelled: 'neutral' } as const;

export interface ViolationDraft {
  content: string;
  /** Tổng tiền gợi ý (chia đều cho các đối tượng được chọn) */
  amount?: number;
}

/** Vi phạm của 1 việc: xem + ghi (quản lý). Phản ánh / chốt lỗi làm trên app điện thoại. */
export default function ViolationsSection({ task, draft, onDraftDone }: { task: Task; draft: ViolationDraft | null; onDraftDone: () => void }) {
  const api = useChatApi();
  const [list, setList] = useState<Violation[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => {
    api<{ violations: Violation[]; canManage: boolean }>(`/api/production/violations?taskId=${task.Id}`)
      .then((d) => {
        setList(d.violations);
        setCanManage(d.canManage);
      })
      .catch(() => {});
  }, [api, task.Id]);
  useEffect(load, [load]);
  const close = () => {
    setAdding(false);
    onDraftDone();
  };
  if (!list.length && !canManage) return null;
  return (
    <div className="px-4 py-3 border-b border-slate-100">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="font-bold text-[#1a0f07]">Vi phạm{list.length ? ` (${list.length})` : ''}</h3>
        {canManage && (
          <button className={btnSecondary} onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} /> Ghi vi phạm
          </button>
        )}
      </div>
      <div className="space-y-2">
        {list.map((v) => {
          const who = v.FinalTargets.length ? v.FinalTargets : v.Targets;
          return (
            <div key={v.Id} className="rounded-lg border border-[#e6dccf] p-2.5">
              <div className="flex items-start justify-between gap-2">
                <span className="whitespace-pre-wrap">{v.Content}</span>
                <Badge tone={TONE[v.Status]}>{v.StatusLabel}</Badge>
              </div>
              <ul className="mt-1.5 space-y-0.5">
                {who.map((t, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <b className="first-letter:uppercase">{targetsLabel([t])}</b>
                    <span className="tabular-nums">{t.penalty ? `${fmtMoney(t.penalty)} đ` : 'Không phạt tiền'}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-[#7a6656]">
                {v.CreatedBy} · {fmtShort(v.CreatedAt)}
                {v.CommentCount ? ` · ${v.CommentCount} phản ánh` : ''}
              </p>
            </div>
          );
        })}
        {!list.length && <p className="text-slate-500">Chưa có vi phạm nào.</p>}
      </div>
      {(adding || draft) && (
        <CreateViolationModal
          task={task}
          draft={draft}
          onClose={close}
          onSaved={() => {
            close();
            load();
          }}
        />
      )}
    </div>
  );
}

function CreateViolationModal({ task, draft, onClose, onSaved }: { task: Task; draft: ViolationDraft | null; onClose: () => void; onSaved: () => void }) {
  const api = useChatApi();
  const { toast } = useApp();
  const data = usePeople();
  const [content, setContent] = useState(draft?.content || '');
  // Có sẵn khoản tiền (kiểm kê thiếu hàng) → quản lý tự chọn người; còn lại chọn sẵn tổ của việc
  const [groupIds, setGroupIds] = useState<number[]>(!draft && task.AssignedGroupId ? [task.AssignedGroupId] : []);
  const [users, setUsers] = useState<string[]>([]);
  /** Mức phạt đã sửa tay, theo khoá đối tượng */
  const [money, setMoney] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const rows = [
    ...groupIds.map((id) => ({
      key: `g${id}`,
      type: 'group' as const,
      groupId: id,
      groupName: data.groups.find((g) => g.id === id)?.name || (id === task.AssignedGroupId ? task.AssignedGroupName || '' : ''),
      user: null,
    })),
    ...users.map((u) => ({ key: `u${u}`, type: 'user' as const, groupId: null, groupName: null, user: u })),
  ];
  const share = draft?.amount && rows.length ? String(Math.ceil(draft.amount / rows.length)) : '';
  const valueOf = (key: string) => money[key] ?? share;
  const total = totalPenalty(rows.map((r) => ({ penalty: valueOf(r.key) === '' ? null : Number(valueOf(r.key)) })));

  const save = async () => {
    if (!content.trim()) return toast('Nhập nội dung vi phạm', 'error');
    if (!rows.length) return toast('Chọn ít nhất 1 tổ hoặc 1 nhân sự', 'error');
    setSaving(true);
    try {
      await api('/api/production/violations', {
        method: 'POST',
        body: {
          taskId: task.Id,
          content: content.trim(),
          targets: rows.map((r) => ({ type: r.type, groupId: r.groupId, user: r.user, penalty: valueOf(r.key) === '' ? null : Number(valueOf(r.key)) })),
        },
      });
      toast('Đã ghi vi phạm', 'success');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title="Ghi vi phạm"
      width="max-w-xl"
      onClose={() => !saving && onClose()}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Đóng
          </button>
          <button className={btnPrimary} onClick={save} disabled={saving}>
            <Icon name="save" /> {saving ? 'Đang lưu...' : 'Ghi vi phạm'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4 text-[13px]">
        <div>
          <label className={labelCls}>Nội dung *</label>
          <textarea className={textareaCls} rows={3} value={content} onChange={(e) => setContent(e.target.value)} />
        </div>
        <div>
          <span className={labelCls}>Tổ chịu trách nhiệm</span>
          <div className="flex flex-wrap gap-1.5">
            {data.groups.map((g) => {
              const on = groupIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  className={`h-8 px-3 rounded-lg border text-[13px] ${on ? 'bg-[#1a0f07] border-[#1a0f07] text-white font-semibold' : 'border-[#d6c7b6] hover:border-[#1a0f07]'}`}
                  onClick={() => setGroupIds((l) => (on ? l.filter((x) => x !== g.id) : [...l, g.id]))}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <span className={labelCls}>Nhân sự chịu trách nhiệm (chọn được người ngoài tổ)</span>
          <PeoplePicker value={users} options={data.people} data={data} onChange={setUsers} />
        </div>
        {rows.length > 0 && (
          <div>
            <span className={labelCls}>Tiền phạt từng đối tượng (để trống nếu không phạt)</span>
            <div className="space-y-1.5">
              {rows.map((r) => (
                <label key={r.key} className="flex items-center gap-3">
                  <span className="flex-1 first-letter:uppercase">{targetsLabel([r])}</span>
                  <input
                    className={`${fieldCls} !w-40 text-right tabular-nums`}
                    inputMode="numeric"
                    placeholder="0"
                    value={valueOf(r.key) === '' ? '' : Number(valueOf(r.key)).toLocaleString('vi-VN')}
                    onChange={(e) => setMoney((m) => ({ ...m, [r.key]: e.target.value.replace(/\D/g, '') }))}
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 flex justify-between font-bold">
              <span>Tổng</span>
              <span className="tabular-nums">{fmtMoney(total || 0)} đ</span>
            </p>
            {!!draft?.amount && <p className="mt-1 text-[#7a6656]">Giá bán số hàng thiếu: {fmtMoney(draft.amount)} đ, chia đều cho người được chọn. Sửa được từng dòng.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
