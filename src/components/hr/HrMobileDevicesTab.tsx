'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  BadgeTone,
  Icon,
  Kpi,
  KpiGrid,
  SearchInput,
  Spinner,
  btnSecondary,
  rowIconBtn,
  rowIconBtnDanger,
  tdCls,
  thCls,
  theadCls,
} from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';

/**
 * Điện thoại chấm công cần quản lý xác minh (bảng HrMobileDevices). Nhân viên gửi yêu cầu từ màn Chấm công trên app.
 * Máy đã xác minh → hết ca mà quên chấm ra, hệ thống tự chấm ra (quy định "Tự chấm ra khi hết ca").
 */

interface MobileDevice {
  Id: number;
  UserId: number;
  UserName: string;
  DeviceId: string;
  DeviceName: string;
  Platform: string;
  Status: 'pending' | 'approved' | 'rejected' | 'revoked';
  RequestedAt: string;
  LastSeenAt: string | null;
  DecidedBy: string | null;
  DecidedAt: string | null;
  Note: string | null;
}

const STATUS: Record<MobileDevice['Status'], { label: string; tone: BadgeTone }> = {
  pending: { label: 'Chờ xác minh', tone: 'amber' },
  approved: { label: 'Đã xác minh', tone: 'green' },
  rejected: { label: 'Từ chối', tone: 'red' },
  revoked: { label: 'Đã thu hồi', tone: 'neutral' },
};
const PLATFORM: Record<string, string> = {
  android: 'Android',
  ios: 'iPhone',
  pwa: 'Web app',
};

