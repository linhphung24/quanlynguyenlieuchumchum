'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  BadgeTone,
  Icon,
  Modal,
  Spinner,
  btnPrimary,
  btnSecondary,
  fieldCls,
  inputCls,
  labelCls,
  rowIconBtn,
  rowIconBtnDanger,
  tdCls,
  thCls,
  theadCls,
} from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
import { todayStr } from '@/lib/utils';
import { HrLocation } from './hrTypes';

/** Máy chấm công vân tay đồng bộ qua app Windows "ChumChum Chấm Công" (tools/cham-cong-agent). */

interface HrDevice {
  Id: number;
  Name: string;
  KeyHint: string;
  LocationId: number | null;
  LocationName: string | null;
  ImportFrom: string;
  IsActive: boolean;
  Serial: string | null;
  Model: string | null;
  Firmware: string | null;
  DeviceIp: string | null;
  AgentVersion: string | null;
  AgentHost: string | null;
  UserCount: number | null;
  LogCount: number | null;
  DeviceTime: string | null;
  LastSeenAt: string | null;
  LastSyncAt: string | null;
  LastStatus: string | null;
  Counts: Record<string, number>;
}

interface DeviceUserRow {
  DeviceUserId: string;
  DeviceName: string | null;
  CardNo: string | null;
  OnDevice: boolean;
  UserId: number | null;
  EmployeeName: string | null;
  EmployeeEnabled: boolean;
  Unmapped: number;
  Imported: number;
  LastPunch: string | null;
  SortNo?: number | null;
}

interface StaffOption {
  UserId: number;
  Name: string;
  Enabled: boolean;
  EmployeeCode: string;
  AttendanceCode: string | null;
}

interface DeviceLog {
  Id: number;
  DeviceUserId: string;
  LocalTime: string | null;
  Status: string;
  EmployeeName: string | null;
  Message: string | null;
}

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  imported: { label: 'Đã ghi công', tone: 'green' },
  duplicate: { label: 'Trùng (bỏ qua)', tone: 'neutral' },
  unmapped: { label: 'Chưa gắn NV', tone: 'amber' },
  before: { label: 'Trước ngày nhận', tone: 'neutral' },
  skipped: { label: 'Bỏ qua', tone: 'red' },
  error: { label: 'Lỗi', tone: 'red' },
  pending: { label: 'Chờ xử lý', tone: 'blue' },
};

/** App gửi tín hiệu mỗi lần đồng bộ (mặc định 5 phút) → quá 15 phút coi như mất kết nối. */
const ONLINE_MS = 15 * 60_000;

