'use client';

import React, { useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, BadgeTone, Icon, Modal, Spinner, btnDanger, btnPrimary, btnSecondary, fieldCls, labelCls } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
import { fmtDate } from '@/lib/utils';
import { HrStatusEntry, WORK_STATUS_LABELS, WorkStatus, localDate, workStatusOf } from './hrTypes';
import type { Emp } from './HrEmployeeForm';

export const WORK_STATUS_TONE: Record<WorkStatus, BadgeTone> = {
  working: 'green',
  upcoming: 'blue',
  leaving: 'amber',
  resigned: 'neutral',
};

const RESIGN_REASONS = ['Nghỉ việc theo nguyện vọng', 'Hết hợp đồng', 'Hết thời gian thử việc', 'Chấm dứt hợp đồng', 'Chuyển công tác'];

/** Ngày vào làm / ngày nghỉ việc trong 1 dòng — dùng ở bảng nhân viên. */
export function WorkStatusCell({ e }: { e: Pick<Emp, 'StartDate' | 'EndDate'> }) {
  const st = workStatusOf(e);
  return (
    <div>
      <Badge tone={WORK_STATUS_TONE[st]}>{WORK_STATUS_LABELS[st]}</Badge>
      <div className="text-[11px] text-slate-500 mt-0.5 whitespace-nowrap">
        {st === 'resigned' || st === 'leaving'
          ? `Nghỉ việc sau ${fmtDate(e.EndDate!)}`
          : e.StartDate
            ? `${st === 'upcoming' ? 'Vào làm' : 'Đi làm từ'} ${fmtDate(e.StartDate)}`
            : 'Chưa có ngày vào làm'}
      </div>
    </div>
  );
}

/** Cập nhật trạng thái: đi làm từ ngày / nghỉ việc ngày / huỷ nghỉ việc + lịch sử thay đổi. */
export default function HrStatusModal({ emp, onClose, onSaved }: { emp: Emp; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const today = localDate(new Date());
  const status = workStatusOf(emp, today);
  const hasEnd = !!emp.EndDate;
  const [action, setAction] = useState<'working' | 'resign'>(hasEnd ? 'working' : 'resign');
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<HrStatusEntry[] | null>(null);

  useEffect(() => {
    api<{ history: HrStatusEntry[] }>(`/api/hr/employees?history=${emp.UserId}`)
      .then((r) => setHistory(r.history))
      .catch(() => setHistory([]));
  }, [api, emp.UserId]);

  const submit = async (act: 'working' | 'resign' | 'cancel') => {
    if (act !== 'cancel' && !date) return toast('Chọn ngày', 'error');
    if (act === 'resign' && !reason.trim()) return toast('Nhập lý do nghỉ việc', 'error');
    if (act === 'cancel' && !window.confirm(`Huỷ ngày nghỉ việc ${fmtDate(emp.EndDate!)} của ${emp.Name}?`)) return;
    setBusy(true);
    try {
      await api('/api/hr/employees', { method: 'PATCH', body: { UserId: emp.UserId, action: act, date, reason } });
      toast(act === 'resign' ? 'Đã ghi nghỉ việc' : act === 'cancel' ? 'Đã huỷ nghỉ việc' : 'Đã cập nhật ngày đi làm', 'success');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const workingLabel = hasEnd ? 'Đi làm lại' : emp.StartDate ? 'Đổi ngày vào làm' : 'Bắt đầu đi làm';

  return (
    <Modal
      title="Cập nhật trạng thái làm việc"
      subtitle={emp.Name}
      width="max-w-xl"
      onClose={onClose}
      footer={
        <>
          {hasEnd && (
            <button className={`${btnSecondary} mr-auto`} onClick={() => submit('cancel')} disabled={busy}>
              <Icon name="undo" /> Huỷ nghỉ việc
            </button>
          )}
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          {action === 'resign' ? (
            <button className={btnDanger} onClick={() => submit('resign')} disabled={busy}>
              <Icon name="logout" /> Ghi nghỉ việc
            </button>
          ) : (
            <button className={btnPrimary} onClick={() => submit('working')} disabled={busy}>
              <Icon name="check" /> {workingLabel}
            </button>
          )}
        </>
      }
    >
      <div className="p-5 space-y-4 text-xs">
        <div className="grid grid-cols-3 gap-3 rounded border border-slate-200 p-3">
          <div>
            <div className="text-slate-500">Hiện tại</div>
            <div className="mt-1">
              <Badge tone={WORK_STATUS_TONE[status]}>{WORK_STATUS_LABELS[status]}</Badge>
            </div>
          </div>
          <div>
            <div className="text-slate-500">Ngày vào làm</div>
            <div className="mt-1 font-semibold text-slate-900">{emp.StartDate ? fmtDate(emp.StartDate) : '—'}</div>
          </div>
          <div>
            <div className="text-slate-500">Ngày nghỉ việc</div>
            <div className="mt-1 font-semibold text-slate-900">{emp.EndDate ? fmtDate(emp.EndDate) : '—'}</div>
          </div>
        </div>

        <div className="flex gap-2">
          {(['working', 'resign'] as const).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAction(a)}
              className={`flex-1 rounded border px-3 py-2 text-left ${action === a ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-200 hover:bg-slate-50'}`}
            >
              <div className="font-semibold text-slate-900">{a === 'working' ? workingLabel : hasEnd ? 'Đổi ngày nghỉ việc' : 'Nghỉ việc'}</div>
              <div className="text-[11px] text-slate-500">{a === 'working' ? 'Đi làm từ ngày…' : 'Ngày làm việc cuối cùng'}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>{action === 'working' ? 'Đi làm từ ngày *' : 'Làm việc đến hết ngày *'}</label>
            <DateInput className={fieldCls} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>{action === 'resign' ? 'Lý do nghỉ việc *' : 'Ghi chú'}</label>
            <input className={fieldCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={action === 'resign' ? 'VD: nghỉ theo nguyện vọng' : ''} />
          </div>
        </div>
        {action === 'resign' && (
          <>
            <div className="flex flex-wrap gap-1">
              {RESIGN_REASONS.map((r) => (
                <button key={r} type="button" className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] hover:bg-slate-50" onClick={() => setReason(r)}>
                  {r}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              Sau ngày này nhân viên không chấm công / gửi đơn được, không được nhắc chấm công và không tính lương các tháng sau. Tài khoản đăng nhập vẫn giữ — khoá ở Quản trị → Người dùng nếu cần.
            </p>
          </>
        )}
        {action === 'working' && hasEnd && (
          <p className="text-[11px] text-slate-500">Đi làm lại: xoá ngày nghỉ việc và đặt ngày vào làm = ngày đi làm lại (phép năm tính lại từ ngày này).</p>
        )}

        <div>
          <div className="font-semibold text-slate-700 mb-1.5">Lịch sử</div>
          {!history ? (
            <Spinner />
          ) : history.length === 0 ? (
            <p className="text-slate-400">Chưa có thay đổi nào.</p>
          ) : (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded max-h-56 overflow-auto">
              {history.map((h) => (
                <li key={h.Id} className="px-3 py-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {h.KindLabel} · {fmtDate(h.EffectiveDate)}
                    </span>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">
                      {h.CreatedBy} · {new Date(h.CreatedAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  {h.Reason && <div className="text-slate-600">{h.Reason}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
