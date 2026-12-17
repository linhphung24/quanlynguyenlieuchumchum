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
  labelCls,
  pageCls,
  rowIconBtn,
  rowIconBtnDanger,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { HrLocation, HrShift, METHOD_LABELS, PunchMethod, WEEKDAY_SHORT, fmtMinutes } from './hrTypes';
import { HrHolidaysTab, HrPayslipSetupTab, HrRulesTab } from './HrRulesTabs';
import { HrDevicesTab } from './HrDevicesTab';
import { HrMobileDevicesTab } from './HrMobileDevicesTab';

const FEATURE = 'Menu_HR';
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

/** Mẫu ca hay dùng — bấm để điền nhanh rồi sửa lại cho đúng giờ của tiệm. */
const SHIFT_PRESETS: Partial<HrShift>[] = [
  // Hành chính không cần chấm công: ngày áp dụng ca tự tính 1 công
  { Code: 'HC', Name: 'Hành chính (không chấm công)', Kind: 'fixed', StartTime: '08:00', EndTime: '17:00', BreakMinutes: 60, BreakStart: '12:00', BreakEnd: '13:00', WorkUnits: 1, WeekDays: [1, 2, 3, 4, 5, 6], NoPunch: true },
  { Code: 'CA1', Name: 'Ca 1', Kind: 'fixed', StartTime: '08:00', EndTime: '17:00', BreakMinutes: 60, BreakStart: null, BreakEnd: null, WorkUnits: 1, WeekDays: ALL_DAYS },
  // Ca có nghỉ trưa: ai cần thì chấm ra 11:30 / vào 13:00, người không chấm giữa ca vẫn đủ công
  { Code: 'CA2', Name: 'Ca 2', Kind: 'fixed', StartTime: '07:30', EndTime: '17:00', BreakMinutes: 90, BreakStart: '11:30', BreakEnd: '13:00', WorkUnits: 1, WeekDays: ALL_DAYS },
  { Code: 'CA3', Name: 'Ca 3', Kind: 'fixed', StartTime: '07:30', EndTime: '17:30', BreakMinutes: 60, BreakStart: '12:00', BreakEnd: '13:00', WorkUnits: 1, WeekDays: ALL_DAYS },
  { Code: 'CA4', Name: 'Ca 4', Kind: 'fixed', StartTime: '06:30', EndTime: '15:30', BreakMinutes: 60, BreakStart: null, BreakEnd: null, WorkUnits: 1, WeekDays: ALL_DAYS },
  { Code: 'CA5', Name: 'Ca 5 (bán hàng sáng)', Kind: 'fixed', StartTime: '06:30', EndTime: '14:30', BreakMinutes: 0, BreakStart: null, BreakEnd: null, WorkUnits: 1, WeekDays: ALL_DAYS },
  { Code: 'CA6', Name: 'Ca 6 (bán hàng tối)', Kind: 'fixed', StartTime: '14:30', EndTime: '22:00', BreakMinutes: 0, BreakStart: null, BreakEnd: null, WorkUnits: 1, WeekDays: ALL_DAYS },
  { Code: 'PT', Name: 'Part-time tính giờ', Kind: 'flex', StartTime: null, EndTime: null, BreakMinutes: 0, BreakStart: null, BreakEnd: null, WorkUnits: 0, WeekDays: ALL_DAYS },
];

const EMPTY_SHIFT: Partial<HrShift> = {
  Code: '',
  Name: '',
  Kind: 'fixed',
  StartTime: '08:00',
  EndTime: '17:00',
  BreakMinutes: 0,
  BreakStart: null,
  BreakEnd: null,
  WorkUnits: 1,
  LateGraceMin: 5,
  EarlyGraceMin: 5,
  CheckinBeforeMin: 60,
  WeekDays: ALL_DAYS,
  IsActive: true,
};

