'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, IconName, Kpi, Spinner, btnIcon, cardCls, fmtMoney } from '@/components/shared/ui';
import type { PageName } from '@/types';
import { monthLabel } from '@/lib/month';
import { REQUEST_TYPE_LABELS, RequestType } from './hrTypes';

interface Dash {
  today: string;
  totalEmployees: number;
  attendanceEnabled: number;
  pendingRequests: number;
  pendingByType: Record<string, number>;
  attendance: {
    expected: number;
    present: number;
    percent: number | null;
    holiday: string | null;
  };
  onShiftNow: number;
  lateToday: number;
  contractsExpiring: {
    UserId: number;
    Name: string;
    ContractEnd: string;
    ContractNo: string;
  }[];
  newHires: number;
  leavers: number;
  birthdays: {
    UserId: number;
    Name: string;
    Birthday: string;
    Department: string;
  }[];
  lastPayroll: {
    month: string;
    status: 'draft' | 'published' | 'paid';
    /** null = phần lương đang khoá hoặc không có quyền xem. */
    total: number | null;
  } | null;
}

const SHORTCUTS: { page: PageName; title: string; icon: IconName }[] = [
  { page: 'hr-attendance', title: 'Chấm công', icon: 'clock' },
  { page: 'hr-schedule', title: 'Xếp ca', icon: 'grid' },
  { page: 'hr-requests', title: 'Đơn từ', icon: 'clipboard' },
  { page: 'hr-timesheet', title: 'Bảng công', icon: 'list' },
  { page: 'hr-payroll', title: 'Bảng lương', icon: 'wallet' },
  { page: 'hr-contracts', title: 'Hợp đồng', icon: 'note' },
  { page: 'hr-insurance', title: 'Bảo hiểm xã hội', icon: 'card' },
  { page: 'hr-employees', title: 'Hồ sơ nhân viên', icon: 'users' },
  { page: 'hr-settings', title: 'Ca làm & Quy định', icon: 'calendar' },
  { page: 'chat-tasks', title: 'Công việc bếp', icon: 'flow' },
];

const PAYROLL_STATUS = {
  draft: 'Bản nháp',
  published: 'Đã công bố',
  paid: 'Đã chi',
} as const;

