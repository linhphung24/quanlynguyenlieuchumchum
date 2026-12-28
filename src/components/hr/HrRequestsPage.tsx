'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { btnIcon, 
  Badge,
  BadgeTone,
  Icon,
  Kpi,
  KpiGrid,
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
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';
import { HrRequest, REQUEST_STATUS_LABELS, REQUEST_TYPE_LABELS, RequestStatus, RequestType, addDaysStr, localDate } from './hrTypes';
import DateInput from '@/components/shared/DateInput';
import HrCreateRequestModal from './HrCreateRequestModal';
import { HrZaloIntakeModal } from './HrZaloIntake';

const STATUS_TONE: Record<RequestStatus, BadgeTone> = {
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'neutral',
};

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

export function describeRequest(r: HrRequest) {
  const range = r.FromDate === r.ToDate ? fmtDate(r.FromDate) : `${fmtDate(r.FromDate)} – ${fmtDate(r.ToDate)}`;
  switch (r.Type) {
    case 'leave':
    case 'unpaid':
    case 'business':
      return `${range} · ${r.Days} ngày${r.HalfDay ? ' (nửa ngày)' : ''}`;
    case 'missing_punch':
      return `${range} · ${r.PunchKind === 'out' ? 'Giờ ra' : 'Giờ vào'} ${r.PunchTime || ''}${r.ShiftName ? ` · ${r.ShiftName}` : ''}`;
    case 'late_early':
      return `${range} · ${r.PunchKind === 'out' ? 'Về sớm' : 'Đi muộn'}${r.Minutes ? ` ${r.Minutes} phút` : ''}`;
    case 'overtime':
      return `${range}${r.OtFrom && r.OtTo ? ` · ${r.OtFrom}–${r.OtTo}` : ''} · ${Math.round(((r.Minutes || 0) / 60) * 100) / 100} giờ${r.BreakMinutes ? ` (nghỉ ${r.BreakMinutes} phút)` : ''}`;
    case 'shift_change':
      return `${range} · sang ${r.ShiftName || 'ca khác'}`;
    default:
      return range;
  }
}

