'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { btnIcon, 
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
  labelCls,
  pageCls,
  rowIconBtnDanger,
  selectedRowCls,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { MonthNav, Tabs } from '@/components/shared/controls';
import { fetchCompanyLines } from '@/lib/excelReport';
import { exportPayrollExcel } from './payrollExcel';
import {
  ADJ_KIND_LABELS,
  AdjKind,
  PayAdjustment,
  Payroll,
  Payslip,
  PayslipDetail,
  monthLabel,
  shiftMonth,
  thisMonth,
} from './hrTypes';
import { bucket, PayslipView } from './PayslipView';

type Row = Pick<Payslip, 'UserId' | 'UserName' | 'Gross' | 'Deductions' | 'Net' | 'Detail'> &
  Partial<Pick<Payslip, 'Id' | 'EmployeeStatus' | 'EmployeeNote' | 'EmployeeAt'>>;

interface PayrollData {
  month: string;
  payroll: Payroll | null;
  payslips: Payslip[];
  adjustments: PayAdjustment[];
  preview: Row[] | null;
  rights: { view: boolean; create: boolean; edit: boolean; delete: boolean };
}

const STATUS_LABEL = {
  draft: 'Bản nháp',
  published: 'Đã công bố',
  paid: 'Đã chi lương',
} as const;

const stripVn = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

const workText = (d: PayslipDetail) =>
  d.salaryType === 'hourly' ? `${d.hours} giờ` : `${d.units + d.paidLeave + d.business + (d.salaryType === 'monthly' ? d.holidayPaidDays : 0)} công`;

