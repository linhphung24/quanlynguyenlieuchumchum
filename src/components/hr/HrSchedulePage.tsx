'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { shiftsOverlapTime } from '@/lib/hr/shiftOverlap';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import DateInput from '@/components/shared/DateInput';
import { Badge, Icon, Modal, SearchInput, Spinner, btnPrimary, btnSecondary, fieldCls, inputCls, labelCls, pageCls, toolbarCls } from '@/components/shared/ui';
import { FilterMenu, MonthNav, Segmented, StepNav, ToolMenu } from '@/components/shared/controls';
import { todayStr } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook } from '@/lib/excelReport';
import { monthLabel, shiftMonth, thisMonth } from '@/lib/month';
import {
  HrEmployee,
  HrHoliday,
  HrRequest,
  HrShift,
  WEEKDAY_SHORT,
  addDaysStr,
  mondayOf,
  shiftLabel,
  weekdayNum,
  workStatusOf,
} from './hrTypes';

const FEATURE = 'Menu_HR';

interface Entry {
  UserId: number;
  WorkDate: string;
  ShiftId: number;
}

type ViewMode = 'month' | 'week';
type Apply = 'day' | 'week' | 'weekday' | 'month';

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

/** Bảng màu ca (trầm, hợp tông tiệm) — ca chưa đặt màu riêng lấy theo thứ tự. */
const SHIFT_PALETTE = ['#a35f2c', '#0f766e', '#a16207', '#be123c', '#15803d', '#7c2d12', '#0e7490', '#4d7c0f', '#9f1239', '#57534e'];

const monthDates = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};

const timeText = (s: HrShift) => (s.Kind === 'flex' ? s.Name : `${s.StartTime} - ${s.EndTime}`);

/**
 * Lịch làm việc (kiểu HappyTime): lưới nhân viên × ngày theo tháng (hoặc tuần), mỗi ô hiện các ca dạng thẻ màu.
 * Ô có xếp → chấm công chỉ gắn vào ca đã xếp, không chấm thì bảng công tính Vắng.
 * Ô không xếp → hiện mờ ca mặc định của nhân viên (theo ngày trong tuần).
 * Ca "không cần chấm công" → ngày áp dụng tự tính công.
 */
