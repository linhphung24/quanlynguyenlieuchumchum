'use client';

/**
 * Hồ sơ nhân viên dạng nhiều bước (bố cục theo HappyTime: cột "Nhóm thông tin" bên trái + tiến độ hoàn thành,
 * mỗi nhóm 1 khung bên phải, nút Quay lại / Tiếp tục, Lưu ở đầu trang) — giao diện chung `shared/ui`.
 * Thêm mới = tạo tài khoản đăng nhập + hồ sơ (POST /api/hr/employees); sửa = PUT.
 */
import React, { useMemo, useRef, useState } from 'react';
import { findOverlap } from '@/lib/hr/shiftOverlap';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { btnIcon, Icon, IconName, Modal, Spinner, btnPrimary, btnSecondary, fieldCls, labelCls, rowIconBtnDanger, textareaCls } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
import { UNASSIGNED_ROLE, USER_ROLES, roleLabel } from '@/lib/constants';
import {
  HrAddress,
  HrCertificate,
  HrEmergencyContact,
  HrExperience,
  HrProfileExt,
  HrTraining,
  VN_PROVINCES,
  emptyProfile,
  formatAddress,
  normalizeProfile,
} from '@/lib/hr/profileShape';
import {
  Allowance,
  EMPLOYMENT_DESC,
  EMPLOYMENT_LABELS,
  EmployeeSalary,
  HrEmployee,
  HrEmployeeProfile,
  HrLocation,
  HrShift,
  LeaveBalance,
  SALARY_TYPE_LABELS,
  SalaryType,
  shiftLabel,
} from './hrTypes';
import { PayGate, PayPasswordModal, usePayUnlocked } from './PayLock';
import { ceilMoney, fmtDate } from '@/lib/utils';
import { VN_BANKS } from '@/lib/vietqr';

export type Emp = HrEmployee & HrEmployeeProfile;

const ETHNICITIES = ['Kinh', 'Tày', 'Thái', 'Mường', 'Hoa', 'Khmer', 'Nùng', "H'Mông", 'Dao', 'Gia Rai', 'Ê Đê', 'Chăm', 'Sán Dìu', 'Khác'];
const MARITAL = ['Độc thân', 'Đã kết hôn', 'Ly hôn', 'Goá'];
const EDU_LEVELS = ['Trung học cơ sở', 'Trung học phổ thông', 'Trung cấp', 'Cao đẳng', 'Đại học', 'Thạc sĩ', 'Tiến sĩ', 'Khác'];
const RELATIONS = ['Bố', 'Mẹ', 'Vợ', 'Chồng', 'Anh', 'Chị', 'Em', 'Con', 'Bạn', 'Khác'];
const BANKS = VN_BANKS.map((b) => b.name);
const PASSPORT_TYPES = ['Phổ thông', 'Công vụ', 'Ngoại giao'];
const WORK_CONDITIONS = ['Bình thường', 'Nặng nhọc, độc hại', 'Đặc biệt nặng nhọc, độc hại'];

type StepId = 'personal' | 'identity' | 'work' | 'education' | 'experience' | 'certificates' | 'bank' | 'insurance' | 'emergency' | 'account' | 'salary' | 'note';
const STEPS: { id: StepId; title: string; sub: string; icon: IconName }[] = [
  { id: 'personal', title: 'Thông tin cá nhân', sub: 'Hồ sơ & địa chỉ', icon: 'user' },
  { id: 'identity', title: 'Thông tin định danh', sub: 'CCCD, hộ chiếu, MST', icon: 'card' },
  { id: 'work', title: 'Thông tin công việc', sub: 'Vị trí, loại hình, hợp đồng', icon: 'building' },
  { id: 'education', title: 'Học vấn', sub: 'Cho phép thêm nhiều bằng cấp', icon: 'book' },
  { id: 'experience', title: 'Kinh nghiệm làm việc', sub: 'Cho phép thêm nhiều kinh nghiệm', icon: 'history' },
  { id: 'certificates', title: 'Chứng chỉ', sub: 'Chứng chỉ, giấy tờ kèm tệp', icon: 'star' },
  { id: 'bank', title: 'Thông tin ngân hàng', sub: 'Tài khoản nhận lương', icon: 'bank' },
  { id: 'insurance', title: 'Thông tin BHXH', sub: 'Mã BHXH & đăng ký KCB', icon: 'lock' },
  { id: 'emergency', title: 'Liên hệ khẩn cấp', sub: 'Cho phép thêm nhiều người', icon: 'phone' },
  { id: 'account', title: 'Tài khoản & chấm công', sub: 'Đăng nhập, ca, địa điểm', icon: 'key' },
  { id: 'salary', title: 'Lương & phụ cấp', sub: 'Mức lương, bảo hiểm', icon: 'wallet' },
  { id: 'note', title: 'Ghi chú', sub: 'Ghi chú nội bộ', icon: 'note' },
];

function blankEmployee(code: string): Emp {
  return {
    UserId: 0,
    Username: '',
    FullName: '',
    Name: '',
    Role: 'staff',
    Position: '',
    Phone: '',
    AvatarUrl: null,
    Configured: false,
    Enabled: true,
    EmployeeCode: code,
    Department: '',
    EmploymentType: 'probation',
    StartDate: new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10),
    ShiftIds: [],
    LocationIds: null,
    Note: '',
    Groups: [],
    UpdatedBy: null,
    UpdatedAt: null,
    Birthday: null,
    Email: '',
    Address: '',
    Gender: '',
    IdNumber: '',
    IdIssueDate: null,
    IdIssuePlace: '',
    TaxCode: '',
    BankName: '',
    BankAccount: '',
    BankHolder: '',
    EmergencyName: '',
    EmergencyPhone: '',
    ContractNo: '',
    ContractStart: null,
    ContractEnd: null,
    EndDate: null,
    Profile: emptyProfile(),
  };
}

/** Mã NV gợi ý: tiền tố phổ biến nhất + (số lớn nhất + 1), giữ độ dài số. */
export function suggestEmployeeCode(all: { EmployeeCode: string }[]): string {
  const stat = new Map<string, { max: number; width: number; n: number }>();
  for (const e of all) {
    const m = (e.EmployeeCode || '').trim().match(/^(\D*)(\d+)$/);
    if (!m) continue;
    const cur = stat.get(m[1]) || { max: 0, width: m[2].length, n: 0 };
    stat.set(m[1], { max: Math.max(cur.max, Number(m[2])), width: Math.max(cur.width, m[2].length), n: cur.n + 1 });
  }
  const best = Array.from(stat.entries()).sort((a, b) => b[1].n - a[1].n)[0];
  if (!best) return 'NV001';
  return best[0] + String(best[1].max + 1).padStart(best[1].width, '0');
}

/** Nội dung QR trên CCCD gắn chip: "số CCCD|số CMND cũ|họ tên|ddmmyyyy|giới tính|địa chỉ|ngày cấp ddmmyyyy". */
function parseCccdQr(text: string) {
  const p = text.trim().split('|');
  if (p.length < 6 || !/^\d{9,12}$/.test(p[0])) return null;
  const d = (s?: string) => (s && /^\d{8}$/.test(s) ? `${s.slice(4)}-${s.slice(2, 4)}-${s.slice(0, 2)}` : null);
  const g = (p[4] || '').toLowerCase();
  return {
    idNumber: p[0],
    fullName: p[2] || '',
    birthday: d(p[3]),
    gender: g.startsWith('nam') ? 'male' : g.startsWith('n') ? 'female' : '',
    address: p[5] || '',
    issueDate: d(p[6]),
  };
}