export default function HrPayrollPage() {
  const { toast } = useApp();
  const api = useChatApi();
  const [month, setMonth] = useState(() => shiftMonth(thisMonth(), -1));
  const [data, setData] = useState<PayrollData | null>(null);
  const [tab, setTab] = useState<'slips' | 'adj'>('slips');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [addAdj, setAddAdj] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setData(null);
    try {
      const r = await api<PayrollData>(`/api/hr/payroll?month=${month}`);
      // Đổi tháng nhanh: bỏ kết quả của tháng cũ về sau
      if (seq === loadSeq.current) setData(r);
    } catch (e) {
      if (seq === loadSeq.current) toast((e as Error).message, 'error');
    }
  }, [api, toast, month]);

  useEffect(() => {
    load();
  }, [load]);

  const rows: Row[] = useMemo(() => (data ? (data.payroll ? data.payslips : data.preview || []) : []), [data]);
  const s = stripVn(q.trim());
  const shown = useMemo(() => rows.filter((r) => !s || stripVn(`${r.UserName} ${r.Detail.department || ''}`).includes(s)), [rows, s]);
  const status = data?.payroll?.Status || null;
  const rights = data?.rights;
  const total = (k: 'Gross' | 'Deductions' | 'Net') => rows.reduce((a, r) => a + r[k], 0);
  const feedback = rows.filter((r) => r.EmployeeStatus === 'feedback').length;
  const confirmed = rows.filter((r) => r.EmployeeStatus === 'confirmed').length;
  const warnings = rows.filter((r) => r.Detail.warnings?.length).length;

  const sums = bucket(shown.flatMap((r) => r.Detail.lines));

  const act = async (action: string, extra: Record<string, unknown> = {}, ok?: string) => {
    setBusy(true);
    try {
      await api('/api/hr/payroll', {
        method: 'POST',
        body: { action, month, ...extra },
      });
      setData(await api<PayrollData>(`/api/hr/payroll?month=${month}`));
      if (ok) toast(ok, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const compute = () => act('compute', {}, 'Đã tính bảng lương (bản nháp)');
  const publish = () => {
    if (
      !confirm(
        `Công bố bảng lương tháng ${monthLabel(month)}?\n\n- Tính lại lần cuối theo bảng công hiện tại\n- KHOÁ bảng công tháng này\n- Nhân viên xem phiếu lương trên app`,
      )
    )
      return;
    act('publish', {}, 'Đã công bố — nhân viên đã nhận thông báo');
  };
  const unpublish = () => {
    if (
      !confirm('Huỷ công bố để sửa? Nhân viên sẽ không thấy phiếu lương tới khi công bố lại. Bảng công vẫn khoá (mở khoá ở trang Bảng công nếu cần sửa công).')
    )
      return;
    act('unpublish', {}, 'Đã huỷ công bố');
  };
  const removeAdj = async (a: PayAdjustment) => {
    if (!confirm(`Xoá ${ADJ_KIND_LABELS[a.Kind].toLowerCase()} ${fmtMoney(a.Amount)} của ${a.UserName}?`)) return;
    try {
      await api('/api/hr/payroll', {
        method: 'POST',
        body: { action: 'delete_adjustment', id: a.Id, month },
      });
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const exportExcel = async () => {
    const company = await fetchCompanyLines();
    exportPayrollExcel({ month, rows: shown, company, statusLabel: status ? STATUS_LABEL[status] : 'Bản tính thử (chưa lưu)' });
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 flex-wrap">
          <MonthNav value={month} onChange={setMonth} />
          {data &&
            (status ? (
              <Badge tone={status === 'draft' ? 'neutral' : status === 'published' ? 'amber' : 'green'}>{STATUS_LABEL[status]}</Badge>
            ) : (
              <Badge title="Số liệu tính thử theo bảng công hiện tại, chưa lưu">Tính thử, chưa lưu</Badge>
            ))}
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              ['slips', 'Phiếu lương'],
              ['adj', `Thưởng, khấu trừ, tạm ứng${data ? ` (${data.adjustments.length})` : ''}`],
            ]}
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên" className="w-40" />
          <button className={btnIcon} onClick={load} disabled={busy} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
          <button className={btnSecondary} onClick={exportExcel} disabled={!data || !rows.length}>
            <Icon name="export" /> Xuất Excel
          </button>
          {rights?.create && (!status || status === 'draft') && (
            <button className={status ? btnSecondary : btnPrimary} onClick={compute} disabled={busy || !data}>
              <Icon name="calc" /> {status ? 'Tính lại' : 'Tính & lưu nháp'}
            </button>
          )}
          {rights?.edit && status === 'draft' && (
            <button className={btnPrimary} onClick={publish} disabled={busy}>
              <Icon name="send" /> Công bố
            </button>
          )}
          {rights?.edit && status === 'published' && (
            <>
              <button className={btnSecondary} onClick={unpublish} disabled={busy}>
                <Icon name="undo" /> Huỷ công bố
              </button>
              <button className={btnPrimary} onClick={() => setPaying(true)} disabled={busy}>
                <Icon name="cash" /> Đã chi lương
              </button>
            </>
          )}
        </div>
      </div>
      <KpiGrid cols={5}>
        <Kpi
          label="Nhân viên"
          value={rows.length}
          hint={warnings ? `${warnings} phiếu cần kiểm tra` : undefined}
          tone={warnings ? 'text-[#a35f2c]' : undefined}
        />
        <Kpi label="Tổng thu nhập" value={fmtMoney(total('Gross'))} />
        <Kpi label="Tổng khấu trừ" value={fmtMoney(total('Deductions'))} />
        <Kpi label="Thực lĩnh" value={fmtMoney(total('Net'))} variant="good" />
        <Kpi
          label="Nhân viên xác nhận"
          value={status && status !== 'draft' ? `${confirmed}/${rows.length}` : '—'}
          hint={feedback ? `${feedback} phản hồi chưa đồng ý` : data?.payroll?.CashVoucherId ? `Phiếu chi #${data.payroll.CashVoucherId}` : undefined}
          tone={feedback ? 'text-rose-700' : undefined}
        />
      </KpiGrid>

      <div className="flex-1 overflow-auto bg-white">
        {!data ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : tab === 'slips' ? (
          <table className="w-full min-w-[56rem] text-[13px]">
            <thead className={theadCls}>
              <tr className="text-left">
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Công / giờ</th>
                <th className={`${thCls} text-right`}>Lương chính</th>
                <th className={`${thCls} text-right`}>Phụ cấp + thưởng</th>
                <th className={`${thCls} text-right`}>Phạt</th>
                <th className={`${thCls} text-right`}>BH + khác</th>
                <th className={`${thCls} text-right`}>Thực lĩnh</th>
                <th className={thCls}>Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    Chưa có nhân viên nào được thiết lập chấm công trong tháng này.
                  </td>
                </tr>
              )}
              {shown.map((r) => {
                const b = bucket(r.Detail.lines);
                return (
                  <tr
                    key={r.UserId}
                    className={`cursor-pointer hover:bg-slate-50 ${open?.UserId === r.UserId ? selectedRowCls : ''}`}
                    onClick={() => setOpen(r)}
                  >
                    <td className={tdCls}>
                      <div className="font-semibold text-slate-900">{r.UserName}</div>
                      {r.Detail.department && <div className="text-xs text-slate-500">{r.Detail.department}</div>}
                    </td>
                    <td className={`${tdCls} tabular-nums`}>
                      {workText(r.Detail)}
                      {r.Detail.otHours ? <span className="text-slate-500"> +{r.Detail.otHours}h TC</span> : null}
                    </td>
                    <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(b.main + b.ot)}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(b.allowance + b.bonus)}</td>
                    <td className={`${tdCls} text-right tabular-nums ${b.fine ? 'text-rose-700' : ''}`}>{b.fine ? fmtMoney(b.fine) : ''}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{b.insurance + b.other ? fmtMoney(b.insurance + b.other) : ''}</td>
                    <td className={`${tdCls} text-right tabular-nums font-semibold ${r.Net < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{fmtMoney(r.Net)}</td>
                    <td className={tdCls}>
                      {r.EmployeeStatus === 'confirmed' && <Badge tone="green">Đã xác nhận</Badge>}
                      {r.EmployeeStatus === 'feedback' && (
                        <Badge tone="red" title={r.EmployeeNote || ''}>
                          Phản hồi
                        </Badge>
                      )}
                      {r.Detail.warnings?.length > 0 && <div className="text-xs text-[#a35f2c]">{r.Detail.warnings.join(' · ')}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {shown.length > 0 && (
              <tfoot className="bg-slate-50 font-semibold border-t border-slate-200">
                <tr>
                  <td className={tdCls} colSpan={2}>
                    Cộng {shown.length} người
                  </td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(sums.main + sums.ot)}</td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(sums.allowance + sums.bonus)}</td>
                  <td className={`${tdCls} text-right tabular-nums`}>{sums.fine ? fmtMoney(sums.fine) : ''}</td>
                  <td className={`${tdCls} text-right tabular-nums`}>{sums.insurance + sums.other ? fmtMoney(sums.insurance + sums.other) : ''}</td>
                  <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(shown.reduce((a, r) => a + r.Net, 0))}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        ) : (
          <div>
            <div className="px-4 py-2 flex items-center justify-between border-b border-slate-100">
              <p className="text-xs text-slate-500">
                Khoản cộng / trừ nhập tay cho tháng {monthLabel(month)}. Sửa được khi bảng lương chưa công bố; bấm &quot;Tính lại&quot; để áp vào bảng lương.
              </p>
              {rights?.create && (!status || status === 'draft') && (
                <button className={btnPrimary} onClick={() => setAddAdj(true)}>
                  <Icon name="plus" /> Thêm khoản
                </button>
              )}
            </div>
            <table className="w-full min-w-[56rem] text-[13px]">
              <thead className={theadCls}>
                <tr className="text-left">
                  <th className={thCls}>Nhân viên</th>
                  <th className={thCls}>Loại</th>
                  <th className={thCls}>Nội dung</th>
                  <th className={`${thCls} text-right`}>Số tiền</th>
                  <th className={thCls}>Người nhập</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.adjustments.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-500">
                      Chưa có khoản nào.
                    </td>
                  </tr>
                )}
                {data.adjustments.map((a) => (
                  <tr key={a.Id}>
                    <td className={`${tdCls} font-semibold text-slate-900`}>{a.UserName}</td>
                    <td className={tdCls}>
                      <Badge tone={a.Kind === 'bonus' || a.Kind === 'supplement' ? 'green' : a.Kind === 'advance' ? 'amber' : 'red'}>{ADJ_KIND_LABELS[a.Kind]}</Badge>
                    </td>
                    <td className={tdCls}>{a.Note}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(a.Amount)}</td>
                    <td className={`${tdCls} text-slate-500`}>{a.CreatedBy}</td>
                    <td className={`${tdCls} text-right`}>
                      {rights?.create && (!status || status === 'draft') && (
                        <button className={rowIconBtnDanger} title="Xoá" onClick={() => removeAdj(a)}>
                          <Icon name="trash" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {open && <PayslipModal row={open} onClose={() => setOpen(null)} />}
      {addAdj && (
        <AdjustmentModal
          month={month}
          people={rows.map((r) => ({ id: r.UserId, name: r.UserName }))}
          onClose={() => setAddAdj(false)}
          onSaved={() => {
            setAddAdj(false);
            load();
          }}
        />
      )}
      {paying && data?.payroll && (
        <PaidModal
          month={month}
          total={total('Net')}
          onClose={() => setPaying(false)}
          onConfirm={async (createVoucher) => {
            setPaying(false);
            await act('mark_paid', { createVoucher }, createVoucher ? 'Đã ghi nhận chi lương + lập phiếu chi' : 'Đã ghi nhận chi lương');
          }}
        />
      )}
    </div>
  );
}

function PayslipModal({ row, onClose }: { row: Row; onClose: () => void }) {
  return (
    <Modal
      title={`Phiếu lương — ${row.UserName}`}
      subtitle={`Tháng ${monthLabel(row.Detail.month)}${row.Detail.employeeCode ? ` · ${row.Detail.employeeCode}` : ''}`}
      onClose={onClose}
      width="max-w-2xl"
    >
      <div className="p-5">
        <PayslipView d={row.Detail} />
        {row.EmployeeStatus && (
          <div className={`mt-3 text-xs p-2 rounded ${row.EmployeeStatus === 'confirmed' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
            {row.EmployeeStatus === 'confirmed' ? 'Nhân viên đã xác nhận' : 'Nhân viên phản hồi'}
            {row.EmployeeAt ? ` lúc ${new Date(row.EmployeeAt).toLocaleString('vi-VN')}` : ''}
            {row.EmployeeNote ? `: ${row.EmployeeNote}` : ''}
          </div>
        )}
      </div>
    </Modal>
  );
}

function AdjustmentModal({
  month,
  people,
  onClose,
  onSaved,
}: {
  month: string;
  people: { id: number; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [userId, setUserId] = useState(people[0]?.id || 0);
  const [kind, setKind] = useState<AdjKind>('bonus');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await api('/api/hr/payroll', {
        method: 'POST',
        body: {
          action: 'adjustment',
          month,
          adjustment: {
            YearMonth: month,
            UserId: userId,
            Kind: kind,
            Amount: Number(amount.replace(/\D/g, '')),
            Note: note,
          },
        },
      });
      toast('Đã thêm — bấm Tính lại để áp vào bảng lương', 'success');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title="Thêm thưởng / khấu trừ / tạm ứng"
      subtitle={`Tháng ${monthLabel(month)}`}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={save} disabled={saving}>
            <Icon name="save" /> Lưu
          </button>
        </>
      }
    >
      <div className="p-5">
        <div className="space-y-3">
          <div>
            <label className={labelCls}>Nhân viên *</label>
            <select className={fieldCls} value={userId} onChange={(e) => setUserId(Number(e.target.value))}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(ADJ_KIND_LABELS) as AdjKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`h-9 px-3 rounded-lg border text-[13px] font-semibold ${kind === k ? 'border-[#1a0f07] bg-[#1a0f07] text-white' : 'border-[#ddd0c1] text-[#5b4a3b] hover:bg-[#f4efe8]'}`}
              >
                {ADJ_KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Số tiền *</label>
              <input
                className={`${fieldCls} text-right tabular-nums`}
                inputMode="numeric"
                value={amount ? Number(amount.replace(/\D/g, '')).toLocaleString('vi-VN') : ''}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
              />
            </div>
            <div>
              <label className={labelCls}>Nội dung *</label>
              <input
                className={fieldCls}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={kind === 'bonus' ? 'Thưởng doanh số' : kind === 'advance' ? 'Ứng ngày 15' : kind === 'tax' ? 'Thuế TNCN tháng' : 'Làm hỏng hàng'}
              />
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function PaidModal({ month, total, onClose, onConfirm }: { month: string; total: number; onClose: () => void; onConfirm: (createVoucher: boolean) => void }) {
  const [voucher, setVoucher] = useState(true);
  return (
    <Modal
      title="Ghi nhận đã chi lương"
      subtitle={`Tháng ${monthLabel(month)} · ${fmtMoney(total)} đ`}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={() => onConfirm(voucher)}>
            <Icon name="check" /> Xác nhận
          </button>
        </>
      }
    >
      <div className="p-5">
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={voucher} onChange={(e) => setVoucher(e.target.checked)} />
          <span>
            Lập <b>phiếu chi tiền mặt</b> ở Thu chi tiền mặt (ngày hôm nay, mỗi nhân viên 1 dòng, Nợ 334 / Có 1111). Bỏ tích nếu chi lương bằng chuyển khoản và
            đã hạch toán riêng.
          </span>
        </label>
      </div>
    </Modal>
  );
}
