'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  SearchInput,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  pageCls,
  rowIconBtn,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { roleLabel } from '@/lib/constants';
import { DEPARTMENT_SUGGESTIONS, EMPLOYMENT_LABELS, HrLocation, HrShift, shiftLabel, workStatusOf } from './hrTypes';
import HrStatusModal, { WorkStatusCell } from './HrStatusModal';
import HrEmployeeForm, { Emp } from './HrEmployeeForm';


const FEATURE = 'Menu_HR';

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

export default function HrEmployeesPage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission(FEATURE, 'edit');
  const [data, setData] = useState<{
    employees: Emp[];
    shifts: HrShift[];
    locations: HrLocation[];
    canSalary?: boolean;
    canSeeSalary?: boolean;
    canCreate?: boolean;
  } | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'resigned' | 'enabled' | 'none'>('active');
  const [statusOf, setStatusOf] = useState<Emp | null>(null);
  const [dept, setDept] = useState('');
  const [edit, setEdit] = useState<Emp | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api('/api/hr/employees'));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const shiftById = useMemo(() => new Map((data?.shifts || []).map((s) => [s.Id, s])), [data]);
  const locById = useMemo(() => new Map((data?.locations || []).map((l) => [l.Id, l])), [data]);
  const departments = useMemo(() => Array.from(new Set((data?.employees || []).map((e) => e.Department).filter(Boolean))).sort(), [data]);

  const rows = useMemo(() => {
    const s = stripVn(q.trim());
    return (data?.employees || []).filter((e) => {
      const resigned = workStatusOf(e) === 'resigned';
      if (filter === 'active' && resigned) return false;
      if (filter === 'resigned' && !resigned) return false;
      if (filter === 'enabled' && !e.Enabled) return false;
      if (filter === 'none' && e.Enabled) return false;
      if (dept && e.Department !== dept) return false;
      if (s && !stripVn(`${e.Name} ${e.Username} ${e.EmployeeCode} ${e.Phone}`).includes(s)) return false;
      return true;
    });
  }, [data, q, filter, dept]);

  const all = data?.employees || [];
  const enabled = all.filter((e) => e.Enabled);
  const resignedCount = all.filter((e) => workStatusOf(e) === 'resigned').length;

  if (edit && data) {
    return (
      <HrEmployeeForm
        key={edit === 'new' ? 'new' : edit.UserId}
        value={edit === 'new' ? null : edit}
        all={data.employees}
        shifts={data.shifts}
        locations={data.locations}
        departments={Array.from(new Set([...DEPARTMENT_SUGGESTIONS, ...departments]))}
        canSeeSalary={!!data.canSeeSalary}
        canSalary={!!data.canSalary}
        onClose={() => setEdit(null)}
        onSaved={() => {
          setEdit(null);
          load();
        }}
      />
    );
  }

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          {data?.canCreate && (
            <button className={btnPrimary} onClick={() => setEdit('new')}>
              <Icon name="plus" /> Thêm nhân viên
            </button>
          )}
          <button className={btnSecondary} onClick={load}>
            <Icon name="refresh" /> Nạp lại
          </button>
          <span className="text-[11px] text-slate-500">Mỗi nhân viên có 1 tài khoản đăng nhập (web + app).</span>
        </div>
        <div className="flex items-center gap-2">
          <select className={fieldCls} value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Mọi bộ phận</option>
            {departments.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm tên, mã NV, SĐT" />
        </div>
      </div>

      <KpiGrid cols={5}>
        <Kpi label="Tài khoản" value={all.length} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Kpi label="Đang làm việc" value={all.length - resignedCount} tone="text-emerald-700" active={filter === 'active'} onClick={() => setFilter('active')} />
        <Kpi label="Đã nghỉ việc" value={resignedCount} active={filter === 'resigned'} onClick={() => setFilter('resigned')} />
        <Kpi label="Đang chấm công" value={enabled.length} tone="text-emerald-700" active={filter === 'enabled'} onClick={() => setFilter('enabled')} />
        <Kpi label="Chưa bật chấm công" value={all.length - enabled.length} active={filter === 'none'} onClick={() => setFilter('none')} />
      </KpiGrid>

      <div className="flex-1 overflow-auto bg-white">
        {!data ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className={theadCls}>
              <tr className="text-left">
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Mã NV</th>
                <th className={thCls}>Bộ phận / Tổ</th>
                <th className={thCls}>Loại</th>
                <th className={thCls}>Ca làm việc</th>
                <th className={thCls}>Địa điểm chấm</th>
                <th className={thCls}>Trạng thái làm việc</th>
                {data.canSeeSalary && <th className={`${thCls} text-right`}>Lương</th>}
                <th className={thCls}>Chấm công</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-slate-400">
                    Không có nhân viên phù hợp
                  </td>
                </tr>
              )}
              {rows.map((e) => (
                <tr key={e.UserId} className={`hover:bg-slate-50 ${workStatusOf(e) === 'resigned' ? 'opacity-60' : ''}`} onDoubleClick={() => canEdit && setEdit(e)}>
                  <td className={tdCls}>
                    <div className="font-semibold text-slate-900">{e.Name}</div>
                    <div className="text-[11px] text-slate-500">
                      {e.Username} · {e.Position || roleLabel(e.Role)}
                    </div>
                  </td>
                  <td className={`${tdCls} font-mono`}>{e.EmployeeCode}</td>
                  <td className={tdCls}>
                    <div>{e.Department || <span className="text-slate-400">—</span>}</div>
                    {e.Groups.length > 0 && <div className="text-[11px] text-slate-500">Tổ: {e.Groups.join(', ')}</div>}
                  </td>
                  <td className={tdCls}>{e.Configured ? EMPLOYMENT_LABELS[e.EmploymentType] : ''}</td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1">
                      {e.ShiftIds.map((id) => {
                        const s = shiftById.get(id);
                        return (
                          <Badge key={id} tone={s ? 'amber' : 'neutral'} title={s ? shiftLabel(s) : 'Ca đã ngừng dùng'}>
                            {s ? s.Code : `#${id}`}
                          </Badge>
                        );
                      })}
                    </div>
                  </td>
                  <td className={tdCls}>
                    {!e.Configured ? '' : e.LocationIds === null ? 'Mọi địa điểm' : e.LocationIds.map((id) => locById.get(id)?.Name || `#${id}`).join(', ')}
                  </td>
                  <td className={tdCls}>{e.Configured ? <WorkStatusCell e={e} /> : ''}</td>
                  {data.canSeeSalary && (
                    <td className={`${tdCls} text-right font-mono`}>
                      {e.Configured && e.Salary ? (
                        <>
                          {fmtMoney(e.Salary.SalaryType === 'hourly' ? e.Salary.HourlyRate : e.Salary.BaseSalary)}
                          <div className="text-[10px] text-slate-400 font-sans">
                            {e.Salary.SalaryType === 'hourly' ? '/ giờ' : e.Salary.SalaryType === 'daily' ? '/ ngày' : '/ tháng'}
                          </div>
                        </>
                      ) : (
                        ''
                      )}
                    </td>
                  )}
                  <td className={tdCls}>
                    {e.Enabled ? (
                      <Badge tone="green">Đang bật</Badge>
                    ) : e.Configured ? (
                      <Badge>Đã tắt</Badge>
                    ) : (
                      <span className="text-slate-400">Chưa thiết lập</span>
                    )}
                  </td>
                  <td className={`${tdCls} text-right whitespace-nowrap`}>
                    {canEdit && e.Configured && (
                      <button className={rowIconBtn} title="Cập nhật trạng thái (đi làm / nghỉ việc)" onClick={() => setStatusOf(e)}>
                        <Icon name="calendar" />
                      </button>
                    )}
                    {canEdit && (
                      <button className={rowIconBtn} title="Sửa hồ sơ" onClick={() => setEdit(e)}>
                        <Icon name="edit" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {statusOf && (
        <HrStatusModal
          emp={statusOf}
          onClose={() => setStatusOf(null)}
          onSaved={() => {
            setStatusOf(null);
            load();
          }}
        />
      )}
    </div>
  );
}