export default function HrEmployeeForm({
  value,
  all,
  shifts,
  locations,
  departments,
  canSeeSalary,
  canSalary,
  canEditUsername = false,
  onClose,
  onSaved,
}: {
  /** null = thêm mới. */
  value: Emp | null;
  all: Emp[];
  shifts: HrShift[];
  locations: HrLocation[];
  departments: string[];
  canSeeSalary: boolean;
  canSalary: boolean;
  /** Được đổi tên đăng nhập (quyền Sửa ở Quản trị → Người dùng). */
  canEditUsername?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast, user: me } = useApp();
  const api = useChatApi();
  const isNew = !value;
  const [f, setF] = useState<Emp>(() =>
    value ? { ...value, Enabled: value.Configured ? value.Enabled : true, Profile: normalizeProfile(value.Profile) } : blankEmployee(suggestEmployeeCode(all))
  );
  const [acc, setAcc] = useState({ Username: '', Password: '', Role: UNASSIGNED_ROLE as string });
  const steps = useMemo(() => STEPS.filter((s) => s.id !== 'salary' || canSeeSalary), [canSeeSalary]);
  const [stepIdx, setStepIdx] = useState(0);
  const step = steps[stepIdx];
  // Lương chỉ có khi đã mở khoá; chỉ gửi lên khi thực sự sửa (không gửi = máy chủ giữ nguyên mức cũ)
  const payOn = usePayUnlocked();
  const [salaryBase, setSalaryBase] = useState<string>(() => JSON.stringify(value?.Salary ?? null));
  const salaryReady = isNew || !!f.Salary;
  const [saving, setSaving] = useState(false);
  const [askPay, setAskPay] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [leave, setLeave] = useState<LeaveBalance | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof Emp>(k: K, v: Emp[K]) => setF((p) => ({ ...p, [k]: v }));
  const P = f.Profile;
  const setP = (patch: Partial<HrProfileExt>) => setF((p) => ({ ...p, Profile: { ...p.Profile, ...patch } }));

  React.useEffect(() => {
    if (!value?.Configured) return;
    api<{ balance: LeaveBalance }>(`/api/hr/employees?leave=${value.UserId}`)
      .then((r) => setLeave(r.balance))
      .catch(() => {});
  }, [api, value]);

  React.useEffect(() => {
    if (!payOn || !canSeeSalary || !value || salaryReady) return;
    api<{ salary: EmployeeSalary | null }>(`/api/hr/employees?salary=${value.UserId}`)
      .then((r) => {
        if (!r.salary) return;
        setSalaryBase(JSON.stringify(r.salary));
        setF((p) => (p.Salary ? p : { ...p, Salary: r.salary! }));
      })
      .catch((e) => toast((e as Error).message, 'error'));
  }, [api, toast, payOn, canSeeSalary, value, salaryReady]);

  const go = (i: number) => {
    setStepIdx(Math.max(0, Math.min(steps.length - 1, i)));
    bodyRef.current?.scrollTo({ top: 0 });
  };
  const goStep = (id: StepId) => go(steps.findIndex((s) => s.id === id));

  const upload = async (file: File, kind: 'image' | 'file') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', kind);
    return api<{ url: string; name: string }>('/api/hr/employees/upload', { method: 'POST', body: fd });
  };

  // ── Tiến độ hoàn thành ──
  const progress = useMemo(() => {
    const checks = [
      f.FullName, f.Birthday, f.Gender, f.Phone, f.Email, P.permanent.province || P.permanent.detail, P.ethnicity, f.AvatarUrl,
      f.IdNumber, f.IdIssueDate, f.IdIssuePlace, P.idFrontUrl, P.idBackUrl, f.TaxCode,
      f.EmployeeCode, f.StartDate, f.Position, f.Department, f.ContractNo,
      P.eduLevel, P.school, P.experiences.length, P.certificates.length,
      f.BankAccount, f.BankName,
      P.bhxhCode, P.emergency.length,
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [f, P]);

  /** `unlocked` = vừa nhập mật khẩu mở phần lương xong. */
  const save = async (unlocked = false) => {
    const fail = (msg: string, id: StepId) => {
      toast(msg, 'error');
      goStep(id);
    };
    if (!f.FullName.trim()) return fail('Nhập họ và tên', 'personal');
    if (!f.EmployeeCode.trim()) return fail('Nhập mã nhân viên', 'work');
    if (!f.StartDate) return fail('Chọn ngày gia nhập công ty', 'work');
    if (!f.Position.trim()) return fail('Nhập vị trí công việc', 'work');
    if (isNew) {
      if (!acc.Username.trim()) return fail('Nhập tên đăng nhập', 'account');
      if (acc.Password.length < 6) return fail('Mật khẩu tối thiểu 6 ký tự', 'account');
    }
    if (!isNew && !/^[A-Za-z0-9._@-]{3,50}$/.test(f.Username)) return fail('Tên đăng nhập 3–50 ký tự, chỉ gồm chữ không dấu, số và . _ @ -', 'account');
    if (f.Enabled && !f.ShiftIds.length) return fail('Chọn ít nhất 1 ca làm việc (hoặc tích "Không yêu cầu chấm công")', 'account');
    setSaving(true);
    try {
      const em = P.emergency[0];
      const body: Record<string, unknown> = {
        ...f,
        FullName: f.FullName.trim(),
        Address: formatAddress(P.permanent),
        EmergencyName: em?.name || '',
        EmergencyPhone: em?.phone || '',
      };
      if (!canSalary || !f.Salary || JSON.stringify(f.Salary) === salaryBase) delete body.Salary;
      else if (!payOn && !unlocked) {
        setSaving(false);
        setAskPay(true);
        return;
      }
      if (isNew) {
        body.Account = acc;
        await api('/api/hr/employees', { method: 'POST', body });
        toast(`Đã thêm nhân viên ${f.FullName}`);
      } else {
        await api('/api/hr/employees', { method: 'PUT', body });
        toast(`Đã lưu hồ sơ của ${f.FullName}`);
      }
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const applyScan = async (r: NonNullable<ReturnType<typeof parseCccdQr>>, front: File | null) => {
    setF((p) => ({
      ...p,
      IdNumber: r.idNumber,
      FullName: isNew || !p.FullName ? r.fullName : p.FullName,
      Birthday: r.birthday || p.Birthday,
      Gender: r.gender || p.Gender,
      IdIssueDate: r.issueDate || p.IdIssueDate,
      IdIssuePlace: p.IdIssuePlace || 'Cục Cảnh sát QLHC về TTXH',
      Profile: { ...p.Profile, permanent: { ...p.Profile.permanent, detail: r.address || p.Profile.permanent.detail } },
    }));
    if (front) {
      try {
        const u = await upload(front, 'image');
        setP({ idFrontUrl: u.url });
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    }
    toast('Đã điền thông tin từ CCCD — kiểm tra lại trước khi lưu');
  };

  // ───────────────────────── Ô nhập dùng chung ─────────────────────────
  const T = (label: string, val: string, on: (v: string) => void, o: { req?: boolean; ph?: string; list?: string; disabled?: boolean; type?: string } = {}) => (
    <div>
      <label className={labelCls}>
        {label}
        {o.req && <span className="text-rose-600"> *</span>}
      </label>
      <input className={fieldCls} type={o.type || 'text'} value={val} disabled={o.disabled} list={o.list} placeholder={o.ph ?? label} onChange={(e) => on(e.target.value)} />
    </div>
  );
  const D = (label: string, val: string | null, on: (v: string) => void, req = false) => (
    <div>
      <label className={labelCls}>
        {label}
        {req && <span className="text-rose-600"> *</span>}
      </label>
      <DateInput className={fieldCls} value={val || ''} onChange={(e) => on(e.target.value)} />
    </div>
  );
  const S = (label: string, val: string, on: (v: string) => void, opts: string[] | [string, string][], ph = 'Chọn') => (
    <div>
      <label className={labelCls}>{label}</label>
      <select className={fieldCls} value={val} onChange={(e) => on(e.target.value)}>
        <option value="">{ph}</option>
        {opts.map((o) => {
          const [v, l] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
    </div>
  );
  const addrBlock = (title: string, a: HrAddress, on: (a: HrAddress) => void, right?: React.ReactNode) => (
    <div className="rounded-lg bg-slate-50 border border-slate-200 p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="text-xs font-semibold text-slate-800">{title}</div>
        {right}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {T('Tỉnh / Thành phố', a.province, (v) => on({ ...a, province: v }), { list: 'hr-provinces', ph: 'Chọn hoặc gõ tỉnh / thành phố' })}
        {T('Phường / Xã', a.ward, (v) => on({ ...a, ward: v }))}
        {T('Số nhà, đường', a.detail, (v) => on({ ...a, detail: v }), { ph: 'Số nhà, ngõ / ngách, tên đường...' })}
      </div>
    </div>
  );

  // ───────────────────────── Nội dung từng bước ─────────────────────────
  const renderStep = () => {
    switch (step.id) {
      case 'personal':
        return (
          <Card icon="user" title="Thông tin cá nhân">
            <AvatarPicker url={f.AvatarUrl} name={f.FullName} onUpload={(file) => upload(file, 'image').then((u) => set('AvatarUrl', u.url))} onRemove={() => set('AvatarUrl', null)} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
              {T('Họ và tên', f.FullName, (v) => set('FullName', v), { req: true })}
              {T('Họ và tên (tiếng Anh)', P.englishName, (v) => setP({ englishName: v }))}
              {S('Giới tính', f.Gender, (v) => set('Gender', v), [['male', 'Nam'], ['female', 'Nữ'], ['other', 'Khác']])}
              {D('Ngày sinh', f.Birthday, (v) => set('Birthday', v || null))}
              {T('Nơi sinh', P.birthPlace, (v) => setP({ birthPlace: v }))}
              {T('Quốc tịch', P.nationality, (v) => setP({ nationality: v }))}
              {T('Dân tộc', P.ethnicity, (v) => setP({ ethnicity: v }), { list: 'hr-ethnicities', ph: 'Chọn dân tộc' })}
              {S('Tình trạng hôn nhân', P.marital, (v) => setP({ marital: v }), MARITAL)}
              {T('Số điện thoại', f.Phone, (v) => set('Phone', v), { type: 'tel' })}
              {T('Email công ty', P.companyEmail, (v) => setP({ companyEmail: v }), { type: 'email' })}
              {T('Số điện thoại cơ quan', P.workPhone, (v) => setP({ workPhone: v }), { type: 'tel' })}
              {T('Email cá nhân', f.Email, (v) => set('Email', v), { type: 'email' })}
            </div>
            {!isNew && value && f.FullName.trim() !== value.FullName && (
              <p className="text-xs text-amber-700 mt-2">
                Đổi họ tên: việc bếp đang giao, hội thoại chat đang phụ trách và thiết bị nhận thông báo của người này sẽ được chuyển sang tên mới khi lưu.
              </p>
            )}
            <div className="space-y-3 mt-4">
              {addrBlock('Địa chỉ thường trú', P.permanent, (a) => setP({ permanent: a }))}
              {addrBlock(
                'Địa chỉ tạm trú',
                P.temporary,
                (a) => setP({ temporary: a }),
                <button type="button" className="text-xs text-[#a35f2c] hover:underline flex items-center gap-1" onClick={() => setP({ temporary: { ...P.permanent } })}>
                  <Icon name="copy" size={12} /> Dùng địa chỉ thường trú
                </button>
              )}
            </div>
          </Card>
        );

      case 'identity':
        return (
          <Card
            icon="card"
            title="Thông tin định danh"
            right={
              <button className={btnSecondary} onClick={() => setScanOpen(true)}>
                <Icon name="scan" /> Quét CCCD
              </button>
            }
          >
            <SubTitle>Thông tin CCCD / CMND</SubTitle>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {T('Số CCCD / CMND', f.IdNumber, (v) => set('IdNumber', v))}
              {T('Nơi cấp', f.IdIssuePlace, (v) => set('IdIssuePlace', v))}
              {D('Ngày cấp', f.IdIssueDate, (v) => set('IdIssueDate', v || null))}
            </div>
            <label className={`${labelCls} mt-3`}>Ảnh CCCD / CMND (2 mặt)</label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <ImageDrop label="Ảnh CCCD / CMND (mặt trước)" url={P.idFrontUrl} onUpload={(file) => upload(file, 'image').then((u) => setP({ idFrontUrl: u.url }))} onRemove={() => setP({ idFrontUrl: '' })} />
              <ImageDrop label="Ảnh CCCD / CMND (mặt sau)" url={P.idBackUrl} onUpload={(file) => upload(file, 'image').then((u) => setP({ idBackUrl: u.url }))} onRemove={() => setP({ idBackUrl: '' })} />
            </div>

            <SubTitle className="mt-6">Thông tin hộ chiếu</SubTitle>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {S('Loại hộ chiếu', P.passportType, (v) => setP({ passportType: v }), PASSPORT_TYPES, 'Chọn loại hộ chiếu')}
              {T('Số hộ chiếu', P.passportNo, (v) => setP({ passportNo: v }))}
              {T('Nơi cấp hộ chiếu', P.passportPlace, (v) => setP({ passportPlace: v }))}
              {D('Ngày cấp hộ chiếu', P.passportIssue, (v) => setP({ passportIssue: v }))}
              {D('Ngày hết hạn hộ chiếu', P.passportExpiry, (v) => setP({ passportExpiry: v }))}
            </div>
            <label className={`${labelCls} mt-3`}>Ảnh hộ chiếu</label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <ImageDrop label="Ảnh hộ chiếu" url={P.passportUrl} onUpload={(file) => upload(file, 'image').then((u) => setP({ passportUrl: u.url }))} onRemove={() => setP({ passportUrl: '' })} />
            </div>

            <SubTitle className="mt-6">Mã số thuế cá nhân</SubTitle>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">{T('Mã số thuế cá nhân', f.TaxCode, (v) => set('TaxCode', v))}</div>
          </Card>
        );

      case 'work': {
        const managers = all.filter((e) => e.UserId !== f.UserId);
        return (
          <Card icon="building" title="Thông tin công việc">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>
                  Mã nhân viên<span className="text-rose-600"> *</span>
                </label>
                <div className="flex gap-1.5">
                  <input className={fieldCls} value={f.EmployeeCode} onChange={(e) => set('EmployeeCode', e.target.value)} />
                  <button type="button" className={btnIcon} title="Lấy mã gợi ý" onClick={() => set('EmployeeCode', suggestEmployeeCode(all))}>
                    <Icon name="refresh" />
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Gợi ý theo mã lớn nhất hiện có</p>
              </div>
              {D('Ngày tuyển dụng', P.recruitDate, (v) => setP({ recruitDate: v }))}
              {D('Ngày gia nhập công ty', f.StartDate, (v) => set('StartDate', v || null), true)}
              {D('Ngày tính thâm niên', P.seniorityDate, (v) => setP({ seniorityDate: v }))}
              {D('Ngày chính thức làm việc', P.officialDate, (v) => setP({ officialDate: v }))}
              {T('Vị trí công việc (chức vụ)', f.Position, (v) => set('Position', v), { req: true, ph: 'Thợ bánh, Thu ngân...' })}
              {T('Vị trí kiêm nhiệm', P.concurrentPosition, (v) => setP({ concurrentPosition: v }))}
              {T('Bộ phận', f.Department, (v) => set('Department', v), { list: 'hr-departments' })}
              {T('Chi nhánh làm việc', P.branch, (v) => setP({ branch: v }))}
              {S('Vùng lương tối thiểu', P.minWageRegion, (v) => setP({ minWageRegion: v }), [['1', 'Vùng I'], ['2', 'Vùng II'], ['3', 'Vùng III'], ['4', 'Vùng IV']])}
            </div>
            {f.Groups.length > 0 && <p className="text-xs text-slate-500 mt-2">Tổ trong Công việc bếp: {f.Groups.join(', ')}</p>}

            <label className={`${labelCls} mt-4`}>
              Loại hình nhân sự<span className="text-rose-600"> *</span>
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {EMPLOYMENT_DESC.map(([k, desc]) => {
                const on = f.EmploymentType === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => set('EmploymentType', k)}
                    className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${on ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-200 hover:border-slate-300 bg-white'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-semibold ${on ? 'text-[#a35f2c]' : 'text-slate-800'}`}>{EMPLOYMENT_LABELS[k]}</span>
                      {on && <span className="w-2 h-2 rounded-full bg-[#c8773a]" />}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 leading-snug">{desc}</div>
                  </button>
                );
              })}
            </div>

            <label className={`${labelCls} mt-4`}>Quản lý trực tiếp</label>
            <div className="flex flex-wrap items-center gap-4 text-[13px]">
              <label className="flex items-center gap-1.5">
                <input type="radio" className="accent-[#c8773a]" checked={P.managerUserId === null} onChange={() => setP({ managerUserId: null })} />
                Lấy theo cơ cấu tổ chức (trưởng tổ)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  className="accent-[#c8773a]"
                  checked={P.managerUserId !== null}
                  onChange={() => setP({ managerUserId: managers[0]?.UserId ?? null })}
                />
                Chọn quản lý
              </label>
              {P.managerUserId !== null && (
                <select className={`${fieldCls} max-w-xs`} value={P.managerUserId} onChange={(e) => setP({ managerUserId: Number(e.target.value) })}>
                  {managers.map((m) => (
                    <option key={m.UserId} value={m.UserId}>
                      {m.Name}
                      {m.Position ? ` — ${m.Position}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <SubTitle className="mt-6">Hợp đồng & nghỉ việc</SubTitle>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-3">
                <span className={labelCls}>Hợp đồng hiện tại</span>
                <p className="min-h-9 flex items-center text-[13px]">
                  {f.ContractStart
                    ? `${f.ContractNo || 'Chưa có số'} · từ ${fmtDate(f.ContractStart)}${f.ContractEnd ? ` đến ${fmtDate(f.ContractEnd)}` : ' · không thời hạn'}`
                    : 'Chưa có hợp đồng'}
                </p>
              </div>
              {D('Ngày nghỉ việc', f.EndDate, (v) => set('EndDate', v || null))}
            </div>
            <p className="text-xs text-slate-500 mt-2">Thêm, gia hạn hợp đồng ở trang Hợp đồng. Có ngày nghỉ việc thì không tính lương các tháng sau ngày đó.</p>
          </Card>
        );
      }

      case 'education':
        return (
          <>
            <Card icon="book" title="Trình độ học vấn cao nhất">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {S('Trình độ học vấn', P.eduLevel, (v) => setP({ eduLevel: v }), EDU_LEVELS)}
                {T('Năm tốt nghiệp', P.gradYear, (v) => setP({ gradYear: v.replace(/\D/g, '').slice(0, 4) }), { ph: 'VD: 2020' })}
                {T('Trường học', P.school, (v) => setP({ school: v }))}
                {T('Chuyên ngành', P.major, (v) => setP({ major: v }))}
              </div>
            </Card>
            <Card icon="list" title="Quá trình đào tạo" className="mt-4">
              <Repeat<HrTraining>
                items={P.trainings}
                onChange={(trainings) => setP({ trainings })}
                blank={{ school: '', major: '', from: '', to: '', desc: '' }}
                addLabel="Thêm thông tin học vấn"
                render={(x, up) => (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {T('Trường học', x.school, (v) => up({ school: v }))}
                      {T('Chuyên ngành', x.major, (v) => up({ major: v }))}
                    </div>
                    <Range label="Thời gian học" from={x.from} to={x.to} on={(from, to) => up({ from, to })} />
                    <Area label="Mô tả" value={x.desc} on={(v) => up({ desc: v })} />
                  </>
                )}
              />
            </Card>
          </>
        );

      case 'experience':
        return (
          <Card icon="history" title="Kinh nghiệm làm việc">
            <Repeat<HrExperience>
              items={P.experiences}
              onChange={(experiences) => setP({ experiences })}
              blank={{ position: '', company: '', from: '', to: '', desc: '' }}
              addLabel="Thêm kinh nghiệm làm việc"
              render={(x, up) => (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {T('Vị trí làm việc', x.position, (v) => up({ position: v }))}
                    {T('Công ty', x.company, (v) => up({ company: v }))}
                  </div>
                  <Range label="Thời gian làm" from={x.from} to={x.to} on={(from, to) => up({ from, to })} />
                  <Area label="Mô tả" value={x.desc} on={(v) => up({ desc: v })} />
                </>
              )}
            />
          </Card>
        );

      case 'certificates':
        return (
          <Card icon="star" title="Chứng chỉ">
            <Repeat<HrCertificate>
              items={P.certificates}
              onChange={(certificates) => setP({ certificates })}
              blank={{ name: '', number: '', from: '', to: '', note: '', links: [], files: [] }}
              addLabel="Thêm chứng chỉ"
              render={(x, up) => (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {T('Chứng chỉ', x.name, (v) => up({ name: v }), { ph: 'VD: Giấy khám sức khoẻ, Chứng nhận ATVSTP' })}
                    {T('Số hiệu chứng chỉ', x.number, (v) => up({ number: v }))}
                    {D('Ngày bắt đầu hiệu lực', x.from, (v) => up({ from: v }))}
                    {D('Ngày hết hạn', x.to, (v) => up({ to: v }))}
                  </div>
                  <Area label="Ghi chú" value={x.note} on={(v) => up({ note: v })} />
                  <LinkList links={x.links} onChange={(links) => up({ links })} />
                  <FileDrop files={x.files} onUpload={(file) => upload(file, 'file').then((u) => up({ files: [...x.files, { url: u.url, name: u.name }] }))} onChange={(files) => up({ files })} />
                </>
              )}
            />
          </Card>
        );

      case 'bank':
        return (
          <Card icon="bank" title="Thông tin ngân hàng">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {T('Số tài khoản ngân hàng', f.BankAccount, (v) => set('BankAccount', v.replace(/\s/g, '')))}
              {T('Ngân hàng', f.BankName, (v) => set('BankName', v), { list: 'hr-banks' })}
              {T('Chi nhánh', P.bankBranch, (v) => setP({ bankBranch: v }))}
              {T('Chủ tài khoản', f.BankHolder, (v) => set('BankHolder', v.toUpperCase()), { ph: 'Để trống = theo họ tên' })}
            </div>
          </Card>
        );

      case 'insurance':
        return (
          <Card icon="lock" title="Thông tin BHXH">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {T('Mã BHXH', P.bhxhCode, (v) => setP({ bhxhCode: v }), { ph: 'Nhập mã số BHXH' })}
              {T('Tỉnh / TP nhận hồ sơ', P.bhxhProvince, (v) => setP({ bhxhProvince: v }), { list: 'hr-provinces' })}
              {T('Tỉnh / TP đăng ký khai sinh', P.birthRegProvince, (v) => setP({ birthRegProvince: v }), { list: 'hr-provinces' })}
              {T('Số thẻ BHYT', P.bhytNo, (v) => setP({ bhytNo: v }))}
              {T('Phường / Xã nhận hồ sơ', P.bhxhWard, (v) => setP({ bhxhWard: v }))}
              {T('Phường / Xã đăng ký khai sinh', P.birthRegWard, (v) => setP({ birthRegWard: v }))}
              <div>
                <label className={labelCls}>Thời gian đóng BHXH trước đây</label>
                <div className="relative">
                  <input
                    className={`${fieldCls} pr-14`}
                    inputMode="numeric"
                    value={P.bhxhPrevMonths ?? ''}
                    onChange={(e) => setP({ bhxhPrevMonths: Number(e.target.value.replace(/\D/g, '')) || null })}
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">tháng</span>
                </div>
              </div>
              {T('Địa chỉ chi tiết nhận hồ sơ', P.bhxhAddress, (v) => setP({ bhxhAddress: v }))}
              <div />
              {T('Tỉnh / TP nơi đăng ký khám chữa bệnh', P.kcbProvince, (v) => setP({ kcbProvince: v }), { list: 'hr-provinces' })}
              {S('Điều kiện làm việc', P.workCondition, (v) => setP({ workCondition: v }), WORK_CONDITIONS)}
              <div />
              {T('Bệnh viện đăng ký khám chữa bệnh', P.kcbHospital, (v) => setP({ kcbHospital: v }))}
              <Range label="Thời gian làm công việc nặng nhọc" from={P.heavyFrom} to={P.heavyTo} on={(heavyFrom, heavyTo) => setP({ heavyFrom, heavyTo })} compact />
            </div>
            {canSeeSalary && payOn && f.Salary && (
              <p className="text-xs text-slate-500 mt-3">
                Mức lương đóng bảo hiểm: {f.Salary.InsuranceSalary ? ceilMoney(f.Salary.InsuranceSalary).toLocaleString('vi-VN') + ' đ' : 'không đóng'} (sửa ở mục Lương & phụ cấp).
              </p>
            )}
          </Card>
        );

      case 'emergency':
        return (
          <Card icon="phone" title="Thông tin liên hệ khẩn cấp">
            <Repeat<HrEmergencyContact>
              items={P.emergency}
              onChange={(emergency) => setP({ emergency })}
              blank={{ name: '', relation: '', phone: '', address: '' }}
              addLabel="Thêm người liên hệ"
              render={(x, up) => (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {T('Họ và tên', x.name, (v) => up({ name: v }))}
                  {S('Quan hệ', x.relation, (v) => up({ relation: v }), RELATIONS, 'Quan hệ')}
                  {T('Số điện thoại', x.phone, (v) => up({ phone: v }), { type: 'tel' })}
                  {T('Địa chỉ tạm trú', x.address, (v) => up({ address: v }))}
                </div>
              )}
            />
            <p className="text-xs text-slate-500 mt-2">Người đầu tiên là liên hệ chính (hiện ở bảng nhân viên).</p>
          </Card>
        );

      case 'account':
        return (
          <Card icon="key" title="Tài khoản & chấm công">
            <SubTitle>Tài khoản đăng nhập (web + app)</SubTitle>
            {isNew ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {T('Tên đăng nhập', acc.Username, (v) => setAcc({ ...acc, Username: v.trim() }), { req: true, ph: 'VD: lan.nguyen' })}
                {T('Mật khẩu', acc.Password, (v) => setAcc({ ...acc, Password: v }), { req: true, type: 'password', ph: 'Tối thiểu 6 ký tự' })}
                <div>
                  <label className={labelCls}>Vai trò (phân quyền)</label>
                  <select className={fieldCls} value={acc.Role} onChange={(e) => setAcc({ ...acc, Role: e.target.value })}>
                    {USER_ROLES.filter((r) => r !== 'admin' || me?.Role === 'admin').map((r) => (
                      <option key={r} value={r}>
                        {roleLabel(r)}
                      </option>
                    ))}
                  </select>
                  {acc.Role === UNASSIGNED_ROLE && <p className="mt-1 text-xs text-[#7a6656]">Chưa vào được phân hệ nào. Chấm công trên app vẫn dùng được nếu bật ở dưới.</p>}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {T('Tên đăng nhập', f.Username, (v) => set('Username', v.trim()), {
                  req: true,
                  disabled: !canEditUsername,
                })}
                <div className="md:col-span-2 text-xs text-slate-600 self-end pb-2">
                  Vai trò <b>{roleLabel(f.Role)}</b>.{' '}
                  {canEditUsername
                    ? 'Đổi tên đăng nhập: người này đăng nhập lần sau bằng tên mới (mật khẩu giữ nguyên).'
                    : 'Cần quyền Sửa ở Quản trị → Người dùng để đổi tên đăng nhập.'}{' '}
                  Đổi mật khẩu / vai trò / quyền ở Quản trị → Người dùng và Ma trận phân quyền.
                </div>
              </div>
            )}

            <SubTitle className="mt-6">Chấm công</SubTitle>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={!f.Enabled} onChange={(e) => set('Enabled', !e.target.checked)} className="accent-[#c8773a]" />
              Không yêu cầu chấm công
            </label>
            {f.Enabled && (
              <div className="space-y-3 mt-3 text-xs">
                <div>
                  <label className={labelCls}>Ca làm việc mặc định * (nhiều ca → tự gắn ca gần giờ chấm nhất, ca không làm không tính vắng; 2 ca trùng giờ không chọn cùng nhau được; xếp ca theo ngày ở trang Xếp ca)</label>
                  {shifts.length === 0 ? (
                    <p className="text-rose-700">Chưa có ca nào — thêm ở trang Ca làm & Quy định.</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1 border border-slate-200 rounded-md p-2">
                      {shifts.map((s) => {
                        const on = f.ShiftIds.includes(s.Id);
                        const clash = on ? null : shifts.find((o) => f.ShiftIds.includes(o.Id) && findOverlap([o, s], true));
                        return (
                          <label
                            key={s.Id}
                            className={`flex items-center gap-2 px-1 py-0.5 rounded ${clash ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-50'}`}
                            title={clash ? `Trùng giờ với ca đã chọn ${clash.Code} — 1 người không được có 2 ca trùng giờ cùng ngày` : undefined}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={!!clash}
                              onChange={() => set('ShiftIds', on ? f.ShiftIds.filter((x) => x !== s.Id) : [...f.ShiftIds, s.Id])}
                              className="accent-[#c8773a]"
                            />
                            <span className="tabular-nums font-semibold w-12">{s.Code}</span>
                            <span className="truncate">{shiftLabel(s)}</span>
                            {clash && <span className="text-xs text-rose-700 whitespace-nowrap">trùng giờ {clash.Code}</span>}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div>
                  <label className={labelCls}>Địa điểm được chấm</label>
                  <label className="flex items-center gap-2 mb-1">
                    <input type="checkbox" checked={f.LocationIds === null} onChange={(e) => set('LocationIds', e.target.checked ? null : [])} className="accent-[#c8773a]" />
                    Mọi địa điểm đang dùng
                  </label>
                  {f.LocationIds !== null && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1 border border-slate-200 rounded-md p-2">
                      {locations.map((l) => (
                        <label key={l.Id} className="flex items-center gap-2 px-1 py-0.5">
                          <input
                            type="checkbox"
                            checked={f.LocationIds!.includes(l.Id)}
                            onChange={() => {
                              const cur = f.LocationIds || [];
                              set('LocationIds', cur.includes(l.Id) ? cur.filter((x) => x !== l.Id) : [...cur, l.Id]);
                            }}
                            className="accent-[#c8773a]"
                          />
                          {l.Name}
                        </label>
                      ))}
                      {f.LocationIds.length === 0 && <p className="md:col-span-2 text-rose-700">Chưa chọn địa điểm → không chấm công được.</p>}
                    </div>
                  )}
                </div>
              </div>
            )}
            {leave && (
              <p className="text-xs text-slate-500 border-t border-slate-100 pt-2 mt-4">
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
          </Card>
        );

      case 'salary':
        return (
          <PayGate onClose={() => go(0)}>{salaryReady ? <SalaryCard f={f} set={set} canSalary={canSalary} /> : <Spinner />}</PayGate>
        );

      case 'note':
        return (
          <Card icon="note" title="Ghi chú">
            <textarea className={`${textareaCls} min-h-[120px]`} placeholder="Nhập ghi chú" maxLength={500} value={f.Note} onChange={(e) => set('Note', e.target.value)} />
          </Card>
        );
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-[#f4efe8] text-[#1a0f07] overflow-hidden">
      <datalist id="hr-provinces">
        {VN_PROVINCES.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="hr-ethnicities">
        {ETHNICITIES.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="hr-banks">
        {BANKS.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="hr-departments">
        {departments.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

      {/* Đầu trang */}
      <div className="px-4 md:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-slate-900 truncate">{isNew ? 'Thêm mới nhân viên' : `Hồ sơ nhân viên — ${f.FullName || f.Username}`}</h1>
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <button className="hover:text-slate-800 flex items-center gap-1" onClick={onClose}>
              <Icon name="undo" size={12} /> Quay lại
            </button>
            <span className="text-slate-300">|</span>
            <span>Nhân sự</span>
            <span className="text-slate-300">/</span>
            <span>Hồ sơ nhân viên</span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-700">{isNew ? 'Thêm mới' : f.EmployeeCode || f.Username}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button className={btnSecondary} onClick={onClose}>
            Quay lại
          </button>
          <button className={btnSecondary} onClick={() => setScanOpen(true)}>
            <Icon name="scan" /> Quét CCCD
          </button>
          <button className={btnPrimary} onClick={() => save()} disabled={saving}>
            <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
        </div>
      </div>

      <div ref={bodyRef} className="flex-1 overflow-auto">
        <div className="flex flex-col md:flex-row gap-4 p-4 items-start">
          {/* Nhóm thông tin */}
          <aside className="w-full md:w-64 shrink-0 bg-white rounded-2xl overflow-hidden md:sticky md:top-0">
            <div className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100">Nhóm thông tin</div>
            <ol className="flex md:block overflow-x-auto">
              {steps.map((s, i) => {
                const on = i === stepIdx;
                return (
                  <li key={s.id} className="shrink-0">
                    <button
                      onClick={() => go(i)}
                      className={`w-full text-left flex items-start gap-2.5 px-4 py-2.5 border-l-2 md:border-b md:border-b-slate-100 transition-colors ${
                        on ? 'border-l-[#c8773a] bg-[#fdf6ec]' : 'border-l-transparent hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-5 h-5 shrink-0 rounded-full text-xs font-semibold flex items-center justify-center ${
                          on ? 'bg-[#1a0f07] text-white' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-xs font-medium whitespace-nowrap ${on ? 'text-[#a35f2c]' : 'text-slate-800'}`}>{s.title}</span>
                        <span className="hidden md:block text-xs text-slate-500 truncate">{s.sub}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="hidden md:block px-4 py-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">Tiến độ hoàn thành</span>
                <span className="font-semibold text-[#a35f2c]">{progress}%</span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                <div className="h-full bg-[#c8773a] rounded-full transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </aside>

          {/* Nội dung bước */}
          <div className="flex-1 min-w-0 w-full">
            {renderStep()}
            <div className="flex items-center gap-2 mt-4">
              {stepIdx > 0 && (
                <button className={btnSecondary} onClick={() => go(stepIdx - 1)}>
                  ← Quay lại
                </button>
              )}
              {stepIdx < steps.length - 1 ? (
                <button className={btnSecondary} onClick={() => go(stepIdx + 1)}>
                  Tiếp tục →
                </button>
              ) : (
                <button className={btnPrimary} onClick={() => save()} disabled={saving}>
                  <Icon name="save" /> {saving ? 'Đang lưu...' : isNew ? 'Lưu nhân viên' : 'Lưu hồ sơ'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {askPay && (
        <PayPasswordModal
          onClose={() => setAskPay(false)}
          onUnlocked={() => {
            setAskPay(false);
            save(true);
          }}
        />
      )}
      {scanOpen && (
        <ScanCccdModal
          onClose={() => setScanOpen(false)}
          onResult={(r, file) => {
            setScanOpen(false);
            goStep('identity');
            applyScan(r, file);
          }}
        />
      )}
    </div>
  );
}

// ───────────────────────── Thành phần giao diện ─────────────────────────

function Card({ icon, title, right, children, className = '' }: { icon: IconName; title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`bg-white border border-slate-200 rounded-lg ${className}`}>
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-md bg-[#fdf6ec] text-[#c8773a] flex items-center justify-center">
            <Icon name={icon} size={16} />
          </span>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        </div>
        {right}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function SubTitle({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`text-xs font-semibold text-slate-800 mb-2 ${className}`}>{children}</div>;
}

function Area({ label, value, on }: { label: string; value: string; on: (v: string) => void }) {
  return (
    <div className="mt-3">
      <label className={labelCls}>{label}</label>
      <textarea className={`${textareaCls} min-h-[72px]`} placeholder={`Nhập ${label.toLowerCase()}`} value={value} onChange={(e) => on(e.target.value)} />
    </div>
  );
}

function Range({ label, from, to, on, compact }: { label: string; from: string; to: string; on: (from: string, to: string) => void; compact?: boolean }) {
  return (
    <div className={compact ? '' : 'mt-3'}>
      <label className={labelCls}>{label}</label>
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span>Từ</span>
        <DateInput className={fieldCls} value={from} onChange={(e) => on(e.target.value, to)} />
        <span>Đến</span>
        <DateInput className={fieldCls} value={to} onChange={(e) => on(from, e.target.value)} />
      </div>
    </div>
  );
}

function Repeat<T>({
  items,
  onChange,
  blank,
  addLabel,
  render,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  blank: T;
  addLabel: string;
  render: (item: T, update: (patch: Partial<T>) => void) => React.ReactNode;
}) {
  // Luôn có ít nhất 1 khung trống để nhập (dòng trống không được lưu — server bỏ qua)
  const list = items.length ? items : [blank];
  const setAt = (i: number, patch: Partial<T>) => onChange(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-3">
      {list.map((x, i) => (
        <div key={i} className="rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-700">#{i + 1}</span>
            <button type="button" className={rowIconBtnDanger} title="Xoá" onClick={() => onChange(list.filter((_, j) => j !== i))}>
              <Icon name="trash" />
            </button>
          </div>
          {render(x, (p) => setAt(i, p))}
        </div>
      ))}
      <button type="button" className={btnSecondary} onClick={() => onChange([...list, { ...blank }])}>
        <Icon name="plus" /> {addLabel}
      </button>
    </div>
  );
}

function useFilePick(accept: string, onFile: (f: File) => Promise<unknown>) {
  const { toast } = useApp();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const handle = async (file: File | undefined | null) => {
    if (!file) return;
    setBusy(true);
    try {
      await onFile(file);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  const input = <input ref={ref} type="file" accept={accept} className="hidden" onChange={(e) => handle(e.target.files?.[0])} />;
  return { input, open: () => ref.current?.click(), handle, busy };
}

function AvatarPicker({ url, name, onUpload, onRemove }: { url: string | null; name: string; onUpload: (f: File) => Promise<unknown>; onRemove: () => void }) {
  const pick = useFilePick('image/png,image/jpeg', onUpload);
  return (
    <div className="flex items-center gap-4">
      {pick.input}
      <div className="w-20 h-20 rounded-full border-2 border-dashed border-slate-300 overflow-hidden flex items-center justify-center bg-slate-50 text-slate-500">
        {url ? <img src={url} alt={name} className="w-full h-full object-cover" /> : <Icon name="user" size={30} />}
      </div>
      <div>
        <div className="flex items-center gap-2">
          <button type="button" className={btnSecondary} onClick={pick.open} disabled={pick.busy}>
            <Icon name="camera" /> {pick.busy ? 'Đang tải...' : url ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện'}
          </button>
          {url && (
            <button type="button" className={rowIconBtnDanger} title="Gỡ ảnh" onClick={onRemove}>
              <Icon name="trash" />
            </button>
          )}
        </div>
        <p className="text-xs text-slate-500 mt-1">Hỗ trợ PNG, JPG (tối đa 5 MB)</p>
      </div>
    </div>
  );
}

function ImageDrop({ label, url, onUpload, onRemove }: { label: string; url: string; onUpload: (f: File) => Promise<unknown>; onRemove: () => void }) {
  const pick = useFilePick('image/png,image/jpeg', onUpload);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`relative h-44 rounded-lg border-2 border-dashed flex items-center justify-center text-center cursor-pointer transition-colors ${
        over ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-300 hover:border-[#c8773a]'
      }`}
      onClick={() => !url && pick.open()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick.handle(e.dataTransfer.files?.[0]);
      }}
    >
      {pick.input}
      {url ? (
        <>
          <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="h-full w-full p-2">
            <img src={url} alt={label} className="h-full w-full object-contain" />
          </a>
          <div className="absolute top-2 right-2 flex gap-1">
            <button type="button" className="h-7 px-2 rounded bg-white/90 border border-slate-300 text-xs" onClick={(e) => (e.stopPropagation(), pick.open())}>
              Đổi
            </button>
            <button type="button" className="h-7 w-7 rounded bg-white/90 border border-slate-300 flex items-center justify-center text-slate-600 hover:text-rose-700" onClick={(e) => (e.stopPropagation(), onRemove())}>
              <Icon name="trash" size={12} />
            </button>
          </div>
        </>
      ) : (
        <div className="px-4">
          <div className="text-[#c8773a] flex justify-center">
            <Icon name="upload" size={22} />
          </div>
          <div className="text-xs font-semibold text-slate-800 mt-1">{pick.busy ? 'Đang tải...' : label}</div>
          <div className="text-xs text-slate-500">Kéo thả hoặc bấm để chọn (JPG, PNG, tối đa 5 MB)</div>
        </div>
      )}
    </div>
  );
}

function FileDrop({ files, onUpload, onChange }: { files: { url: string; name: string }[]; onUpload: (f: File) => Promise<unknown>; onChange: (f: { url: string; name: string }[]) => void }) {
  const pick = useFilePick('image/*,application/pdf,.doc,.docx,.xls,.xlsx', onUpload);
  const [over, setOver] = useState(false);
  return (
    <div className="mt-3">
      <label className={labelCls}>Tệp đính kèm</label>
      {pick.input}
      {files.length > 0 && (
        <ul className="mb-2 space-y-1">
          {files.map((x, i) => (
            <li key={x.url} className="flex items-center justify-between text-xs border border-slate-200 rounded px-2 py-1">
              <a href={x.url} target="_blank" rel="noreferrer" className="text-[#a35f2c] hover:underline truncate">
                {x.name}
              </a>
              <button type="button" className={rowIconBtnDanger} onClick={() => onChange(files.filter((_, j) => j !== i))}>
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className={`h-24 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer ${over ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-300 hover:border-[#c8773a]'}`}
        onClick={pick.open}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          pick.handle(e.dataTransfer.files?.[0]);
        }}
      >
        <span className="text-[#c8773a]">
          <Icon name="upload" size={18} />
        </span>
        <span className="text-xs font-medium text-slate-700">{pick.busy ? 'Đang tải...' : 'Kéo thả tệp vào đây hoặc bấm để chọn'}</span>
        <span className="text-xs text-slate-500">PDF, ảnh, Word, Excel — tối đa 20 MB / tệp</span>
      </div>
    </div>
  );
}

function LinkList({ links, onChange }: { links: string[]; onChange: (l: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!/^https?:\/\//i.test(v)) return;
    onChange([...links, v]);
    setDraft('');
  };
  return (
    <div className="mt-3">
      <label className={labelCls}>Danh sách link</label>
      {links.length > 0 && (
        <ul className="mb-2 space-y-1">
          {links.map((l, i) => (
            <li key={i} className="flex items-center justify-between text-xs border border-slate-200 rounded px-2 py-1">
              <a href={l} target="_blank" rel="noreferrer" className="text-[#a35f2c] hover:underline truncate">
                {l}
              </a>
              <button type="button" className={rowIconBtnDanger} onClick={() => onChange(links.filter((_, j) => j !== i))}>
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input className={fieldCls} placeholder="https://... (URL chứng chỉ hoặc tài liệu trực tuyến)" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
        <button type="button" className={btnSecondary} onClick={add}>
          <Icon name="link" /> Thêm link
        </button>
      </div>
    </div>
  );
}

function SalaryCard({ f, set, canSalary }: { f: Emp; set: <K extends keyof Emp>(k: K, v: Emp[K]) => void; canSalary: boolean }) {
  const sal: EmployeeSalary = f.Salary || { SalaryType: 'monthly', BaseSalary: 0, HourlyRate: 0, Allowances: [], InsuranceSalary: 0, Dependents: 0, LifeInsurance: 0 };
  const fixedSum = sal.Allowances.filter((a) => a.per === 'month').reduce((s, a) => s + a.amount, 0);
  const setSal = (patch: Partial<EmployeeSalary>) => set('Salary', { ...sal, ...patch });
  const money = (v: number, onChange: (n: number) => void) => (
    <input
      className={`${fieldCls} text-right tabular-nums`}
      inputMode="numeric"
      disabled={!canSalary}
      value={v ? v.toLocaleString('vi-VN') : ''}
      onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
    />
  );
  return (
    <Card icon="wallet" title="Lương & phụ cấp">
      <div className="space-y-3 text-[13px]">
        {!canSalary && <p className="text-[#a35f2c]">Chỉ xem — cần quyền Sửa ở Bảng lương để đổi mức lương.</p>}
        <div>
          <label className={labelCls}>Cách tính lương</label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {sal.SalaryType === 'hourly' ? (
            <div>
              <label className={labelCls}>Lương / giờ</label>
              {money(sal.HourlyRate, (n) => setSal({ HourlyRate: n }))}
            </div>
          ) : (
            <div>
              <label className={labelCls}>{sal.SalaryType === 'daily' ? 'Lương / ngày công' : 'Lương thành phần (đủ công chuẩn)'}</label>
              {money(sal.BaseSalary, (n) => setSal({ BaseSalary: n }))}
              {sal.SalaryType === 'monthly' && (
                <p className="text-xs text-slate-500 mt-0.5">
                  Lương cơ bản (gồm phụ cấp cố định) = <b>{ceilMoney((sal.BaseSalary + fixedSum)).toLocaleString('vi-VN')} đ</b>
                </p>
              )}
            </div>
          )}
          <div>
            <label className={labelCls}>Mức lương đóng bảo hiểm (0 = không đóng)</label>
            {money(sal.InsuranceSalary, (n) => setSal({ InsuranceSalary: n }))}
            {canSalary && sal.BaseSalary > 0 && sal.InsuranceSalary !== sal.BaseSalary && (
              <button type="button" className="text-xs text-[#a35f2c] hover:underline mt-0.5" onClick={() => setSal({ InsuranceSalary: sal.BaseSalary })}>
                Đóng theo lương thành phần
              </button>
            )}
          </div>
          <div>
            <label className={labelCls}>Số người phụ thuộc (giảm trừ thuế TNCN)</label>
            <input
              className={`${fieldCls} text-right tabular-nums`}
              inputMode="numeric"
              disabled={!canSalary}
              value={sal.Dependents || ''}
              onChange={(e) => setSal({ Dependents: Math.min(20, Number(e.target.value.replace(/\D/g, '')) || 0) })}
            />
          </div>
          <div>
            <label className={labelCls}>Đóng bảo hiểm nhân thọ / tháng (trừ vào thực lĩnh)</label>
            {money(sal.LifeInsurance || 0, (n) => setSal({ LifeInsurance: n }))}
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className={labelCls}>Phụ cấp</label>
            {canSalary && (
              <button className="text-xs text-[#a35f2c] hover:underline" onClick={() => setSal({ Allowances: [...sal.Allowances, { name: '', amount: 0, per: 'month', taxFree: false }] })}>
                + Thêm phụ cấp
              </button>
            )}
          </div>
          {sal.Allowances.length === 0 && <p className="text-slate-500">Không có phụ cấp</p>}
          {sal.Allowances.length > 0 && <p className="text-xs text-slate-500 mb-1">Tên phụ cấp viết giống nhau giữa các nhân viên → gom chung 1 cột khi xuất Excel bảng lương.</p>}
          {sal.Allowances.map((a, i) => {
            const upd = (p: Partial<Allowance>) => setSal({ Allowances: sal.Allowances.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="grid grid-cols-[1fr_140px_130px_96px_28px] gap-2 mb-1.5 items-center">
                <input className={fieldCls} disabled={!canSalary} value={a.name} placeholder="điện thoại, xăng xe, chuyên môn, ăn ca..." onChange={(e) => upd({ name: e.target.value })} />
                {money(a.amount, (n) => upd({ amount: n }))}
                <select
                  className={fieldCls}
                  disabled={!canSalary}
                  value={a.per}
                  onChange={(e) => upd({ per: e.target.value as Allowance['per'], ...(a.taxFree === undefined ? { taxFree: e.target.value === 'day' } : {}) })}
                >
                  <option value="month">/ tháng</option>
                  <option value="day">/ ngày công</option>
                </select>
                <label className="flex items-center gap-1 text-xs text-slate-600" title="Không tính vào thu nhập chịu thuế TNCN">
                  <input
                    type="checkbox"
                    className="accent-[#c8773a]"
                    disabled={!canSalary}
                    checked={a.taxFree ?? a.per === 'day'}
                    onChange={(e) => upd({ taxFree: e.target.checked })}
                  />
                  Miễn thuế
                </label>
                {canSalary && (
                  <button className={rowIconBtnDanger} title="Bỏ" onClick={() => setSal({ Allowances: sal.Allowances.filter((_, j) => j !== i) })}>
                    <Icon name="trash" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-xs text-slate-500">
          Thưởng lễ / sinh nhật, phạt muộn / sớm, bảo hiểm tính theo Quy định chung (Ca làm & Quy định). Thưởng / tạm ứng riêng từng tháng nhập ở trang Bảng lương.
        </p>
      </div>
    </Card>
  );
}

/** Quét QR trên CCCD gắn chip: chọn ảnh mặt trước (trình duyệt hỗ trợ BarcodeDetector) hoặc dán nội dung QR. */
function ScanCccdModal({ onClose, onResult }: { onClose: () => void; onResult: (r: NonNullable<ReturnType<typeof parseCccdQr>>, file: File | null) => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  const fromImage = async (file: File | undefined) => {
    if (!file) return;
    setErr('');
    if (!supported) {
      setErr('Trình duyệt này không tự đọc được mã QR từ ảnh. Dùng app quét QR trên điện thoại rồi dán nội dung vào ô bên dưới.');
      return;
    }
    setBusy(true);
    try {
      const bmp = await createImageBitmap(file);
      const det = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      const codes: { rawValue: string }[] = await det.detect(bmp);
      const r = codes.map((c) => parseCccdQr(c.rawValue)).find(Boolean);
      if (!r) {
        setErr('Không đọc được mã QR CCCD trong ảnh — chụp gần, rõ góc mã QR (góc trên bên phải mặt trước) rồi thử lại.');
        return;
      }
      onResult(r, file);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Modal
      title="Quét CCCD"
      subtitle="Đọc mã QR trên CCCD gắn chip để điền số CCCD, họ tên, ngày sinh, giới tính, địa chỉ, ngày cấp"
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button
            className={btnPrimary}
            disabled={!text.trim()}
            onClick={() => {
              const r = parseCccdQr(text);
              if (!r) setErr('Nội dung không đúng định dạng QR CCCD (số CCCD|CMND cũ|họ tên|ngày sinh|giới tính|địa chỉ|ngày cấp).');
              else onResult(r, null);
            }}
          >
            Điền thông tin
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4 text-xs">
        <div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => fromImage(e.target.files?.[0])} />
          <button className={`${btnSecondary} w-full h-10`} onClick={() => fileRef.current?.click()} disabled={busy}>
            <Icon name="camera" /> {busy ? 'Đang đọc...' : 'Chọn / chụp ảnh mặt trước CCCD'}
          </button>
          <p className="text-xs text-slate-500 mt-1">
            {supported ? 'Ảnh mặt trước cũng được lưu vào hồ sơ.' : 'Trình duyệt máy này chưa hỗ trợ đọc QR từ ảnh (thường có trên Chrome điện thoại / macOS).'}
          </p>
        </div>
        <div>
          <label className={labelCls}>Hoặc dán nội dung mã QR</label>
          <textarea className={`${textareaCls} min-h-[70px] font-mono`} placeholder="001099012345|123456789|Nguyễn Văn A|01011999|Nam|..." value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        {err && <p className="text-rose-700">{err}</p>}
      </div>
    </Modal>
  );
}
