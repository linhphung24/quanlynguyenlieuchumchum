'use client';

import React, { useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import DateInput from '@/components/shared/DateInput';
import { Modal, Spinner, btnPrimary, btnSecondary, inputCls, labelCls, theadCls, thCls } from '@/components/shared/ui';
import { todayStr } from '@/lib/utils';
import { monthLabel } from '@/lib/month';

interface UserSummary {
  userId: number;
  name: string;
  code: string | null;
  punches: number;
  changed: number;
  noShiftBefore: number;
  noShiftAfter: number;
  lateBefore: number;
  lateAfter: number;
  earlyBefore: number;
  earlyAfter: number;
}
interface Result {
  dryRun: boolean;
  punches: number;
  changed: number;
  skippedLocked: number;
  lockedMonths: string[];
  users: UserSummary[];
}

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

function Change({ a, b }: { a: number; b: number }) {
  if (a === b) return <span className="text-slate-500">{b}</span>;
  return (
    <span>
      <span className="text-slate-500 line-through mr-1">{a}</span>
      <b className={b > a ? 'text-rose-700' : 'text-emerald-700'}>{b}</b>
    </span>
  );
}

/**
 * Gắn lại ca cho lượt chấm đã có theo ca mặc định + lịch xếp ca HIỆN TẠI
 * (vd gán ca cho nhân viên sau khi đã chấm cả tháng). Xem trước rồi mới ghi.
 */
export default function HrReassignShiftsModal({
  month,
  filteredUserIds,
  onClose,
  onDone,
}: {
  month: string;
  /** Nhân viên đang hiện trên bảng (khi có tìm kiếm / lọc). null = không lọc. */
  filteredUserIds: number[] | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const today = todayStr();
  const end = lastDay(month);
  const [from, setFrom] = useState(`${month}-01`);
  const [to, setTo] = useState(end < today ? end : today < `${month}-01` ? `${month}-01` : today);
  const [scope, setScope] = useState<'all' | 'filtered'>(filteredUserIds ? 'filtered' : 'all');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Result | null>(null);

  const run = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const r = await api<Result>('/api/hr/attendance/reassign', {
        method: 'POST',
        body: { from, to, dryRun, userIds: scope === 'filtered' ? filteredUserIds : null },
      });
      if (dryRun) setPreview(r);
      else {
        toast(r.changed ? `Đã gắn lại ca cho ${r.changed} lượt chấm` : 'Không có lượt chấm nào cần đổi', 'success');
        onDone();
        onClose();
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const changedUsers = preview?.users.filter((u) => u.changed) || [];

  return (
    <Modal
      title="Gắn lại ca cho lượt chấm"
      subtitle={`Tháng ${monthLabel(month)} · theo ca mặc định trong hồ sơ + lịch xếp ca hiện tại`}
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <div className="flex justify-end gap-2">
          <button className={btnSecondary} onClick={onClose} disabled={busy}>
            Đóng
          </button>
          <button className={btnSecondary} onClick={() => run(true)} disabled={busy}>
            {busy && !preview ? <Spinner /> : null} Xem trước
          </button>
          <button
            className={btnPrimary}
            disabled={busy || !preview || !preview.changed}
            onClick={() => {
              if (confirm(`Gắn lại ca cho ${preview!.changed} lượt chấm của ${changedUsers.length} nhân viên?`)) run(false);
            }}
          >
            Gắn lại ca
          </button>
        </div>
      }
    >
      <div className="p-5 space-y-4 text-sm">
        <p className="text-[13px] text-[#5b4a3b]">
          Ca và số phút đi muộn / về sớm được gắn vào lượt chấm ngay lúc chấm. Nếu gán hoặc sửa ca <b>sau</b> khi nhân viên đã chấm, bấm
          nút này để tính lại theo cấu hình hiện tại. Giờ chấm và loại vào / ra giữ nguyên; tháng đã khoá bảng công được bỏ qua; lượt từ
          đơn quên chấm công đã chọn ca giữ nguyên.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className={labelCls}>Từ ngày</label>
            <DateInput className={inputCls} value={from} onChange={(e) => { setFrom(e.target.value); setPreview(null); }} />
          </div>
          <div>
            <label className={labelCls}>Đến ngày</label>
            <DateInput className={inputCls} value={to} onChange={(e) => { setTo(e.target.value); setPreview(null); }} />
          </div>
          <div>
            <label className={labelCls}>Nhân viên</label>
            <select
              className={inputCls}
              value={scope}
              onChange={(e) => { setScope(e.target.value as 'all' | 'filtered'); setPreview(null); }}
            >
              <option value="all">Tất cả nhân viên</option>
              {filteredUserIds && <option value="filtered">Đang hiện trên bảng ({filteredUserIds.length} người)</option>}
            </select>
          </div>
        </div>

        {preview && (
          <div className="space-y-2">
            <div className="text-[13px]">
              Xét <b>{preview.punches}</b> lượt chấm · sẽ đổi <b>{preview.changed}</b> lượt của <b>{changedUsers.length}</b> nhân viên
              {preview.skippedLocked > 0 && (
                <span className="text-amber-700">
                  {' '}
                  · bỏ qua {preview.skippedLocked} lượt thuộc tháng đã khoá ({preview.lockedMonths.join(', ')})
                </span>
              )}
            </div>
            {changedUsers.length > 0 ? (
              <div className="border border-[#e6dccf] rounded-xl overflow-auto max-h-[45vh]">
                <table className="w-full text-[13px]">
                  <thead className={theadCls}>
                    <tr>
                      <th className={`${thCls} text-left`}>Nhân viên</th>
                      <th className={`${thCls} text-right`}>Lượt đổi</th>
                      <th className={`${thCls} text-right`}>Lượt không có ca</th>
                      <th className={`${thCls} text-right`}>Lần đi muộn</th>
                      <th className={`${thCls} text-right`}>Lần về sớm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changedUsers.map((u) => (
                      <tr key={u.userId} className="border-b border-[#efe6db]">
                        <td className="px-3 py-1.5">
                          <b>{u.name}</b> {u.code && <span className="text-slate-500 text-xs">{u.code}</span>}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {u.changed}/{u.punches}
                        </td>
                        <td className="px-3 py-1.5 text-right"><Change a={u.noShiftBefore} b={u.noShiftAfter} /></td>
                        <td className="px-3 py-1.5 text-right"><Change a={u.lateBefore} b={u.lateAfter} /></td>
                        <td className="px-3 py-1.5 text-right"><Change a={u.earlyBefore} b={u.earlyAfter} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-[13px] text-slate-500">
                Không có lượt nào thay đổi. Nếu lượt vẫn &quot;không có ca&quot;, kiểm tra nhân viên đã được gán ca mặc định (Hồ sơ nhân viên)
                hoặc xếp ca chưa, và giờ chấm có nằm trong khung ca không.
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
