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
  btnDanger,
  btnPrimary,
  btnSecondary,
  fieldCls,
  inputCls,
  labelCls,
  pageCls,
  rowIconBtnDanger,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { fmtDate, todayStr } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook } from '@/lib/excelReport';
import { AttendanceDay, METHOD_LABELS, Punch, fmtMinutes, fmtTime } from './hrTypes';
import DateInput from '@/components/shared/DateInput';

const FEATURE = 'Menu_HR';

interface BoardRow {
  UserId: number;
  Name: string;
  Department: string;
  EmploymentType: string;
  OnShift: boolean;
  LastPunch: Punch | null;
  Today: AttendanceDay | null;
}

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

function methodText(p: Punch) {
  if (p.Method === 'gps') return `GPS${p.DistanceM !== null ? ` · ${p.DistanceM} m` : ''}`;
  if (p.Method === 'wifi') return `Wi-Fi${p.WifiSsid ? ` · ${p.WifiSsid}` : ''}`;
  if (p.Method === 'photo') {
    if (p.DistanceM === null) return 'Chụp ảnh · không có GPS';
    return `Chụp ảnh · cách ${p.DistanceM >= 1000 ? `${(p.DistanceM / 1000).toFixed(1)} km` : `${p.DistanceM} m`}`;
  }
  if (p.Method === 'device') return `Máy vân tay${p.DeviceName ? ` · ${p.DeviceName}` : ''}`;
  if (p.Method === 'auto') return `Tự chấm ra${p.DeviceName ? ` · ${p.DeviceName}` : ''}`;
  return METHOD_LABELS[p.Method] || p.Method;
}

