'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { fmtDate, toLocalDateStr } from '@/lib/utils';
import DateInput from '@/components/shared/DateInput';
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
  inputCls,
  labelCls,
  pageCls,
  selectedRowCls,
  tdCls,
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
  const today = new Date();
  const [from, setFrom] = useState(toLocalDateStr(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(toLocalDateStr(today));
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
    const k = keyword.trim().toLowerCase();
    if (!k) return rows;
    return rows.filter((r) =>
      [r.Code, r.Content, r.Payee, r.CreatedBy, r.ShiftCode, r.CashVoucherCode].some((x) => (x || '').toLowerCase().includes(k))
    );
  }, [rows, keyword]);

  const totals = useMemo(() => {
    const sum = (st: Status) => filtered.filter((r) => r.Status === st).reduce((a, r) => a + r.Amount, 0);
    return { approved: sum('approved'), rejected: sum('rejected'), all: filtered.reduce((a, r) => a + r.Amount, 0) };
  }, [filtered]);

  const onChanged = (v: Voucher) => {
    setSelected(null);
    setRows((prev) => prev.map((r) => (r.Id === v.Id ? v : r)));
    load();
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Icon name="camera" />
          Phiếu chi do thu ngân lập trên app điện thoại (kèm ảnh hàng hóa + biên nhận). Duyệt = ghi phiếu chi vào sổ quỹ tiền mặt.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')} className={inputCls}>
            <option value="pending">Chờ duyệt</option>
            <option value="approved">Đã duyệt</option>
            <option value="rejected">Từ chối</option>
            <option value="cancelled">Người lập huỷ</option>
            <option value="">Tất cả</option>
          </select>
          {status !== 'pending' && (
            <>
              <DateInput value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} />
              <span className="text-slate-400">–</span>
              <DateInput value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} />
            </>
          )}
          <SearchInput value={keyword} onChange={setKeyword} placeholder="Mã, nội dung, người lập..." />
          <button type="button" className={btnIcon} onClick={load} title="Tải lại">
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      <KpiGrid cols={4}>
        <Kpi
          label="Chờ duyệt (tất cả)"
          value={pending.count}
          hint={`${fmtMoney(pending.amount)} đ`}
          tone={pending.count ? 'text-[#a35f2c]' : 'text-slate-900'}
          active={status === 'pending'}
          onClick={() => setStatus('pending')}
        />
        <Kpi label="Đã duyệt (đang lọc)" value={fmtMoney(totals.approved)} active={status === 'approved'} onClick={() => setStatus('approved')} />
        <Kpi label="Từ chối (đang lọc)" value={fmtMoney(totals.rejected)} active={status === 'rejected'} onClick={() => setStatus('rejected')} />
        <Kpi label="Số phiếu đang hiện" value={filtered.length} hint={`${fmtMoney(totals.all)} đ`} />
      </KpiGrid>

      <div className="flex-1 overflow-auto bg-white">
        {loading ? (
          <Spinner />
        ) : (
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Số phiếu</th>
                <th className={`${thCls} text-left`}>Ngày lập</th>
                <th className={`${thCls} text-left`}>Nội dung chi</th>
                <th className={`${thCls} text-left`}>Người lập · Ca</th>
                <th className={`${thCls} text-right`}>Số tiền</th>
                <th className={`${thCls} text-center`}>Ảnh</th>
                <th className={`${thCls} text-left`}>Trạng thái</th>
                <th className={`${thCls} text-left`}>Phiếu chi sổ quỹ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    {status === 'pending' ? 'Không có phiếu chi nào chờ duyệt' : 'Không có phiếu chi'}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr
                    key={r.Id}
                    onClick={() => setSelected(r)}
                    className={`cursor-pointer hover:bg-slate-50 ${selected?.Id === r.Id ? selectedRowCls : ''}`}
                  >
                    <td className={`${tdCls} font-mono text-slate-800`}>{r.Code}</td>
                    <td className={`${tdCls} text-slate-600 whitespace-nowrap`}>{fmtDT(r.CreatedAt)}</td>
                    <td className={tdCls}>
                      <p className="text-slate-800">{r.Content}</p>
                      {r.Payee && <p className="text-xs text-slate-400">Nơi mua / người nhận: {r.Payee}</p>}
                    </td>
                    <td className={`${tdCls} text-slate-600`}>
                      <p>{r.CreatedBy}</p>
                      <p className="text-xs text-slate-400">{r.ShiftCode || '—'}</p>
                    </td>
                    <td className={`${tdCls} text-right font-mono text-rose-700 whitespace-nowrap`}>{fmtMoney(r.Amount)}</td>
                    <td className={`${tdCls} text-center text-slate-500 whitespace-nowrap`}>
                      {r.GoodsPhotos.length + r.ReceiptPhotos.length}
                    </td>
                    <td className={tdCls}>
                      <Badge tone={STATUS[r.Status]?.tone || 'neutral'}>{STATUS[r.Status]?.label || r.Status}</Badge>
                      {r.ReviewedBy && r.Status !== 'pending' && <p className="text-[11px] text-slate-400 mt-0.5">{r.ReviewedBy}</p>}
                    </td>
                    <td className={`${tdCls} font-mono text-slate-600`}>{r.CashVoucherCode || ''}</td>
                  </tr>
                ))
              )}
            </tbody>
            {filtered.length > 0 && (
              <tfoot className="bg-slate-50 border-t border-slate-200 text-sm">
                <tr>
                  <td colSpan={4} className={`${tdCls} font-medium text-slate-600`}>
                    Cộng {filtered.length} phiếu
                  </td>
                  <td className={`${tdCls} text-right font-mono font-semibold`}>{fmtMoney(totals.all)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        )}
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
        <p className="text-xs text-slate-400">Không có ảnh</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="block aspect-square rounded border border-slate-200 overflow-hidden bg-slate-50">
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
          ? `Đã duyệt — ghi phiếu chi ${data.voucher?.CashVoucherCode || ''} vào sổ quỹ`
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
      footer={footer && <div className="flex justify-end gap-2">{footer}</div>}
    >
      <div className="p-5 space-y-4 overflow-y-auto">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <div>
            <p className={labelCls}>Số tiền chi</p>
            <p className="font-mono font-semibold text-rose-700 text-base">{fmtMoney(v.Amount)} đ</p>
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
            <p className="text-slate-700">{v.Payee || '—'}</p>
          </div>
          <div>
            <p className={labelCls}>Ngày ghi sổ</p>
            <p className="text-slate-700">{fmtDate(v.CreatedDate)}</p>
          </div>
          <div className="md:col-span-2">
            <p className={labelCls}>Ghi chú của người lập</p>
            <p className="text-slate-700 whitespace-pre-line">{v.Note || '—'}</p>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <PhotoGrid title="Ảnh hàng hóa" photos={v.GoodsPhotos} />
          <PhotoGrid title="Ảnh giấy biên nhận / hóa đơn" photos={v.ReceiptPhotos} />
        </div>

        {v.Status !== 'pending' && (
          <div className="text-sm border-t border-slate-100 pt-3 text-slate-600">
            {STATUS[v.Status]?.label} bởi <b>{v.ReviewedBy}</b> lúc {fmtDT(v.ReviewedAt)}
            {v.ReviewNote && <span> — {v.ReviewNote}</span>}
            {v.CashVoucherCode && (
              <span>
                {' '}
                · Phiếu chi sổ quỹ: <b className="font-mono">{v.CashVoucherCode}</b>
              </span>
            )}
          </div>
        )}

        {v.Status === 'pending' && (
          <div>
            <label className={labelCls}>{mode === 'reject' ? 'Lý do từ chối (bắt buộc)' : 'Ghi chú duyệt (không bắt buộc)'}</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} w-full`} maxLength={500} />
            {mode === 'reject' && (
              <p className="text-[11px] text-slate-400 mt-1">
                Từ chối: phiếu không ghi vào sổ quỹ; số tiền vẫn tính đã chi trong ca (tiền đã rời két) — cần xử lý với người lập.
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
