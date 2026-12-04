'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Kpi, KpiGrid, Modal, SearchInput, Spinner, btnPrimary, btnSecondary, pageCls, toolbarCls } from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook } from '@/lib/excelReport';
import {
  EMPLOYMENT_LABELS,
  EmploymentType,
  HrHoliday,
  HrRules,
  TsDay,
  TsRow,
  WEEKDAY_SHORT,
  fmtMinutes,
  monthLabel,
  shiftMonth,
  thisMonth,
  weekdayNum,
} from './hrTypes';

const FEATURE = 'Menu_HR';

interface Timesheet {
  month: string;
  dates: string[];
  locked: boolean;
  holidays: HrHoliday[];
  rules: HrRules;
  rows: TsRow[];
}

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

const n2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString('vi-VN');

function cellCls(d: TsDay) {
  if (d.absent) return 'bg-rose-50 text-rose-700 font-semibold';
  if (d.missingOut) return 'bg-amber-50 text-[#a35f2c]';
  if (d.leave) return 'bg-[#fdf6ec] text-[#a35f2c]';
  if (d.holiday) return 'bg-slate-100 text-slate-600';
  if (d.late || d.early) return 'text-rose-700';
  return 'text-slate-800';
}

function dayTitle(d: TsDay) {
  const parts = [fmtDate(d.date)];
  if (d.shifts.length) parts.push(`Ca: ${d.shifts.join(', ')}`);
  if (d.minutes) parts.push(`Giờ làm: ${fmtMinutes(d.minutes)}${d.roundedMinutes !== d.minutes ? ` (làm tròn ${fmtMinutes(d.roundedMinutes)})` : ''}`);
  if (d.lateMinutes) parts.push(`Muộn ${d.lateMinutes} phút${d.lateExcused ? ' (có đơn)' : ''}`);
  if (d.earlyMinutes) parts.push(`Về sớm ${d.earlyMinutes} phút${d.earlyExcused ? ' (có đơn)' : ''}`);
  if (d.leave) parts.push(d.leave === 'P' ? 'Nghỉ phép' : d.leave === 'KP' ? 'Nghỉ không lương' : 'Công tác');
  if (d.holiday) parts.push(`Lễ: ${d.holiday}`);
  if (d.otMinutes) parts.push(`Làm thêm ${fmtMinutes(d.otMinutes)}`);
  if (d.absent) parts.push('Vắng (đã xếp ca, không chấm)');
  if (d.missingOut) parts.push('Thiếu giờ ra — không tính công');
  return parts.join('\n');
}