export default function HrRequestsPage() {
  const { toast } = useApp();
  const api = useChatApi();
  const [from, setFrom] = useState(localDate(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)));
  const [to, setTo] = useState(addDaysStr(localDate(new Date()), 60));
  const [status, setStatus] = useState<RequestStatus | ''>('pending');
  const [type, setType] = useState<RequestType | ''>('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<HrRequest[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [creating, setCreating] = useState(false);
  const [zaloCount, setZaloCount] = useState(0);
  const [showZalo, setShowZalo] = useState(false);
  const [deciding, setDeciding] = useState<{
    r: HrRequest;
    action: 'approve' | 'reject' | 'cancel';
  } | null>(null);

  const load = useCallback(async () => {
    setList(null);
    api<{ count: number }>('/api/hr/zalo-intake?count=1')
      .then((r) => setZaloCount(r.count))
      .catch(() => {});
    try {
      const r = await api<{ requests: HrRequest[]; canEdit: boolean }>(`/api/hr/requests?scope=all&from=${from}&to=${to}`);
      setList(r.requests);
      setCanEdit(r.canEdit);
    } catch (e) {
      toast((e as Error).message, 'error');
      setList([]);
    }
  }, [api, toast, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const s = stripVn(q.trim());
  const rows = useMemo(
    () =>
      (list || []).filter((r) => (!status || r.Status === status) && (!type || r.Type === type) && (!s || stripVn(`${r.UserName} ${r.Reason}`).includes(s))),
    [list, status, type, s],
  );
  const count = (st: RequestStatus) => (list || []).filter((r) => r.Status === st).length;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 flex-wrap">
          {canEdit && (
            <button className={btnPrimary} onClick={() => setCreating(true)}>
              <Icon name="plus" /> Tạo đơn hộ
            </button>
          )}
          <DateInput className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-[13px] text-slate-500">đến</span>
          <DateInput className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as RequestType | '')}>
            <option value="">Mọi loại đơn</option>
            {Object.entries(REQUEST_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên, lý do" />
          <button className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      <KpiGrid cols={4}>
        {(['pending', 'approved', 'rejected', 'cancelled'] as RequestStatus[]).map((st) => (
          <Kpi
            key={st}
            label={REQUEST_STATUS_LABELS[st]}
            value={count(st)}
            tone={st === 'pending' && count(st) ? 'text-[#a35f2c]' : undefined}
            active={status === st}
            onClick={() => setStatus(status === st ? '' : st)}
          />
        ))}
      </KpiGrid>
      {zaloCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#ffe7c7] text-[#6b3a10] text-[13px]">
          <span>{zaloCount} tin xin phép trong nhóm Zalo chưa tạo được đơn, cần bạn xem.</span>
          <button className={btnSecondary} onClick={() => setShowZalo(true)}>
            Xem tin
          </button>
        </div>
      )}
      <div className="flex-1 overflow-auto bg-white">
        {!list ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : (
          <table className="w-full min-w-[56rem] text-[13px]">
            <thead className={theadCls}>
              <tr className="text-left">
                <th className={thCls}>Gửi lúc</th>
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Loại</th>
                <th className={thCls}>Nội dung</th>
                <th className={thCls}>Lý do</th>
                <th className={thCls}>Trạng thái</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    {status === 'pending' ? 'Không còn đơn nào chờ duyệt.' : 'Không có đơn nào trong khoảng ngày này.'}
                    <p className="text-xs mt-1">Nhân viên gửi đơn trên app; quản lý tạo hộ bằng nút Tạo đơn hộ. Duyệt đơn quên chấm công sẽ tự thêm lượt chấm, đổi ca sẽ tự xếp lại ca.</p>
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.Id} className="hover:bg-slate-50 align-top">
                  <td className={`${tdCls} whitespace-nowrap text-slate-500`}>
                    {new Date(r.CreatedAt).toLocaleString('vi-VN', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className={`${tdCls} font-semibold text-slate-900`}>{r.UserName}</td>
                  <td className={tdCls}>{r.TypeLabel}</td>
                  <td className={tdCls}>{describeRequest(r)}</td>
                  <td className={`${tdCls} max-w-[260px]`}>
                    {r.Reason}
                    {r.CreatedBy && <div className="text-xs text-slate-500 mt-0.5">{r.CreatedBy === 'AI đọc nhóm Zalo' ? 'AI tạo từ tin nhóm Zalo' : `Tạo hộ bởi ${r.CreatedBy}`}</div>}
                    {!!r.Attachments?.length && (
                      <div className="flex gap-1 mt-1">
                        {r.Attachments.map((u) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer" className="text-xs text-[#c8773a] underline">
                            Ảnh
                          </a>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className={tdCls}>
                    <Badge tone={STATUS_TONE[r.Status]}>{REQUEST_STATUS_LABELS[r.Status]}</Badge>
                    {r.DecidedBy && (
                      <div className="text-xs text-slate-500 mt-0.5">
                        {r.DecidedBy}
                        {r.DecisionNote ? ` · ${r.DecisionNote}` : ''}
                      </div>
                    )}
                  </td>
                  <td className={`${tdCls} text-right whitespace-nowrap`}>
                    {r.Status === 'pending' && (
                      <div className="flex justify-end gap-2">
                        <button className={`${btnPrimary} !px-3`} onClick={() => setDeciding({ r, action: 'approve' })}>
                          Duyệt
                        </button>
                        <button className={`${btnDanger} !px-3`} onClick={() => setDeciding({ r, action: 'reject' })}>
                          Từ chối
                        </button>
                      </div>
                    )}
                    {r.Status === 'approved' && canEdit && (
                      <button className={rowIconBtnDanger} title="Huỷ đơn đã duyệt" onClick={() => setDeciding({ r, action: 'cancel' })}>
                        <Icon name="undo" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {showZalo && <HrZaloIntakeModal canEdit={canEdit} onClose={() => setShowZalo(false)} onChanged={load} />}
      {creating && (
        <HrCreateRequestModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            load();
          }}
        />
      )}
      {deciding && (
        <DecideModal
          r={deciding.r}
          action={deciding.action}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function DecideModal({ r, action, onClose, onDone }: { r: HrRequest; action: 'approve' | 'reject' | 'cancel'; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const title = action === 'approve' ? 'Duyệt đơn' : action === 'reject' ? 'Từ chối đơn' : 'Huỷ đơn đã duyệt';
  const submit = async () => {
    if (action !== 'approve' && !note.trim()) return toast('Nhập lý do', 'error');
    setBusy(true);
    try {
      await api(`/api/hr/requests/${r.Id}`, {
        method: 'POST',
        body: { action, note },
      });
      toast(action === 'approve' ? 'Đã duyệt' : action === 'reject' ? 'Đã từ chối' : 'Đã huỷ đơn', 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={title}
      subtitle={`${r.UserName} · ${r.TypeLabel}`}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={action === 'approve' ? btnPrimary : btnDanger} onClick={submit} disabled={busy}>
            <Icon name={action === 'approve' ? 'check' : 'x'} /> {title}
          </button>
        </>
      }
    >
      <div className="p-5">
        <div className="space-y-3 text-[13px]">
          <p>{describeRequest(r)}</p>
          <p className="text-slate-500">Lý do: {r.Reason}</p>
          {!!r.Attachments?.length && (
            <div className="flex gap-2 flex-wrap">
              {r.Attachments.map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="Đính kèm" className="w-16 h-16 object-cover rounded border border-slate-200" />
                </a>
              ))}
            </div>
          )}
          {action === 'cancel' && r.Type === 'missing_punch' && <p className="text-rose-700">Lượt chấm bổ sung theo đơn này sẽ bị huỷ.</p>}
          <div>
            <label className={labelCls}>{action === 'approve' ? 'Ghi chú (không bắt buộc)' : 'Lý do *'}</label>
            <input className={fieldCls} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </div>
        </div>
      </div>
    </Modal>
  );
}