const fmtDT = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
/** 'YYYY-MM-DD HH:mm:ss' (giờ trên máy) → dd/mm/yyyy HH:mm:ss */
const fmtWall = (s: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11)}` : '—');
const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

export function HrDevicesTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [devices, setDevices] = useState<HrDevice[] | null>(null);
  const [locations, setLocations] = useState<HrLocation[]>([]);
  const [edit, setEdit] = useState<Partial<HrDevice> | null>(null);
  const [shownKey, setShownKey] = useState<{ name: string; keyText: string } | null>(null);
  const [usersOf, setUsersOf] = useState<HrDevice | null>(null);
  const [logsOf, setLogsOf] = useState<HrDevice | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, l] = await Promise.all([api<{ devices: HrDevice[] }>('/api/hr/devices'), api<{ locations: HrLocation[] }>('/api/hr/locations')]);
      setDevices(d.devices);
      setLocations(l.locations);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const rotate = async (d: HrDevice) => {
    if (!confirm(`Đổi khoá kết nối của "${d.Name}"? App trên máy tính đang dùng khoá cũ sẽ ngừng gửi dữ liệu cho tới khi dán khoá mới.`)) return;
    try {
      const r = await api<{ key: string }>('/api/hr/devices', { method: 'POST', body: { action: 'rotate_key', id: d.Id } });
      setShownKey({ name: d.Name, keyText: r.key });
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const remove = async (d: HrDevice) => {
    if (!confirm(`Xoá máy "${d.Name}"? Máy đã có lượt ghi công sẽ chỉ chuyển sang ngừng dùng.`)) return;
    try {
      const r = await api<{ result: string }>(`/api/hr/devices?id=${d.Id}`, { method: 'DELETE' });
      toast(r.result === 'deleted' ? 'Đã xoá máy' : 'Máy đã có dữ liệu chấm công — đã chuyển sang ngừng dùng');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const retry = async (d: HrDevice) => {
    try {
      const r = await api<{ processed: Record<string, number> }>('/api/hr/devices', { method: 'POST', body: { action: 'retry', deviceId: d.Id } });
      toast(`Đã xử lý lại: ${r.processed.imported || 0} lượt ghi công`);
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200">
        <p className="text-[11px] text-slate-500 max-w-3xl">
          Máy chấm công vân tay gửi dữ liệu qua app Windows <b>ChumChum Chấm Công</b> cài trên 1 máy tính cùng mạng với máy vân tay. Mỗi mã chấm công
          trên máy cần gắn với 1 nhân viên; lượt chấm được ghi công, gắn ca và tính muộn / sớm như chấm trên điện thoại.
        </p>
        <div className="flex items-center gap-2">
          <button className={btnSecondary} onClick={load}>
            <Icon name="refresh" /> Nạp lại
          </button>
          {canEdit && (
            <button className={btnPrimary} onClick={() => setEdit({ Name: '', ImportFrom: todayStr(), IsActive: true, LocationId: null })}>
              <Icon name="plus" /> Thêm máy chấm công
            </button>
          )}
        </div>
      </div>

      {!devices ? (
        <div className="p-8 flex justify-center">
          <Spinner />
        </div>
      ) : !devices.length ? (
        <div className="p-8 text-center text-xs text-slate-500">
          Chưa có máy chấm công nào. Bấm <b>Thêm máy chấm công</b> để lấy khoá kết nối, rồi dán vào app trên máy tính ở tiệm.
        </div>
      ) : (
        <div className="p-4 grid gap-3 lg:grid-cols-2">
          {devices.map((d) => {
            const online = !!d.LastSeenAt && Date.now() - new Date(d.LastSeenAt).getTime() < ONLINE_MS;
            const c = d.Counts;
            return (
              <div key={d.Id} className={`border border-slate-200 rounded-lg ${d.IsActive ? '' : 'opacity-60'}`}>
                <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-slate-100">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${online ? 'bg-emerald-500' : d.LastSeenAt ? 'bg-rose-500' : 'bg-slate-300'}`} />
                      <h3 className="text-sm font-semibold text-slate-900 truncate">{d.Name}</h3>
                      {!d.IsActive && <Badge>Ngừng dùng</Badge>}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {online ? 'Đang kết nối' : d.LastSeenAt ? `Mất kết nối từ ${fmtDT(d.LastSeenAt)}` : 'Chưa kết nối lần nào'}
                      {d.LocationName ? ` · ${d.LocationName}` : ''} · nhận dữ liệu từ {d.ImportFrom.split('-').reverse().join('/')}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button className={rowIconBtn} title="Sửa" onClick={() => setEdit(d)}>
                        <Icon name="edit" />
                      </button>
                      <button className={rowIconBtn} title="Đổi khoá kết nối" onClick={() => rotate(d)}>
                        <Icon name="key" />
                      </button>
                      <button className={rowIconBtnDanger} title="Xoá" onClick={() => remove(d)}>
                        <Icon name="trash" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="px-4 py-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  <span>Kiểu máy: <b className="text-slate-800">{d.Model || '—'}</b></span>
                  <span>Số serial: <b className="text-slate-800">{d.Serial || '—'}</b></span>
                  <span>Địa chỉ máy: <b className="text-slate-800">{d.DeviceIp || '—'}</b></span>
                  <span>Giờ trên máy: <b className="text-slate-800">{d.DeviceTime ? fmtWall(d.DeviceTime) : '—'}</b></span>
                  <span>Mã chấm công trên máy: <b className="text-slate-800">{d.UserCount ?? '—'}</b></span>
                  <span>Lượt chấm trên máy: <b className="text-slate-800">{d.LogCount ?? '—'}</b></span>
                  <span>Đồng bộ gần nhất: <b className="text-slate-800">{fmtDT(d.LastSyncAt)}</b></span>
                  <span>
                    App: <b className="text-slate-800">{d.AgentHost || '—'}</b>
                    {d.AgentVersion ? ` · v${d.AgentVersion}` : ''} · khoá …{d.KeyHint}
                  </span>
                  {d.LastStatus && <span className="col-span-2 text-slate-500">Trạng thái app: {d.LastStatus}</span>}
                </div>
                <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <Badge tone="green">{c.imported || 0} đã ghi công</Badge>
                  {!!c.unmapped && <Badge tone="amber">{c.unmapped} chưa gắn nhân viên</Badge>}
                  {!!c.skipped && <Badge tone="red">{c.skipped} bỏ qua</Badge>}
                  {!!c.error && <Badge tone="red">{c.error} lỗi</Badge>}
                  {!!c.before && <Badge>{c.before} trước ngày nhận</Badge>}
                  <div className="flex-1" />
                  {canEdit && (!!c.skipped || !!c.error) && (
                    <button className={btnSecondary} onClick={() => retry(d)} title="Xử lý lại lượt bị bỏ qua / lỗi (vd sau khi bật chấm công cho nhân viên)">
                      <Icon name="refresh" /> Xử lý lại
                    </button>
                  )}
                  <button className={btnSecondary} onClick={() => setLogsOf(d)}>
                    <Icon name="list" /> Lượt chấm
                  </button>
                  <button className={btnPrimary} onClick={() => setUsersOf(d)}>
                    <Icon name="users" /> Mã chấm công
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {edit && (
        <DeviceModal
          device={edit}
          locations={locations}
          onClose={() => setEdit(null)}
          onSaved={(key, name) => {
            setEdit(null);
            if (key) setShownKey({ keyText: key, name });
            load();
          }}
        />
      )}
      {shownKey && <KeyModal name={shownKey.name} keyText={shownKey.keyText} onClose={() => setShownKey(null)} />}
      {usersOf && <DeviceUsersModal device={usersOf} canEdit={canEdit} onClose={() => (setUsersOf(null), load())} />}
      {logsOf && <DeviceLogsModal device={logsOf} onClose={() => setLogsOf(null)} />}
    </div>
  );
}

