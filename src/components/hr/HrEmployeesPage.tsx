'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  rowIconBtnDanger,
  labelCls,
  pageCls,
  rowIconBtn,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { roleLabel } from '@/lib/constants';
import { fmtDate } from '@/lib/utils';
import DateInput from '@/components/shared/DateInput';
import {
  Allowance,
  DEPARTMENT_SUGGESTIONS,
  EMPLOYMENT_LABELS,
  EmployeeSalary,
  EmploymentType,
  HrEmployee,
  HrEmployeeProfile,
  HrLocation,
  HrShift,
  LeaveBalance,
  SALARY_TYPE_LABELS,
  SalaryType,
  shiftLabel,
} from './hrTypes';

type Emp = HrEmployee & Partial<HrEmployeeProfile>;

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
  } | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'enabled' | 'none'>('all');
  const [dept, setDept] = useState('');
  const [edit, setEdit] = useState<Emp | null>(null);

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
      if (filter === 'enabled' && !e.Enabled) return false;
      if (filter === 'none' && e.Enabled) return false;
      if (dept && e.Department !== dept) return false;
      if (s && !stripVn(`${e.Name} ${e.Username} ${e.EmployeeCode} ${e.Phone}`).includes(s)) return false;
      return true;
    });
  }, [data, q, filter, dept]);

  const all = data?.employees || [];
  const enabled = all.filter((e) => e.Enabled);

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          <button className={btnSecondary} onClick={load}>
            <Icon name="refresh" /> Nạp lại
          </button>
          <span className="text-[11px] text-slate-500">Nhân viên = tài khoản đăng nhập. Thêm người mới ở Quản trị → Người dùng.</span>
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

      <KpiGrid cols={4}>
        <Kpi label="Tài khoản" value={all.length} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Kpi label="Đang chấm công" value={enabled.length} tone="text-emerald-700" active={filter === 'enabled'} onClick={() => setFilter('enabled')} />
        <Kpi label="Chưa bật chấm công" value={all.length - enabled.length} active={filter === 'none'} onClick={() => setFilter('none')} />
        <Kpi label="Part-time" value={enabled.filter((e) => e.EmploymentType === 'parttime').length} hint="trong số đang chấm công" />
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
                <th className={thCls}>Ngày vào làm</th>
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
                <tr key={e.UserId} className="hover:bg-slate-50" onDoubleClick={() => canEdit && setEdit(e)}>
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
                  <td className={tdCls}>{e.StartDate ? fmtDate(e.StartDate) : ''}</td>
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
                  <td className={`${tdCls} text-right`}>
                    {canEdit && (
                      <button className={rowIconBtn} title="Thiết lập chấm công" onClick={() => setEdit(e)}>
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

      {edit && data && (
        <EmployeeModal
          value={edit}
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
      )}
    </div>
  );
}

