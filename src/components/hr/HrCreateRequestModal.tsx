'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Modal, Spinner, btnPrimary, btnSecondary, fieldCls, labelCls } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
import { fmtDate } from '@/lib/utils';
import { HrRequest, HrShift, REQUEST_TYPE_LABELS, RequestType, localDate, shiftLabel, workStatusOf } from './hrTypes';
import type { Emp } from './HrEmployeeForm';

const DAY_TYPES: RequestType[] = ['leave', 'unpaid', 'business'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

interface Balance {
  eligible: boolean;
  entitlement: number;
  used: number;
  pending: number;
  remaining: number;
  note: string;
}

/** Điền sẵn form (vd từ tin nhóm Zalo AI đọc được). */
export interface RequestPreset {
  UserId?: number;
  Type?: RequestType;
  FromDate?: string;
  ToDate?: string;
  HalfDay?: boolean;
  PunchKind?: 'in' | 'out';
  PunchTime?: string | null;
  Minutes?: number | null;
  OtFrom?: string | null;
  OtTo?: string | null;
  Reason?: string;
}

/**
 * Tạo đơn hộ nhân viên (quyền Sửa `Menu_HR`): gửi `forUserId` lên `POST /api/hr/requests` (multipart: `data` + `photos`).
 * Tuỳ chọn duyệt luôn sau khi tạo.
 */
export default function HrCreateRequestModal({
  preset: p,
  onClose,
  onSaved,
}: {
  preset?: RequestPreset | null;
  onClose: () => void;
  onSaved: (requestId: number) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const today = localDate(new Date());
  const [emps, setEmps] = useState<Emp[] | null>(null);
  const [shifts, setShifts] = useState<HrShift[]>([]);
  const [userId, setUserId] = useState(p?.UserId || 0);
  const [type, setType] = useState<RequestType>(p?.Type || 'leave');
  const [from, setFrom] = useState(p?.FromDate || today);
  const [to, setTo] = useState(p?.ToDate || p?.FromDate || today);
  const [halfDay, setHalfDay] = useState(!!p?.HalfDay);
  const [punchKind, setPunchKind] = useState<'in' | 'out'>(p?.PunchKind || 'in');
  const [punchTime, setPunchTime] = useState(p?.PunchTime || '');
  const [shiftId, setShiftId] = useState(0);
  const [minutes, setMinutes] = useState(p?.Minutes ? String(p.Minutes) : '');
  const [otFrom, setOtFrom] = useState(p?.OtFrom || '');
  const [otTo, setOtTo] = useState(p?.OtTo || '');
  const [breakMin, setBreakMin] = useState('');
  const [reason, setReason] = useState(p?.Reason || '');
  const [files, setFiles] = useState<File[]>([]);
  const [approveNow, setApproveNow] = useState(true);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ employees: Emp[]; shifts: HrShift[] }>('/api/hr/employees')
      .then((r) => {
        setEmps(r.employees.filter((e) => e.Enabled && workStatusOf(e) !== 'resigned').sort((a, b) => a.Name.localeCompare(b.Name, 'vi')));
        setShifts(r.shifts.filter((s) => s.IsActive !== false));
      })
      .catch((e) => {
        toast((e as Error).message, 'error');
        setEmps([]);
      });
  }, [api, toast]);

  useEffect(() => {
    setBalance(null);
    if (!userId || type !== 'leave') return;
    api<{ balance: Balance }>(`/api/hr/employees?leave=${userId}`)
      .then((r) => setBalance(r.balance))
      .catch(() => {});
  }, [api, userId, type]);

  const emp = useMemo(() => emps?.find((e) => e.UserId === userId) || null, [emps, userId]);
  const empShifts = useMemo(() => shifts.filter((s) => emp?.ShiftIds.includes(s.Id)), [shifts, emp]);
  const isDay = DAY_TYPES.includes(type);

  const otHours = useMemo(() => {
    if (!HHMM.test(otFrom) || !HHMM.test(otTo)) return null;
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    let span = m(otTo) - m(otFrom);
    if (span <= 0) span += 24 * 60;
    return Math.round(((span - (Number(breakMin) || 0)) / 60) * 100) / 100;
  }, [otFrom, otTo, breakMin]);

  const submit = async () => {
    if (!userId) return toast('Chọn nhân viên', 'error');
    if (!reason.trim()) return toast('Nhập lý do', 'error');
    if (isDay && to < from) return toast('Đến ngày phải sau Từ ngày', 'error');
    if (type === 'missing_punch' && !HHMM.test(punchTime)) return toast('Nhập giờ thực tế dạng HH:mm (VD 07:58)', 'error');
    if (type === 'shift_change' && !shiftId) return toast('Chọn ca muốn đổi sang', 'error');
    if (type === 'overtime' && (!HHMM.test(otFrom) || !HHMM.test(otTo))) return toast('Nhập giờ bắt đầu / kết thúc làm thêm dạng HH:mm', 'error');
    const data: Record<string, unknown> = {
      forUserId: userId,
      Type: type,
      FromDate: from,
      ToDate: isDay ? to : from,
      HalfDay: isDay && from === to && halfDay,
      Reason: reason.trim(),
    };
    if (type === 'late_early') Object.assign(data, { PunchKind: punchKind, Minutes: Number(minutes) || null });
    if (type === 'missing_punch') Object.assign(data, { PunchKind: punchKind, PunchTime: punchTime, ShiftId: shiftId || null });
    if (type === 'shift_change') Object.assign(data, { ShiftId: shiftId });
    if (type === 'overtime') Object.assign(data, { OtFrom: otFrom, OtTo: otTo, BreakMinutes: Number(breakMin) || 0 });
    const fd = new FormData();
    fd.append('data', JSON.stringify(data));
    files.forEach((f) => fd.append('photos', f));
    setBusy(true);
    try {
      const r = await api<{ request: HrRequest }>('/api/hr/requests', { method: 'POST', body: fd });
      if (approveNow) {
        try {
          await api(`/api/hr/requests/${r.request.Id}`, { method: 'POST', body: { action: 'approve', note: 'Tạo hộ và duyệt luôn' } });
          toast(`Đã tạo và duyệt đơn cho ${emp?.Name}`, 'success');
        } catch (e) {
          toast(`Đã tạo đơn nhưng chưa duyệt được: ${(e as Error).message}`, 'error');
        }
      } else {
        toast(`Đã tạo đơn cho ${emp?.Name} — chờ duyệt`, 'success');
      }
      onSaved(r.request.Id);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const timeInput = (value: string, set: (v: string) => void, placeholder = 'HH:mm') => (
    <input
      className={`${fieldCls} tabular-nums`}
      value={value}
      placeholder={placeholder}
      maxLength={5}
      onChange={(e) => {
        let v = e.target.value.replace(/[^\d:]/g, '');
        if (/^\d{3,4}$/.test(v)) v = `${v.slice(0, v.length - 2).padStart(2, '0')}:${v.slice(-2)}`;
        set(v);
      }}
    />
  );

  return (
    <Modal
      title="Tạo đơn hộ nhân viên"
      subtitle="Đơn ghi nhận người tạo hộ, nhân viên nhận thông báo trên app"
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <label className="mr-auto flex items-center gap-1.5 text-xs text-slate-700">
            <input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} /> Duyệt luôn sau khi tạo
          </label>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnPrimary} onClick={submit} disabled={busy || !emps}>
            <Icon name="check" /> {approveNow ? 'Tạo & duyệt' : 'Tạo đơn'}
          </button>
        </>
      }
    >
      {!emps ? (
        <div className="p-8">
          <Spinner />
        </div>
      ) : (
        <div className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Nhân viên *</label>
              <select className={fieldCls} value={userId} onChange={(e) => setUserId(Number(e.target.value))}>
                <option value={0}>Chọn nhân viên</option>
                {emps.map((e) => (
                  <option key={e.UserId} value={e.UserId}>
                    {e.Name}
                    {e.EmployeeCode ? ` (${e.EmployeeCode})` : ''}
                    {e.Department ? ` · ${e.Department}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Loại đơn *</label>
              <select className={fieldCls} value={type} onChange={(e) => setType(e.target.value as RequestType)}>
                {Object.entries(REQUEST_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {emp?.EndDate && <p className="text-xs text-[#a35f2c]">Nhân viên nghỉ việc sau ngày {fmtDate(emp.EndDate)} — không tạo đơn cho ngày sau đó.</p>}

          {isDay ? (
            <div className="grid grid-cols-3 gap-3 items-end">
              <div>
                <label className={labelCls}>Từ ngày *</label>
                <DateInput
                  className={fieldCls}
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    if (to < e.target.value) setTo(e.target.value);
                  }}
                />
              </div>
              <div>
                <label className={labelCls}>Đến ngày *</label>
                <DateInput className={fieldCls} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
              </div>
              <label className="flex items-center gap-1.5 pb-2 text-slate-700">
                <input type="checkbox" checked={halfDay && from === to} disabled={from !== to} onChange={(e) => setHalfDay(e.target.checked)} /> Nghỉ nửa ngày
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Ngày *</label>
                <DateInput className={fieldCls} value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              {(type === 'late_early' || type === 'missing_punch') && (
                <div>
                  <label className={labelCls}>{type === 'late_early' ? 'Xin *' : 'Thiếu lượt *'}</label>
                  <select className={fieldCls} value={punchKind} onChange={(e) => setPunchKind(e.target.value as 'in' | 'out')}>
                    <option value="in">{type === 'late_early' ? 'Đi muộn' : 'Giờ vào'}</option>
                    <option value="out">{type === 'late_early' ? 'Về sớm' : 'Giờ ra'}</option>
                  </select>
                </div>
              )}
              {type === 'late_early' && (
                <div>
                  <label className={labelCls}>Số phút</label>
                  <input className={fieldCls} type="number" min={0} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
                </div>
              )}
              {type === 'missing_punch' && (
                <div>
                  <label className={labelCls}>Giờ thực tế *</label>
                  {timeInput(punchTime, setPunchTime, 'VD 07:58')}
                </div>
              )}
              {type === 'overtime' && (
                <>
                  <div>
                    <label className={labelCls}>Từ giờ *</label>
                    {timeInput(otFrom, setOtFrom)}
                  </div>
                  <div>
                    <label className={labelCls}>Đến giờ *</label>
                    {timeInput(otTo, setOtTo)}
                  </div>
                </>
              )}
            </div>
          )}

          {type === 'overtime' && (
            <div className="grid grid-cols-3 gap-3 items-end">
              <div>
                <label className={labelCls}>Nghỉ giữa giờ (phút)</label>
                <input className={fieldCls} type="number" min={0} value={breakMin} onChange={(e) => setBreakMin(e.target.value)} />
              </div>
              <div className="col-span-2 pb-2 text-slate-600">{otHours !== null ? `Tính ${otHours} giờ làm thêm` : ''}</div>
            </div>
          )}

          {(type === 'missing_punch' || type === 'shift_change') && (
            <div>
              <label className={labelCls}>{type === 'shift_change' ? 'Đổi sang ca *' : 'Ca (không bắt buộc)'}</label>
              <select className={fieldCls} value={shiftId} onChange={(e) => setShiftId(Number(e.target.value))}>
                <option value={0}>{type === 'shift_change' ? 'Chọn ca' : 'Tự xác định theo giờ'}</option>
                {(type === 'missing_punch' && empShifts.length ? empShifts : shifts).map((s) => (
                  <option key={s.Id} value={s.Id}>
                    {shiftLabel(s)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {type === 'leave' && userId > 0 && balance && (
            <p className={`text-xs ${balance.eligible ? 'text-slate-600' : 'text-rose-700'}`}>
              {balance.eligible
                ? `Phép năm: được ${balance.entitlement} ngày · đã dùng ${balance.used} · đang chờ ${balance.pending} · còn ${balance.remaining} (${balance.note})`
                : balance.note || 'Nhân viên không có phép năm — chọn Nghỉ không lương'}
            </p>
          )}

          <div>
            <label className={labelCls}>Lý do *</label>
            <textarea className={`${fieldCls} h-16 py-1.5`} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Đính kèm (ảnh / PDF, tối đa 5)</label>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="text-xs"
              onChange={(e) => {
                const list = Array.from(e.target.files || []);
                if (list.length > 5) toast('Tối đa 5 tệp — chỉ lấy 5 tệp đầu', 'error');
                setFiles(list.slice(0, 5));
              }}
            />
          </div>
        </div>
      )}
    </Modal>
  );
}