export default function HrTimesheetPage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission(FEATURE, 'edit');
  const [month, setMonth] = useState(thisMonth());
  const [ts, setTs] = useState<Timesheet | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'late' | 'absent' | 'missing'>('all');
  const [detail, setDetail] = useState<TsRow | null>(null);

  const load = useCallback(async () => {
    setTs(null);
    try {
      setTs(await api<Timesheet>(`/api/hr/timesheet?month=${month}`));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast, month]);

  useEffect(() => {
    load();
  }, [load]);

  const s = stripVn(q.trim());
  const rows = useMemo(
    () =>
      (ts?.rows || []).filter((r) => {
        if (filter === 'late' && !(r.totals.lateCount + r.totals.earlyCount)) return false;
        if (filter === 'absent' && !r.totals.absent) return false;
        if (filter === 'missing' && !r.totals.missingOut) return false;
        return !s || stripVn(`${r.Name} ${r.Department} ${r.EmployeeCode}`).includes(s);
      }),
    [ts, filter, s],
  );

  const sum = (k: keyof TsRow['totals']) => (ts?.rows || []).reduce((a, r) => a + (r.totals[k] as number), 0);

  const toggleLock = async () => {
    if (!ts) return;
    const lock = !ts.locked;
    if (
      !confirm(
        lock
          ? `Khoá bảng công tháng ${monthLabel(month)}? Sau khi khoá không chấm bù / duyệt đơn / xếp ca / huỷ lượt chấm của tháng này được nữa.`
          : `Mở khoá bảng công tháng ${monthLabel(month)}?`,
      )
    )
      return;
    try {
      await api('/api/hr/timesheet', {
        method: 'POST',
        body: { action: lock ? 'lock' : 'unlock', month },
      });
      toast(lock ? 'Đã khoá bảng công' : 'Đã mở khoá', 'success');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const exportExcel = async () => {
    if (!ts) return;
    const company = await fetchCompanyLines();
    const totalCols = [
      'Công',
      'Giờ (làm tròn)',
      'Phép',
      'Không lương',
      'Công tác',
      'Lễ có lương',
      'Lần muộn',
      'Lần về sớm',
      'Vắng',
      'Thiếu giờ ra',
      'Làm thêm (giờ)',
    ];
    const grid = buildReportSheet({
      title: `BẢNG CHẤM CÔNG THÁNG ${monthLabel(month)}`,
      infoLines: [...company, 'Ký hiệu: số = công · Xh = giờ (ca tính giờ) · P phép · KP không lương · CT công tác · L lễ · V vắng · ? thiếu giờ ra'],
      groups: [
        { label: 'STT', span: 1 },
        { label: 'Mã NV', span: 1 },
        { label: 'Nhân viên', span: 1 },
        { label: 'Bộ phận', span: 1 },
        { label: 'Ngày trong tháng', span: ts.dates.length },
        { label: 'Tổng hợp', span: totalCols.length },
      ],
      columns: [
        { header: 'STT', width: 5 },
        { header: 'Mã NV', width: 9 },
        { header: 'Nhân viên', width: 22 },
        { header: 'Bộ phận', width: 14 },
        ...ts.dates.map((d) => ({
          header: `${d.slice(8)} ${WEEKDAY_SHORT[weekdayNum(d)]}`,
          width: 6,
        })),
        ...totalCols.map((h) => ({
          header: h,
          width: 9,
          format: 'qty' as const,
        })),
      ],
      rows: rows.map((r, i) => [
        i + 1,
        r.EmployeeCode,
        r.Name,
        r.Department,
        ...r.days.map((d) => d.code),
        r.totals.units,
        r.totals.hours,
        r.totals.paidLeave,
        r.totals.unpaidLeave,
        r.totals.business,
        r.totals.holidayPaidDays,
        r.totals.lateCount,
        r.totals.earlyCount,
        r.totals.absent,
        r.totals.missingOut,
        Math.round((r.totals.otMinutes / 60) * 100) / 100,
      ]),
    });
    const lateRows = rows.flatMap((r) =>
      r.days
        .filter((d) => d.lateMinutes || d.earlyMinutes)
        .map((d) => [
          fmtDate(d.date),
          r.Name,
          d.shifts.join(', '),
          d.lateMinutes,
          d.lateExcused ? 'Có đơn' : '',
          d.earlyMinutes,
          d.earlyExcused ? 'Có đơn' : '',
        ]),
    );
    const late = buildReportSheet({
      title: `ĐI MUỘN / VỀ SỚM THÁNG ${monthLabel(month)}`,
      infoLines: company,
      columns: [
        { header: 'Ngày', width: 12 },
        { header: 'Nhân viên', width: 22 },
        { header: 'Ca', width: 26 },
        { header: 'Muộn (phút)', width: 11, format: 'qty' },
        { header: 'Muộn', width: 9 },
        { header: 'Sớm (phút)', width: 11, format: 'qty' },
        { header: 'Sớm', width: 9 },
      ],
      rows: lateRows,
    });
    writeWorkbook(
      [
        { name: 'Bảng công', ws: grid },
        { name: 'Đi muộn - về sớm', ws: late },
      ],
      `Bang_cong_${month}.xlsx`,
    );
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 text-xs">
          <button className={btnSecondary} onClick={() => setMonth(shiftMonth(month, -1))} title="Tháng trước">
            <Icon name="chevronDown" />
          </button>
          <input
            type="month"
            className="h-8 border border-slate-300 rounded px-2 text-xs"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
          <button className={btnSecondary} onClick={() => setMonth(shiftMonth(month, 1))} title="Tháng sau">
            <Icon name="chevronRight" />
          </button>
          {ts && (ts.locked ? <Badge tone="amber">Đã khoá</Badge> : <Badge>Chưa khoá</Badge>)}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên" className="w-44" />
          <button className={btnSecondary} onClick={load}>
            <Icon name="refresh" /> Nạp lại
          </button>
          {canEdit && ts && (
            <button className={btnSecondary} onClick={toggleLock}>
              <Icon name={ts.locked ? 'unlock' : 'lock'} /> {ts.locked ? 'Mở khoá' : 'Khoá bảng công'}
            </button>
          )}
          <button className={btnPrimary} onClick={exportExcel} disabled={!ts}>
            <Icon name="export" /> Xuất Excel
          </button>
        </div>
      </div>
      <KpiGrid cols={5}>
        <Kpi label="Nhân viên" value={ts?.rows.length ?? '—'} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Kpi label="Tổng công" value={ts ? n2(sum('units')) : '—'} hint={ts ? `${n2(sum('hours'))} giờ ca tính giờ` : undefined} />
        <Kpi
          label="Đi muộn / về sớm"
          value={ts ? `${sum('lateCount')} / ${sum('earlyCount')}` : '—'}
          hint={ts ? `phạt ${((sum('lateCount') * ts.rules.lateFine + sum('earlyCount') * ts.rules.earlyFine) / 1000).toLocaleString('vi-VN')}k` : undefined}
          tone={sum('lateCount') + sum('earlyCount') ? 'text-rose-700' : undefined}
          active={filter === 'late'}
          onClick={() => setFilter(filter === 'late' ? 'all' : 'late')}
        />
        <Kpi
          label="Ngày vắng"
          value={ts ? sum('absent') : '—'}
          tone={sum('absent') ? 'text-rose-700' : undefined}
          active={filter === 'absent'}
          onClick={() => setFilter(filter === 'absent' ? 'all' : 'absent')}
        />
        <Kpi
          label="Thiếu giờ ra"
          value={ts ? sum('missingOut') : '—'}
          hint="không tính công tới khi có đơn quên chấm"
          tone={sum('missingOut') ? 'text-[#a35f2c]' : undefined}
          active={filter === 'missing'}
          onClick={() => setFilter(filter === 'missing' ? 'all' : 'missing')}
        />
      </KpiGrid>
      <p className="px-4 py-1.5 text-[11px] text-slate-500 bg-white border-b border-slate-100">
        Ký hiệu: <b>1</b> = số công · <b>4,5h</b> = giờ (ca tính giờ, đã làm tròn) · <b>P</b> phép · <b>KP</b> không lương · <b>CT</b> công tác · <b>L</b> lễ ·{' '}
        <b className="text-rose-700">V</b> vắng · <b>?</b> thiếu giờ ra · chữ đỏ = đi muộn / về sớm. Rê chuột vào ô để xem chi tiết, bấm tên để xem tổng hợp.
      </p>
      <div className="flex-1 overflow-auto bg-white">
        {!ts ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : (
          <table className="text-[11px] border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-50 text-slate-500 text-[10px]">
              <tr>
                <th className="sticky left-0 z-30 bg-slate-50 px-3 py-1.5 text-left font-medium border-b border-r border-slate-200 min-w-[170px]">Nhân viên</th>
                {ts.dates.map((d) => {
                  const hol = ts.holidays.find((h) => h.Date === d);
                  const wd = weekdayNum(d);
                  return (
                    <th
                      key={d}
                      title={hol?.Name}
                      className={`px-0.5 py-1 font-medium border-b border-slate-200 w-9 text-center ${hol ? 'text-rose-600' : wd === 7 ? 'text-slate-700' : ''}`}
                    >
                      <div>{d.slice(8)}</div>
                      <div className="font-normal">{WEEKDAY_SHORT[wd]}</div>
                    </th>
                  );
                })}
                {['Công', 'Giờ', 'P', 'KP', 'CT', 'Lễ', 'Muộn', 'Sớm', 'Vắng'].map((h) => (
                  <th key={h} className="px-2 py-1 font-medium border-b border-l border-slate-200 text-right">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={ts.dates.length + 10} className="p-8 text-center text-slate-400">
                    Không có dữ liệu.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.UserId} className="hover:bg-slate-50/60">
                  <td className="sticky left-0 z-10 bg-white px-3 py-1 border-b border-r border-slate-100">
                    <button className="text-left" onClick={() => setDetail(r)}>
                      <div className="font-semibold text-slate-900 hover:text-[#a35f2c]">{r.Name}</div>
                      <div className="text-[10px] text-slate-400">
                        {r.Department || '—'} · {EMPLOYMENT_LABELS[r.EmploymentType as EmploymentType] || r.EmploymentType}
                      </div>
                    </button>
                  </td>
                  {r.days.map((d) => (
                    <td key={d.date} title={dayTitle(d)} className={`px-0.5 py-1 text-center border-b border-slate-100 font-mono ${cellCls(d)}`}>
                      {d.code}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right border-b border-l border-slate-100 font-mono font-semibold">{n2(r.totals.units)}</td>
                  <td className="px-2 py-1 text-right border-b border-l border-slate-100 font-mono">{r.totals.hours ? n2(r.totals.hours) : ''}</td>
                  <td className="px-2 py-1 text-right border-b border-l border-slate-100 font-mono">{r.totals.paidLeave || ''}</td>
                  <td className="px-2 py-1 text-right border-b border-l border-slate-100 font-mono">{r.totals.unpaidLeave || ''}</td>
                  <td className="px-2 py-1 text-right border-b border-l border-slate-100 font-mono">{r.totals.business || ''}</td>
                  <td className="px-2 py-1 text-right border-b border-l border-slate-100 font-mono">{r.totals.holidayPaidDays || ''}</td>
                  <td className={`px-2 py-1 text-right border-b border-l border-slate-100 font-mono ${r.totals.lateCount ? 'text-rose-700' : ''}`}>
                    {r.totals.lateCount || ''}
                  </td>
                  <td className={`px-2 py-1 text-right border-b border-l border-slate-100 font-mono ${r.totals.earlyCount ? 'text-rose-700' : ''}`}>
                    {r.totals.earlyCount || ''}
                  </td>
                  <td className={`px-2 py-1 text-right border-b border-l border-slate-100 font-mono ${r.totals.absent ? 'text-rose-700' : ''}`}>
                    {r.totals.absent || ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {detail && ts && <RowDetail row={detail} rules={ts.rules} month={month} onClose={() => setDetail(null)} />}
    </div>
  );
}

function RowDetail({ row, rules, month, onClose }: { row: TsRow; rules: HrRules; month: string; onClose: () => void }) {
  const t = row.totals;
  const line = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between py-1 border-b border-slate-100">
      <span className="text-slate-500">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
  const issues = row.days.filter((d) => d.lateMinutes || d.earlyMinutes || d.absent || d.missingOut);
  return (
    <Modal title={row.Name} subtitle={`Bảng công tháng ${monthLabel(month)}`} onClose={onClose} width="max-w-xl">
      <div className="p-5">
        <div className="text-xs space-y-3">
          <div className="grid grid-cols-2 gap-x-6">
            <div>
              {line('Số công (ca cố định)', n2(t.units))}
              {line('Giờ làm thực tế', fmtMinutes(t.minutes))}
              {line(`Giờ tính lương (làm tròn ${rules.roundMinutes || 0}')`, fmtMinutes(t.roundedMinutes))}
              {line('Số ngày có chấm công', t.workDays)}
              {line('Làm thêm (đơn duyệt)', fmtMinutes(t.otMinutes))}
            </div>
            <div>
              {line('Nghỉ phép', t.paidLeave)}
              {line('Nghỉ không lương', t.unpaidLeave)}
              {line('Công tác', t.business)}
              {line('Lễ có lương (không đi làm)', t.holidayPaidDays)}
              {line('Ngày lễ có thưởng', t.bonusHolidays)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6">
            <div>
              {line('Lần đi muộn', <span className={t.lateCount ? 'text-rose-700' : ''}>{t.lateCount}</span>)}
              {line('Lần về sớm', <span className={t.earlyCount ? 'text-rose-700' : ''}>{t.earlyCount}</span>)}
              {line('Được miễn (có đơn)', t.excused)}
            </div>
            <div>
              {line('Ngày vắng', t.absent)}
              {line('Thiếu giờ ra', t.missingOut)}
              {line('Phạt dự kiến', `${(t.lateCount * rules.lateFine + t.earlyCount * rules.earlyFine).toLocaleString('vi-VN')} đ`)}
            </div>
          </div>
          {issues.length > 0 && (
            <div>
              <p className="font-semibold text-slate-900 mb-1">Ngày cần lưu ý</p>
              <div className="max-h-56 overflow-auto divide-y divide-slate-100">
                {issues.map((d) => (
                  <div key={d.date} className="py-1 flex gap-3">
                    <span className="font-mono w-20">{fmtDate(d.date)}</span>
                    <span className="flex-1">
                      {[
                        d.lateMinutes ? `muộn ${d.lateMinutes}'${d.lateExcused ? ' (có đơn)' : ''}` : '',
                        d.earlyMinutes ? `về sớm ${d.earlyMinutes}'${d.earlyExcused ? ' (có đơn)' : ''}` : '',
                        d.absent ? 'vắng' : '',
                        d.missingOut ? 'thiếu giờ ra' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
