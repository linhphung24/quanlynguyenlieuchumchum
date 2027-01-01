'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { fmtDate } from '@/lib/utils';
import { PeriodPicker, usePeriod } from '@/components/shared/period';
import { Segmented } from '@/components/shared/controls';
import {
  Badge,
  BadgeTone,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnDanger,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fmtMoney,
  fieldCls,
  labelCls,
  pageCls,
  selectedRowCls,
  tableWrapCls,
  tdCls,
  tfootCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

/**
 * Duyệt phiếu chi bán hàng (PCBH) — thu ngân lập trên app điện thoại kèm ảnh hàng hóa + giấy biên nhận.
 * Duyệt = sinh phiếu chi PC-xxxx trong Thu chi tiền mặt. Chỉ Kế toán / Quản lý (+ admin).
 */

type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
interface Photo {
  id: string;
  url: string;
  name: string;
}
interface Voucher {
  Id: number;
  Code: string;
  ShiftId: number | null;
  ShiftCode: string | null;
  ShiftStatus: string | null;
  Amount: number;
  Payee: string;
  Content: string;
  Note: string;
  GoodsPhotos: Photo[];
  ReceiptPhotos: Photo[];
  Status: Status;
  CreatedBy: string;
  CreatedAt: string;
  CreatedDate: string;
  ReviewedBy: string | null;
  ReviewedAt: string | null;
  ReviewNote: string | null;
  CashVoucherId: number | null;
  CashVoucherCode: string | null;
}

const STATUS: Record<Status, { label: string; tone: BadgeTone }> = {
  pending: { label: 'Chờ duyệt', tone: 'amber' },
  approved: { label: 'Đã duyệt', tone: 'green' },
  rejected: { label: 'Từ chối', tone: 'red' },
  cancelled: { label: 'Người lập huỷ', tone: 'neutral' },
};

const fmtDT = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
    : '';

export default function ExpenseApprovalPage() {
  const { toast } = useApp();
  const period = usePeriod('this_month');
  const { from, to } = period;
  const [status, setStatus] = useState<Status | ''>('pending');
  const [keyword, setKeyword] = useState('');
  const [rows, setRows] = useState<Voucher[]>([]);
  const [pending, setPending] = useState({ count: 0, amount: 0 });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Voucher | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ from, to });
      if (status) q.set('status', status);
      const res = await fetch(`/api/pos/expense-vouchers?${q}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi tải phiếu chi');
      setRows(data.vouchers || []);
      setPending(data.pending || { count: 0, amount: 0 });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, status, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const k = foldText(keyword.trim());
    if (!k) return rows;
    return rows.filter((r) =>
      [r.Code, r.Content, r.Payee, r.CreatedBy, r.ShiftCode, r.CashVoucherCode].some((x) => foldText(x).includes(k))
    );
  }, [rows, keyword]);

  const total = filtered.reduce((a, r) => a + r.Amount, 0);

  const onChanged = (v: Voucher) => {
    setSelected(null);
    setRows((prev) => prev.map((r) => (r.Id === v.Id ? v : r)));
    load();
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Trạng thái"
            value={status || 'all'}
            onChange={(v) => setStatus(v === 'all' ? '' : (v as Status))}
            options={[
              ['pending', `Chờ duyệt${pending.count ? ` (${pending.count})` : ''}`],
              ['approved', 'Đã duyệt'],
              ['rejected', 'Từ chối'],
              ['all', 'Tất cả'],
            ]}
          />
          <button type="button" className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status !== 'pending' && <PeriodPicker period={period} />}
          <SearchInput value={keyword} onChange={setKeyword} placeholder="Số phiếu, nội dung, người lập" className="w-56" />
        </div>
      </div>

      <KpiGrid cols={2}>
        <Kpi
          label="Chờ duyệt"
          value={`${fmtMoney(pending.amount)} ₫`}
          hint={`${pending.count} phiếu, duyệt xong mới ghi sổ quỹ`}
          variant={pending.count ? 'warn' : 'plain'}
          active={status === 'pending'}
          onClick={() => setStatus('pending')}
        />
        <Kpi label="Đang hiện" value={`${fmtMoney(total)} ₫`} hint={`${filtered.length} phiếu${status === 'pending' ? '' : `, ${period.label}`}`} />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-[13px] text-left">
          <thead className={theadCls}>
            <tr>
              <th className={thCls}>Nội dung chi</th>
              <th className={`${thCls} w-40 hidden md:table-cell`}>Số phiếu</th>
              <th className={`${thCls} w-44 hidden lg:table-cell`}>Người lập</th>
              <th className={`${thCls} w-32 text-right`}>Số tiền</th>
              <th className={`${thCls} w-20 text-right hidden xl:table-cell`}>Ảnh</th>
              <th className={`${thCls} w-36 hidden md:table-cell`}>Trạng thái</th>
              <th className={`${thCls} w-32 hidden xl:table-cell`}>Phiếu chi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-600">
                  {loading ? <Spinner /> : status === 'pending' ? 'Không có phiếu chi nào chờ duyệt.' : 'Không có phiếu chi nào khớp bộ lọc.'}
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.Id} onClick={() => setSelected(r)} className={`cursor-pointer align-top hover:bg-slate-50 ${selected?.Id === r.Id ? selectedRowCls : ''}`}>
                  <td className={tdCls}>
                    <span className="font-semibold">{r.Content}</span>
                    {r.Payee && <span className="block text-xs text-slate-600">{r.Payee}</span>}
                    <span className="block lg:hidden text-xs text-slate-600">
                      {r.CreatedBy} · {fmtDT(r.CreatedAt)}
                    </span>
                  </td>
                  <td className={`${tdCls} hidden md:table-cell tabular-nums whitespace-nowrap`}>
                    {r.Code}
                    {r.ShiftCode && <span className="block text-xs text-slate-600">Ca {r.ShiftCode}</span>}
                  </td>
                  <td className={`${tdCls} hidden lg:table-cell`}>
                    {r.CreatedBy}
                    <span className="block text-xs text-slate-600 tabular-nums">{fmtDT(r.CreatedAt)}</span>
                  </td>
                  <td className={`${tdCls} text-right tabular-nums font-semibold whitespace-nowrap`}>
                    {fmtMoney(r.Amount)}
                    <span className="block md:hidden mt-1">
                      <Badge tone={STATUS[r.Status]?.tone || 'neutral'}>{STATUS[r.Status]?.label || r.Status}</Badge>
                    </span>
                  </td>
                  <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums text-slate-600`}>{r.GoodsPhotos.length + r.ReceiptPhotos.length}</td>
                  <td className={`${tdCls} hidden md:table-cell`}>
                    <Badge tone={STATUS[r.Status]?.tone || 'neutral'}>{STATUS[r.Status]?.label || r.Status}</Badge>
                    {r.ReviewedBy && r.Status !== 'pending' && <span className="block text-xs text-slate-600 mt-0.5">{r.ReviewedBy}</span>}
                  </td>
                  <td className={`${tdCls} hidden xl:table-cell tabular-nums`}>{r.CashVoucherCode || ''}</td>
                </tr>
              ))
            )}
          </tbody>
          {filtered.length > 0 && (
            <tfoot className={tfootCls}>
              <tr className="font-semibold">
                <td className={tdCls}>{filtered.length} phiếu</td>
                <td className="hidden md:table-cell" />
                <td className="hidden lg:table-cell" />
                <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(total)}</td>
                <td className="hidden xl:table-cell" />
                <td className="hidden md:table-cell" />
                <td className="hidden xl:table-cell" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {selected && <ExpenseDetailModal voucher={selected} onClose={() => setSelected(null)} onChanged={onChanged} />}
    </div>
  );
}

