'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Modal,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  inputCls,
  labelCls,
  rowIconBtn,
  rowIconBtnDanger,
  tdCls,
  thCls,
  theadCls,
} from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';
import { EMPLOYMENT_LABELS, EmploymentType, HrHoliday, HrRules, PayslipDetail, REQUEST_TYPE_LABELS, RequestType } from './hrTypes';
import { PayslipView } from './PayslipView';
import DateInput from '@/components/shared/DateInput';
import { HrZaloIntakeSection } from './HrZaloIntake';

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const weekdayText = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
};

// ───────────────────────── Ngày lễ ─────────────────────────

export function HrHolidaysTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [year, setYear] = useState(new Date().getFullYear());
  const [list, setList] = useState<HrHoliday[] | null>(null);
  const [edit, setEdit] = useState<Partial<HrHoliday> | null>(null);
  const [rules, setRules] = useState<HrRules | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ holidays: HrHoliday[]; rules: HrRules }>(`/api/hr/settings?year=${year}`);
      setList(r.holidays);
      setRules(r.rules);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast, year]);

  useEffect(() => {
    setList(null);
    load();
  }, [load]);

  const addFixed = async () => {
    try {
      const r = await api<{ added: number }>('/api/hr/settings', {
        method: 'POST',
        body: { action: 'add_fixed', year },
      });
      toast(r.added ? `Đã thêm ${r.added} ngày lễ dương lịch` : 'Các ngày lễ dương lịch đã có đủ');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const remove = async (h: HrHoliday) => {
    if (!confirm(`Xoá ngày lễ ${h.Name} (${fmtDate(h.Date)})?`)) return;
    try {
      await api('/api/hr/settings', {
        method: 'POST',
        body: { action: 'delete_holiday', id: h.Id },
      });
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const bonusCount = (list || []).filter((h) => h.Bonus).length;

  return (
    <div>
      <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <button className={btnSecondary} onClick={() => setYear(year - 1)}>
            <Icon name="chevronDown" /> {year - 1}
          </button>
          <span className="font-semibold text-slate-900 px-2">Năm {year}</span>
          <button className={btnSecondary} onClick={() => setYear(year + 1)}>
            {year + 1}
          </button>
          {rules && (
            <span className="text-slate-500 ml-2">
              {bonusCount} ngày có thưởng × {fmtMoney(rules.holidayBonus)} đ
            </span>
          )}
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <button className={btnSecondary} onClick={addFixed}>
              <Icon name="calendar" /> Thêm lễ dương lịch {year}
            </button>
            <button
              className={btnPrimary}
              onClick={() =>
                setEdit({
                  Date: `${year}-01-01`,
                  Name: '',
                  Paid: true,
                  Bonus: true,
                })
              }
            >
              <Icon name="plus" /> Thêm ngày lễ
            </button>
          </div>
        )}
      </div>
      <p className="px-4 py-2 text-xs text-slate-500 border-b border-slate-100">
        Tết Nguyên đán và Giỗ Tổ Hùng Vương theo âm lịch — thêm tay từng năm. Mỗi ngày nghỉ Tết là 1 dòng. &quot;Có lương&quot;: nhân viên lương tháng không đi
        làm vẫn được tính công ngày đó. &quot;Có thưởng&quot;: cộng thưởng ngày lễ vào bảng lương tháng.
      </p>
      {!list ? (
        <div className="p-8">
          <Spinner />
        </div>
      ) : (
        <table className="w-full text-[13px]">
          <thead className={theadCls}>
            <tr className="text-left">
              <th className={thCls}>Ngày</th>
              <th className={thCls}>Thứ</th>
              <th className={thCls}>Tên ngày lễ</th>
              <th className={thCls}>Nghỉ có lương</th>
              <th className={thCls}>Thưởng</th>
              <th className={thCls} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500">
                  Chưa có ngày lễ nào trong năm {year}.
                </td>
              </tr>
            )}
            {list.map((h) => (
              <tr key={h.Id} className="hover:bg-slate-50">
                <td className={`${tdCls} tabular-nums`}>{fmtDate(h.Date)}</td>
                <td className={tdCls}>{weekdayText(h.Date)}</td>
                <td className={`${tdCls} font-semibold text-slate-900`}>{h.Name}</td>
                <td className={tdCls}>{h.Paid ? <Badge tone="green">Có lương</Badge> : <Badge>Không</Badge>}</td>
                <td className={tdCls}>{h.Bonus ? <Badge tone="amber">{rules ? fmtMoney(rules.holidayBonus) : 'Có'}</Badge> : <Badge>Không</Badge>}</td>
                <td className={`${tdCls} text-right whitespace-nowrap`}>
                  {canEdit && (
                    <>
                      <button className={rowIconBtn} title="Sửa" onClick={() => setEdit(h)}>
                        <Icon name="edit" />
                      </button>
                      <button className={rowIconBtnDanger} title="Xoá" onClick={() => remove(h)}>
                        <Icon name="trash" />
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <HolidayModal
          value={edit}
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

function HolidayModal({ value, onClose, onSaved }: { value: Partial<HrHoliday>; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState(value);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await api('/api/hr/settings', {
        method: 'POST',
        body: { action: 'holiday', holiday: f },
      });
      toast('Đã lưu ngày lễ', 'success');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={value.Id ? 'Sửa ngày lễ' : 'Thêm ngày lễ'}
      onClose={onClose}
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
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Ngày *</label>
              <DateInput className={fieldCls} value={f.Date || ''} onChange={(e) => setF({ ...f, Date: e.target.value })} disabled={!!value.Id} />
            </div>
            <div>
              <label className={labelCls}>Tên *</label>
              <input className={fieldCls} value={f.Name || ''} onChange={(e) => setF({ ...f, Name: e.target.value })} placeholder="Tết Nguyên đán" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={f.Paid !== false} onChange={(e) => setF({ ...f, Paid: e.target.checked })} />
            Nghỉ có hưởng lương (lương tháng không đi làm vẫn tính công)
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={f.Bonus !== false} onChange={(e) => setF({ ...f, Bonus: e.target.checked })} />
            Có thưởng ngày lễ
          </label>
        </div>
      </div>
    </Modal>
  );
}

// ───────────────────────── Quy định ─────────────────────────

const ALL_TYPES = Object.keys(EMPLOYMENT_LABELS) as EmploymentType[];

export function HrRulesTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<HrRules | null>(null);
  const [orig, setOrig] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ rules: HrRules }>('/api/hr/settings');
      setF(r.rules);
      setOrig(JSON.stringify(r.rules));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!f)
    return (
      <div className="p-8">
        <Spinner />
      </div>
    );

  const dirty = JSON.stringify(f) !== orig;
  const set = <K extends keyof HrRules>(k: K, v: HrRules[K]) => setF({ ...f, [k]: v });
  const num = (k: keyof HrRules, label: string, suffix: string, hint?: string, step = 1) => (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="number"
          step={step}
          className={`${inputCls} w-36 text-right tabular-nums`}
          value={Number(f[k])}
          disabled={!canEdit}
          onChange={(e) => set(k, Number(e.target.value) as never)}
        />
        <span className="text-xs text-slate-500">{suffix}</span>
      </div>
      {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
  const types = (k: 'bonusEmploymentTypes' | 'leaveEmploymentTypes') => (
    <div className="flex flex-wrap gap-3">
      {ALL_TYPES.map((t) => (
        <label key={t} className="flex items-center gap-1.5 text-xs">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={f[k].includes(t)}
            onChange={(e) => set(k, e.target.checked ? [...f[k], t] : f[k].filter((x) => x !== t))}
          />
          {EMPLOYMENT_LABELS[t]}
        </label>
      ))}
    </div>
  );

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ rules: HrRules }>('/api/hr/settings', {
        method: 'POST',
        body: { action: 'rules', rules: f },
      });
      setF(r.rules);
      setOrig(JSON.stringify(r.rules));
      toast('Đã lưu quy định — áp cho bảng công / bảng lương tính từ bây giờ', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const section = (title: string, children: React.ReactNode) => (
    <section className="border-b border-slate-100 px-4 py-4">
      <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide mb-3">{title}</h3>
      {children}
    </section>
  );

  return (
    <div className="max-w-4xl">
      <HrZaloIntakeSection canEdit={canEdit} />
      <HrZaloGroupSection canEdit={canEdit} />
      {section(
        'Phạt đi muộn / về sớm',
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {num('lateFine', 'Phạt mỗi lần đi muộn', 'đ', 'Tính theo lượt vào muộn quá thời gian cho phép của ca')}
          {num('earlyFine', 'Phạt mỗi lần về sớm', 'đ')}
          <p className="text-xs text-slate-500 self-end">
            Có đơn &quot;Xin đi muộn / về sớm&quot; được duyệt cho ngày đó thì không phạt. Đi muộn không trừ công.
          </p>
        </div>,
      )}
      {section(
        'Thưởng',
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {num('holidayBonus', 'Thưởng mỗi ngày lễ', 'đ', 'Ngày lễ có đánh dấu thưởng, trong tháng tính lương')}
            {num('birthdayBonus', 'Thưởng sinh nhật', 'đ', 'Cộng vào lương tháng sinh nhật (ngày sinh ở hồ sơ)')}
          </div>
          <div>
            <label className={labelCls}>Loại hợp đồng được thưởng lễ / sinh nhật</label>
            {types('bonusEmploymentTypes')}
          </div>
        </div>,
      )}
      {section(
        'Phép năm',
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {num('annualLeaveDays', 'Số ngày phép / năm', 'ngày', 'BLLĐ 2019 Điều 113: 12 ngày')}
            {num('leaveSeniorityYears', 'Cộng 1 ngày mỗi', 'năm làm việc', 'Điều 114: 5 năm. 0 = không cộng')}
          </div>
          <div>
            <label className={labelCls}>Loại hợp đồng có phép năm</label>
            {types('leaveEmploymentTypes')}
          </div>
          <p className="text-xs text-slate-500">Năm đầu tính theo số tháng làm việc (vào làm tháng 7 → 6/12 × 12 = 6 ngày).</p>
        </div>,
      )}
      {section(
        'Làm nối ca trong ngày',
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {num('shiftToleranceMin', 'Ca sau vẫn tính đủ công nếu thiếu không quá', 'phút')}
          <p className="text-xs text-slate-500 md:col-span-2 self-end">
            Vd xếp ca 5 (6:30–14:30) + ca 6 (14:30–22:00), chỉ chấm vào 6:30 và ra 21:45 → đủ 2 công, về sớm 15 phút. Ra trước 21:30 → chỉ
            tính ca 5. Nhân viên chấm ra 14:30 rồi vào lại vẫn tính đúng (vào ca 6 muộn bị tính đi muộn).
          </p>
        </div>,
      )}
      {section(
        'Tính giờ part-time',
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Làm tròn giờ part-time (mỗi ngày)</label>
            <div className="flex items-center gap-2">
              <select className={`${inputCls} w-24`} value={f.roundMinutes} disabled={!canEdit} onChange={(e) => set('roundMinutes', Number(e.target.value))}>
                {[0, 5, 10, 15, 30, 60].map((m) => (
                  <option key={m} value={m}>
                    {m ? `${m} phút` : 'Không'}
                  </option>
                ))}
              </select>
              <select
                className={`${inputCls} w-32`}
                value={f.roundMode}
                disabled={!canEdit || !f.roundMinutes}
                onChange={(e) => set('roundMode', e.target.value as HrRules['roundMode'])}
              >
                <option value="down">Làm tròn xuống</option>
                <option value="nearest">Gần nhất</option>
                <option value="up">Làm tròn lên</option>
              </select>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Ví dụ 15 phút, xuống: 4 giờ 52 phút → 4 giờ 45 phút</p>
          </div>
          <p className="text-xs text-slate-500 self-end">Công chuẩn, hệ số tăng ca, bảo hiểm: xem tab Thiết lập phiếu lương.</p>
        </div>,
      )}
      {section(
        'Nhắc chấm công, tự chấm ra & duyệt đơn',
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" disabled={!canEdit} checked={f.remindEnabled} onChange={(e) => set('remindEnabled', e.target.checked)} />
            Gửi thông báo nhắc chấm công trên app
          </label>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {num('remindBeforeMin', 'Nhắc trước giờ vào ca', 'phút')}
            {num('remindAfterMin', 'Nhắc quên chấm ra sau giờ ra ca', 'phút')}
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" disabled={!canEdit} checked={f.autoOutEnabled} onChange={(e) => set('autoOutEnabled', e.target.checked)} />
            Tự chấm RA khi hết ca mà quên chấm — chỉ cho lượt vào chấm từ điện thoại đã xác minh (tab Điện thoại chấm công)
          </label>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {num('autoOutCheckBeforeMin', 'Bắt đầu kiểm tra còn ở cửa hàng trước giờ hết ca', 'phút')}
            {num('autoOutDelayMin', 'Chốt tự chấm ra sau giờ hết ca', 'phút')}
            <div>
              <label className={labelCls}>Bằng chứng còn ở cửa hàng</label>
              <select
                className={`${inputCls} w-full`}
                value={f.autoOutPresence}
                disabled={!canEdit}
                onChange={(e) => set('autoOutPresence', e.target.value as HrRules['autoOutPresence'])}
              >
                <option value="wifi">Chỉ Wi-Fi của cửa hàng</option>
                <option value="wifi_gps">Wi-Fi hoặc GPS trong bán kính</option>
              </select>
            </div>
          </div>
          <p className="text-xs text-slate-500 -mt-1">
            Gần giờ hết ca, hệ thống đánh thức app (thông báo ngầm) để điện thoại tự đọc Wi-Fi gửi về. Chỉ tự chấm ra khi máy còn bắt Wi-Fi cửa hàng
            (khai báo Wi-Fi ở tab Địa điểm chấm công). Không chứng minh được → không chấm hộ. Còn ở cửa hàng lúc bắt đầu kiểm tra nhưng tới giờ hết ca đã ra
            khỏi Wi-Fi → chấm ra lúc lần cuối còn ở cửa hàng (tính về sớm). Ở lại làm thêm rồi chấm về trong 4 giờ → thay bằng giờ chấm thật.
            iPhone không đọc được tên Wi-Fi → chỉ dùng được khi chọn "Wi-Fi hoặc GPS".
          </p>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" disabled={!canEdit} checked={f.requireVerifiedDevice} onChange={(e) => set('requireVerifiedDevice', e.target.checked)} />
            Chỉ cho chấm công trên app từ điện thoại đã được quản lý xác minh (chống chấm hộ)
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" disabled={!canEdit} checked={f.leaderApproves} onChange={(e) => set('leaderApproves', e.target.checked)} />
            Trưởng tổ (App Bếp: tab &amp; nhóm) được duyệt đơn của thành viên tổ
          </label>
        </div>,
      )}
      {canEdit && (
        <div className="px-4 py-3 flex items-center gap-3 sticky bottom-0 bg-white border-t border-slate-200">
          <button className={btnPrimary} onClick={save} disabled={!dirty || saving}>
            <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu quy định'}
          </button>
          {dirty && <span className="text-xs text-[#a35f2c]">Có thay đổi chưa lưu</span>}
          {dirty && (
            <button className={btnSecondary} onClick={() => setF(JSON.parse(orig))}>
              Bỏ thay đổi
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Thiết lập phiếu lương ─────────────────────────

/** Cách tính + bố cục phiếu lương gửi nhân viên, kèm phiếu mẫu xem trước theo thiết lập đang sửa. */
interface ZaloGroupConfig {
  enabled: boolean;
  threadId: number | null;
  types: RequestType[];
  notifyDecision: boolean;
  status?: { at: string; ok: boolean; message: string } | null;
}
interface ZaloGroupOption {
  threadId: number;
  name: string;
  accountName: string;
  accountStatus: string;
}

/** Báo đơn từ lên nhóm Zalo chung (gửi bằng tài khoản Zalo cá nhân đã kết nối ở Chat). Lưu riêng, không chung nút "Lưu quy định". */
function HrZaloGroupSection({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<ZaloGroupConfig | null>(null);
  const [orig, setOrig] = useState('');
  const [groups, setGroups] = useState<ZaloGroupOption[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ zaloGroup: ZaloGroupConfig; zaloGroups: ZaloGroupOption[] }>('/api/hr/settings');
      const { status, ...cfg } = r.zaloGroup;
      setF({ ...cfg, status });
      setOrig(JSON.stringify(cfg));
      setGroups(r.zaloGroups || []);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!f) return null;
  const { status, ...cfg } = f;
  const dirty = JSON.stringify(cfg) !== orig;
  const set = <K extends keyof ZaloGroupConfig>(k: K, v: ZaloGroupConfig[K]) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    try {
      await api('/api/hr/settings', { method: 'POST', body: { action: 'zalo_group', config: cfg } });
      toast('Đã lưu thông báo nhóm Zalo', 'success');
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    if (!f.threadId) return toast('Chọn nhóm Zalo trước', 'error');
    setBusy(true);
    try {
      await api('/api/hr/settings', { method: 'POST', body: { action: 'zalo_group_test', threadId: f.threadId } });
      toast('Đã gửi tin thử vào nhóm', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      load();
    }
  };

  return (
    <section className="border-b border-slate-100 px-4 py-4 space-y-3">
      <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">Báo đơn từ lên nhóm Zalo chung</h3>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" disabled={!canEdit} checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} />
        Khi nhân viên tạo đơn, tự gửi tin vào nhóm Zalo
      </label>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className={labelCls}>Nhóm Zalo</label>
          <select
            className={fieldCls}
            disabled={!canEdit}
            value={f.threadId ?? ''}
            onChange={(e) => set('threadId', e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Chọn nhóm</option>
            {groups.map((g) => (
              <option key={g.threadId} value={g.threadId}>
                {g.name} · gửi từ {g.accountName}
                {g.accountStatus !== 'connected' ? ' (tài khoản mất kết nối)' : ''}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500 mt-0.5">
            {groups.length
              ? 'Danh sách nhóm của các tài khoản Zalo cá nhân đã kết nối ở Chat. Tin gửi đi cũng hiện trong Hộp thư.'
              : 'Chưa có nhóm nào trong Hộp thư. Kết nối Zalo cá nhân "Chum Chum" ở Cài đặt kênh chat, nhắn 1 tin trong nhóm (hoặc bấm Đồng bộ) rồi tải lại trang.'}
          </p>
        </div>
        <div>
          <label className={labelCls}>Loại đơn cần báo</label>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {(Object.keys(REQUEST_TYPE_LABELS) as RequestType[]).map((t) => (
              <label key={t} className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={f.types.includes(t)}
                  onChange={(e) => set('types', e.target.checked ? [...f.types, t] : f.types.filter((x) => x !== t))}
                />
                {REQUEST_TYPE_LABELS[t]}
              </label>
            ))}
          </div>
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" disabled={!canEdit} checked={f.notifyDecision} onChange={(e) => set('notifyDecision', e.target.checked)} />
        Báo thêm khi đơn được duyệt / từ chối / huỷ
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && (
          <>
            <button className={btnPrimary} onClick={save} disabled={!dirty || busy}>
              <Icon name="save" /> Lưu
            </button>
            <button className={btnSecondary} onClick={test} disabled={!f.threadId || busy}>
              Gửi tin thử
            </button>
          </>
        )}
        {dirty && <span className="text-xs text-[#a35f2c]">Có thay đổi chưa lưu</span>}
        {status && (
          <span className={`text-xs ${status.ok ? 'text-slate-500' : 'text-rose-700'}`}>
            Lần gửi gần nhất {new Date(status.at).toLocaleString('vi-VN')}: {status.message}
          </span>
        )}
      </div>
    </section>
  );
}

export function HrPayslipSetupTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<HrRules | null>(null);
  const [orig, setOrig] = useState('');
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<PayslipDetail | null>(null);

  useEffect(() => {
    api<{ rules: HrRules }>('/api/hr/settings')
      .then((r) => {
        setF(r.rules);
        setOrig(JSON.stringify(r.rules));
      })
      .catch((e) => toast((e as Error).message, 'error'));
  }, [api, toast]);

  // Xem trước (400ms sau lần sửa cuối)
  const key = f ? JSON.stringify(f) : '';
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => {
      api<{ detail: PayslipDetail }>('/api/hr/settings', { method: 'POST', body: { action: 'preview_payslip', rules: JSON.parse(key) } })
        .then((r) => setPreview(r.detail))
        .catch(() => setPreview(null));
    }, 400);
    return () => clearTimeout(t);
  }, [key, api]);

  if (!f)
    return (
      <div className="p-8">
        <Spinner />
      </div>
    );

  const dirty = key !== orig;
  const set = <K extends keyof HrRules>(k: K, v: HrRules[K]) => setF({ ...f, [k]: v });
  const field = (label: string, input: React.ReactNode, suffix: string, hint?: string) => (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="flex items-center gap-2">
        {input}
        <span className="text-xs text-slate-500">{suffix}</span>
      </div>
      {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
  const num = (k: keyof HrRules, label: string, suffix: string, hint?: string, step = 1) =>
    field(
      label,
      <input type="number" step={step} className={`${inputCls} w-28 text-right tabular-nums`} value={Number(f[k])} disabled={!canEdit} onChange={(e) => set(k, Number(e.target.value) as never)} />,
      suffix,
      hint,
    );
  // Hệ số lưu dạng 1,5 — nhập dạng 150%
  const pct = (k: 'otMultiplier' | 'otHolidayMultiplier' | 'holidayWorkMultiplier' | 'hourlyHolidayExtra', label: string, hint?: string) =>
    field(
      label,
      <input
        type="number"
        step={10}
        className={`${inputCls} w-28 text-right tabular-nums`}
        value={Math.round(f[k] * 100)}
        disabled={!canEdit}
        onChange={(e) => set(k, Number(e.target.value) / 100)}
      />,
      '%',
      hint,
    );
  const check = (
    k: 'prorateFixedAllowances' | 'rateIncludesAllowances' | 'showZeroLines' | 'autoTax' | 'prorateMealOt' | 'taxBonusHoliday' | 'otPremiumTaxFree',
    label: string,
    hint?: string,
  ) => (
    <label className="flex items-start gap-2 text-xs">
      <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={f[k]} onChange={(e) => set(k, e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
  const section = (title: string, children: React.ReactNode) => (
    <section className="border-b border-slate-100 px-4 py-4">
      <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide mb-3">{title}</h3>
      {children}
    </section>
  );

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ rules: HrRules }>('/api/hr/settings', { method: 'POST', body: { action: 'rules', rules: f } });
      setF(r.rules);
      setOrig(JSON.stringify(r.rules));
      toast('Đã lưu thiết lập — áp cho bảng lương tính từ bây giờ (bấm Tính lại ở Bảng lương để cập nhật bảng nháp)', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <div className="xl:border-r border-slate-200">
        {section(
          'Lương theo ngày công',
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-4">
              {num('standardDays', 'Ngày công chế độ / tháng', 'công', 'Lương tháng ÷ công chế độ × công thực tế')}
              {num('hoursPerDay', 'Số giờ / 1 công', 'giờ', 'Đơn giá giờ = đơn giá ngày ÷ số giờ')}
            </div>
            {check('prorateFixedAllowances', 'Phụ cấp cố định (theo tháng) chia theo ngày công, gộp chung dòng lương', 'Bỏ chọn = trả đủ phụ cấp cố định, tách dòng riêng')}
            {check('rateIncludesAllowances', 'Đơn giá ngày / giờ (tăng ca, ngày lễ) tính cả phụ cấp cố định', 'Mẫu: (5.400.000 + 1.600.000) ÷ 26 = 269.231 đ / ngày')}
            {check(
              'prorateMealOt',
              'Ăn ca + tăng ca cũng chia theo ngày công (giống file Excel lương cũ)',
              'Lương ngày công = Lương gross × công thực tế ÷ công chuẩn. Bỏ chọn = ăn ca, tăng ca trả đủ (không chia 2 lần)',
            )}
            <p className="text-xs text-slate-500">Phụ cấp theo ngày (ăn ca...) nhân số ngày đi làm thực tế — khai báo ở hồ sơ từng nhân viên, mục Lương & phụ cấp.</p>
          </div>,
        )}
        {section(
          'Tăng ca & ngày lễ',
          <div className="grid grid-cols-2 gap-4">
            {pct('otMultiplier', 'Tăng ca ngày thường', '100% = trả đúng đơn giá giờ. Theo đơn Làm thêm giờ được duyệt')}
            {pct('otHolidayMultiplier', 'Tăng ca ngày lễ', 'Tính vào dòng Lương ngày lễ')}
            {pct('holidayWorkMultiplier', 'Đi làm ngày lễ (mỗi công)', 'BLLĐ: ít nhất 300%. Ngày lễ nghỉ có lương = 100%')}
            {pct('hourlyHolidayExtra', 'Lương theo giờ làm ngày lễ: cộng thêm', 'Giờ đó đã trả 100% trong tổng giờ. Cộng thêm 200% = tổng 300%')}
          </div>,
        )}
        {section(
          'Giảm trừ',
          <div className="grid grid-cols-2 gap-4">
            {num('insuranceRate', 'BHXH + BHYT + BHTN người lao động', '%', '10,5% × lương đóng BHXH (hồ sơ nhân viên). 0 = không trừ', 0.1)}
            <p className="text-xs text-slate-500 self-end">
              Phạt vi phạm, tạm ứng, lương bổ sung, thưởng: nhập từng người ở Bảng lương → Điều chỉnh. Phạt đi muộn / về sớm theo tab Quy định.
            </p>
          </div>,
        )}
        {section(
          'Thuế TNCN',
          <div className="space-y-3">
            {check(
              'autoTax',
              'Tự tính thuế TNCN theo biểu luỹ tiến 5 bậc (Luật 109/2025/QH15)',
              '5% đến 10tr · 10% đến 30tr · 20% đến 60tr · 30% đến 100tr · 35% trên 100tr (thu nhập tính thuế / tháng). Nhập "Thuế TNCN (nhập tay)" ở Bảng lương → thay số tự tính',
            )}
            <div className="grid grid-cols-2 gap-4">
              {num('taxSelfDeduction', 'Giảm trừ bản thân', 'đ / tháng', 'NQ 110/2025/UBTVQH15: 15.500.000')}
              {num('taxDependentDeduction', 'Giảm trừ mỗi người phụ thuộc', 'đ / tháng', 'NQ 110/2025: 6.200.000. Số người phụ thuộc khai ở hồ sơ nhân viên')}
              {num('mealTaxFreeCap', 'Tiền ăn ca miễn thuế tối đa', 'đ / tháng', 'NĐ 253/2026: 1.200.000 từ 01/7/2026 (chi bằng tiền). 0 = không giới hạn')}
              {num('casualTaxThreshold', 'Ngưỡng khấu trừ 10% lao động thời vụ', 'đ / lần', 'NĐ 253/2026: 5.000.000 từ 01/7/2026')}
            </div>
            {check('taxBonusHoliday', 'Thưởng, lương ngày lễ, lương bổ sung tính vào thu nhập chịu thuế', 'Đúng Luật Thuế TNCN. Bỏ chọn = cách cũ của HappyTime (chỉ tính lương ngày công)')}
            {check('otPremiumTaxFree', 'Miễn thuế phần tiền tăng ca / làm ngày lễ trả cao hơn ngày thường', 'Tăng ca trả 100% thì không có phần chênh')}
            <div>
              <label className={labelCls}>Khấu trừ 10% thay biểu luỹ tiến (không HĐLĐ / HĐ dưới 3 tháng)</label>
              <div className="flex flex-wrap gap-3">
                {(Object.keys(EMPLOYMENT_LABELS) as EmploymentType[]).map((t) => (
                  <label key={t} className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={f.casualTaxTypes.includes(t)}
                      onChange={(e) => set('casualTaxTypes', e.target.checked ? [...f.casualTaxTypes, t] : f.casualTaxTypes.filter((x) => x !== t))}
                    />
                    {EMPLOYMENT_LABELS[t]}
                  </label>
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Người có cam kết thu nhập chưa đến mức chịu thuế → nhập tay Thuế TNCN = 0 ở Bảng lương.</p>
            </div>
            <p className="text-xs text-slate-500">
              Thu nhập tính thuế = Lương ngày công (+ lương ngày lễ, thưởng, lương bổ sung) − ăn ca (tối đa mức miễn) − phụ cấp tích miễn thuế ở hồ sơ − phần tăng ca / ngày
              lễ cao hơn ngày thường − BHXH − giảm trừ gia cảnh.
            </p>
          </div>,
        )}
        {section(
          'Trình bày phiếu',
          <div className="space-y-3">
            {check('showZeroLines', 'Hiện cả dòng bằng 0 (lương bổ sung, thuế TNCN, phạt...)', 'Phiếu luôn đủ các mục như mẫu')}
            <div>
              <label className={labelCls}>Ghi chú cuối phiếu</label>
              <textarea
                className={`${fieldCls} h-20`}
                maxLength={500}
                disabled={!canEdit}
                value={f.payslipNote}
                placeholder="Thắc mắc về lương vui lòng phản hồi trên app trước ngày 10."
                onChange={(e) => set('payslipNote', e.target.value)}
              />
            </div>
          </div>,
        )}
        {canEdit && (
          <div className="px-4 py-3 flex items-center gap-3 sticky bottom-0 bg-white border-t border-slate-200">
            <button className={btnPrimary} onClick={save} disabled={!dirty || saving}>
              <Icon name="save" /> {saving ? 'Đang lưu...' : 'Lưu thiết lập'}
            </button>
            {dirty && <span className="text-xs text-[#a35f2c]">Có thay đổi chưa lưu</span>}
            {dirty && (
              <button className={btnSecondary} onClick={() => setF(JSON.parse(orig))}>
                Bỏ thay đổi
              </button>
            )}
          </div>
        )}
      </div>
      <div className="p-4">
        <p className="text-xs font-semibold text-slate-900 uppercase tracking-wide mb-1">Xem trước phiếu mẫu</p>
        <p className="text-xs text-slate-500 mb-3">
          Lương 5.400.000 (đóng BHXH) · phụ cấp cố định 1.600.000 · ăn ca 35.000 / ngày · 25 công · 1 ngày lễ · tăng ca 24,5 giờ thường + 3,5 giờ lễ
        </p>
        {preview ? <PayslipView d={preview} /> : <Spinner />}
      </div>
    </div>
  );
}
