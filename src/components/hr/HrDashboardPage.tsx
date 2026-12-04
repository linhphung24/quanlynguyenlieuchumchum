'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, IconName, Spinner, btnSecondary, fmtMoney } from '@/components/shared/ui';
import type { PageName } from '@/types';
import { REQUEST_TYPE_LABELS, RequestType, monthLabel } from './hrTypes';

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
    total: number;
  } | null;
}

/** Màu nhấn từng ô (nền nhạt + icon đậm, không gradient). */
const TONES = {
  orange: 'bg-[#fdf6ec] text-[#c8773a]',
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
  slate: 'bg-slate-100 text-slate-600',
  teal: 'bg-teal-50 text-teal-700',
} as const;
type Tone = keyof typeof TONES;

const APPS: {
  page: PageName;
  title: string;
  desc: string;
  icon: IconName;
  tone: Tone;
}[] = [
  {
    page: 'hr-attendance',
    title: 'Chấm công',
    desc: 'Ai đang trong ca, lượt chấm vào / ra (GPS, Wi-Fi, QR, selfie), đi muộn / về sớm',
    icon: 'clock',
    tone: 'orange',
  },
  {
    page: 'hr-payroll',
    title: 'Tính lương',
    desc: 'Tính lương từ bảng công, phụ cấp, thưởng, khấu trừ, phiếu lương trên app và chi lương',
    icon: 'wallet',
    tone: 'green',
  },
  {
    page: 'hr-requests',
    title: 'Đơn từ',
    desc: 'Duyệt đơn nghỉ phép, công tác, đi muộn / về sớm, quên chấm công, đổi ca, làm thêm',
    icon: 'clipboard',
    tone: 'amber',
  },
  {
    page: 'hr-schedule',
    title: 'Xếp ca',
    desc: 'Lịch làm theo tuần cho hành chính, xưởng, bán hàng, part-time — chép tuần trước',
    icon: 'grid',
    tone: 'teal',
  },
  {
    page: 'hr-timesheet',
    title: 'Bảng công',
    desc: 'Bảng công tháng: công, giờ, phép, lễ, muộn / sớm, vắng — khoá và xuất Excel',
    icon: 'list',
    tone: 'slate',
  },
  {
    page: 'hr-employees',
    title: 'Hồ sơ nhân sự',
    desc: 'Hồ sơ, hợp đồng, ngân hàng, ca mặc định, địa điểm chấm và mức lương',
    icon: 'users',
    tone: 'rose',
  },
  {
    page: 'hr-settings',
    title: 'Ca làm & Quy định',
    desc: 'Ca làm việc, địa điểm chấm, ngày lễ, phạt muộn, thưởng, phép năm, làm tròn giờ',
    icon: 'settings',
    tone: 'slate',
  },
  {
    page: 'chat-tasks',
    title: 'Công việc bếp',
    desc: 'Giao việc theo tổ, theo dõi tiến độ — người đang trong ca được ưu tiên',
    icon: 'flow',
    tone: 'orange',
  },
];