function PhotoGrid({ title, photos }: { title: string; photos: Photo[] }) {
  return (
    <div>
      <p className={labelCls}>
        {title} ({photos.length})
      </p>
      {photos.length === 0 ? (
        <p className="text-xs text-slate-600">Không có ảnh</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="block aspect-square rounded-lg overflow-hidden bg-[#f4efe8]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.name} className="w-full h-full object-cover hover:opacity-90" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function ExpenseDetailModal({ voucher: v, onClose, onChanged }: { voucher: Voucher; onClose: () => void; onChanged: (v: Voucher) => void }) {
  const { toast } = useApp();
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<'view' | 'reject'>('view');
  const [busy, setBusy] = useState(false);

  const act = async (action: 'approve' | 'reject' | 'unapprove', extra: Record<string, string> = {}) => {
    if (action === 'reject' && !note.trim()) return toast('Nhập lý do từ chối', 'error');
    if (action === 'unapprove' && !confirm(v.CashVoucherCode ? `Bỏ duyệt và xoá phiếu chi ${v.CashVoucherCode} trong sổ quỹ?` : 'Đưa phiếu về chờ duyệt?')) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/pos/expense-vouchers/${v.Id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi xử lý phiếu chi');
      toast(
        action === 'approve'
          ? `Đã duyệt, ghi phiếu chi ${data.voucher?.CashVoucherCode || ''} vào sổ quỹ`
          : action === 'reject'
            ? 'Đã từ chối phiếu chi'
            : 'Đã đưa phiếu về chờ duyệt',
        'success'
      );
      onChanged(data.voucher);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const footer =
    v.Status === 'pending' ? (
      mode === 'reject' ? (
        <>
          <button type="button" className={btnSecondary} onClick={() => setMode('view')} disabled={busy}>
            Quay lại
          </button>
          <button type="button" className={btnDanger} onClick={() => act('reject', { reason: note })} disabled={busy}>
            <Icon name="x" /> Xác nhận từ chối
          </button>
        </>
      ) : (
        <>
          <button type="button" className={btnSecondary} onClick={() => setMode('reject')} disabled={busy}>
            <Icon name="x" /> Từ chối
          </button>
          <button type="button" className={btnPrimary} onClick={() => act('approve', { note })} disabled={busy}>
            <Icon name="check" /> {busy ? 'Đang duyệt...' : 'Duyệt & ghi sổ quỹ'}
          </button>
        </>
      )
    ) : v.Status === 'approved' || v.Status === 'rejected' ? (
      <button type="button" className={btnSecondary} onClick={() => act('unapprove')} disabled={busy}>
        <Icon name="undo" /> {v.Status === 'approved' ? 'Bỏ duyệt' : 'Bỏ từ chối'}
      </button>
    ) : null;

  return (
    <Modal
      title={`Phiếu chi bán hàng ${v.Code}`}
      subtitle={`${v.CreatedBy} · ${fmtDT(v.CreatedAt)}${v.ShiftCode ? ` · ca ${v.ShiftCode}` : ''}`}
      onClose={onClose}
      width="max-w-3xl"
      footer={footer}
    >
      <div className="p-5 space-y-5 text-[13px]">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <p className={labelCls}>Số tiền chi</p>
            <p className="font-extrabold tabular-nums text-lg leading-tight">{fmtMoney(v.Amount)} ₫</p>
          </div>
          <div className="md:col-span-2">
            <p className={labelCls}>Nội dung chi</p>
            <p className="text-slate-800">{v.Content}</p>
          </div>
          <div>
            <p className={labelCls}>Trạng thái</p>
            <Badge tone={STATUS[v.Status]?.tone || 'neutral'}>{STATUS[v.Status]?.label || v.Status}</Badge>
          </div>
          <div>
            <p className={labelCls}>Nơi mua / người nhận</p>
            <p className="text-slate-700">{v.Payee || 'Không ghi'}</p>
          </div>
          <div>
            <p className={labelCls}>Ngày ghi sổ</p>
            <p className="text-slate-700">{fmtDate(v.CreatedDate)}</p>
          </div>
          <div className="md:col-span-2">
            <p className={labelCls}>Ghi chú của người lập</p>
            <p className="text-slate-700 whitespace-pre-line">{v.Note || 'Không có'}</p>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <PhotoGrid title="Ảnh hàng hóa" photos={v.GoodsPhotos} />
          <PhotoGrid title="Ảnh giấy biên nhận / hóa đơn" photos={v.ReceiptPhotos} />
        </div>

        {v.Status !== 'pending' && (
          <div className="border-t border-slate-100 pt-3 text-slate-600">
            {STATUS[v.Status]?.label} bởi <b>{v.ReviewedBy}</b> lúc {fmtDT(v.ReviewedAt)}
            {v.ReviewNote && <span>: {v.ReviewNote}</span>}
            {v.CashVoucherCode && (
              <span>
                {' '}
                · Phiếu chi sổ quỹ: <b className="tabular-nums">{v.CashVoucherCode}</b>
              </span>
            )}
          </div>
        )}

        {v.Status === 'pending' && (
          <div>
            <label className={labelCls}>{mode === 'reject' ? 'Lý do từ chối (bắt buộc)' : 'Ghi chú duyệt (không bắt buộc)'}</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} className={fieldCls} maxLength={500} />
            {mode === 'reject' && (
              <p className="text-xs text-slate-600 mt-1">
                Phiếu không ghi vào sổ quỹ, nhưng vẫn tính là đã chi trong ca vì tiền đã rời két. Cần làm việc lại với người lập.
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