function EmployeeModal({
  value,
  shifts,
  locations,
  departments,
  canSeeSalary,
  canSalary,
  onClose,
  onSaved,
}: {
  value: Emp;
  shifts: HrShift[];
  locations: HrLocation[];
  departments: string[];
  canSeeSalary: boolean;
  canSalary: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [tab, setTab] = useState<'work' | 'profile' | 'salary'>('work');
  const [f, setF] = useState<Emp>({
    ...value,
    Enabled: value.Configured ? value.Enabled : true,
  });
  const [saving, setSaving] = useState(false);
  const [leave, setLeave] = useState<LeaveBalance | null>(null);
  const set = <K extends keyof Emp>(k: K, v: Emp[K]) => setF((p) => ({ ...p, [k]: v }));
  const sal: EmployeeSalary = f.Salary || {
    SalaryType: 'monthly',
    BaseSalary: 0,
    HourlyRate: 0,
    Allowances: [],
    InsuranceSalary: 0,
  };
  const setSal = (patch: Partial<EmployeeSalary>) => set('Salary', { ...sal, ...patch });
  const toggleShift = (id: number) => set('ShiftIds', f.ShiftIds.includes(id) ? f.ShiftIds.filter((x) => x !== id) : [...f.ShiftIds, id]);
  const toggleLoc = (id: number) => {
    const cur = f.LocationIds || [];
    set('LocationIds', cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };

  useEffect(() => {
    if (!value.Configured) return;
    api<{ balance: LeaveBalance }>(`/api/hr/employees?leave=${value.UserId}`)
      .then((r) => setLeave(r.balance))
      .catch(() => {});
  }, [api, value.UserId, value.Configured]);

  const save = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { ...f };
      if (!canSalary) delete body.Salary;
      await api('/api/hr/employees', { method: 'PUT', body });
      toast(`Đã lưu hồ sơ của ${f.Name}`);
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const text = (k: keyof HrEmployeeProfile | 'Phone', label: string, placeholder?: string) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input className={fieldCls} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value as never)} placeholder={placeholder} />
    </div>
  );
  const date = (k: keyof HrEmployeeProfile, label: string) => (
    <div>
      <label className={labelCls}>{label}</label>
      <DateInput className={fieldCls} value={String(f[k] ?? '')} onChange={(e) => set(k, (e.target.value || null) as never)} />
    </div>
  );
  const money = (v: number, onChange: (n: number) => void, disabled = !canSalary) => (
    <input
      className={`${fieldCls} text-right font-mono`}
      inputMode="numeric"
      disabled={disabled}
      value={v ? v.toLocaleString('vi-VN') : ''}
      onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
    />
  );

  const tabs: { id: typeof tab; label: string }[] = [
    { id: 'work', label: 'Chấm công' },
    { id: 'profile', label: 'Hồ sơ' },
    ...(canSeeSalary ? [{ id: 'salary' as const, label: 'Lương' }] : []),
  ];

  return (
    <Modal
      title={`Nhân viên — ${f.Name}`}
      subtitle={`${f.Username} · ${f.Position || roleLabel(f.Role)}`}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={save} disabled={saving}>
            <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
        </>
      }
    >
      <div className="p-5">
        <div className="flex gap-1 border-b border-slate-200 -mt-1 mb-3 text-xs">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 border-b-2 -mb-px ${tab === t.id ? 'border-[#c8773a] text-slate-900 font-semibold' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'work' && (
          <div className="space-y-3 text-xs">
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={f.Enabled} onChange={(e) => set('Enabled', e.target.checked)} className="accent-[#c8773a]" />
              Bật chấm công trên app (hiện ô Chấm công ở Dashboard)
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Mã nhân viên</label>
                <input className={fieldCls} value={f.EmployeeCode} onChange={(e) => set('EmployeeCode', e.target.value)} placeholder="NV001" />
              </div>
              <div>
                <label className={labelCls}>Bộ phận</label>
                <input className={fieldCls} list="hr-departments" value={f.Department} onChange={(e) => set('Department', e.target.value)} />
                <datalist id="hr-departments">
                  {departments.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className={labelCls}>Loại hợp đồng</label>
                <select className={fieldCls} value={f.EmploymentType} onChange={(e) => set('EmploymentType', e.target.value as EmploymentType)}>
                  {(Object.keys(EMPLOYMENT_LABELS) as EmploymentType[]).map((k) => (
                    <option key={k} value={k}>
                      {EMPLOYMENT_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Ngày vào làm</label>
                <DateInput className={fieldCls} value={f.StartDate || ''} onChange={(e) => set('StartDate', e.target.value || null)} />
              </div>
            </div>
            {f.Groups.length > 0 && <p className="text-[11px] text-slate-500">Tổ trong Công việc bếp: {f.Groups.join(', ')}</p>}

            <div>
              <label className={labelCls}>Ca làm việc mặc định * (nhiều ca → app tự chọn ca gần giờ chấm nhất; xếp ca theo ngày ở trang Xếp ca)</label>
              {shifts.length === 0 ? (
                <p className="text-rose-700">Chưa có ca nào — thêm ở trang Ca làm & Quy định.</p>
              ) : (
                <div className="grid grid-cols-2 gap-1 border border-slate-200 rounded-md p-2">
                  {shifts.map((s) => (
                    <label key={s.Id} className="flex items-center gap-2 px-1 py-0.5 hover:bg-slate-50 rounded">
                      <input type="checkbox" checked={f.ShiftIds.includes(s.Id)} onChange={() => toggleShift(s.Id)} className="accent-[#c8773a]" />
                      <span className="font-mono font-semibold w-12">{s.Code}</span>
                      <span className="truncate">{shiftLabel(s)}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className={labelCls}>Địa điểm được chấm</label>
              <label className="flex items-center gap-2 mb-1">
                <input
                  type="checkbox"
                  checked={f.LocationIds === null}
                  onChange={(e) => set('LocationIds', e.target.checked ? null : [])}
                  className="accent-[#c8773a]"
                />
                Mọi địa điểm đang dùng
              </label>
              {f.LocationIds !== null && (
                <div className="grid grid-cols-2 gap-1 border border-slate-200 rounded-md p-2">
                  {locations.map((l) => (
                    <label key={l.Id} className="flex items-center gap-2 px-1 py-0.5">
                      <input type="checkbox" checked={f.LocationIds!.includes(l.Id)} onChange={() => toggleLoc(l.Id)} className="accent-[#c8773a]" />
                      {l.Name}
                    </label>
                  ))}
                  {f.LocationIds.length === 0 && <p className="col-span-2 text-rose-700">Chưa chọn địa điểm → không chấm công được.</p>}
                </div>
              )}
            </div>

            <div>
              <label className={labelCls}>Ghi chú</label>
              <input className={fieldCls} value={f.Note} onChange={(e) => set('Note', e.target.value)} />
            </div>
            {leave && (
              <p className="text-[11px] text-slate-500 border-t border-slate-100 pt-2">
                Phép năm {leave.year}:{' '}
                {leave.eligible ? (
                  <>
                    được <b>{leave.entitlement}</b> ngày · đã nghỉ {leave.used} · chờ duyệt {leave.pending} · còn <b>{leave.remaining}</b> ({leave.note})
                  </>
                ) : (
                  leave.note
                )}
              </p>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              {date('Birthday', 'Ngày sinh (thưởng sinh nhật)')}
              <div>
                <label className={labelCls}>Giới tính</label>
                <select className={fieldCls} value={f.Gender || ''} onChange={(e) => set('Gender', e.target.value)}>
                  <option value="">—</option>
                  <option value="male">Nam</option>
                  <option value="female">Nữ</option>
                  <option value="other">Khác</option>
                </select>
              </div>
              {text('Phone', 'Số điện thoại')}
            </div>
            {text('Address', 'Địa chỉ')}
            <div className="grid grid-cols-3 gap-3">
              {text('IdNumber', 'Số CCCD')}
              {date('IdIssueDate', 'Ngày cấp')}
              {text('IdIssuePlace', 'Nơi cấp')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {text('TaxCode', 'Mã số thuế cá nhân')}
              {text('EmergencyName', 'Người liên hệ khẩn cấp')}
              {text('EmergencyPhone', 'SĐT khẩn cấp')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {text('BankName', 'Ngân hàng')}
              {text('BankAccount', 'Số tài khoản')}
              {text('BankHolder', 'Chủ tài khoản')}
            </div>
            <div className="grid grid-cols-4 gap-3">
              {text('ContractNo', 'Số hợp đồng')}
              {date('ContractStart', 'HĐ từ ngày')}
              {date('ContractEnd', 'HĐ đến ngày')}
              {date('EndDate', 'Ngày nghỉ việc')}
            </div>
            <p className="text-[11px] text-slate-500">
              Có ngày nghỉ việc → không tính lương các tháng sau ngày đó. Email: {f.Email || '—'} (sửa ở Quản trị → Người dùng).
            </p>
          </div>
        )}

        {tab === 'salary' && (
          <div className="space-y-3 text-xs">
            {!canSalary && <p className="text-[#a35f2c]">Chỉ xem — cần quyền Sửa ở Bảng lương để đổi mức lương.</p>}
            <div>
              <label className={labelCls}>Cách tính lương</label>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(SALARY_TYPE_LABELS) as SalaryType[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={!canSalary}
                    onClick={() => setSal({ SalaryType: k })}
                    className={`h-9 rounded border px-2 text-left ${sal.SalaryType === k ? 'border-[#c8773a] bg-[#fdf6ec] font-semibold' : 'border-slate-300'}`}
                  >
                    {SALARY_TYPE_LABELS[k]}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {sal.SalaryType === 'hourly' ? (
                <div>
                  <label className={labelCls}>Lương / giờ</label>
                  {money(sal.HourlyRate, (n) => setSal({ HourlyRate: n }))}
                </div>
              ) : (
                <div>
                  <label className={labelCls}>{sal.SalaryType === 'daily' ? 'Lương / ngày công' : 'Lương tháng (đủ công chuẩn)'}</label>
                  {money(sal.BaseSalary, (n) => setSal({ BaseSalary: n }))}
                </div>
              )}
              <div>
                <label className={labelCls}>Lương đóng bảo hiểm (0 = không đóng)</label>
                {money(sal.InsuranceSalary, (n) => setSal({ InsuranceSalary: n }))}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={labelCls}>Phụ cấp</label>
                {canSalary && (
                  <button
                    className="text-[11px] text-[#a35f2c] hover:underline"
                    onClick={() =>
                      setSal({
                        Allowances: [...sal.Allowances, { name: '', amount: 0, per: 'month' }],
                      })
                    }
                  >
                    + Thêm phụ cấp
                  </button>
                )}
              </div>
              {sal.Allowances.length === 0 && <p className="text-slate-400">Không có phụ cấp</p>}
              {sal.Allowances.map((a, i) => {
                const upd = (p: Partial<Allowance>) =>
                  setSal({
                    Allowances: sal.Allowances.map((x, j) => (j === i ? { ...x, ...p } : x)),
                  });
                return (
                  <div key={i} className="grid grid-cols-[1fr_140px_130px_28px] gap-2 mb-1.5">
                    <input
                      className={fieldCls}
                      disabled={!canSalary}
                      value={a.name}
                      placeholder="Ăn trưa, xăng xe..."
                      onChange={(e) => upd({ name: e.target.value })}
                    />
                    {money(a.amount, (n) => upd({ amount: n }))}
                    <select className={fieldCls} disabled={!canSalary} value={a.per} onChange={(e) => upd({ per: e.target.value as Allowance['per'] })}>
                      <option value="month">/ tháng</option>
                      <option value="day">/ ngày công</option>
                    </select>
                    {canSalary && (
                      <button
                        className={rowIconBtnDanger}
                        title="Bỏ"
                        onClick={() =>
                          setSal({
                            Allowances: sal.Allowances.filter((_, j) => j !== i),
                          })
                        }
                      >
                        <Icon name="trash" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500">
              Thưởng lễ / sinh nhật, phạt muộn / sớm, bảo hiểm tính theo Quy định chung (Ca làm & Quy định → Quy định công &amp; lương). Thưởng / tạm ứng riêng
              từng tháng nhập ở trang Bảng lương.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