export default function HrSchedulePage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission(FEATURE, 'edit');
  const today = todayStr();
  const [mode, setMode] = useState<ViewMode>('month');
  const [month, setMonth] = useState(thisMonth());
  const [monday, setMonday] = useState(mondayOf(today));
  const [data, setData] = useState<{
    entries: Entry[];
    employees: HrEmployee[];
    shifts: HrShift[];
    holidays: HrHoliday[];
    leaves: HrRequest[];
  } | null>(null);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [shiftFilter, setShiftFilter] = useState(0);
  const [grp, setGrp] = useState('');
  const [assigned, setAssigned] = useState<'' | 'yes' | 'no'>('');
  const [status, setStatus] = useState<'working' | 'all'>('working');
  const [cell, setCell] = useState<{ emp: HrEmployee; date: string } | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const dates = useMemo(
    () => (mode === 'month' ? monthDates(month) : Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i))),
    [mode, month, monday],
  );
  const from = dates[0];
  const to = dates[dates.length - 1];

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const r = await api(`/api/hr/schedules?from=${from}&to=${to}`);
      // Đổi kỳ nhanh: bỏ kết quả của kỳ cũ về sau
      if (seq === loadSeq.current) setData(r);
    } catch (e) {
      if (seq === loadSeq.current) toast((e as Error).message, 'error');
    }
  }, [api, toast, from, to]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const shiftById = useMemo(() => new Map((data?.shifts || []).map((s) => [s.Id, s])), [data]);
  const colorOf = useMemo(() => {
    const ids = (data?.shifts || []).map((s) => s.Id).sort((a, b) => a - b);
    return (s: HrShift) => (s.Color && s.Color.startsWith('#') ? s.Color : SHIFT_PALETTE[ids.indexOf(s.Id) % SHIFT_PALETTE.length] || '#94a3b8');
  }, [data]);
  const entryMap = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const e of data?.entries || []) {
      const k = `${e.UserId}|${e.WorkDate}`;
      m.set(k, [...(m.get(k) || []), e.ShiftId]);
    }
    return m;
  }, [data]);
  const depts = useMemo(() => Array.from(new Set((data?.employees || []).map((e) => e.Department).filter(Boolean))).sort(), [data]);
  const groups = useMemo(() => Array.from(new Set((data?.employees || []).flatMap((e) => e.Groups || []))).sort((a, b) => a.localeCompare(b, 'vi')), [data]);

  const cellShifts = useCallback((userId: number, date: string) => entryMap.get(`${userId}|${date}`) || [], [entryMap]);
  const defaultShifts = useCallback(
    (emp: HrEmployee, date: string) =>
      emp.ShiftIds.map((id) => shiftById.get(id)).filter(
        (x): x is HrShift => !!x && x.IsActive && (x.Kind === 'flex' || x.WeekDays.includes(weekdayNum(date))),
      ),
    [shiftById],
  );
  /** Ca hiển thị của ô: đã xếp (scheduled) hoặc ca mặc định. Ngày nghỉ đã xếp = []. */
  const shiftsOfCell = useCallback(
    (emp: HrEmployee, date: string) => {
      const ids = cellShifts(emp.UserId, date);
      if (ids.length) return { scheduled: true, list: ids.map((id) => shiftById.get(id)).filter((x): x is HrShift => !!x) };
      return { scheduled: false, list: defaultShifts(emp, date) };
    },
    [cellShifts, defaultShifts, shiftById],
  );
  const leaveOf = (userId: number, date: string) => (data?.leaves || []).find((r) => r.UserId === userId && r.FromDate <= date && r.ToDate >= date);

  const s = stripVn(q.trim());
  const employees = useMemo(() => {
    const list = (data?.employees || []).filter((e) => {
      if (!e.Enabled) return false;
      if (status === 'working') {
        // Còn làm việc trong khoảng đang xem
        if (e.EndDate && e.EndDate < from) return false;
        if (e.StartDate && e.StartDate > to) return false;
      }
      if (dept && e.Department !== dept) return false;
      if (grp && !(e.Groups || []).includes(grp)) return false;
      if (assigned) {
        // Đã gán ca = có ca mặc định đang dùng hoặc có ít nhất 1 ngày được xếp ca trong kỳ đang xem
        const has =
          e.ShiftIds.some((id) => shiftById.get(id)?.IsActive) || dates.some((d) => cellShifts(e.UserId, d).some((id) => id > 0));
        if (assigned === 'yes' ? !has : has) return false;
      }
      if (s && !stripVn(`${e.Name} ${e.Department} ${e.EmployeeCode}`).includes(s)) return false;
      if (shiftFilter && !dates.some((d) => shiftsOfCell(e, d).list.some((x) => x.Id === shiftFilter))) return false;
      return true;
    });
    return list.sort((a, b) => (a.EmployeeCode || '~').localeCompare(b.EmployeeCode || '~', 'vi', { numeric: true }) || a.Name.localeCompare(b.Name, 'vi'));
  }, [data, dept, grp, assigned, s, status, from, to, shiftFilter, dates, shiftsOfCell, shiftById, cellShifts]);

  const saveCells = async (cells: { userId: number; date: string; shiftIds: number[] }[]) => {
    if (!cells.length) return;
    setBusy(true);
    try {
      for (let i = 0; i < cells.length; i += 1500) {
        await api('/api/hr/schedules', { method: 'POST', body: { cells: cells.slice(i, i + 1500) } });
      }
      await load();
      toast(`Đã lưu ${cells.length} ô`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyPrevWeek = async () => {
    const src = addDaysStr(monday, -7);
    if (!confirm(`Sao chép lịch tuần ${src.slice(8)}/${src.slice(5, 7)} sang tuần này? Lịch tuần này của những người có lịch tuần trước sẽ bị ghi đè.`))
      return;
    setBusy(true);
    try {
      const r = await api<{ count: number }>('/api/hr/schedules', {
        method: 'POST',
        body: { action: 'copy_week', fromMonday: src, toMonday: monday },
      });
      toast(`Đã chép ${r.count} ô`, 'success');
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const rangeText = mode === 'month' ? `tháng ${monthLabel(month)}` : 'tuần này';

  const fillDefaults = async () => {
    if (!confirm(`Xếp ca mặc định của từng người cho ${rangeText} (ghi đè các ô đã xếp của ${employees.length} người đang hiện)?`)) return;
    await saveCells(employees.flatMap((emp) => dates.map((date) => ({ userId: emp.UserId, date, shiftIds: defaultShifts(emp, date).map((x) => x.Id) }))));
  };

  const clearRange = async () => {
    if (!confirm(`Bỏ xếp ca ${rangeText} cho ${employees.length} người đang hiện? (chấm công quay về theo ca mặc định)`)) return;
    await saveCells(employees.flatMap((emp) => dates.map((date) => ({ userId: emp.UserId, date, shiftIds: [] }))));
  };

  const exportExcel = async () => {
    if (!data) return;
    const company = await fetchCompanyLines().catch(() => [] as string[]);
    const ws = buildReportSheet({
      title: mode === 'month' ? `LỊCH LÀM VIỆC THÁNG ${monthLabel(month)}` : `LỊCH LÀM VIỆC ${from.slice(8)}/${from.slice(5, 7)} – ${to.slice(8)}/${to.slice(5, 7)}/${to.slice(0, 4)}`,
      infoLines: [...company, 'Ca in nghiêng / có dấu * = ca mặc định (chưa xếp lịch) · Nghỉ = ngày nghỉ đã xếp'],
      columns: [
        { header: 'STT', width: 5 },
        { header: 'Mã NV', width: 9 },
        { header: 'Nhân viên', width: 22 },
        { header: 'Bộ phận', width: 14 },
        ...dates.map((d) => ({ header: `${d.slice(8)} ${WEEKDAY_SHORT[weekdayNum(d)]}`, width: 14 })),
      ],
      rows: employees.map((e, i) => [
        i + 1,
        e.EmployeeCode,
        e.Name,
        e.Department,
        ...dates.map((d) => {
          const c = shiftsOfCell(e, d);
          if (!c.list.length) return c.scheduled ? 'Nghỉ' : '';
          return c.list.map((x) => `${timeText(x)}${c.scheduled ? '' : '*'}`).join('; ');
        }),
      ]),
    });
    writeWorkbook([{ name: 'Lịch làm việc', ws }], mode === 'month' ? `Lich_lam_viec_${month}.xlsx` : `Lich_lam_viec_${from}.xlsx`);
  };

  const prev = () => (mode === 'month' ? setMonth(shiftMonth(month, -1)) : setMonday(addDaysStr(monday, -7)));
  const next = () => (mode === 'month' ? setMonth(shiftMonth(month, 1)) : setMonday(addDaysStr(monday, 7)));
  const goNow = () => (mode === 'month' ? setMonth(thisMonth()) : setMonday(mondayOf(today)));
  const isNow = mode === 'month' ? month === thisMonth() : monday === mondayOf(today);

  const activeShifts = (data?.shifts || []).filter((x) => x.IsActive);

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 flex-wrap">
          <Segmented value={mode} onChange={setMode} label="Xem theo" options={[['month', 'Tháng'], ['week', 'Tuần']]} />
          {mode === 'month' ? (
            <MonthNav value={month} onChange={setMonth} />
          ) : (
            <StepNav onPrev={prev} onNext={next} prevLabel="Tuần trước" nextLabel="Tuần sau">
              <span className="px-1 text-[13px] font-bold tabular-nums whitespace-nowrap">
                {`${from.slice(8)}/${from.slice(5, 7)} – ${to.slice(8)}/${to.slice(5, 7)}/${to.slice(0, 4)}`}
              </span>
            </StepNav>
          )}
          {!isNow && (
            <button className={btnSecondary} onClick={goNow}>
              {mode === 'month' ? 'Tháng này' : 'Tuần này'}
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SearchInput value={q} onChange={setQ} placeholder="Tìm tên, mã nhân viên" className="w-52" />
          <FilterMenu
            count={[status !== 'working', assigned, grp, dept, shiftFilter].filter(Boolean).length}
            onClear={() => {
              setStatus('working');
              setAssigned('');
              setGrp('');
              setDept('');
              setShiftFilter(0);
            }}
          >
            <label className="block">
              <span className={labelCls}>Trạng thái</span>
              <select className={fieldCls} value={status} onChange={(e) => setStatus(e.target.value as 'working' | 'all')}>
                <option value="working">Đang làm việc</option>
                <option value="all">Tất cả, gồm người đã nghỉ</option>
              </select>
            </label>
            <label className="block" title="Có ca mặc định hoặc đã được xếp ca trong kỳ đang xem">
              <span className={labelCls}>Gán ca</span>
              <select className={fieldCls} value={assigned} onChange={(e) => setAssigned(e.target.value as '' | 'yes' | 'no')}>
                <option value="">Đã và chưa gán ca</option>
                <option value="yes">Đã gán ca</option>
                <option value="no">Chưa gán ca</option>
              </select>
            </label>
            {groups.length > 0 && (
              <label className="block">
                <span className={labelCls}>Tổ / nhóm</span>
                <select className={fieldCls} value={grp} onChange={(e) => setGrp(e.target.value)}>
                  <option value="">Mọi tổ / nhóm</option>
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="block">
              <span className={labelCls}>Bộ phận</span>
              <select className={fieldCls} value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">Mọi bộ phận</option>
                {depts.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelCls}>Ca</span>
              <select className={fieldCls} value={shiftFilter} onChange={(e) => setShiftFilter(Number(e.target.value))}>
                <option value={0}>Mọi ca</option>
                {activeShifts.map((x) => (
                  <option key={x.Id} value={x.Id}>
                    {x.Name} ({timeText(x)})
                  </option>
                ))}
              </select>
            </label>
          </FilterMenu>
          <ToolMenu
            items={[
              { icon: 'copy', label: 'Chép tuần trước', hint: 'Lấy lịch tuần trước cho tuần đang xem', onClick: copyPrevWeek, disabled: busy || !data, hidden: !canEdit || mode !== 'week' },
              { icon: 'calendar', label: 'Điền ca mặc định', hint: `Xếp theo ca mặc định của từng người, ${rangeText}`, onClick: fillDefaults, disabled: busy || !data, hidden: !canEdit },
              { icon: 'x', label: 'Bỏ xếp ca', hint: `Xoá lịch đã xếp, ${rangeText}`, onClick: clearRange, disabled: busy || !data, hidden: !canEdit },
              { icon: 'export', label: 'Xuất Excel', onClick: exportExcel, disabled: !data },
            ]}
          />
          {canEdit && (
            <button className={btnPrimary} onClick={() => setBulkOpen(true)} disabled={busy || !data}>
              <Icon name="plus" /> Phân ca
            </button>
          )}
        </div>
      </div>
      <p className="px-4 md:px-5 pb-2.5 text-xs text-[#5b4a3b]">
        Thẻ đậm là ca đã xếp, không chấm thì tính vắng. Thẻ viền đứt là ca mặc định.{canEdit && ' Bấm vào ô để sửa ca.'}
      </p>

      <div className="flex-1 overflow-auto bg-white">
        {!data ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : (
          <table className="text-[13px] border-separate border-spacing-0">
            <thead className="sticky top-0 z-20">
              <tr>
                <th className="sticky left-0 z-30 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600 min-w-[200px]">
                  Nhân viên ({employees.length})
                </th>
                {dates.map((d) => {
                  const hol = data.holidays.find((h) => h.Date === d);
                  const wd = weekdayNum(d);
                  return (
                    <th
                      key={d}
                      title={hol?.Name}
                      className={`border-b border-r border-slate-200 px-1 py-1.5 text-center font-semibold min-w-[104px] ${
                        d === today ? 'bg-[#1a0f07] text-white' : hol ? 'bg-rose-50 text-rose-700' : wd === 7 ? 'bg-slate-100 text-slate-700' : 'bg-slate-50 text-slate-600'
                      }`}
                    >
                      <div className="text-xs font-normal">{WEEKDAY_SHORT[wd]}</div>
                      <div>{d.slice(8)}</div>
                      {hol && <div className="text-xs font-normal truncate max-w-[100px] mx-auto">{hol.Name}</div>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 && (
                <tr>
                  <td colSpan={dates.length + 1} className="p-8 text-center text-slate-500">
                    Không có nhân viên phù hợp (chỉ hiện người đã bật chấm công).
                  </td>
                </tr>
              )}
              {employees.map((emp) => (
                <tr key={emp.UserId} className="group">
                  <td className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-b border-r border-slate-200 px-3 py-1.5">
                    <div className="font-semibold text-slate-900 truncate max-w-[200px]">{emp.Name}</div>
                    <div className="text-xs text-slate-500 truncate max-w-[200px]">
                      {[emp.EmployeeCode, emp.Department].filter(Boolean).join(' · ') || '—'}
                      {workStatusOf(emp) === 'resigned' && ' · đã nghỉ việc'}
                    </div>
                  </td>
                  {dates.map((date) => {
                    const { scheduled, list } = shiftsOfCell(emp, date);
                    const leave = leaveOf(emp.UserId, date);
                    const outOfWork = (emp.StartDate && date < emp.StartDate) || (emp.EndDate && date > emp.EndDate);
                    return (
                      <td
                        key={date}
                        onClick={() => canEdit && setCell({ emp, date })}
                        className={`border-b border-r border-slate-100 px-1 py-1 align-top ${canEdit ? 'cursor-pointer hover:bg-[#fdf6ec]' : ''} ${
                          outOfWork ? 'bg-slate-50' : date === today ? 'bg-[#fdf6ec]/60' : ''
                        }`}
                      >
                        {leave && (
                          <div className="text-xs text-[#a35f2c] font-medium mb-0.5 truncate" title={leave.TypeLabel}>
                            {leave.TypeLabel}
                            {leave.HalfDay ? ' (½)' : ''}
                          </div>
                        )}
                        <div className="flex flex-col gap-0.5">
                          {list.map((sh) => {
                            const c = colorOf(sh);
                            return (
                              <span
                                key={sh.Id}
                                title={`${shiftLabel(sh)}${sh.NoPunch ? ' · không cần chấm công' : ''}${scheduled ? '' : ' · ca mặc định (chưa xếp)'}`}
                                className={`px-1 py-0.5 rounded text-xs text-center whitespace-nowrap border ${
                                  scheduled ? 'font-semibold text-white' : 'border-dashed bg-white'
                                }`}
                                style={scheduled ? { background: c, borderColor: c } : { borderColor: c, color: c }}
                              >
                                {timeText(sh)}
                                
                              </span>
                            );
                          })}
                          {!list.length && (
                            <span className={`text-xs text-center ${scheduled ? 'font-semibold text-slate-500' : 'text-slate-300'}`}>
                              {scheduled ? 'Nghỉ' : '—'}
                            </span>
                          )}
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

      {data && activeShifts.length > 0 && (
        <div className="px-4 py-2 bg-white border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {activeShifts.map((x) => (
            <span key={x.Id} className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded" style={{ background: colorOf(x) }} />
              {x.Name} · {timeText(x)}
              {x.NoPunch && <span className="text-slate-500">(không cần chấm công)</span>}
            </span>
          ))}
        </div>
      )}

      {cell && data && (
        <EditCellModal
          emp={cell.emp}
          date={cell.date}
          shifts={activeShifts}
          colorOf={colorOf}
          selected={cellShifts(cell.emp.UserId, cell.date)}
          defaults={defaultShifts(cell.emp, cell.date).map((x) => x.Id)}
          canAddShift={canEdit}
          busy={busy}
          onClose={() => setCell(null)}
          onSave={async (ids, apply) => {
            const d0 = cell.date;
            const targets =
              apply === 'day'
                ? [d0]
                : apply === 'week'
                  ? Array.from({ length: 7 }, (_, i) => addDaysStr(mondayOf(d0), i))
                  : monthDates(d0.slice(0, 7)).filter((d) => d >= d0 && (apply === 'month' || weekdayNum(d) === weekdayNum(d0)));
            await saveCells(targets.map((date) => ({ userId: cell.emp.UserId, date, shiftIds: ids })));
            setCell(null);
          }}
        />
      )}

      {bulkOpen && data && (
        <BulkAssignModal
          employees={employees}
          shifts={activeShifts}
          colorOf={colorOf}
          defaultFrom={from < today && to >= today ? today : from}
          defaultTo={to}
          busy={busy}
          onClose={() => setBulkOpen(false)}
          onSave={async (cells) => {
            await saveCells(cells);
            setBulkOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** Danh sách ca có ô tìm + checkbox (dùng chung cho sửa ô và phân ca). */
function ShiftChecklist({
  shifts,
  ids,
  setIds,
  colorOf,
  highlight,
}: {
  shifts: HrShift[];
  ids: number[];
  setIds: (ids: number[]) => void;
  colorOf: (s: HrShift) => string;
  highlight?: number[];
}) {
  const [q, setQ] = useState('');
  const s = stripVn(q.trim());
  const list = shifts
    .filter((x) => !s || stripVn(`${x.Code} ${x.Name} ${timeText(x)}`).includes(s))
    .sort((a, b) => Number(!!highlight?.includes(b.Id)) - Number(!!highlight?.includes(a.Id)));
  return (
    <div className="border border-slate-200 rounded">
      <div className="p-2 border-b border-slate-100">
        <input
          className={fieldCls}
          placeholder="Tìm ca theo tên, mã, giờ"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
      </div>
      <div className="max-h-72 overflow-auto divide-y divide-slate-50">
        {list.length === 0 && <p className="p-3 text-center text-slate-500 text-xs">Không có ca phù hợp</p>}
        {list.map((x) => {
          const on = ids.includes(x.Id);
          // 1 người không được có 2 ca trùng giờ cùng ngày
          const clash = on ? null : shifts.find((o) => ids.includes(o.Id) && shiftsOverlapTime(o, x));
          return (
            <label
              key={x.Id}
              title={clash ? `Trùng giờ với ca đã chọn ${clash.Name} — không xếp 2 ca trùng giờ cùng ngày` : undefined}
              className={`flex items-center gap-2 px-3 py-2 text-xs ${clash ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50'} ${on ? 'bg-[#fdf6ec]' : ''}`}
            >
              <input
                type="checkbox"
                className="accent-[#c8773a]"
                checked={on}
                disabled={!!clash}
                onChange={(e) => setIds(e.target.checked ? [...ids, x.Id] : ids.filter((y) => y !== x.Id))}
              />
              <span className="w-3 h-3 rounded shrink-0" style={{ background: colorOf(x) }} />
              <span className="flex-1 min-w-0">
                <span className="font-semibold text-slate-800">{timeText(x)}</span>
                <span className="text-slate-500"> · {x.Name}</span>
                {x.Kind === 'fixed' && x.BreakStart && x.BreakEnd && <span className="text-slate-500"> · nghỉ {x.BreakStart}–{x.BreakEnd}</span>}
              </span>
              {clash && <span className="text-xs text-rose-700 whitespace-nowrap">trùng giờ</span>}
              {x.NoPunch && <Badge tone="amber">Không cần chấm công</Badge>}
              {highlight?.includes(x.Id) && <Badge>Mặc định</Badge>}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function EditCellModal({
  emp,
  date,
  shifts,
  colorOf,
  selected,
  defaults,
  canAddShift,
  busy,
  onClose,
  onSave,
}: {
  emp: HrEmployee;
  date: string;
  shifts: HrShift[];
  colorOf: (s: HrShift) => string;
  selected: number[];
  defaults: number[];
  canAddShift: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (ids: number[], apply: Apply) => void;
}) {
  const { setActivePage } = useApp();
  const initial = selected.length ? selected.filter((x) => x > 0) : defaults;
  const [ids, setIds] = useState<number[]>(initial);
  const [apply, setApply] = useState<Apply>('day');
  const wd = WEEKDAY_SHORT[weekdayNum(date)];
  return (
    <Modal
      title="Chỉnh sửa ca làm việc"
      subtitle={`${emp.Name}${emp.EmployeeCode ? ` (${emp.EmployeeCode})` : ''} · ${wd} ${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)}`}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          {selected.length > 0 && (
            <button className={`${btnSecondary} mr-auto`} onClick={() => onSave([], apply)} disabled={busy} title="Xoá lịch đã xếp, quay về ca mặc định">
              Bỏ xếp (theo mặc định)
            </button>
          )}
          <button className={btnSecondary} onClick={onClose}>
            Hủy
          </button>
          <button className={btnSecondary} onClick={() => setIds(initial)} disabled={busy}>
            <Icon name="undo" /> Làm lại
          </button>
          <button className={btnPrimary} onClick={() => onSave(ids.length ? ids : [0], apply)} disabled={busy}>
            <Icon name="save" /> {ids.length ? 'Lưu' : 'Lưu — ngày nghỉ'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-[13px]">
        <div className="flex items-center justify-between">
          <p className="text-slate-500">Chọn 1 hoặc nhiều ca (vd làm nối ca sáng + chiều).</p>
          {canAddShift && (
            <button className="text-[#c8773a] hover:underline" onClick={() => setActivePage('hr-settings')}>
              + Thêm mới ca
            </button>
          )}
        </div>
        <ShiftChecklist shifts={shifts} ids={ids} setIds={setIds} colorOf={colorOf} highlight={defaults} />
        <p className="text-xs text-slate-500">
          Không chọn ca nào và bấm Lưu = xếp <b>ngày nghỉ</b>: nhân viên vẫn chấm được (tính giờ ngoài ca) nhưng không bị tính vắng.
        </p>
        <div>
          <p className="text-xs text-slate-500 mb-1">Áp dụng cho</p>
          <div className="flex flex-wrap gap-3">
            {(
              [
                ['day', 'Chỉ ngày này'],
                ['week', 'Cả tuần này'],
                ['weekday', `Các ${wd} còn lại trong tháng`],
                ['month', 'Từ ngày này đến cuối tháng'],
              ] as [Apply, string][]
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-1.5">
                <input type="radio" className="accent-[#c8773a]" checked={apply === k} onChange={() => setApply(k)} />
                {label}
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Phân ca hàng loạt: chọn nhân viên + khoảng ngày + thứ trong tuần + ca. */
function BulkAssignModal({
  employees,
  shifts,
  colorOf,
  defaultFrom,
  defaultTo,
  busy,
  onClose,
  onSave,
}: {
  employees: HrEmployee[];
  shifts: HrShift[];
  colorOf: (s: HrShift) => string;
  defaultFrom: string;
  defaultTo: string;
  busy: boolean;
  onClose: () => void;
  onSave: (cells: { userId: number; date: string; shiftIds: number[] }[]) => void;
}) {
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 7]);
  const [ids, setIds] = useState<number[]>([]);
  const [users, setUsers] = useState<number[]>(employees.map((e) => e.UserId));
  const [q, setQ] = useState('');
  const [grp, setGrp] = useState('');
  const s = stripVn(q.trim());
  const shown = employees.filter(
    (e) => (!grp || (e.Groups || []).includes(grp)) && (!s || stripVn(`${e.Name} ${e.EmployeeCode} ${e.Department}`).includes(s)),
  );
  const groups = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const e of employees) for (const g of e.Groups || []) m.set(g, [...(m.get(g) || []), e.UserId]);
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0], 'vi'));
  }, [employees]);

  const dates = useMemo(() => {
    const out: string[] = [];
    if (!from || !to || to < from) return out;
    for (let d = from; d <= to && out.length < 62; d = addDaysStr(d, 1)) if (days.includes(weekdayNum(d))) out.push(d);
    return out;
  }, [from, to, days]);

  const submit = () => {
    if (!users.length) return alert('Chọn ít nhất 1 nhân viên');
    if (!dates.length) return alert('Khoảng ngày không hợp lệ (tối đa 62 ngày)');
    const label = ids.length ? 'các ca đã chọn' : 'NGÀY NGHỈ';
    if (!confirm(`Xếp ${label} cho ${users.length} người × ${dates.length} ngày? Lịch đã xếp các ngày này sẽ bị ghi đè.`)) return;
    onSave(users.flatMap((u) => dates.map((date) => ({ userId: u, date, shiftIds: ids.length ? ids : [0] }))));
  };

  return (
    <Modal
      title="Phân ca"
      subtitle="Xếp ca hàng loạt cho nhiều nhân viên"
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Hủy
          </button>
          <button className={btnPrimary} onClick={submit} disabled={busy}>
            <Icon name="save" /> {ids.length ? `Phân ca (${users.length} người × ${dates.length} ngày)` : 'Xếp ngày nghỉ'}
          </button>
        </>
      }
    >
      <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Từ ngày</label>
              <DateInput value={from} onChange={(e) => setFrom(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label className={labelCls}>Đến ngày</label>
              <DateInput value={to} onChange={(e) => setTo(e.target.value)} className={fieldCls} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Thứ trong tuần</label>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                const on = days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
                    className={`w-10 h-9 rounded-lg border text-[13px] font-semibold ${on ? 'bg-[#1a0f07] border-[#1a0f07] text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    {WEEKDAY_SHORT[d]}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label className={labelCls}>Ca làm việc (không chọn = ngày nghỉ)</label>
            <ShiftChecklist shifts={shifts} ids={ids} setIds={setIds} colorOf={colorOf} />
          </div>
        </div>
        <div className="flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs text-slate-500">
              Nhân viên ({users.length}/{employees.length})
            </label>
            <div className="flex gap-2">
              <button className="text-[#c8773a] hover:underline" onClick={() => setUsers(Array.from(new Set([...users, ...shown.map((e) => e.UserId)])))}>
                Chọn hết
              </button>
              <button className="text-slate-500 hover:underline" onClick={() => setUsers(users.filter((u) => !shown.some((e) => e.UserId === u)))}>
                Bỏ chọn
              </button>
            </div>
          </div>
          {groups.length > 0 && (
            <div className="mb-2">
              <div className="text-xs text-slate-500 mb-1">Phân ca theo tổ / nhóm — bấm để chọn đúng các thành viên của tổ:</div>
              <div className="flex flex-wrap gap-1">
                {groups.map(([g, members]) => {
                  const all = members.every((u) => users.includes(u)) && users.length === members.length;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setUsers(members);
                        setGrp(g);
                      }}
                      className={`px-2 py-1 rounded border text-xs ${all ? 'bg-[#1a0f07] border-[#1a0f07] text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}
                    >
                      {g} ({members.length})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex gap-1 mb-1">
            {groups.length > 0 && (
              <select className={`${inputCls} max-w-[10rem]`} value={grp} onChange={(e) => setGrp(e.target.value)}>
                <option value="">Mọi tổ</option>
                {groups.map(([g]) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            )}
            <input className={fieldCls} placeholder="Tìm nhân viên" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="border border-slate-200 rounded max-h-[420px] overflow-auto divide-y divide-slate-50">
            {shown.map((e) => (
              <label key={e.UserId} className="flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  className="accent-[#c8773a]"
                  checked={users.includes(e.UserId)}
                  onChange={(ev) => setUsers(ev.target.checked ? [...users, e.UserId] : users.filter((u) => u !== e.UserId))}
                />
                <span className="flex-1 min-w-0">
                  <span className="block">{e.Name}</span>
                  <span className="block truncate text-xs text-slate-500">{[e.EmployeeCode, (e.Groups || []).join(', ') || e.Department].filter(Boolean).join(' · ')}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