const PAYROLL_STATUS = {
  draft: 'Bản nháp',
  published: 'Đã công bố',
  paid: 'Đã chi',
} as const;

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function StatCard({
  label,
  value,
  hint,
  icon,
  tone,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: IconName;
  tone: Tone;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="text-left bg-white rounded-xl border border-slate-200 px-4 py-4 flex items-start gap-3 hover:border-[#c8773a]/50 hover:shadow-sm transition disabled:hover:border-slate-200 disabled:hover:shadow-none disabled:cursor-default"
    >
      <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${TONES[tone]}`}>
        <Icon name={icon} size={20} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs text-slate-500">{label}</span>
        <span className="block text-2xl font-semibold text-slate-900 leading-tight mt-0.5">{value}</span>
        {hint && <span className="block text-[11px] text-slate-400 mt-0.5">{hint}</span>}
      </span>
    </button>
  );
}

export default function HrDashboardPage() {
  const { toast, setActivePage, canAccess } = useApp();
  const api = useChatApi();
  const now = useClock();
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
  const apps = APPS.filter((a) => canAccess(a.page));
  const thisMonth = now.getMonth() + 1;

  return (
    <div className="h-[calc(100vh-4rem)] overflow-auto bg-slate-50 text-slate-800">
      <div className="max-w-[1400px] mx-auto px-5 py-4 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900" style={{ fontFamily: 'var(--font-playfair, inherit)' }}>
              Bảng tổng quan
            </h1>
            <p className="text-xs text-slate-500">Nhân sự, chấm công, đơn từ và lương tập trung một chỗ</p>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold font-mono text-slate-900">{now.toLocaleTimeString('vi-VN', { hour12: false })}</div>
            <div className="text-xs text-slate-500">
              {now.toLocaleDateString('vi-VN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          </div>
        </div>

        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Tổng quan</h2>
            <button className={btnSecondary} onClick={load}>
              <Icon name="refresh" /> Nạp lại
            </button>
          </div>
          {!d ? (
            <div className="p-8 bg-white rounded-xl border border-slate-200">
              <Spinner />
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard
                label="Tổng nhân viên"
                value={d.totalEmployees}
                hint={`${d.attendanceEnabled} người đang chấm công`}
                icon="users"
                tone="orange"
                onClick={go('hr-employees')}
              />
              <StatCard
                label="Đơn từ đang chờ duyệt"
                value={d.pendingRequests}
                hint={
                  Object.entries(d.pendingByType)
                    .map(([k, n]) => `${REQUEST_TYPE_LABELS[k as RequestType] || k}: ${n}`)
                    .join(' · ') || 'Không có đơn chờ'
                }
                icon="clipboard"
                tone="amber"
                onClick={go('hr-requests')}
              />
              <StatCard
                label="Chấm công hôm nay"
                value={d.attendance.holiday ? 'Nghỉ lễ' : d.attendance.percent === null ? '—' : `${d.attendance.percent.toLocaleString('vi-VN')}%`}
                hint={
                  d.attendance.holiday ||
                  `${d.attendance.present}/${d.attendance.expected} người có ca đã chấm${d.lateToday ? ` · ${d.lateToday} đi muộn` : ''}`
                }
                icon="clock"
                tone="green"
                onClick={go('hr-attendance')}
              />
              <StatCard
                label="Hợp đồng sắp hết hạn"
                value={d.contractsExpiring.length}
                hint="trong 30 ngày tới"
                icon="calendar"
                tone={d.contractsExpiring.length ? 'rose' : 'slate'}
                onClick={go('hr-employees')}
              />
              <StatCard label="Nhân sự tiếp nhận tháng này" value={d.newHires} hint="theo ngày vào làm" icon="user" tone="green" onClick={go('hr-employees')} />
              <StatCard
                label="Nhân sự nghỉ việc tháng này"
                value={d.leavers}
                hint="theo ngày nghỉ việc"
                icon="logout"
                tone="rose"
                onClick={go('hr-employees')}
              />
              <StatCard label="Đang trong ca" value={d.onShiftNow} hint="đã chấm vào, chưa chấm ra" icon="check" tone="teal" onClick={go('hr-attendance')} />
              <StatCard
                label="Bảng lương gần nhất"
                value={d.lastPayroll ? monthLabel(d.lastPayroll.month) : '—'}
                hint={d.lastPayroll ? `${PAYROLL_STATUS[d.lastPayroll.status]} · ${fmtMoney(d.lastPayroll.total)} đ` : 'Chưa tính lương'}
                icon="wallet"
                tone="orange"
                onClick={go('hr-payroll')}
              />
            </div>
          )}
        </section>

        <section>
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Ứng dụng</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {apps.map((a) => (
              <button
                key={a.page}
                type="button"
                onClick={() => setActivePage(a.page)}
                className="group text-left bg-white rounded-xl border border-slate-200 p-4 min-h-[150px] flex flex-col hover:border-[#c8773a]/60 hover:shadow-md transition"
              >
                <span className="text-base font-semibold text-slate-900 group-hover:text-[#a35f2c]">{a.title}</span>
                <span className="text-xs text-slate-500 mt-1 leading-relaxed">{a.desc}</span>
                <span className={`mt-auto self-end w-14 h-14 rounded-2xl flex items-center justify-center ${TONES[a.tone]}`}>
                  <Icon name={a.icon} size={28} />
                </span>
              </button>
            ))}
          </div>
        </section>

        {d && (d.birthdays.length > 0 || d.contractsExpiring.length > 0) && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {d.birthdays.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200">
                <div className="px-4 py-2.5 border-b border-slate-100 text-xs font-semibold text-slate-700">Sinh nhật tháng {thisMonth}</div>
                <div className="divide-y divide-slate-100">
                  {d.birthdays.map((b) => (
                    <div key={b.UserId} className="px-4 py-2 flex items-center justify-between text-xs">
                      <span>
                        <span className="font-semibold text-slate-900">{b.Name}</span>
                        {b.Department && <span className="text-slate-400"> · {b.Department}</span>}
                      </span>
                      <span className={`font-mono ${b.Birthday.slice(5) === d.today.slice(5) ? 'text-[#c8773a] font-semibold' : 'text-slate-500'}`}>
                        {b.Birthday.slice(8)}/{b.Birthday.slice(5, 7)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {d.contractsExpiring.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200">
                <div className="px-4 py-2.5 border-b border-slate-100 text-xs font-semibold text-slate-700">Hợp đồng sắp hết hạn (30 ngày)</div>
                <div className="divide-y divide-slate-100">
                  {d.contractsExpiring.map((c) => (
                    <div key={c.UserId} className="px-4 py-2 flex items-center justify-between text-xs">
                      <span>
                        <span className="font-semibold text-slate-900">{c.Name}</span>
                        {c.ContractNo && <span className="text-slate-400"> · HĐ {c.ContractNo}</span>}
                      </span>
                      <span className="font-mono text-rose-700">
                        {c.ContractEnd.slice(8)}/{c.ContractEnd.slice(5, 7)}/{c.ContractEnd.slice(0, 4)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
