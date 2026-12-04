'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, Modal, SearchInput, Spinner, btnPrimary, btnSecondary, pageCls, thCls, theadCls, toolbarCls } from '@/components/shared/ui';
import { todayStr } from '@/lib/utils';
import { HrEmployee, HrHoliday, HrRequest, HrShift, WEEKDAY_SHORT, addDaysStr, mondayOf, shiftLabel, weekdayNum } from './hrTypes';

const FEATURE = 'Menu_HR';

interface Entry {
  UserId: number;
  WorkDate: string;
  ShiftId: number;
}

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

/**
 * Xếp ca theo tuần. Ô có xếp → chấm công chỉ gắn vào ca đã xếp, không chấm thì bảng công tính Vắng.
 * Ô không xếp → hiện mờ ca mặc định của nhân viên (theo ngày trong tuần).
 */
export default function HrSchedulePage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission(FEATURE, 'edit');
  const [monday, setMonday] = useState(mondayOf(todayStr()));
  const [data, setData] = useState<{
    entries: Entry[];
    employees: HrEmployee[];
    shifts: HrShift[];
    holidays: HrHoliday[];
    leaves: HrRequest[];
  } | null>(null);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [cell, setCell] = useState<{ emp: HrEmployee; date: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const dates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i)), [monday]);

  const load = useCallback(async () => {
    try {
      setData(await api(`/api/hr/schedules?from=${monday}&to=${addDaysStr(monday, 6)}`));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast, monday]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const shiftById = useMemo(() => new Map((data?.shifts || []).map((s) => [s.Id, s])), [data]);
  const depts = useMemo(() => Array.from(new Set((data?.employees || []).map((e) => e.Department).filter(Boolean))).sort(), [data]);
  const s = stripVn(q.trim());
  const employees = useMemo(
    () =>
      (data?.employees || []).filter(
        (e) => e.Enabled && (!dept || e.Department === dept) && (!s || stripVn(`${e.Name} ${e.Department} ${e.EmployeeCode}`).includes(s)),
      ),
    [data, dept, s],
  );

  const cellShifts = (userId: number, date: string) => (data?.entries || []).filter((e) => e.UserId === userId && e.WorkDate === date).map((e) => e.ShiftId);
  const defaultShifts = (emp: HrEmployee, date: string) =>
    emp.ShiftIds.map((id) => shiftById.get(id)).filter((x): x is HrShift => !!x && (x.Kind === 'flex' || x.WeekDays.includes(weekdayNum(date))));
  const leaveOf = (userId: number, date: string) => (data?.leaves || []).find((r) => r.UserId === userId && r.FromDate <= date && r.ToDate >= date);

  const saveCells = async (cells: { userId: number; date: string; shiftIds: number[] }[]) => {
    setBusy(true);
    try {
      await api('/api/hr/schedules', { method: 'POST', body: { cells } });
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyPrevWeek = async () => {
    const from = addDaysStr(monday, -7);
    if (!confirm(`Sao chép lịch tuần ${from.slice(8)}/${from.slice(5, 7)} sang tuần này? Lịch tuần này của những người có lịch tuần trước sẽ bị ghi đè.`))
      return;
    setBusy(true);
    try {
      const r = await api<{ count: number }>('/api/hr/schedules', {
        method: 'POST',
        body: { action: 'copy_week', fromMonday: from, toMonday: monday },
      });
      toast(`Đã chép ${r.count} ô`, 'success');
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  /** Điền ca mặc định cho cả tuần (những người đang hiện) — tiện để chỉnh từ đó. */
  const fillDefaults = async () => {
    if (!confirm('Xếp ca mặc định của từng người cho cả tuần (ghi đè các ô đã xếp của những người đang hiện)?')) return;
    const cells = employees.flatMap((emp) =>
      dates.map((date) => ({
        userId: emp.UserId,
        date,
        shiftIds: defaultShifts(emp, date).map((x) => x.Id),
      })),
    );
    await saveCells(cells);
  };

  const clearWeek = async () => {
    if (!confirm('Bỏ xếp ca cả tuần cho những người đang hiện? (chấm công quay về theo ca mặc định)')) return;
    await saveCells(employees.flatMap((emp) => dates.map((date) => ({ userId: emp.UserId, date, shiftIds: [] }))));
  };

  const today = todayStr();

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 text-xs">
          <button className={btnSecondary} onClick={() => setMonday(addDaysStr(monday, -7))} title="Tuần trước">
            <Icon name="chevronDown" />
          </button>
          <span className="font-semibold text-slate-900 min-w-[150px] text-center">
            {monday.slice(8)}/{monday.slice(5, 7)} – {dates[6].slice(8)}/{dates[6].slice(5, 7)}/{dates[6].slice(0, 4)}
          </span>
          <button className={btnSecondary} onClick={() => setMonday(addDaysStr(monday, 7))} title="Tuần sau">
            <Icon name="chevronRight" />
          </button>
          <button className={btnSecondary} onClick={() => setMonday(mondayOf(todayStr()))}>
            Tuần này
          </button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select className="h-8 border border-slate-300 rounded px-2 text-xs" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Mọi bộ phận</option>
            {depts.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên" className="w-44" />
          {canEdit && (
            <>
              <button className={btnSecondary} onClick={clearWeek} disabled={busy || !data}>
                <Icon name="x" /> Bỏ xếp
              </button>
              <button className={btnSecondary} onClick={fillDefaults} disabled={busy || !data}>
                <Icon name="calendar" /> Điền ca mặc định
              </button>
              <button className={btnPrimary} onClick={copyPrevWeek} disabled={busy || !data}>
                <Icon name="copy" /> Chép tuần trước
              </button>
            </>
          )}
        </div>
      </div>
      <p className="px-4 py-1.5 text-[11px] text-slate-500 bg-white border-b border-slate-100">
        Ô đã xếp (đậm) → chỉ chấm được vào ca đã xếp, không chấm thì tính <b>Vắng</b>. Ô chưa xếp (mờ) → theo ca mặc định, không tính vắng.
        {canEdit && ' Bấm vào ô để xếp ca.'}
      </p>

      <div className="flex-1 overflow-auto bg-white">
        {!data ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-xs border-collapse">
            <thead className={theadCls}>
              <tr className="text-left">
                <th className={`${thCls} min-w-[180px]`}>Nhân viên</th>
                {dates.map((d) => {
                  const hol = data.holidays.find((h) => h.Date === d);
                  return (
                    <th key={d} className={`${thCls} text-center min-w-[110px] ${d === today ? 'bg-[#fdf6ec]' : ''}`}>
                      <div>
                        {WEEKDAY_SHORT[weekdayNum(d)]} {d.slice(8)}/{d.slice(5, 7)}
                      </div>
                      {hol && <div className="normal-case text-[10px] text-rose-600 font-normal truncate">{hol.Name}</div>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Không có nhân viên đang bật chấm công.
                  </td>
                </tr>
              )}
              {employees.map((emp) => (
                <tr key={emp.UserId}>
                  <td className="px-3 py-1.5">
                    <div className="font-semibold text-slate-900">{emp.Name}</div>
                    <div className="text-[10px] text-slate-400">{emp.Department || '—'}</div>
                  </td>
                  {dates.map((date) => {
                    const ids = cellShifts(emp.UserId, date);
                    const scheduled = ids.length > 0;
                    const list = scheduled ? ids.map((id) => shiftById.get(id)).filter((x): x is HrShift => !!x) : defaultShifts(emp, date);
                    const leave = leaveOf(emp.UserId, date);
                    return (
                      <td
                        key={date}
                        onClick={() => canEdit && setCell({ emp, date })}
                        className={`px-1.5 py-1 align-top border-l border-slate-100 ${canEdit ? 'cursor-pointer hover:bg-slate-50' : ''} ${date === today ? 'bg-[#fdf6ec]/50' : ''}`}
                      >
                        {leave && (
                          <div className="text-[10px] text-[#a35f2c] font-medium mb-0.5">
                            {leave.TypeLabel}
                            {leave.HalfDay ? ' (½)' : ''}
                          </div>
                        )}
                        <div className="flex flex-col gap-0.5">
                          {list.map((sh) => (
                            <span
                              key={sh.Id}
                              title={shiftLabel(sh)}
                              className={`px-1.5 py-0.5 rounded text-[10px] truncate border ${scheduled ? 'font-semibold text-slate-800' : 'text-slate-400 border-dashed'}`}
                              style={{
                                borderColor: sh.Color || '#cbd5e1',
                                background: scheduled ? `${sh.Color || '#cbd5e1'}22` : undefined,
                              }}
                            >
                              {sh.Kind === 'flex' ? sh.Name : `${sh.StartTime}–${sh.EndTime}`}
                            </span>
                          ))}
                          {!list.length && <span className={`text-[10px] ${scheduled ? 'font-semibold text-slate-600' : 'text-slate-300'}`}>Nghỉ</span>}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {cell && data && (
        <CellModal
          emp={cell.emp}
          date={cell.date}
          shifts={data.shifts.filter((x) => x.IsActive)}
          selected={cellShifts(cell.emp.UserId, cell.date)}
          defaults={defaultShifts(cell.emp, cell.date).map((x) => x.Id)}
          busy={busy}
          onClose={() => setCell(null)}
          onSave={async (ids, wholeWeek) => {
            const cells = wholeWeek
              ? dates.map((date) => ({
                  userId: cell.emp.UserId,
                  date,
                  shiftIds: ids,
                }))
              : [{ userId: cell.emp.UserId, date: cell.date, shiftIds: ids }];
            await saveCells(cells);
            setCell(null);
          }}
        />
      )}
    </div>
  );
}

function CellModal({
  emp,
  date,
  shifts,
  selected,
  defaults,
  busy,
  onClose,
  onSave,
}: {
  emp: HrEmployee;
  date: string;
  shifts: HrShift[];
  selected: number[];
  defaults: number[];
  busy: boolean;
  onClose: () => void;
  onSave: (ids: number[], wholeWeek: boolean) => void;
}) {
  const [ids, setIds] = useState<number[]>(selected.length ? selected.filter((x) => x > 0) : defaults);
  const [wholeWeek, setWholeWeek] = useState(false);
  const mine = shifts.filter((s) => emp.ShiftIds.includes(s.Id));
  const others = shifts.filter((s) => !emp.ShiftIds.includes(s.Id));
  const row = (s: HrShift) => (
    <label key={s.Id} className="flex items-center gap-2 text-xs py-1">
      <input type="checkbox" checked={ids.includes(s.Id)} onChange={(e) => setIds(e.target.checked ? [...ids, s.Id] : ids.filter((x) => x !== s.Id))} />
      <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.Color || '#cbd5e1' }} />
      {shiftLabel(s)}
    </label>
  );
  return (
    <Modal
      title={`Xếp ca — ${emp.Name}`}
      subtitle={`${WEEKDAY_SHORT[weekdayNum(date)]} ${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)}`}
      onClose={onClose}
      footer={
        <>
          {selected.length > 0 && (
            <button className={`${btnSecondary} mr-auto`} onClick={() => onSave([], wholeWeek)} disabled={busy}>
              Bỏ xếp (theo mặc định)
            </button>
          )}
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={() => onSave(ids.length ? ids : [0], wholeWeek)} disabled={busy}>
            <Icon name="save" /> {ids.length ? 'Lưu' : 'Lưu — ngày nghỉ'}
          </button>
        </>
      }
    >
      <div className="p-5">
        <div className="space-y-2">
          {mine.length > 0 && (
            <div>
              <p className="text-[11px] text-slate-500 mb-1">Ca của nhân viên</p>
              {mine.map(row)}
            </div>
          )}
          {others.length > 0 && (
            <div>
              <p className="text-[11px] text-slate-500 mb-1">Ca khác</p>
              {others.map(row)}
            </div>
          )}
          <p className="text-[11px] text-slate-500">
            Không chọn ca nào và bấm Lưu = xếp <b>ngày nghỉ</b>: nhân viên vẫn chấm được (tính giờ ngoài ca) nhưng không bị tính vắng.
          </p>
          <label className="flex items-center gap-2 text-xs pt-1 border-t border-slate-100">
            <input type="checkbox" checked={wholeWeek} onChange={(e) => setWholeWeek(e.target.checked)} />
            Áp dụng cho cả 7 ngày trong tuần này
          </label>
        </div>
      </div>
    </Modal>
  );
}