export default function HrAttendancePage() {
  const { hasPermission, toast } = useApp();
  const api = useChatApi();
  const canEdit = hasPermission(FEATURE, 'edit');
  const [view, setView] = useState<'today' | 'log'>('today');
  const [board, setBoard] = useState<BoardRow[] | null>(null);
  const [boardFilter, setBoardFilter] = useState<'all' | 'on' | 'late' | 'none'>('all');
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [log, setLog] = useState<{
    punches: Punch[];
    days: AttendanceDay[];
  } | null>(null);
  const [q, setQ] = useState('');
  const [photo, setPhoto] = useState<Punch | null>(null);
  const [voiding, setVoiding] = useState<Punch | null>(null);

  const loadBoard = useCallback(async () => {
    try {
      const r = await api<{ board: BoardRow[] }>('/api/hr/attendance?board=1');
      setBoard(r.board);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  const loadLog = useCallback(async () => {
    setLog(null);
    try {
      setLog(await api(`/api/hr/attendance?from=${from}&to=${to}`));
    } catch (e) {
      toast((e as Error).message, 'error');
      setLog({ punches: [], days: [] });
    }
  }, [api, toast, from, to]);

  useEffect(() => {
    if (view !== 'today') return;
    loadBoard();
    const t = setInterval(loadBoard, 60_000);
    return () => clearInterval(t);
  }, [view, loadBoard]);

  useEffect(() => {
    if (view === 'log') loadLog();
  }, [view, loadLog]);

  const s = stripVn(q.trim());
  const boardRows = useMemo(
    () =>
      (board || []).filter((r) => {
        if (boardFilter === 'on' && !r.OnShift) return false;
        if (boardFilter === 'late' && !(r.Today?.LateMinutes ?? 0)) return false;
        if (boardFilter === 'none' && r.Today) return false;
        return !s || stripVn(`${r.Name} ${r.Department}`).includes(s);
      }),
    [board, boardFilter, s],
  );
  const punches = useMemo(() => (log?.punches || []).filter((p) => !s || stripVn(p.UserName).includes(s)), [log, s]);

  const exportExcel = async () => {
    if (!log) return;
    const company = await fetchCompanyLines();
    const days = log.days.filter((d) => !s || stripVn(d.UserName).includes(s));
    const sum = buildReportSheet({
      title: 'TỔNG HỢP CHẤM CÔNG THEO NGÀY',
      infoLines: [...company, `Từ ${fmtDate(from)} đến ${fmtDate(to)}`],
      columns: [
        { header: 'Ngày', width: 12 },
        { header: 'Nhân viên', width: 24 },
        { header: 'Ca', width: 28 },
        { header: 'Giờ vào', width: 9 },
        { header: 'Giờ ra', width: 9 },
        { header: 'Số giờ', width: 9, format: 'qty' },
        { header: 'Muộn (phút)', width: 11, format: 'qty' },
        { header: 'Sớm (phút)', width: 11, format: 'qty' },
        { header: 'Ghi chú', width: 26 },
      ],
      rows: days.map((d) => [
        fmtDate(d.WorkDate),
        d.UserName,
        d.Shifts.join(', '),
        fmtTime(d.FirstIn),
        fmtTime(d.LastOut),
        Math.round((d.Minutes / 60) * 100) / 100,
        d.LateMinutes,
        d.EarlyMinutes,
        [d.MissingOut ? 'Thiếu giờ ra' : '', d.OffShift ? 'Ngoài ca' : ''].filter(Boolean).join(', '),
      ]),
    });
    const detail = buildReportSheet({
      title: 'NHẬT KÝ CHẤM CÔNG',
      infoLines: [...company, `Từ ${fmtDate(from)} đến ${fmtDate(to)}`],
      columns: [
        { header: 'Ngày công', width: 12 },
        { header: 'Giờ', width: 8 },
        { header: 'Nhân viên', width: 24 },
        { header: 'Vào/Ra', width: 8 },
        { header: 'Ca', width: 28 },
        { header: 'Địa điểm', width: 20 },
        { header: 'Cách chấm', width: 18 },
        { header: 'Muộn', width: 8, format: 'qty' },
        { header: 'Sớm', width: 8, format: 'qty' },
        { header: 'Thiết bị', width: 20 },
        { header: 'Ghi chú', width: 30 },
      ],
      rows: punches.map((p) => [
        fmtDate(p.WorkDate),
        fmtTime(p.PunchAt),
        p.UserName,
        p.Kind === 'in' ? 'Vào' : 'Ra',
        p.ShiftName || '',
        p.LocationName || '',
        methodText(p),
        p.LateMinutes,
        p.EarlyMinutes,
        p.DeviceName || '',
        [p.IsVoid ? `ĐÃ HUỶ: ${p.VoidReason}` : '', p.Note || ''].filter(Boolean).join(' · '),
      ]),
    });
    writeWorkbook(
      [
        { name: 'Tổng hợp theo ngày', ws: sum },
        { name: 'Nhật ký', ws: detail },
      ],
      `Cham_cong_${from}_${to}.xlsx`,
    );
  };

  const total = board?.length || 0;
  const onShift = board?.filter((r) => r.OnShift).length || 0;
  const late = board?.filter((r) => (r.Today?.LateMinutes ?? 0) > 0).length || 0;
  const none = board?.filter((r) => !r.Today).length || 0;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-1 text-xs">
          {(['today', 'log'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-3 py-1.5 border-b-2 ${view === v ? 'border-[#c8773a] text-slate-900 font-semibold' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {v === 'today' ? 'Hôm nay' : 'Nhật ký chấm công'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {view === 'log' && (
            <>
              <DateInput className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-slate-400">→</span>
              <DateInput className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên" />
          <button className={btnSecondary} onClick={view === 'today' ? loadBoard : loadLog}>
            <Icon name="refresh" /> Nạp lại
          </button>
          {view === 'log' && (
            <button className={btnPrimary} onClick={exportExcel} disabled={!log}>
              <Icon name="export" /> Xuất Excel
            </button>
          )}
        </div>
      </div>

      {view === 'today' && (
        <>
          <KpiGrid cols={4}>
            <Kpi
              label="Đang trong ca"
              value={`${onShift}/${total}`}
              tone="text-emerald-700"
              active={boardFilter === 'on'}
              onClick={() => setBoardFilter(boardFilter === 'on' ? 'all' : 'on')}
            />
            <Kpi label="Đã chấm hôm nay" value={total - none} active={boardFilter === 'all'} onClick={() => setBoardFilter('all')} />
            <Kpi
              label="Đi muộn hôm nay"
              value={late}
              tone={late ? 'text-rose-700' : undefined}
              active={boardFilter === 'late'}
              onClick={() => setBoardFilter(boardFilter === 'late' ? 'all' : 'late')}
            />
            <Kpi
              label="Chưa chấm"
              value={none}
              hint="gồm cả người nghỉ / chưa tới ca"
              active={boardFilter === 'none'}
              onClick={() => setBoardFilter(boardFilter === 'none' ? 'all' : 'none')}
            />
          </KpiGrid>
          <div className="flex-1 overflow-auto bg-white">
            {!board ? (
              <div className="p-8">
                <Spinner />
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className={theadCls}>
                  <tr className="text-left">
                    <th className={thCls}>Nhân viên</th>
                    <th className={thCls}>Trạng thái</th>
                    <th className={thCls}>Ca</th>
                    <th className={thCls}>Vào</th>
                    <th className={thCls}>Ra</th>
                    <th className={`${thCls} text-right`}>Giờ làm</th>
                    <th className={`${thCls} text-right`}>Muộn</th>
                    <th className={`${thCls} text-right`}>Về sớm</th>
                    <th className={thCls}>Chấm gần nhất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {board.length === 0 && (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-400">
                        Chưa có nhân viên nào bật chấm công — thiết lập ở trang Nhân viên chấm công.
                      </td>
                    </tr>
                  )}
                  {boardRows.map((r) => (
                    <tr key={r.UserId} className="hover:bg-slate-50">
                      <td className={tdCls}>
                        <div className="font-semibold text-slate-900">{r.Name}</div>
                        <div className="text-[11px] text-slate-500">{r.Department}</div>
                      </td>
                      <td className={tdCls}>
                        {r.OnShift ? (
                          <Badge tone="green">Đang trong ca</Badge>
                        ) : r.Today ? (
                          <Badge>Đã về</Badge>
                        ) : (
                          <span className="text-slate-400">Chưa chấm</span>
                        )}
                      </td>
                      <td className={tdCls}>{r.Today?.Shifts.join(', ')}</td>
                      <td className={`${tdCls} font-mono`}>{fmtTime(r.Today?.FirstIn)}</td>
                      <td className={`${tdCls} font-mono`}>{fmtTime(r.Today?.LastOut)}</td>
                      <td className={`${tdCls} text-right font-mono`}>{r.Today ? fmtMinutes(r.Today.Minutes) : ''}</td>
                      <td className={`${tdCls} text-right font-mono ${r.Today?.LateMinutes ? 'text-rose-700' : ''}`}>{r.Today?.LateMinutes || ''}</td>
                      <td className={`${tdCls} text-right font-mono ${r.Today?.EarlyMinutes ? 'text-rose-700' : ''}`}>{r.Today?.EarlyMinutes || ''}</td>
                      <td className={tdCls}>
                        {r.LastPunch && (
                          <button className="text-left hover:underline" onClick={() => setPhoto(r.LastPunch)}>
                            {r.LastPunch.Kind === 'in' ? 'Vào' : 'Ra'} {fmtTime(r.LastPunch.PunchAt)} · {r.LastPunch.LocationName} · {methodText(r.LastPunch)}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {view === 'log' && (
        <div className="flex-1 overflow-auto bg-white">
          {!log ? (
            <div className="p-8">
              <Spinner />
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className={theadCls}>
                <tr className="text-left">
                  <th className={thCls}>Ngày công</th>
                  <th className={thCls}>Giờ</th>
                  <th className={thCls}>Nhân viên</th>
                  <th className={thCls}>Vào / Ra</th>
                  <th className={thCls}>Ca</th>
                  <th className={thCls}>Địa điểm · cách chấm</th>
                  <th className={`${thCls} text-right`}>Muộn / Sớm</th>
                  <th className={thCls}>Ảnh</th>
                  <th className={thCls}>Thiết bị · ghi chú</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {punches.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      Không có lượt chấm trong khoảng ngày này
                    </td>
                  </tr>
                )}
                {punches.map((p) => (
                  <tr key={p.Id} className={`hover:bg-slate-50 ${p.IsVoid ? 'opacity-50 line-through' : ''}`}>
                    <td className={tdCls}>{fmtDate(p.WorkDate)}</td>
                    <td className={`${tdCls} font-mono`}>{fmtTime(p.PunchAt)}</td>
                    <td className={`${tdCls} font-semibold`}>{p.UserName}</td>
                    <td className={tdCls}>{p.Kind === 'in' ? <Badge tone="green">Vào</Badge> : <Badge>Ra</Badge>}</td>
                    <td className={tdCls}>{p.ShiftName || (p.OffShift ? <span className="text-[#a35f2c]">Ngoài ca</span> : '')}</td>
                    <td className={`${tdCls} ${p.Method === 'photo' ? 'text-amber-700' : ''}`} title={p.Method === 'photo' ? 'Chấm bằng ảnh ngoài vùng — kiểm tra ảnh' : undefined}>
                      {p.LocationName} · {methodText(p)}
                    </td>
                    <td className={`${tdCls} text-right font-mono ${p.LateMinutes || p.EarlyMinutes ? 'text-rose-700' : ''}`}>
                      {p.LateMinutes ? `muộn ${p.LateMinutes}p` : p.EarlyMinutes ? `sớm ${p.EarlyMinutes}p` : ''}
                    </td>
                    <td className={tdCls}>
                      {p.SelfieUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.SelfieUrl} alt="" className="w-9 h-9 object-cover rounded cursor-pointer" onClick={() => setPhoto(p)} />
                      )}
                    </td>
                    <td className={`${tdCls} text-[11px] text-slate-500`}>
                      {[p.DeviceName, p.Note, p.IsVoid ? `Huỷ bởi ${p.VoidBy}: ${p.VoidReason}` : ''].filter(Boolean).join(' · ')}
                    </td>
                    <td className={`${tdCls} text-right`}>
                      {canEdit && !p.IsVoid && (
                        <button className={rowIconBtnDanger} title="Huỷ lượt chấm sai" onClick={() => setVoiding(p)}>
                          <Icon name="trash" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {photo && (
        <Modal
          title={`${photo.UserName} — chấm ${photo.Kind === 'in' ? 'vào' : 'ra'} ${fmtTime(photo.PunchAt)} ${fmtDate(photo.WorkDate)}`}
          onClose={() => setPhoto(null)}
        >
          <div className="p-5">
            <div className="space-y-2 text-xs">
              {photo.SelfieUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.SelfieUrl} alt="" className="w-full max-h-[60vh] object-contain rounded bg-slate-100" />
              ) : (
                <p className="text-slate-400">Không có ảnh selfie</p>
              )}
              <p>
                {photo.LocationName} · {methodText(photo)}
                {photo.AccuracyM ? ` · sai số GPS ~${Math.round(photo.AccuracyM)} m` : ''}
              </p>
              {photo.ShiftName && <p>Ca: {photo.ShiftName}</p>}
              {photo.DeviceName && <p className="text-slate-500">Thiết bị: {photo.DeviceName}</p>}
            </div>
          </div>
        </Modal>
      )}

      {voiding && (
        <VoidModal
          punch={voiding}
          onClose={() => setVoiding(null)}
          onDone={() => {
            setVoiding(null);
            loadLog();
          }}
        />
      )}
    </div>
  );
}

function VoidModal({ punch, onClose, onDone }: { punch: Punch; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      await api(`/api/hr/attendance/${punch.Id}`, {
        method: 'POST',
        body: { action: 'void', reason },
      });
      toast('Đã huỷ lượt chấm');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title="Huỷ lượt chấm công"
      subtitle={`${punch.UserName} · ${punch.Kind === 'in' ? 'Vào' : 'Ra'} ${fmtTime(punch.PunchAt)} ${fmtDate(punch.WorkDate)}`}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnDanger} onClick={submit} disabled={saving || !reason.trim()}>
            Huỷ lượt chấm
          </button>
        </>
      }
    >
      <div className="p-5">
        <label className={labelCls}>Lý do *</label>
        <input className={fieldCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Chấm nhầm, chấm hộ..." autoFocus />
        <p className="mt-2 text-[11px] text-slate-500">Lượt chấm không bị xoá, chỉ đánh dấu huỷ để còn dấu vết.</p>
      </div>
    </Modal>
  );
}