const EMPTY_LOCATION: Partial<HrLocation> = {
  Name: '',
  Address: '',
  Lat: null,
  Lng: null,
  RadiusM: 100,
  Wifi: [],
  Methods: ['gps'],
  RequireSelfie: true,
  IsActive: true,
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Số phút nghỉ theo khung nghỉ giữa ca (null nếu chưa khai báo đủ 2 giờ). */
const breakWindowMinutes = (s: Partial<HrShift>) => {
  if (!s.BreakStart || !s.BreakEnd) return null;
  const d = toMin(s.BreakEnd) - toMin(s.BreakStart);
  return d > 0 ? d : d + 1440;
};
const minutesOf = (s: Partial<HrShift>) => {
  if (s.Kind !== 'fixed' || !s.StartTime || !s.EndTime) return 0;
  let d = toMin(s.EndTime) - toMin(s.StartTime);
  if (d <= 0) d += 1440;
  return Math.max(0, d - (breakWindowMinutes(s) ?? (s.BreakMinutes || 0)));
};

export default function HrSettingsPage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission(FEATURE, 'edit');
  const [tab, setTab] = useState<'shifts' | 'locations' | 'devices' | 'phones' | 'holidays' | 'rules' | 'payslip'>('shifts');
  const [shifts, setShifts] = useState<HrShift[] | null>(null);
  const [locations, setLocations] = useState<HrLocation[] | null>(null);
  const [editShift, setEditShift] = useState<Partial<HrShift> | null>(null);
  const [editLoc, setEditLoc] = useState<Partial<HrLocation> | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([api<{ shifts: HrShift[] }>('/api/hr/shifts'), api<{ locations: HrLocation[] }>('/api/hr/locations')]);
      setShifts(s.shifts);
      setLocations(l.locations);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const removeShift = async (s: HrShift) => {
    if (!confirm(`Xoá ca "${s.Name}"? Ca đã có lượt chấm sẽ chỉ chuyển sang ngừng dùng.`)) return;
    try {
      const r = await api<{ result: string }>(`/api/hr/shifts?id=${s.Id}`, {
        method: 'DELETE',
      });
      toast(r.result === 'deleted' ? 'Đã xoá ca' : 'Ca đã có lượt chấm — đã chuyển sang ngừng dùng');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const removeLocation = async (l: HrLocation) => {
    if (!confirm(`Xoá địa điểm "${l.Name}"? Địa điểm đã có lượt chấm sẽ chỉ chuyển sang ngừng dùng.`)) return;
    try {
      const r = await api<{ result: string }>(`/api/hr/locations?id=${l.Id}`, {
        method: 'DELETE',
      });
      toast(r.result === 'deleted' ? 'Đã xoá địa điểm' : 'Địa điểm đã có lượt chấm — đã chuyển sang ngừng dùng');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const rotateQr = async (l: HrLocation) => {
    if (!confirm('Đổi khoá mã QR? Màn hình QR đang mở sẽ tự lấy mã mới; ảnh chụp mã cũ hết hiệu lực.')) return;
    try {
      await api('/api/hr/locations', {
        method: 'POST',
        body: { action: 'rotate_qr', id: l.Id },
      });
      toast('Đã đổi khoá mã QR');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-1 text-xs">
          {(['shifts', 'locations', 'devices', 'phones', 'holidays', 'rules', 'payslip'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 border-b-2 ${tab === t ? 'border-[#c8773a] text-slate-900 font-semibold' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {t === 'shifts'
                ? `Ca làm việc${shifts ? ` (${shifts.filter((s) => s.IsActive).length})` : ''}`
                : t === 'locations'
                  ? `Địa điểm chấm công${locations ? ` (${locations.filter((l) => l.IsActive).length})` : ''}`
                  : t === 'devices'
                    ? 'Máy chấm công'
                    : t === 'phones'
                    ? 'Điện thoại chấm công'
                    : t === 'holidays'
                    ? 'Ngày lễ'
                    : t === 'rules'
                      ? 'Quy định công & thưởng phạt'
                      : 'Thiết lập phiếu lương'}
            </button>
          ))}
        </div>
        <div className={`flex items-center gap-2 ${tab === 'devices' || tab === 'phones' || tab === 'holidays' || tab === 'rules' || tab === 'payslip' ? 'hidden' : ''}`}>
          <button className={btnSecondary} onClick={load}>
            <Icon name="refresh" /> Nạp lại
          </button>
          {canEdit && tab === 'shifts' && (
            <button className={btnPrimary} onClick={() => setEditShift({ ...EMPTY_SHIFT })}>
              <Icon name="plus" /> Thêm ca
            </button>
          )}
          {canEdit && tab === 'locations' && (
            <button className={btnPrimary} onClick={() => setEditLoc({ ...EMPTY_LOCATION })}>
              <Icon name="plus" /> Thêm địa điểm
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-white">
        {tab === 'devices' && <HrDevicesTab canEdit={canEdit} />}
        {tab === 'phones' && <HrMobileDevicesTab canEdit={canEdit} />}
        {tab === 'holidays' && <HrHolidaysTab canEdit={canEdit} />}
        {tab === 'rules' && <HrRulesTab canEdit={canEdit} />}
        {tab === 'payslip' && <HrPayslipSetupTab canEdit={canEdit} />}
        {tab === 'shifts' &&
          (!shifts ? (
            <div className="p-8">
              <Spinner />
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className={theadCls}>
                <tr className="text-left">
                  <th className={thCls}>Mã</th>
                  <th className={thCls}>Tên ca</th>
                  <th className={thCls}>Giờ làm</th>
                  <th className={`${thCls} text-right`}>Nghỉ giữa ca</th>
                  <th className={`${thCls} text-right`}>Giờ chuẩn</th>
                  <th className={`${thCls} text-right`}>Công</th>
                  <th className={thCls}>Cho phép muộn / sớm</th>
                  <th className={thCls}>Ngày áp dụng</th>
                  <th className={thCls}>Trạng thái</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shifts.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      Chưa có ca nào. Thêm ca hành chính, ca xưởng, ca bán hàng và ca part-time tính giờ.
                    </td>
                  </tr>
                )}
                {shifts.map((s) => (
                  <tr key={s.Id} className={`hover:bg-slate-50 ${s.IsActive ? '' : 'opacity-50'}`} onDoubleClick={() => canEdit && setEditShift(s)}>
                    <td className={`${tdCls} font-mono font-semibold`}>{s.Code}</td>
                    <td className={tdCls}>
                      {s.Name}
                      {s.NoPunch && (
                        <span className="ml-1.5">
                          <Badge tone="amber">Không cần chấm công</Badge>
                        </span>
                      )}
                    </td>
                    <td className={tdCls}>
                      {s.Kind === 'flex' ? <Badge tone="blue">Tính giờ (chấm lúc nào cũng được)</Badge> : `${s.StartTime} – ${s.EndTime}`}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      {s.Kind !== 'fixed' ? '' : s.BreakStart && s.BreakEnd ? (
                        <span title="Được chấm ra / vào lại giữa ca">
                          {s.BreakStart}–{s.BreakEnd} <span className="text-slate-400">({s.BreakMinutes}p)</span>
                        </span>
                      ) : (
                        `${s.BreakMinutes} phút`
                      )}
                    </td>
                    <td className={`${tdCls} text-right`}>{s.Kind === 'fixed' ? fmtMinutes(minutesOf(s)) : ''}</td>
                    <td className={`${tdCls} text-right font-mono`}>{s.Kind === 'fixed' ? s.WorkUnits : ''}</td>
                    <td className={tdCls}>{s.Kind === 'fixed' ? `${s.LateGraceMin}p / ${s.EarlyGraceMin}p · vào sớm ≤ ${s.CheckinBeforeMin}p` : ''}</td>
                    <td className={tdCls}>{s.WeekDays.length === 7 ? 'Cả tuần' : s.WeekDays.map((d) => WEEKDAY_SHORT[d]).join(', ')}</td>
                    <td className={tdCls}>{s.IsActive ? <Badge tone="green">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}</td>
                    <td className={`${tdCls} text-right whitespace-nowrap`}>
                      {canEdit && (
                        <>
                          <button className={rowIconBtn} title="Sửa" onClick={() => setEditShift(s)}>
                            <Icon name="edit" />
                          </button>
                          <button className={rowIconBtnDanger} title="Xoá" onClick={() => removeShift(s)}>
                            <Icon name="trash" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}

        {tab === 'locations' &&
          (!locations ? (
            <div className="p-8">
              <Spinner />
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className={theadCls}>
                <tr className="text-left">
                  <th className={thCls}>Địa điểm</th>
                  <th className={thCls}>Cách chấm</th>
                  <th className={thCls}>Toạ độ · bán kính</th>
                  <th className={thCls}>Wi-Fi</th>
                  <th className={thCls}>Ảnh selfie</th>
                  <th className={thCls}>Trạng thái</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {locations.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      Chưa có địa điểm. Thêm tiệm / xưởng với toạ độ, Wi-Fi hoặc mã QR để nhân viên chấm công.
                    </td>
                  </tr>
                )}
                {locations.map((l) => (
                  <tr key={l.Id} className={`hover:bg-slate-50 ${l.IsActive ? '' : 'opacity-50'}`} onDoubleClick={() => canEdit && setEditLoc(l)}>
                    <td className={tdCls}>
                      <div className="font-semibold text-slate-900">{l.Name}</div>
                      {l.Address && <div className="text-[11px] text-slate-500">{l.Address}</div>}
                    </td>
                    <td className={`${tdCls} space-x-1`}>
                      {l.Methods.map((m) => (
                        <Badge key={m} tone="amber">
                          {METHOD_LABELS[m]}
                        </Badge>
                      ))}
                    </td>
                    <td className={tdCls}>
                      {l.Lat !== null && l.Lng !== null ? (
                        <a
                          href={`https://www.google.com/maps?q=${l.Lat},${l.Lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#a35f2c] hover:underline font-mono"
                        >
                          {l.Lat.toFixed(5)}, {l.Lng.toFixed(5)}
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      <span className="text-slate-500"> · {l.RadiusM} m</span>
                    </td>
                    <td className={tdCls}>{l.Wifi.length ? l.Wifi.map((w) => w.ssid || w.bssid).join(', ') : <span className="text-slate-400">—</span>}</td>
                    <td className={tdCls}>{l.RequireSelfie ? 'Bắt buộc' : 'Không'}</td>
                    <td className={tdCls}>{l.IsActive ? <Badge tone="green">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>}</td>
                    <td className={`${tdCls} text-right whitespace-nowrap`}>
                      {l.Methods.includes('qr') && l.IsActive && (
                        <a className={rowIconBtn} title="Mở màn hình mã QR (đặt tại quầy)" href={`/cham-cong-qr?loc=${l.Id}`} target="_blank" rel="noreferrer">
                          <Icon name="qr" />
                        </a>
                      )}
                      {canEdit && (
                        <>
                          {l.Methods.includes('qr') && (
                            <button className={rowIconBtn} title="Đổi khoá mã QR" onClick={() => rotateQr(l)}>
                              <Icon name="key" />
                            </button>
                          )}
                          <button className={rowIconBtn} title="Sửa" onClick={() => setEditLoc(l)}>
                            <Icon name="edit" />
                          </button>
                          <button className={rowIconBtnDanger} title="Xoá" onClick={() => removeLocation(l)}>
                            <Icon name="trash" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
      </div>

      {editShift && (
        <ShiftModal
          value={editShift}
          onClose={() => setEditShift(null)}
          onSaved={() => {
            setEditShift(null);
            load();
          }}
        />
      )}
      {editLoc && (
        <LocationModal
          value={editLoc}
          onClose={() => setEditLoc(null)}
          onSaved={() => {
            setEditLoc(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function ShiftModal({ value, onClose, onSaved }: { value: Partial<HrShift>; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<Partial<HrShift>>(value);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof HrShift>(k: K, v: HrShift[K]) => setF((p) => ({ ...p, [k]: v }));
  const fixed = f.Kind !== 'flex';

  const save = async () => {
    setSaving(true);
    try {
      await api('/api/hr/shifts', { method: 'POST', body: f });
      toast('Đã lưu ca');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={f.Id ? `Sửa ca ${f.Code}` : 'Thêm ca làm việc'}
      onClose={onClose}
      width="max-w-xl"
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
        <div className="space-y-3 text-xs">
          {!f.Id && (
            <div>
              <p className={labelCls}>Mẫu nhanh</p>
              <div className="flex flex-wrap gap-1">
                {SHIFT_PRESETS.map((p) => (
                  <button key={p.Code} type="button" className={btnSecondary} onClick={() => setF((cur) => ({ ...cur, NoPunch: false, ...p }))}>
                    {p.Name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Mã ca *</label>
              <input className={fieldCls} value={f.Code || ''} onChange={(e) => set('Code', e.target.value.toUpperCase())} placeholder="HC" />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Tên ca *</label>
              <input className={fieldCls} value={f.Name || ''} onChange={(e) => set('Name', e.target.value)} placeholder="Hành chính" />
            </div>
          </div>
          <div>
            <label className={labelCls}>Loại ca</label>
            <div className="flex gap-4">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={fixed} onChange={() => set('Kind', 'fixed')} className="accent-[#c8773a]" />
                Ca cố định giờ (tính đi muộn / về sớm)
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={!fixed} onChange={() => set('Kind', 'flex')} className="accent-[#c8773a]" />
                Ca tính giờ (part-time, chấm lúc nào cũng được)
              </label>
            </div>
          </div>
          {fixed && (
            <>
              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className={labelCls}>Giờ vào</label>
                  <input type="time" className={fieldCls} value={f.StartTime || ''} onChange={(e) => set('StartTime', e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Giờ ra</label>
                  <input type="time" className={fieldCls} value={f.EndTime || ''} onChange={(e) => set('EndTime', e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Nghỉ giữa ca (phút)</label>
                  <input
                    type="number"
                    min={0}
                    className={fieldCls}
                    disabled={breakWindowMinutes(f) !== null}
                    value={breakWindowMinutes(f) ?? f.BreakMinutes ?? 0}
                    onChange={(e) => set('BreakMinutes', Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className={labelCls}>Số công</label>
                  <input
                    type="number"
                    step={0.25}
                    min={0}
                    max={3}
                    className={fieldCls}
                    value={f.WorkUnits ?? 1}
                    onChange={(e) => set('WorkUnits', Number(e.target.value))}
                  />
                </div>
              </div>
              <div className="rounded border border-slate-200 p-3 space-y-2">
                <div className="grid grid-cols-4 gap-3 items-end">
                  <div>
                    <label className={labelCls}>Nghỉ trưa từ</label>
                    <input type="time" className={fieldCls} value={f.BreakStart || ''} onChange={(e) => set('BreakStart', e.target.value || null)} />
                  </div>
                  <div>
                    <label className={labelCls}>đến</label>
                    <input type="time" className={fieldCls} value={f.BreakEnd || ''} onChange={(e) => set('BreakEnd', e.target.value || null)} />
                  </div>
                  <div className="col-span-2">
                    {(f.BreakStart || f.BreakEnd) && (
                      <button
                        type="button"
                        className={btnSecondary}
                        onClick={() => setF((cur) => ({ ...cur, BreakStart: null, BreakEnd: null }))}
                      >
                        Bỏ khung nghỉ
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Không bắt buộc. Khai báo khung nghỉ thì nhân viên được chấm ra / vào lại giữa ca: ra trước giờ nghỉ mới tính về sớm, vào lại
                  tính muộn so với giờ hết nghỉ. Người không chấm giữa ca vẫn đủ công.
                </p>
              </div>
              <p className="text-[11px] text-slate-500">
                Giờ chuẩn: <b>{fmtMinutes(minutesOf(f))}</b>
                {f.StartTime && f.EndTime && f.EndTime <= f.StartTime && ' · ca qua nửa đêm (giờ ra tính sang hôm sau)'}
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Cho phép đi muộn (phút)</label>
                  <input type="number" min={0} className={fieldCls} value={f.LateGraceMin ?? 5} onChange={(e) => set('LateGraceMin', Number(e.target.value))} />
                </div>
                <div>
                  <label className={labelCls}>Cho phép về sớm (phút)</label>
                  <input
                    type="number"
                    min={0}
                    className={fieldCls}
                    value={f.EarlyGraceMin ?? 5}
                    onChange={(e) => set('EarlyGraceMin', Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className={labelCls}>Chấm vào sớm tối đa (phút)</label>
                  <input
                    type="number"
                    min={0}
                    className={fieldCls}
                    value={f.CheckinBeforeMin ?? 60}
                    onChange={(e) => set('CheckinBeforeMin', Number(e.target.value))}
                  />
                </div>
              </div>
            </>
          )}
          <div>
            <label className={labelCls}>Ngày áp dụng</label>
            <div className="flex gap-1">
              {ALL_DAYS.map((d) => {
                const on = (f.WeekDays || []).includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => set('WeekDays', on ? (f.WeekDays || []).filter((x) => x !== d) : [...(f.WeekDays || []), d].sort())}
                    className={`w-10 py-1.5 rounded border text-xs ${on ? 'bg-[#c8773a] border-[#c8773a] text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                  >
                    {WEEKDAY_SHORT[d]}
                  </button>
                );
              })}
            </div>
          </div>
          {fixed && (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={!!f.NoPunch} onChange={(e) => set('NoPunch', e.target.checked)} className="accent-[#c8773a] mt-0.5" />
              <span>
                Không cần chấm công
                <span className="block text-[11px] text-slate-400">
                  Ngày áp dụng ca (xếp lịch hoặc ca mặc định của nhân viên) tự tính đủ số công khi hết ca — không vắng, không muộn / sớm.
                  Ngày lễ, ngày nghỉ cả ngày có đơn không tính.
                </span>
              </span>
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={f.IsActive !== false} onChange={(e) => set('IsActive', e.target.checked)} className="accent-[#c8773a]" />
            Đang dùng
          </label>
        </div>
      </div>
    </Modal>
  );
}

function LocationModal({ value, onClose, onSaved }: { value: Partial<HrLocation>; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<Partial<HrLocation>>({
    ...value,
    Wifi: [...(value.Wifi || [])],
  });
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const set = <K extends keyof HrLocation>(k: K, v: HrLocation[K]) => setF((p) => ({ ...p, [k]: v }));
  const methods = f.Methods || [];
  const toggleMethod = (m: PunchMethod) => set('Methods', methods.includes(m) ? methods.filter((x) => x !== m) : [...methods, m]);

  const useMyPosition = () => {
    if (!navigator.geolocation) return toast('Trình duyệt không hỗ trợ lấy vị trí', 'error');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setF((cur) => ({
          ...cur,
          Lat: Number(p.coords.latitude.toFixed(6)),
          Lng: Number(p.coords.longitude.toFixed(6)),
        }));
        toast(`Đã lấy vị trí (sai số ~${Math.round(p.coords.accuracy)} m)`, 'info');
        setLocating(false);
      },
      (e) => {
        toast('Không lấy được vị trí: ' + e.message, 'error');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  /** Dán toạ độ dạng "21.0285, 105.8542" (copy từ Google Maps). */
  const pasteCoords = (text: string) => {
    const m = /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(text);
    if (m) setF((cur) => ({ ...cur, Lat: Number(m[1]), Lng: Number(m[2]) }));
    else toast('Dán toạ độ dạng "21.0285, 105.8542"', 'error');
  };

  const save = async () => {
    setSaving(true);
    try {
      await api('/api/hr/locations', { method: 'POST', body: f });
      toast('Đã lưu địa điểm');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={f.Id ? `Sửa địa điểm ${f.Name}` : 'Thêm địa điểm chấm công'}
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
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Tên địa điểm *</label>
              <input className={fieldCls} value={f.Name || ''} onChange={(e) => set('Name', e.target.value)} placeholder="Cửa hàng chính / Xưởng" />
            </div>
            <div>
              <label className={labelCls}>Địa chỉ</label>
              <input className={fieldCls} value={f.Address || ''} onChange={(e) => set('Address', e.target.value)} />
            </div>
          </div>

          <div>
            <label className={labelCls}>Cách chấm công được chấp nhận (chỉ cần thoả 1 cách)</label>
            <div className="flex gap-4 flex-wrap">
              {(['gps', 'wifi', 'qr', 'photo'] as PunchMethod[]).map((m) => (
                <label key={m} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={methods.includes(m)} onChange={() => toggleMethod(m)} className="accent-[#c8773a]" />
                  {m === 'gps' ? 'GPS trong bán kính' : m === 'wifi' ? 'Wi-Fi của tiệm' : m === 'qr' ? 'Quét mã QR tại quầy' : 'Chụp ảnh khuôn mặt (ở đâu cũng được)'}
                </label>
              ))}
            </div>
          </div>

          {methods.includes('gps') && (
            <div className="border border-slate-200 rounded-md p-3 space-y-2">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Vĩ độ</label>
                  <input
                    className={fieldCls}
                    value={f.Lat ?? ''}
                    onChange={(e) => set('Lat', e.target.value === '' ? null : (e.target.value as unknown as number))}
                    onPaste={(e) => {
                      const t = e.clipboardData.getData('text');
                      if (t.includes(',')) {
                        e.preventDefault();
                        pasteCoords(t);
                      }
                    }}
                    placeholder="21.0285"
                  />
                </div>
                <div>
                  <label className={labelCls}>Kinh độ</label>
                  <input
                    className={fieldCls}
                    value={f.Lng ?? ''}
                    onChange={(e) => set('Lng', e.target.value === '' ? null : (e.target.value as unknown as number))}
                    placeholder="105.8542"
                  />
                </div>
                <div>
                  <label className={labelCls}>Bán kính (m)</label>
                  <input
                    type="number"
                    min={20}
                    max={2000}
                    className={fieldCls}
                    value={f.RadiusM ?? 100}
                    onChange={(e) => set('RadiusM', Number(e.target.value))}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" className={btnSecondary} onClick={useMyPosition} disabled={locating}>
                  <Icon name="scan" /> {locating ? 'Đang lấy vị trí...' : 'Lấy vị trí máy này (đang đứng ở tiệm)'}
                </button>
                {f.Lat && f.Lng && (
                  <a className="text-[#a35f2c] hover:underline" href={`https://www.google.com/maps?q=${f.Lat},${f.Lng}`} target="_blank" rel="noreferrer">
                    Xem trên Google Maps
                  </a>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Mẹo: trên Google Maps nhấn giữ đúng vị trí tiệm → copy toạ độ → dán vào ô Vĩ độ (tự tách 2 ô). Bán kính nên 50–150 m; GPS trong nhà thường lệch
                20–50 m.
              </p>
            </div>
          )}

          {methods.includes('wifi') && (
            <div className="border border-slate-200 rounded-md p-3 space-y-2">
              <p className="text-[11px] text-slate-500">
                Tên Wi-Fi (SSID) dễ bị đặt trùng ở nơi khác — nên nhập thêm địa chỉ bộ phát (BSSID, dạng aa:bb:cc:dd:ee:ff, xem trên app ở màn Chấm công khi
                đang bắt Wi-Fi tiệm). iPhone chưa đọc được Wi-Fi → nhân viên dùng iPhone chấm bằng GPS hoặc QR.
              </p>
              {(f.Wifi || []).map((w, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    className={fieldCls}
                    placeholder="Tên Wi-Fi"
                    value={w.ssid}
                    onChange={(e) =>
                      set(
                        'Wifi',
                        (f.Wifi || []).map((x, j) => (j === i ? { ...x, ssid: e.target.value } : x)),
                      )
                    }
                  />
                  <input
                    className={`${fieldCls} font-mono`}
                    placeholder="BSSID (tuỳ chọn)"
                    value={w.bssid}
                    onChange={(e) =>
                      set(
                        'Wifi',
                        (f.Wifi || []).map((x, j) => (j === i ? { ...x, bssid: e.target.value } : x)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className={rowIconBtnDanger}
                    onClick={() =>
                      set(
                        'Wifi',
                        (f.Wifi || []).filter((_, j) => j !== i),
                      )
                    }
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              ))}
              <button type="button" className={btnSecondary} onClick={() => set('Wifi', [...(f.Wifi || []), { ssid: '', bssid: '' }])}>
                <Icon name="plus" /> Thêm Wi-Fi
              </button>
            </div>
          )}

          {methods.includes('qr') && (
            <p className="text-[11px] text-slate-500 border border-slate-200 rounded-md p-3">
              Sau khi lưu, bấm biểu tượng QR ở danh sách để mở màn hình mã QR trên máy tính / máy POS tại quầy (cần đăng nhập tài khoản có quyền Nhân sự). Mã
              đổi mỗi 20 giây nên ảnh chụp gửi người khác không dùng được.
            </p>
          )}

          {methods.includes('photo') && (
            <p className="text-[11px] text-slate-500 border border-slate-200 rounded-md p-3">
              Nhân viên không ở trong vùng GPS / Wi-Fi (đi giao hàng, đi chợ, GPS lệch...) vẫn chấm được bằng cách chụp ảnh khuôn mặt. Lượt chấm ghi cách chấm
              &quot;Chụp ảnh&quot; kèm khoảng cách tới tiệm (nếu điện thoại lấy được vị trí) — xem lại ảnh ở trang Chấm công, sai thì huỷ lượt. Chỉ bật cách
              này mà không bật GPS / Wi-Fi / QR = mọi lượt chấm đều bằng ảnh.
            </p>
          )}

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={f.RequireSelfie !== false} onChange={(e) => set('RequireSelfie', e.target.checked)} className="accent-[#c8773a]" />
            Bắt buộc chụp ảnh khuôn mặt (selfie) cả khi chấm bằng GPS / Wi-Fi / QR
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={f.IsActive !== false} onChange={(e) => set('IsActive', e.target.checked)} className="accent-[#c8773a]" />
            Đang dùng
          </label>
        </div>
      </div>
    </Modal>
  );
}