const dmy = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** 1 dòng trong khối "Cần xử lý". */
function Todo({ title, detail, onClick }: { title: string; detail?: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="w-full text-left px-5 py-3 flex items-center gap-3 border-t border-[#f1e9df] enabled:hover:bg-[#fdf8f1]"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-[#1a0f07]">{title}</span>
        {detail && <span className="block text-xs text-[#7a6656] mt-0.5">{detail}</span>}
      </span>
      {onClick && <Icon name="chevronRight" />}
    </button>
  );
}

export default function HrDashboardPage() {
  const { toast, setActivePage, canAccess } = useApp();
  const api = useChatApi();
  const [d, setD] = useState<Dash | null>(null);

  const load = useCallback(async () => {
    try {
      setD(await api<Dash>('/api/hr/dashboard'));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 120_000);
    return () => clearInterval(t);
  }, [load]);

  const go = (p: PageName) => (canAccess(p) ? () => setActivePage(p) : undefined);
  const shortcuts = SHORTCUTS.filter((a) => canAccess(a.page));
  const now = new Date();
  const att = d?.attendance;
  const payrollOpen = !!d?.lastPayroll && d.lastPayroll.status !== 'paid';
  const nothingToDo = !!d && !d.pendingRequests && !d.contractsExpiring.length && !payrollOpen;

  return (
    <div className="h-[calc(100vh-4rem)] overflow-auto bg-[#f4efe8] text-[#1a0f07]">
      <div className="max-w-[1400px] mx-auto px-4 md:px-5 py-4 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-extrabold first-letter:uppercase">
            {now.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </h2>
          <button className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
        </div>

        {!d || !att ? (
          <div className={`${cardCls} p-10`}>
            <Spinner />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 items-stretch">
              <section className={`${cardCls} lg:col-span-3 p-5 flex flex-col`}>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-bold">Chấm công hôm nay</h3>
                  {go('hr-attendance') && (
                    <button className="text-[13px] font-semibold underline underline-offset-4 decoration-[#c8773a]" onClick={go('hr-attendance')}>
                      Xem từng người
                    </button>
                  )}
                </div>
                {att.holiday ? (
                  <p className="mt-4 text-2xl font-extrabold">Nghỉ lễ: {att.holiday}</p>
                ) : att.expected === 0 ? (
                  <p className="mt-4 text-[15px] text-[#5b4a3b]">Hôm nay chưa ai có ca. Xếp ca hoặc gán ca mặc định để theo dõi đi làm.</p>
                ) : (
                  <>
                    <p className="mt-3 flex items-baseline gap-2 tabular-nums">
                      <span className="text-[44px] leading-none font-extrabold tracking-tight">{att.present}</span>
                      <span className="text-[15px] text-[#5b4a3b]">trên {att.expected} người có ca đã chấm</span>
                    </p>
                    <div className="mt-4 h-2.5 rounded-full bg-[#f1e9df] overflow-hidden" role="img" aria-label={`${att.percent ?? 0}% đã chấm công`}>
                      <div className="h-full rounded-full bg-[#1a0f07]" style={{ width: `${Math.min(100, att.percent ?? 0)}%` }} />
                    </div>
                  </>
                )}
                <dl className="mt-auto pt-5 grid grid-cols-3 gap-4 tabular-nums">
                  {[
                    ['Đang trong ca', d.onShiftNow, false],
                    ['Đi muộn', d.lateToday, d.lateToday > 0],
                    ['Chưa chấm', Math.max(0, att.expected - att.present), false],
                  ].map(([label, n, bad]) => (
                    <div key={String(label)}>
                      <dt className="text-xs text-[#7a6656]">{label}</dt>
                      <dd className={`text-xl font-extrabold ${bad ? 'text-[#8c1d16]' : ''}`}>{n}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className={`${cardCls} lg:col-span-2`}>
                <h3 className="text-sm font-bold px-5 pt-5 pb-3">Cần xử lý</h3>
                {d.pendingRequests > 0 && (
                  <Todo
                    title={`${d.pendingRequests} đơn chờ duyệt`}
                    detail={Object.entries(d.pendingByType)
                      .map(([k, n]) => `${REQUEST_TYPE_LABELS[k as RequestType] || k}: ${n}`)
                      .join(' · ')}
                    onClick={go('hr-requests')}
                  />
                )}
                {d.contractsExpiring.length > 0 && (
                  <Todo title={`${d.contractsExpiring.length} hợp đồng cần xử lý`} detail="Sắp hết hạn trong 30 ngày hoặc đã quá hạn" onClick={go('hr-contracts')} />
                )}
                {payrollOpen && d.lastPayroll && (
                  <Todo
                    title={d.lastPayroll.status === 'draft' ? `Bảng lương ${monthLabel(d.lastPayroll.month)} chưa công bố` : `Bảng lương ${monthLabel(d.lastPayroll.month)} chưa chi`}
                    detail={d.lastPayroll.total === null ? undefined : `${fmtMoney(d.lastPayroll.total)} đ`}
                    onClick={go('hr-payroll')}
                  />
                )}
                {nothingToDo && <p className="px-5 pb-5 text-[13px] text-[#5b4a3b]">Không có đơn chờ duyệt, hợp đồng sắp hết hạn hay bảng lương dở dang.</p>}
              </section>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi label="Nhân viên" value={d.totalEmployees} hint={`${d.attendanceEnabled} người đang chấm công`} onClick={go('hr-employees')} />
              <Kpi label="Vào làm tháng này" value={d.newHires} onClick={go('hr-employees')} />
              <Kpi label="Nghỉ việc tháng này" value={d.leavers} onClick={go('hr-employees')} />
              <Kpi
                label="Bảng lương gần nhất"
                value={d.lastPayroll ? monthLabel(d.lastPayroll.month) : 'Chưa có'}
                hint={d.lastPayroll ? `${PAYROLL_STATUS[d.lastPayroll.status]}${d.lastPayroll.total === null ? '' : ` · ${fmtMoney(d.lastPayroll.total)} đ`}` : undefined}
                onClick={go('hr-payroll')}
              />
            </div>

            {(d.birthdays.length > 0 || d.contractsExpiring.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                {d.contractsExpiring.length > 0 && (
                  <section className={cardCls}>
                    <h3 className="text-sm font-bold px-5 pt-4 pb-3">Hợp đồng cần xử lý</h3>
                    {d.contractsExpiring.map((c) => (
                      <div key={`${c.UserId}-${c.ContractEnd}`} className="px-5 py-2.5 border-t border-[#f1e9df] flex items-center justify-between gap-3 text-[13px]">
                        <span className="min-w-0 truncate">
                          <b>{c.Name}</b>
                          {c.ContractNo && <span className="text-[#7a6656]"> · {c.ContractNo}</span>}
                        </span>
                        <span className="tabular-nums font-semibold text-[#8c1d16]">{c.ContractEnd < d.today ? 'Quá hạn ' : ''}
                          {dmy(c.ContractEnd)}
                        </span>
                      </div>
                    ))}
                  </section>
                )}
                {d.birthdays.length > 0 && (
                  <section className={cardCls}>
                    <h3 className="text-sm font-bold px-5 pt-4 pb-3">Sinh nhật tháng {now.getMonth() + 1}</h3>
                    {d.birthdays.map((b) => {
                      const isToday = b.Birthday.slice(5) === d.today.slice(5);
                      return (
                        <div key={b.UserId} className={`px-5 py-2.5 border-t border-[#f1e9df] flex items-center justify-between gap-3 text-[13px] ${isToday ? 'bg-[#ffe7c7]' : ''}`}>
                          <span className="min-w-0 truncate">
                            <b>{b.Name}</b>
                            {b.Department && <span className="text-[#7a6656]"> · {b.Department}</span>}
                          </span>
                          <span className="tabular-nums font-semibold">{isToday ? 'Hôm nay' : `${b.Birthday.slice(8)}/${b.Birthday.slice(5, 7)}`}</span>
                        </div>
                      );
                    })}
                  </section>
                )}
              </div>
            )}
          </>
        )}

        <nav aria-label="Lối tắt" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {shortcuts.map((a) => (
            <button
              key={a.page}
              type="button"
              onClick={() => setActivePage(a.page)}
              className="h-11 px-4 rounded-xl border border-[#ddd0c1] text-[13px] font-semibold flex items-center gap-2.5 hover:bg-white text-left"
            >
              <Icon name={a.icon} size={16} /> <span className="truncate">{a.title}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