// ───────────────────────── Thêm / sửa máy ─────────────────────────

function DeviceModal({
  device,
  locations,
  onClose,
  onSaved,
}: {
  device: Partial<HrDevice>;
  locations: HrLocation[];
  onClose: () => void;
  onSaved: (key: string | null, name: string) => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<Partial<HrDevice>>(device);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof HrDevice>(k: K, v: HrDevice[K]) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ device: HrDevice; key?: string }>('/api/hr/devices', { method: 'POST', body: f });
      toast(f.Id ? 'Đã lưu máy chấm công' : 'Đã thêm máy chấm công');
      onSaved(r.key || null, r.device.Name);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={f.Id ? 'Sửa máy chấm công' : 'Thêm máy chấm công'}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={save} disabled={saving}>
            <Icon name="save" /> {f.Id ? 'Lưu' : 'Thêm & lấy khoá'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3">
        <div>
          <label className={labelCls}>Tên máy *</label>
          <input className={fieldCls} value={f.Name || ''} onChange={(e) => set('Name', e.target.value)} placeholder="VD: Máy vân tay tầng 5" autoFocus />
        </div>
        <div>
          <label className={labelCls}>Địa điểm</label>
          <select className={fieldCls} value={f.LocationId ?? ''} onChange={(e) => set('LocationId', e.target.value ? Number(e.target.value) : null)}>
            <option value="">— Không gắn —</option>
            {locations.map((l) => (
              <option key={l.Id} value={l.Id}>
                {l.Name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Ghi công từ ngày</label>
          <DateInput className={fieldCls} value={f.ImportFrom || ''} onChange={(e) => set('ImportFrom', e.target.value)} />
          <p className="text-[10px] text-slate-400 mt-1">
            Lượt chấm trên máy trước ngày này chỉ được lưu lại, KHÔNG ghi vào bảng công (tránh trùng với dữ liệu đang chấm ở HappyTime). Lùi ngày về trước
            thì các lượt cũ sẽ được ghi công.
          </p>
        </div>
        {f.Id && (
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={f.IsActive !== false} onChange={(e) => set('IsActive', e.target.checked)} /> Đang dùng
          </label>
        )}
      </div>
    </Modal>
  );
}

function KeyModal({ name, keyText, onClose }: { name: string; keyText: string; onClose: () => void }) {
  const { toast } = useApp();
  const server = typeof window !== 'undefined' ? window.location.origin : '';
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast('Đã sao chép'));
  return (
    <Modal
      title={`Khoá kết nối — ${name}`}
      subtitle="Khoá chỉ hiện 1 lần. Mất khoá thì bấm Đổi khoá để lấy khoá mới."
      onClose={onClose}
      width="max-w-xl"
      footer={
        <button className={btnPrimary} onClick={onClose}>
          Đã lưu khoá
        </button>
      }
    >
      <div className="p-5 space-y-3 text-xs text-slate-700">
        <div>
          <label className={labelCls}>Địa chỉ máy chủ</label>
          <div className="flex gap-2">
            <input className={`${inputCls} flex-1 font-mono`} readOnly value={server} />
            <button className={btnSecondary} onClick={() => copy(server)}>
              <Icon name="copy" /> Chép
            </button>
          </div>
        </div>
        <div>
          <label className={labelCls}>Khoá kết nối</label>
          <div className="flex gap-2">
            <input className={`${inputCls} flex-1 font-mono`} readOnly value={keyText} onFocus={(e) => e.target.select()} />
            <button className={btnSecondary} onClick={() => copy(keyText)}>
              <Icon name="copy" /> Chép
            </button>
          </div>
        </div>
        <ol className="list-decimal pl-5 space-y-1 text-[11px] text-slate-600">
          <li>Trên máy tính ở tiệm (cùng mạng với máy vân tay), mở app ChumChum Chấm Công (trang http://localhost:8820).</li>
          <li>Vào Cài đặt → dán Địa chỉ máy chủ và Khoá kết nối ở trên, nhập IP + cổng của máy vân tay → Lưu.</li>
          <li>Bấm Kiểm tra kết nối, rồi Đồng bộ ngay. Sau đó app tự đồng bộ theo chu kỳ.</li>
          <li>Quay lại đây → Mã chấm công → gắn từng mã trên máy với nhân viên.</li>
        </ol>
      </div>
    </Modal>
  );
}

// ───────────────────────── Gắn mã chấm công ↔ nhân viên ─────────────────────────

function DeviceUsersModal({ device, canEdit, onClose }: { device: HrDevice; canEdit: boolean; onClose: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [rows, setRows] = useState<DeviceUserRow[] | null>(null);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [q, setQ] = useState('');
  const [onlyUnmapped, setOnlyUnmapped] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ users: DeviceUserRow[]; employees: StaffOption[] }>(`/api/hr/devices?users=${device.Id}`);
      setRows(r.users);
      setStaff(r.employees);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, device.Id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const map = async (code: string, userId: number | null, prevUserId: number | null) => {
    setBusy(code);
    try {
      let processed: Record<string, number> = {};
      if (userId) {
        processed = (await api<{ processed: Record<string, number> }>('/api/hr/devices', { method: 'POST', body: { action: 'map', userId, code } })).processed;
      } else if (prevUserId) {
        await api('/api/hr/devices', { method: 'POST', body: { action: 'map', userId: prevUserId, code: null } });
      }
      toast(userId ? `Đã gắn mã ${code}${processed.imported ? ` · ghi công ${processed.imported} lượt` : ''}` : `Đã bỏ gắn mã ${code}`);
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const shown = useMemo(() => {
    const k = stripVn(q.trim());
    return (rows || []).filter(
      (r) =>
        (!onlyUnmapped || !r.UserId) &&
        (!k || stripVn(`${r.DeviceUserId} ${r.DeviceName || ''} ${r.EmployeeName || ''} ${r.CardNo || ''}`).includes(k))
    );
  }, [rows, q, onlyUnmapped]);

  const unmappedCount = (rows || []).filter((r) => !r.UserId).length;

  return (
    <Modal title={`Mã chấm công — ${device.Name}`} subtitle="Gắn mỗi mã trên máy với 1 nhân viên (mã dùng chung cho mọi máy)" onClose={onClose} width="max-w-4xl">
      <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center gap-3">
        <input className={`${inputCls} w-64`} placeholder="Tìm mã, tên trên máy, nhân viên…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={onlyUnmapped} onChange={(e) => setOnlyUnmapped(e.target.checked)} /> Chỉ mã chưa gắn ({unmappedCount})
        </label>
        <p className="text-[10px] text-slate-400 flex-1 text-right">Bấm ô Nhân viên rồi gõ tên / mã NV để tìm. Danh sách = người đã thiết lập chấm công, trừ tài khoản đánh dấu "không phải nhân sự"</p>
      </div>
      {!rows ? (
        <div className="p-8 flex justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left w-10`} title="Thứ tự trên máy vân tay (như app ChumChum Chấm Công)">STT</th>
                <th className={`${thCls} text-left`}>Mã CC</th>
                <th className={`${thCls} text-left`}>Tên trên máy</th>
                <th className={`${thCls} text-left`}>Mã thẻ</th>
                <th className={`${thCls} text-left`}>Lượt gần nhất</th>
                <th className={`${thCls} text-right`}>Đã ghi công</th>
                <th className={`${thCls} text-right`}>Chờ gắn</th>
                <th className={`${thCls} text-left w-64`}>Nhân viên</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.DeviceUserId} className="border-b border-slate-100">
                  <td className={`${tdCls} text-slate-400`}>{r.SortNo ?? ''}</td>
                  <td className={`${tdCls} font-mono font-semibold`}>{r.DeviceUserId}</td>
                  <td className={tdCls}>
                    {r.DeviceName || '—'}
                    {!r.OnDevice && <span className="text-[10px] text-slate-400"> (đã xoá khỏi máy)</span>}
                  </td>
                  <td className={`${tdCls} font-mono text-slate-500`}>{r.CardNo || ''}</td>
                  <td className={`${tdCls} text-slate-500`}>{fmtWall(r.LastPunch)}</td>
                  <td className={`${tdCls} text-right font-mono`}>{r.Imported || ''}</td>
                  <td className={`${tdCls} text-right font-mono ${r.Unmapped ? 'text-[#a35f2c] font-semibold' : ''}`}>{r.Unmapped || ''}</td>
                  <td className={tdCls}>
                    {canEdit ? (
                      <StaffPicker
                        staff={staff}
                        value={r.UserId}
                        code={r.DeviceUserId}
                        disabled={busy === r.DeviceUserId}
                        onChange={(userId) => map(r.DeviceUserId, userId, r.UserId)}
                      />
                    ) : (
                      r.EmployeeName || <span className="text-slate-400">Chưa gắn</span>
                    )}
                    {r.UserId && !r.EmployeeEnabled && <p className="text-[10px] text-rose-600 mt-0.5">Nhân viên chưa bật chấm công — lượt chấm sẽ bị bỏ qua</p>}
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-400">
                    {rows.length ? 'Không có mã phù hợp' : 'App chưa gửi danh sách mã chấm công — bấm Đồng bộ ngay trên app'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

// Chọn nhân viên có ô tìm kiếm (tên / mã NV / mã chấm công, bỏ dấu). Danh sách dùng position: fixed để không bị bảng cuộn cắt.
const searchKey = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

function StaffPicker({
  staff,
  value,
  code,
  disabled,
  onChange,
}: {
  staff: StaffOption[];
  value: number | null;
  code: string;
  disabled?: boolean;
  onChange: (userId: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const [hi, setHi] = useState(0);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const current = staff.find((s) => s.UserId === value) || null;

  const options = useMemo(() => {
    const k = searchKey(q.trim());
    const list = !k
      ? staff
      : staff.filter((s) => searchKey(`${s.Name} ${s.EmployeeCode} ${s.AttendanceCode || ''}`).includes(k));
    return list.slice(0, 80);
  }, [staff, q]);

  const place = () => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    const up = window.innerHeight - r.bottom < 280 && r.top > 280;
    setPos({ left: r.left, top: up ? r.top : r.bottom, width: Math.max(r.width, 280), up });
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node | null;
      if (t && (boxRef.current?.contains(t) || listRef.current?.contains(t))) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const pick = (userId: number | null) => {
    setOpen(false);
    setQ('');
    if (userId !== value) onChange(userId);
  };

  const label = (s: StaffOption) =>
    `${s.Name}${s.EmployeeCode ? ` (${s.EmployeeCode})` : ''}`;

  return (
    <div ref={boxRef} className="relative">
      <input
        className={fieldCls}
        disabled={disabled}
        placeholder={current ? label(current) : '— Chưa gắn — gõ để tìm'}
        value={open ? q : current ? label(current) : ''}
        onFocus={() => {
          setQ('');
          setHi(0);
          place();
          setOpen(true);
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setHi(0);
          if (!open) {
            place();
            setOpen(true);
          }
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHi((h) => Math.min(h + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (options[hi]) pick(options[hi].UserId);
          } else if (e.key === 'Escape') {
            setOpen(false);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {open && pos && (
        <div
          ref={listRef}
          className="fixed z-[200] bg-white border border-slate-200 rounded-md shadow-lg max-h-64 overflow-auto text-xs"
          style={{ left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top + 2 } : { top: pos.top + 2 }) }}
        >
          {value !== null && (
            <button type="button" className="w-full text-left px-3 py-2 text-rose-600 hover:bg-rose-50 border-b border-slate-100" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(null)}>
              Bỏ gắn mã {code}
            </button>
          )}
          {options.map((s, i) => (
            <button
              key={s.UserId}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(s.UserId)}
              className={`w-full text-left px-3 py-1.5 ${i === hi ? 'bg-[#fdf6ec]' : ''} ${s.UserId === value ? 'font-semibold text-[#a35f2c]' : 'text-slate-700'}`}
            >
              {label(s)}
              {s.AttendanceCode && s.AttendanceCode !== code && <span className="text-slate-400"> — đang gắn mã {s.AttendanceCode}</span>}
              {!s.Enabled && <span className="text-rose-500"> — chưa bật chấm công</span>}
            </button>
          ))}
          {!options.length && <p className="px-3 py-2 text-slate-400">Không tìm thấy nhân viên</p>}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Lượt chấm thô ─────────────────────────

function DeviceLogsModal({ device, onClose }: { device: HrDevice; onClose: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [status, setStatus] = useState('');
  const [code, setCode] = useState('');
  const [logs, setLogs] = useState<DeviceLog[] | null>(null);

  const load = useCallback(async () => {
    setLogs(null);
    try {
      const qs = new URLSearchParams({ logs: String(device.Id), limit: '500' });
      if (status) qs.set('status', status);
      if (code.trim()) qs.set('code', code.trim());
      setLogs((await api<{ logs: DeviceLog[] }>(`/api/hr/devices?${qs}`)).logs);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, device.Id, status, code, toast]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  return (
    <Modal title={`Lượt chấm từ máy — ${device.Name}`} subtitle="500 lượt gần nhất theo giờ trên máy" onClose={onClose} width="max-w-4xl">
      <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center gap-2">
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <input
          className={`${inputCls} w-32`}
          placeholder="Mã chấm công"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
        />
        <button className={btnSecondary} onClick={load}>
          <Icon name="search" /> Tìm
        </button>
      </div>
      {!logs ? (
        <div className="p-8 flex justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Giờ chấm</th>
                <th className={`${thCls} text-left`}>Mã CC</th>
                <th className={`${thCls} text-left`}>Nhân viên</th>
                <th className={`${thCls} text-left`}>Trạng thái</th>
                <th className={`${thCls} text-left`}>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => {
                const s = STATUS[l.Status] || { label: l.Status, tone: 'neutral' as BadgeTone };
                return (
                  <tr key={l.Id} className="border-b border-slate-100">
                    <td className={`${tdCls} font-mono`}>{fmtWall(l.LocalTime)}</td>
                    <td className={`${tdCls} font-mono font-semibold`}>{l.DeviceUserId}</td>
                    <td className={tdCls}>{l.EmployeeName || <span className="text-slate-400">—</span>}</td>
                    <td className={tdCls}>
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </td>
                    <td className={`${tdCls} text-slate-500`}>{l.Message || ''}</td>
                  </tr>
                );
              })}
              {!logs.length && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">
                    Chưa có lượt chấm
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
