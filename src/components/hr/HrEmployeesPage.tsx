'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { btnIcon, inputCls, 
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
import { PayUnlockButton, usePayUnlocked } from './PayLock';
import HrStatusModal, { WorkStatusCell } from './HrStatusModal';
import HrEmployeeForm, { Emp } from './HrEmployeeForm';


const FEATURE = 'Menu_HR';

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

export default function HrEmployeesPage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const payOn = usePayUnlocked();
  const canEdit = hasPermission(FEATURE, 'edit');
  const [data, setData] = useState<{
    employees: Emp[];
    shifts: HrShift[];
    locations: HrLocation[];
    canSalary?: boolean;
    canSeeSalary?: boolean;
    canCreate?: boolean;
    canEditUsername?: boolean;
  } | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'resigned' | 'enabled' | 'none' | 'notstaff'>('active');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [marking, setMarking] = useState(false);
  const [statusOf, setStatusOf] = useState<Emp | null>(null);
  const [dept, setDept] = useState('');
  const [shiftF, setShiftF] = useState('');
  const [grp, setGrp] = useState('');
  const [edit, setEdit] = useState<Emp | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api('/api/hr/employees'));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  // Mở khoá phần lương → tải lại để có mức lương; khoá lại → tải lại để bỏ số cũ khỏi bộ nhớ
  useEffect(() => {
    load();
  }, [load, payOn]);

  const shiftById = useMemo(() => new Map((data?.shifts || []).map((s) => [s.Id, s])), [data]);
  const locById = useMemo(() => new Map((data?.locations || []).map((l) => [l.Id, l])), [data]);
  const departments = useMemo(() => Array.from(new Set((data?.employees || []).map((e) => e.Department).filter(Boolean))).sort(), [data]);
  const groups = useMemo(() => Array.from(new Set((data?.employees || []).flatMap((e) => e.Groups || []))).sort((a, b) => a.localeCompare(b, 'vi')), [data]);
  /** Có ca mặc định đang dùng (ca đã ngừng dùng không tính). */
  const hasShift = useCallback((e: Emp) => e.ShiftIds.some((id) => shiftById.get(id)), [shiftById]);

  const rows = useMemo(() => {
    const s = stripVn(q.trim());
    return (data?.employees || []).filter((e) => {
      const resigned = workStatusOf(e) === 'resigned';
      if (filter === 'notstaff') {
        if (!e.NotStaff) return false;
      } else if (filter !== 'all' && e.NotStaff) return false;
      if (filter === 'active' && resigned) return false;
      if (filter === 'resigned' && !resigned) return false;
      if (filter === 'enabled' && !e.Enabled) return false;
      if (filter === 'none' && e.Enabled) return false;
      if (dept && e.Department !== dept) return false;
      if (grp && !(e.Groups || []).includes(grp)) return false;
      if (shiftF === 'assigned' && !hasShift(e)) return false;
      if (shiftF === 'unassigned' && hasShift(e)) return false;
      if (shiftF.startsWith('s:') && !e.ShiftIds.includes(Number(shiftF.slice(2)))) return false;
      if (s && !stripVn(`${e.Name} ${e.Username} ${e.EmployeeCode} ${e.Phone}`).includes(s)) return false;
      return true;
    });
  }, [data, q, filter, dept, grp, shiftF, hasShift]);

  const everyone = data?.employees || [];
  const all = everyone.filter((e) => !e.NotStaff);
  const notStaffCount = everyone.length - all.length;
  const enabled = all.filter((e) => e.Enabled);
  const resignedCount = all.filter((e) => workStatusOf(e) === 'resigned').length;

  const togglePick = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allShownPicked = rows.length > 0 && rows.every((e) => picked.has(e.UserId));

  const markNotStaff = async (ids: number[], value: boolean) => {
    if (!ids.length) return;
    if (
      value &&
      !window.confirm(
        `Đánh dấu ${ids.length} tài khoản là KHÔNG phải nhân sự?\n\nCác tài khoản này sẽ không còn trong bảng công, bảng lương, xếp ca, gắn mã chấm công và không chấm công được. Dữ liệu cũ giữ nguyên, bỏ đánh dấu là trở lại như cũ.`
      )
    )
      return;
    setMarking(true);
    try {
      const r = await api<{ changed: number }>('/api/hr/employees', { method: 'PATCH', body: { action: 'not_staff', userIds: ids, value } });
      toast(value ? `Đã đánh dấu ${r.changed} tài khoản không phải nhân sự` : `Đã đưa ${r.changed} tài khoản về danh sách nhân sự`);
      setPicked(new Set());
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setMarking(false);
    }
  };
  const pickedIds = Array.from(picked);
  const pickedNotStaff = everyone.filter((e) => picked.has(e.UserId) && e.NotStaff).length;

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
        canEditUsername={!!data.canEditUsername}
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
          <button className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
          {data?.canSeeSalary && !payOn && <PayUnlockButton />}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select className={`${inputCls} max-w-[12rem]`} value={shiftF} onChange={(e) => setShiftF(e.target.value)} title="Lọc theo ca mặc định">
            <option value="">Mọi tình trạng ca</option>
            <option value="assigned">Đã gán ca ({all.filter(hasShift).length})</option>
            <option value="unassigned">Chưa gán ca ({all.filter((e) => !hasShift(e)).length})</option>
            {(data?.shifts || []).map((x) => (
              <option key={x.Id} value={`s:${x.Id}`}>
                Ca {x.Code} · {x.Name}
              </option>
            ))}
          </select>
          {groups.length > 0 && (
            <select className={`${inputCls} max-w-[11rem]`} value={grp} onChange={(e) => setGrp(e.target.value)}>
              <option value="">Mọi tổ / nhóm</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          )}
          <select className={`${inputCls} max-w-[11rem]`} value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Mọi bộ phận</option>
            {departments.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm tên, mã NV, SĐT" />
        </div>
      </div>

      <KpiGrid cols={6}>
        <Kpi label="Tài khoản" value={everyone.length} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Kpi label="Đang làm việc" value={all.length - resignedCount} active={filter === 'active'} onClick={() => setFilter('active')} />
        <Kpi label="Đã nghỉ việc" value={resignedCount} active={filter === 'resigned'} onClick={() => setFilter('resigned')} />
        <Kpi label="Đang chấm công" value={enabled.length} active={filter === 'enabled'} onClick={() => setFilter('enabled')} />
        <Kpi label="Chưa bật chấm công" value={all.length - enabled.length} active={filter === 'none'} onClick={() => setFilter('none')} />
        <Kpi
          label="Không phải nhân sự"
          value={notStaffCount}
          hint="Tài khoản máy chung"
          active={filter === 'notstaff'}
          onClick={() => setFilter('notstaff')}
        />
      </KpiGrid>

      {canEdit && picked.size > 0 && (
        <div className="px-4 py-2 border-b border-slate-200 bg-[#fdf6ec] flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700">Đã chọn {picked.size} tài khoản</span>
          {pickedNotStaff < picked.size && (
            <button className={btnSecondary} disabled={marking} onClick={() => markNotStaff(pickedIds, true)}>
              <Icon name="monitor" /> Không phải nhân sự
            </button>
          )}
          {pickedNotStaff > 0 && (
            <button className={btnSecondary} disabled={marking} onClick={() => markNotStaff(pickedIds, false)}>
              <Icon name="user" /> Là nhân sự
            </button>
          )}
          <button className={btnSecondary} onClick={() => setPicked(new Set())}>
            Bỏ chọn
          </button>
        </div>
      )}

      <div className="flex-1 overflow-auto bg-white">
        {!data ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : (
          <table className="w-full min-w-[56rem] text-[13px]">
            <thead className={theadCls}>
              <tr className="text-left">
                {canEdit && (
                  <th className={`${thCls} w-8`}>
                    <input
                      type="checkbox"
                      title="Chọn tất cả đang hiện"
                      checked={allShownPicked}
                      onChange={() =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          for (const e of rows) {
                            if (allShownPicked) next.delete(e.UserId);
                            else next.add(e.UserId);
                          }
                          return next;
                        })
                      }
                    />
                  </th>
                )}
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Mã NV</th>
                <th className={thCls}>Bộ phận / Tổ</th>
                <th className={thCls}>Loại</th>
                <th className={thCls}>Ca làm việc</th>
                <th className={thCls}>Địa điểm chấm</th>
                <th className={thCls}>Trạng thái làm việc</th>
                {data.canSeeSalary && payOn && <th className={`${thCls} text-right`}>Lương</th>}
                <th className={thCls}>Chấm công</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-slate-500">
                    Không có nhân viên phù hợp
                  </td>
                </tr>
              )}
              {rows.map((e) => (
                <tr
                  key={e.UserId}
                  className={`hover:bg-slate-50 ${workStatusOf(e) === 'resigned' || e.NotStaff ? 'opacity-60' : ''}`}
                  onDoubleClick={() => canEdit && setEdit(e)}
                >
                  {canEdit && (
                    <td className={tdCls} onDoubleClick={(ev) => ev.stopPropagation()}>
                      <input type="checkbox" checked={picked.has(e.UserId)} onChange={() => togglePick(e.UserId)} />
                    </td>
                  )}
                  <td className={tdCls}>
                    <div className="font-semibold text-slate-900">{e.Name}</div>
                    <div className="text-xs text-slate-500">
                      {e.Username} · {e.Position || roleLabel(e.Role)}
                    </div>
                  </td>
                  <td className={`${tdCls} tabular-nums`}>{e.EmployeeCode}</td>
                  <td className={tdCls}>
                    {e.Department && <div>{e.Department}</div>}
                    {e.Groups.length > 0 && <div className="text-xs text-slate-500">Tổ: {e.Groups.join(', ')}</div>}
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
                  {data.canSeeSalary && payOn && (
                    <td className={`${tdCls} text-right tabular-nums`}>
                      {e.Configured && e.Salary ? (
                        <>
                          {fmtMoney(e.Salary.SalaryType === 'hourly' ? e.Salary.HourlyRate : e.Salary.BaseSalary)}
                          <div className="text-xs text-slate-500">
                            {e.Salary.SalaryType === 'hourly' ? '/ giờ' : e.Salary.SalaryType === 'daily' ? '/ ngày' : '/ tháng'}
                          </div>
                        </>
                      ) : (
                        ''
                      )}
                    </td>
                  )}
                  <td className={tdCls}>
                    {e.NotStaff ? (
                      <Badge>Không phải nhân sự</Badge>
                    ) : e.Enabled ? (
                      <Badge tone="green">Đang bật</Badge>
                    ) : e.Configured ? (
                      <Badge>Đã tắt</Badge>
                    ) : (
                      <span className="text-slate-500">Chưa thiết lập</span>
                    )}
                  </td>
                  <td className={`${tdCls} text-right whitespace-nowrap`}>
                    {canEdit && e.Configured && (
                      <button className={rowIconBtn} title="Cập nhật trạng thái (đi làm / nghỉ việc)" onClick={() => setStatusOf(e)}>
                        <Icon name="calendar" />
                      </button>
                    )}
                    {canEdit && (
                      <button
                        className={rowIconBtn}
                        disabled={marking}
                        title={e.NotStaff ? 'Đưa về danh sách nhân sự' : 'Không phải nhân sự (tài khoản máy chung) — bỏ khỏi bảng công, bảng lương'}
                        onClick={() => markNotStaff([e.UserId], !e.NotStaff)}
                      >
                        <Icon name={e.NotStaff ? 'user' : 'monitor'} />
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