const fmtDT = (s: string | null) => {
  if (!s) return '—';
  const d = new Date(s);
  return `${fmtDate(d.toISOString())} ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
};
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

export function HrMobileDevicesTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [list, setList] = useState<MobileDevice[] | null>(null);
  const [filter, setFilter] = useState<'all' | MobileDevice['Status']>('pending');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await api<{ devices: MobileDevice[] }>('/api/hr/mobile-devices');
      setList(r.devices);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {
      pending: 0,
      approved: 0,
      rejected: 0,
      revoked: 0,
    };
    for (const d of list || []) c[d.Status]++;
    return c;
  }, [list]);

  const rows = useMemo(() => {
    const k = strip(q.trim());
    return (list || []).filter(
      (d) => (filter === 'all' || d.Status === filter) && (!k || strip(`${d.UserName} ${d.DeviceName} ${d.DeviceId}`).includes(k)),
    );
  }, [list, filter, q]);

  const act = async (d: MobileDevice, action: 'approve' | 'reject' | 'revoke' | 'delete') => {
    let note: string | null = null;
    if (action === 'reject' || action === 'revoke') {
      note = prompt(action === 'reject' ? 'Lý do từ chối (không bắt buộc):' : 'Lý do thu hồi (không bắt buộc):', '');
      if (note === null) return;
    }
    if (action === 'delete' && !confirm(`Xoá điện thoại "${d.DeviceName}" của ${d.UserName}?`)) return;
    setBusy(d.Id);
    try {
      await api('/api/hr/mobile-devices', {
        method: 'POST',
        body: { action, id: d.Id, note },
      });
      toast(
        action === 'approve' ? 'Đã xác minh điện thoại' : action === 'reject' ? 'Đã từ chối' : action === 'revoke' ? 'Đã thu hồi xác minh' : 'Đã xoá',
      );
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(0);
    }
  };

  // Mã máy trùng ở nhiều người = 1 điện thoại dùng chung để chấm hộ → cảnh báo
  const shared = useMemo(() => {
    const m = new Map<string, Set<number>>();
    for (const d of list || []) m.set(d.DeviceId, new Set([...Array.from(m.get(d.DeviceId) || []), d.UserId]));
    return new Set(
      Array.from(m.entries())
        .filter(([, s]) => s.size > 1)
        .map(([id]) => id),
    );
  }, [list]);

  return (
    <div>
      <div className="px-4 md:px-5 py-3 flex flex-wrap items-center gap-2 bg-[#f4efe8]">
        <p className="text-xs text-[#5b4a3b] flex-1 min-w-[260px]">
          Nhân viên bấm <b>"Gửi yêu cầu xác minh"</b> ở màn Chấm công trên app. Điện thoại đã xác minh: hết ca mà quên chấm ra, hệ thống tự chấm ra
          đúng giờ hết ca (bật / tắt ở tab Quy định). Cài lại app = mã máy mới, phải xác minh lại.
        </p>
        <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên, tên máy, mã máy" />
        <button className={btnSecondary} onClick={load}>
          <Icon name="refresh" /> Nạp lại
        </button>
      </div>
      <KpiGrid cols={5}>
        <Kpi
          label="Chờ xác minh"
          value={counts.pending}
          variant={counts.pending ? 'warn' : 'plain'}
          active={filter === 'pending'}
          onClick={() => setFilter('pending')}
        />
        <Kpi label="Đã xác minh" value={counts.approved} active={filter === 'approved'} onClick={() => setFilter('approved')} />
        <Kpi label="Từ chối" value={counts.rejected} active={filter === 'rejected'} onClick={() => setFilter('rejected')} />
        <Kpi label="Đã thu hồi" value={counts.revoked} active={filter === 'revoked'} onClick={() => setFilter('revoked')} />
        <Kpi label="Tất cả" value={list?.length ?? 0} active={filter === 'all'} onClick={() => setFilter('all')} />
      </KpiGrid>
      {!list ? (
        <div className="p-10">
          <Spinner />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Tên máy</th>
                <th className={thCls}>Mã máy (device ID)</th>
                <th className={thCls}>Gửi yêu cầu</th>
                <th className={thCls}>Chấm gần nhất</th>
                <th className={thCls}>Trạng thái</th>
                {canEdit && <th className={`${thCls} text-right`}>Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.Id} className="border-b border-[#e6dccf]">
                  <td className={`${tdCls} font-semibold`}>{d.UserName || `#${d.UserId}`}</td>
                  <td className={tdCls}>
                    <div className="flex items-center gap-1.5">
                      <Icon name="phone" /> {d.DeviceName || '—'}
                    </div>
                    <div className="text-[11px] text-[#7a6656]">{PLATFORM[d.Platform] || d.Platform}</div>
                  </td>
                  <td className={tdCls}>
                    <code className="text-xs bg-[#f4efe8] px-1.5 py-0.5 rounded select-all">{d.DeviceId}</code>
                    {shared.has(d.DeviceId) && (
                      <div className="mt-1">
                        <Badge tone="red" title="Cùng 1 điện thoại đăng ký cho nhiều người — có thể chấm công hộ">
                          Dùng chung nhiều người
                        </Badge>
                      </div>
                    )}
                  </td>
                  <td className={`${tdCls} whitespace-nowrap text-xs`}>{fmtDT(d.RequestedAt)}</td>
                  <td className={`${tdCls} whitespace-nowrap text-xs`}>{fmtDT(d.LastSeenAt)}</td>
                  <td className={tdCls}>
                    <Badge tone={STATUS[d.Status].tone}>{STATUS[d.Status].label}</Badge>
                    {d.DecidedBy && (
                      <div className="text-[11px] text-[#7a6656] mt-0.5">
                        {d.DecidedBy} · {fmtDT(d.DecidedAt)}
                        {d.Note ? ` · ${d.Note}` : ''}
                      </div>
                    )}
                  </td>
                  {canEdit && (
                    <td className={`${tdCls} text-right whitespace-nowrap`}>
                      {(d.Status === 'pending' || d.Status === 'rejected' || d.Status === 'revoked') && (
                        <button className={rowIconBtn} disabled={busy === d.Id} title="Xác minh" onClick={() => act(d, 'approve')}>
                          <Icon name="check" />
                        </button>
                      )}
                      {d.Status === 'pending' && (
                        <button className={rowIconBtnDanger} disabled={busy === d.Id} title="Từ chối" onClick={() => act(d, 'reject')}>
                          <Icon name="x" />
                        </button>
                      )}
                      {d.Status === 'approved' && (
                        <button className={rowIconBtnDanger} disabled={busy === d.Id} title="Thu hồi xác minh" onClick={() => act(d, 'revoke')}>
                          <Icon name="lock" />
                        </button>
                      )}
                      <button className={rowIconBtnDanger} disabled={busy === d.Id} title="Xoá" onClick={() => act(d, 'delete')}>
                        <Icon name="trash" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="px-3 py-10 text-center text-[#7a6656]">
                    Không có điện thoại nào
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
