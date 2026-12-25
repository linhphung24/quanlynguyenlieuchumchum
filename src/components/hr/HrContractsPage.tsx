'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import DateInput from '@/components/shared/DateInput';
import { ItemName } from '@/components/shared/controls';
import {
  Badge, BadgeTone, Icon, Kpi, KpiGrid, Modal, SearchInput, Spinner, btnDanger, btnIcon, btnPrimary, btnSecondary, fieldCls, fmtMoney, inputCls, labelCls, pageCls,
  rowIconBtnDanger, tableWrapCls, tdCls, textareaCls, thCls, theadCls, toolbarCls,
} from '@/components/shared/ui';
import {
  CONTRACT_STATUS_LABELS, CONTRACT_TYPES, CONTRACT_TYPE_LABELS, ContractLite, ContractStatus, ContractType, contractWarnings, effectiveEnd, endAfterDays, endAfterMonths, suggestContractNo,
} from '@/lib/hr/contractRules';
import { fmtDate, toLocalDateStr, todayStr } from '@/lib/utils';
import { PayPasswordModal, PayUnlockButton, usePayUnlocked } from './PayLock';
import { printContract } from './contractPrint';

interface FileRef {
  url: string;
  name: string;
}
export interface ContractRow extends ContractLite {
  UserName: string;
  ParentId: number | null;
  SignDate: string | null;
  Position: string;
  Workplace: string;
  WorkingTime: string;
  Content: string;
  Files: FileRef[];
  Note: string;
  TerminateReason: string;
  BaseSalary?: number;
  InsuranceSalary?: number;
  AllowanceText?: string;
  Status: ContractStatus;
  DaysLeft: number | null;
  CreatedBy: string;
  CreatedAt: string;
}
export interface ContractPerson {
  UserId: number;
  Name: string;
  EmployeeCode: string;
  Department: string;
  Position: string;
  EmploymentType: string;
  StartDate: string | null;
  EndDate: string | null;
  Birthday: string | null;
  Gender: string;
  IdNumber: string;
  IdIssueDate: string | null;
  IdIssuePlace: string;
  Address: string;
  Phone: string;
  Nationality: string;
}
interface Data {
  contracts: ContractRow[];
  employees: ContractPerson[];
  signer: { name: string; title: string };
  rights: { create: boolean; edit: boolean; delete: boolean };
  canSeeSalary: boolean;
  canSalary: boolean;
}
type Filter = 'all' | 'active' | 'todo' | 'none' | 'ended';

const STATUS_TONE: Record<ContractStatus, BadgeTone> = { upcoming: 'blue', active: 'green', expiring: 'amber', expired: 'red', renewed: 'neutral', terminated: 'neutral' };
const stripVn = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const nextDay = (d: string) => {
  const [y, m, x] = d.split('-').map(Number);
  return toLocalDateStr(new Date(y, m - 1, x + 1));
};
const leftText = (n: number | null) => (n === null ? '' : n < 0 ? `quá hạn ${-n} ngày` : n === 0 ? 'hết hạn hôm nay' : `còn ${n} ngày`);

/** Bản nháp trong form. */
type Draft = Partial<ContractRow> & { Id: number; Kind: 'contract' | 'appendix'; Type: ContractType; ApplySalary?: boolean };

export default function HrContractsPage() {
  const { toast } = useApp();
  const api = useChatApi();
  const payOn = usePayUnlocked();
  const [data, setData] = useState<Data | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [type, setType] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [ending, setEnding] = useState<ContractRow | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>('/api/hr/contracts'));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);
  // Mở / khoá phần lương → nạp lại để có hoặc bỏ mức lương
  useEffect(() => {
    load();
  }, [load, payOn]);
  const changed = () => {
    window.dispatchEvent(new Event('cc-contracts-changed'));
    load();
  };

  const today = todayStr();
  const contracts = useMemo(() => (data?.contracts || []).filter((c) => c.Kind === 'contract'), [data]);
  const working = useMemo(() => (data?.employees || []).filter((e) => !e.EndDate || e.EndDate >= today), [data, today]);
  const workingIds = useMemo(() => new Set(working.map((e) => e.UserId)), [working]);
  const isTodo = useCallback((c: ContractRow) => workingIds.has(c.UserId) && (c.Status === 'expiring' || c.Status === 'expired'), [workingIds]);
  const without = useMemo(() => {
    const live = new Set(contracts.filter((c) => ['active', 'expiring', 'upcoming'].includes(c.Status)).map((c) => c.UserId));
    const any = new Set(contracts.map((c) => c.UserId));
    return working.filter((e) => !live.has(e.UserId) && !any.has(e.UserId));
  }, [contracts, working]);

  const match = useCallback((text: string) => !q.trim() || stripVn(text).includes(stripVn(q.trim())), [q]);
  const rows = contracts.filter((c) => {
    if (type && c.Type !== type) return false;
    if (filter === 'active' && !['active', 'expiring'].includes(c.Status)) return false;
    if (filter === 'todo' && !isTodo(c)) return false;
    if (filter === 'ended' && !['expired', 'renewed', 'terminated'].includes(c.Status)) return false;
    return match(`${c.UserName} ${c.ContractNo}`);
  });
  const noneRows = without.filter((e) => match(`${e.Name} ${e.EmployeeCode}`));
  const showPay = !!data?.canSeeSalary && payOn;
  const current = data?.contracts.find((c) => c.Id === open) || null;

  const start = (p: Partial<Draft>) => {
    const kind = p.Kind || 'contract';
    const t = p.Type || 'fixed';
    const from = p.StartDate || today;
    setDraft({ Id: 0, Kind: kind, Type: t, StartDate: from, SignDate: today, Files: [], ContractNo: suggestContractNo(kind, t, from, data?.contracts || []), ...p });
  };
  const addFor = (e?: ContractPerson) =>
    start({ UserId: e?.UserId, Type: e?.EmploymentType === 'probation' ? 'probation' : 'fixed', StartDate: e?.StartDate || today, Position: e?.Position || '' });
  const renew = (c: ContractRow) => {
    const fixedBefore = contracts.filter((x) => x.UserId === c.UserId && x.Type === 'fixed').length;
    const end = effectiveEnd(c);
    setOpen(null);
    start({
      UserId: c.UserId, Type: fixedBefore >= 2 ? 'indefinite' : 'fixed', StartDate: end ? nextDay(end) : today, Position: c.Position, Workplace: c.Workplace, WorkingTime: c.WorkingTime,
      ...(showPay ? { BaseSalary: c.BaseSalary, InsuranceSalary: c.InsuranceSalary, AllowanceText: c.AllowanceText } : {}),
    });
  };
  const remove = async (c: ContractRow) => {
    if (!window.confirm(`Xoá ${c.Kind === 'appendix' ? 'phụ lục' : 'hợp đồng'} ${c.ContractNo} của ${c.UserName}? Chỉ xoá khi nhập nhầm, không khôi phục được.`)) return;
    try {
      await api('/api/hr/contracts', { method: 'POST', body: { action: 'delete', id: c.Id } });
      toast('Đã xoá');
      setOpen(c.ParentId);
      changed();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const print = (c: ContractRow) => {
    const parent = data?.contracts.find((x) => x.Id === c.ParentId) || null;
    if (!printContract(c, parent, data?.employees.find((e) => e.UserId === c.UserId), data?.signer || { name: '', title: '' })) toast('Trình duyệt đang chặn cửa sổ in', 'error');
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          {data?.rights.create && (
            <button className={btnPrimary} onClick={() => addFor()}>
              <Icon name="plus" /> Thêm hợp đồng
            </button>
          )}
          <button className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
          {data?.canSeeSalary && !payOn && <PayUnlockButton />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value)} aria-label="Loại hợp đồng">
            <option value="">Mọi loại hợp đồng</option>
            {CONTRACT_TYPES.map((t) => (
              <option key={t} value={t}>
                {CONTRACT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm tên, số hợp đồng" />
        </div>
      </div>

      <KpiGrid cols={5}>
        <Kpi label="Tất cả" value={contracts.length} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Kpi label="Đang hiệu lực" value={contracts.filter((c) => ['active', 'expiring'].includes(c.Status)).length} active={filter === 'active'} onClick={() => setFilter('active')} />
        <Kpi
          label="Cần xử lý"
          value={contracts.filter(isTodo).length}
          hint="Còn 30 ngày hoặc đã quá hạn"
          variant={contracts.some(isTodo) ? 'warn' : 'plain'}
          active={filter === 'todo'}
          onClick={() => setFilter('todo')}
        />
        <Kpi label="Chưa có hợp đồng" value={without.length} hint="Người đang làm việc" active={filter === 'none'} onClick={() => setFilter('none')} />
        <Kpi label="Đã kết thúc" value={contracts.filter((c) => ['expired', 'renewed', 'terminated'].includes(c.Status)).length} active={filter === 'ended'} onClick={() => setFilter('ended')} />
      </KpiGrid>

      <div className={tableWrapCls}>
        {!data ? (
          <div className="p-8">
            <Spinner />
          </div>
        ) : filter === 'none' ? (
          <table className="w-full min-w-[40rem] text-[13px]">
            <thead className={theadCls}>
              <tr className="text-left">
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Bộ phận</th>
                <th className={thCls}>Vào làm</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!noneRows.length && (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-slate-500">
                    {q ? 'Không có nhân viên phù hợp' : 'Mọi người đang làm việc đều đã có hợp đồng'}
                  </td>
                </tr>
              )}
              {noneRows.map((e) => (
                <tr key={e.UserId}>
                  <td className={tdCls}>
                    <ItemName name={e.Name} code={e.EmployeeCode} sub={e.Position} />
                  </td>
                  <td className={tdCls}>{e.Department}</td>
                  <td className={`${tdCls} tabular-nums`}>{e.StartDate ? fmtDate(e.StartDate) : ''}</td>
                  <td className={`${tdCls} text-right`}>
                    {data.rights.create && (
                      <button className={`${btnSecondary} ml-auto`} onClick={() => addFor(e)}>
                        Thêm hợp đồng
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[52rem] text-[13px]">
            <thead className={theadCls}>
              <tr className="text-left">
                <th className={thCls}>Nhân viên</th>
                <th className={thCls}>Loại hợp đồng</th>
                <th className={thCls}>Từ ngày</th>
                <th className={thCls}>Đến ngày</th>
                {showPay && <th className={`${thCls} text-right`}>Lương</th>}
                {showPay && <th className={`${thCls} text-right`}>Đóng BHXH</th>}
                <th className={thCls}>Tình trạng</th>
                <th className={thCls}>Bản scan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!rows.length && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    {contracts.length ? 'Không có hợp đồng phù hợp' : 'Chưa có hợp đồng nào. Bấm ô "Chưa có hợp đồng" để thêm cho từng người.'}
                  </td>
                </tr>
              )}
              {rows.map((c) => {
                const subs = data.contracts.filter((x) => x.ParentId === c.Id).length;
                const end = effectiveEnd(c);
                return (
                  <tr key={c.Id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(c.Id)}>
                    <td className={tdCls}>
                      <ItemName name={c.UserName} code={c.ContractNo || 'Chưa có số'} sub={subs ? `${subs} phụ lục` : undefined} onClick={() => setOpen(c.Id)} />
                    </td>
                    <td className={`${tdCls} whitespace-nowrap`}>{CONTRACT_TYPE_LABELS[c.Type]}</td>
                    <td className={`${tdCls} tabular-nums`}>{fmtDate(c.StartDate)}</td>
                    <td className={`${tdCls} tabular-nums whitespace-nowrap`}>{end ? fmtDate(end) : 'Không thời hạn'}</td>
                    {showPay && <td className={`${tdCls} text-right tabular-nums`}>{c.BaseSalary ? fmtMoney(c.BaseSalary) : ''}</td>}
                    {showPay && <td className={`${tdCls} text-right tabular-nums`}>{c.InsuranceSalary ? fmtMoney(c.InsuranceSalary) : ''}</td>}
                    <td className={tdCls}>
                      <Badge tone={STATUS_TONE[c.Status]}>{CONTRACT_STATUS_LABELS[c.Status]}</Badge>
                      {isTodo(c) && <span className="block text-xs text-[#7a6656] mt-0.5">{leftText(c.DaysLeft)}</span>}
                    </td>
                    <td className={tdCls}>{c.Files.length ? `${c.Files.length} tệp` : <span className="text-slate-500">Chưa có</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {current && data && (
        <ContractDetail
          c={current}
          all={data.contracts}
          data={data}
          showPay={showPay}
          onClose={() => setOpen(null)}
          onOpen={setOpen}
          onPrint={print}
          onEdit={(c) => {
            setOpen(null);
            setDraft({ ...c });
          }}
          onRenew={renew}
          onAppendix={(c) => {
            setOpen(null);
            start({ Kind: 'appendix', ParentId: c.Id, UserId: c.UserId, Type: c.Type, StartDate: today < c.StartDate ? c.StartDate : today });
          }}
          onTerminate={(c) => {
            setOpen(null);
            setEnding(c);
          }}
          onDelete={remove}
        />
      )}
      {draft && data && (
        <ContractForm
          value={draft}
          data={data}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            changed();
          }}
        />
      )}
      {ending && (
        <TerminateModal
          c={ending}
          onClose={() => setEnding(null)}
          onSaved={() => {
            setEnding(null);
            changed();
          }}
        />
      )}
    </div>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-[#7a6656]">{label}</dt>
      <dd className="mt-0.5 font-semibold whitespace-pre-wrap">{children || 'Chưa nhập'}</dd>
    </div>
  );
}

function ContractDetail({
  c, all, data, showPay, onClose, onOpen, onPrint, onEdit, onRenew, onAppendix, onTerminate, onDelete,
}: {
  c: ContractRow;
  all: ContractRow[];
  data: Data;
  showPay: boolean;
  onClose: () => void;
  onOpen: (id: number) => void;
  onPrint: (c: ContractRow) => void;
  onEdit: (c: ContractRow) => void;
  onRenew: (c: ContractRow) => void;
  onAppendix: (c: ContractRow) => void;
  onTerminate: (c: ContractRow) => void;
  onDelete: (c: ContractRow) => void;
}) {
  const appendix = c.Kind === 'appendix';
  const subs = all.filter((x) => x.ParentId === c.Id);
  const live = ['active', 'expiring', 'upcoming'].includes(c.Status);
  const end = effectiveEnd(c);
  const warnings = contractWarnings(c, all);
  return (
    <Modal
      title={`${appendix ? 'Phụ lục' : 'Hợp đồng'} ${c.ContractNo}`}
      subtitle={c.UserName}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          {data.rights.delete && (
            <button className={`${btnDanger} mr-auto`} onClick={() => onDelete(c)}>
              Xoá
            </button>
          )}
          <button className={btnSecondary} onClick={() => onPrint(c)}>
            <Icon name="print" /> In
          </button>
          {data.rights.edit && (
            <button className={btnSecondary} onClick={() => onEdit(c)}>
              Sửa
            </button>
          )}
          {!appendix && data.rights.edit && (live || c.TerminatedDate) && (
            <button className={btnSecondary} onClick={() => onTerminate(c)}>
              {c.TerminatedDate ? 'Sửa chấm dứt' : 'Chấm dứt'}
            </button>
          )}
          {!appendix && data.rights.create && live && (
            <button className={btnSecondary} onClick={() => onAppendix(c)}>
              Thêm phụ lục
            </button>
          )}
          {!appendix && data.rights.create && end && c.Status !== 'renewed' && (
            <button className={btnPrimary} onClick={() => onRenew(c)}>
              Ký tiếp
            </button>
          )}
        </>
      }
    >
      <div className="p-5 space-y-5 text-[13px]">
        {warnings.map((w) => (
          <p key={w} className="rounded-lg bg-[#ffe7c7] text-[#6b3a10] px-3 py-2">
            {w}
          </p>
        ))}
        <dl className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <Line label="Loại">{CONTRACT_TYPE_LABELS[c.Type]}</Line>
          <Line label="Hiệu lực">
            {fmtDate(c.StartDate)}
            {appendix ? '' : end ? ` đến ${fmtDate(end)}` : ', không thời hạn'}
          </Line>
          {!appendix && (
            <Line label="Tình trạng">
              <Badge tone={STATUS_TONE[c.Status]}>{CONTRACT_STATUS_LABELS[c.Status]}</Badge>
            </Line>
          )}
          <Line label="Ngày ký">{c.SignDate ? fmtDate(c.SignDate) : ''}</Line>
          {!appendix && <Line label="Chức danh">{c.Position}</Line>}
          {!appendix && <Line label="Nơi làm việc">{c.Workplace}</Line>}
          {!appendix && <Line label="Thời giờ làm việc">{c.WorkingTime}</Line>}
          {showPay && <Line label="Lương">{c.BaseSalary ? `${fmtMoney(c.BaseSalary)} đ` : ''}</Line>}
          {showPay && <Line label="Mức đóng BHXH">{c.InsuranceSalary ? `${fmtMoney(c.InsuranceSalary)} đ` : ''}</Line>}
          {showPay && c.AllowanceText && <Line label="Phụ cấp">{c.AllowanceText}</Line>}
        </dl>
        {appendix && <Line label="Nội dung sửa đổi">{c.Content}</Line>}
        {c.TerminatedDate && <Line label={`Chấm dứt từ ${fmtDate(c.TerminatedDate)}`}>{c.TerminateReason}</Line>}
        {c.Note && <Line label="Ghi chú">{c.Note}</Line>}
        <div>
          <h3 className="font-bold mb-1.5">Bản scan</h3>
          {c.Files.length ? (
            <ul className="space-y-1">
              {c.Files.map((f) => (
                <li key={f.url}>
                  <a href={f.url} target="_blank" rel="noreferrer" className="text-[#a35f2c] underline underline-offset-2 break-all">
                    {f.name}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[#7a6656]">Chưa có tệp nào.</p>
          )}
        </div>
        {!appendix && subs.length > 0 && (
          <div>
            <h3 className="font-bold mb-1.5">Phụ lục</h3>
            <ul className="divide-y divide-[#f1e9df] border border-[#e6dccf] rounded-lg">
              {subs.map((s) => (
                <li key={s.Id}>
                  <button className="w-full text-left px-3 py-2 hover:bg-[#fdf8f1] flex justify-between gap-3" onClick={() => onOpen(s.Id)}>
                    <span className="min-w-0">
                      <b>{s.ContractNo}</b> <span className="text-[#7a6656]">{s.Content.slice(0, 80)}</span>
                    </span>
                    <span className="tabular-nums shrink-0">{fmtDate(s.StartDate)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ContractForm({ value, data, onClose, onSaved }: { value: Draft; data: Data; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const payOn = usePayUnlocked();
  const [f, setF] = useState<Draft>(value);
  const [autoNo, setAutoNo] = useState(!value.Id);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [askPay, setAskPay] = useState(false);
  const appendix = f.Kind === 'appendix';
  const parent = data.contracts.find((c) => c.Id === f.ParentId);
  const set = (patch: Partial<Draft>) => setF((p) => ({ ...p, ...patch }));

  // Mở khoá trong lúc đang sửa → điền mức lương đang lưu vào ô còn trống
  const saved = data.contracts.find((c) => c.Id === f.Id);
  useEffect(() => {
    if (saved?.BaseSalary === undefined) return;
    setF((p) => (p.BaseSalary === undefined ? { ...p, BaseSalary: saved.BaseSalary, InsuranceSalary: saved.InsuranceSalary, AllowanceText: saved.AllowanceText } : p));
  }, [saved]);
  useEffect(() => {
    if (autoNo && f.StartDate) setF((p) => ({ ...p, ContractNo: suggestContractNo(p.Kind, p.Type, p.StartDate!, data.contracts) }));
  }, [autoNo, f.Kind, f.Type, f.StartDate, data.contracts]);

  const lite: ContractLite = {
    Id: f.Id, UserId: f.UserId || 0, Kind: f.Kind, Type: f.Type, ContractNo: f.ContractNo || '', StartDate: f.StartDate || '', EndDate: f.EndDate || null, TerminatedDate: f.TerminatedDate || null,
  };
  const warnings = f.UserId ? contractWarnings(lite, data.contracts) : [];
  // Sửa hợp đồng khi chưa mở khoá: không có số cũ để hiện nên khoá luôn các ô lương
  const payEditable = data.canSalary && payOn && (!f.Id || f.BaseSalary !== undefined);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(list)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('kind', 'file');
        const u = await api<{ url: string; name: string }>('/api/hr/employees/upload', { method: 'POST', body: fd });
        setF((p) => ({ ...p, Files: [...(p.Files || []), { url: u.url, name: u.name }] }));
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!f.UserId) return toast('Chọn nhân viên', 'error');
    if (!f.ContractNo?.trim()) return toast('Nhập số hợp đồng', 'error');
    if (!f.StartDate) return toast('Chọn ngày bắt đầu hiệu lực', 'error');
    if (appendix && !f.Content?.trim()) return toast('Nhập nội dung sửa đổi', 'error');
    const body: Record<string, unknown> = { ...f };
    if (!data.canSalary || f.BaseSalary === undefined) {
      for (const k of ['BaseSalary', 'InsuranceSalary', 'AllowanceText', 'ApplySalary']) delete body[k];
    }
    setBusy(true);
    try {
      await api('/api/hr/contracts', { method: 'POST', body: { action: 'save', contract: body } });
      toast(f.Id ? 'Đã lưu' : appendix ? 'Đã thêm phụ lục' : 'Đã thêm hợp đồng');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
      if (!/(?:^|;\s*)cc_pay_on=1/.test(document.cookie) && body.BaseSalary !== undefined) setAskPay(true);
    } finally {
      setBusy(false);
    }
  };

  const money = (label: string, key: 'BaseSalary' | 'InsuranceSalary') => (
    <div>
      <label className={labelCls}>{label}</label>
      <input
        className={`${fieldCls} text-right tabular-nums`}
        inputMode="numeric"
        value={f[key] ? f[key]!.toLocaleString('vi-VN') : ''}
        onChange={(e) => set({ [key]: Number(e.target.value.replace(/\D/g, '')) || 0, ...(key === 'InsuranceSalary' && f.BaseSalary === undefined ? { BaseSalary: 0 } : {}) })}
      />
    </div>
  );

  return (
    <Modal
      title={`${f.Id ? 'Sửa' : 'Thêm'} ${appendix ? 'phụ lục' : 'hợp đồng'}`}
      subtitle={appendix ? `Của hợp đồng ${parent?.ContractNo || ''}, ${parent?.UserName || ''}` : undefined}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={save} disabled={busy || uploading}>
            {busy ? 'Đang lưu...' : 'Lưu'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-4 text-[13px]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {!appendix && (
            <div>
              <label className={labelCls}>Nhân viên *</label>
              <select
                className={fieldCls}
                value={f.UserId || ''}
                disabled={!!f.Id}
                onChange={(e) => {
                  const p = data.employees.find((x) => x.UserId === Number(e.target.value));
                  set({ UserId: p?.UserId, Position: p?.Position || '' });
                }}
              >
                <option value="">Chọn nhân viên</option>
                {data.employees.map((e) => (
                  <option key={e.UserId} value={e.UserId}>
                    {e.Name}
                    {e.EmployeeCode ? ` (${e.EmployeeCode})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!appendix && (
            <div>
              <label className={labelCls}>Loại hợp đồng *</label>
              <select className={fieldCls} value={f.Type} onChange={(e) => set({ Type: e.target.value as ContractType, ...(e.target.value === 'indefinite' ? { EndDate: null } : {}) })}>
                {CONTRACT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CONTRACT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className={labelCls}>Số {appendix ? 'phụ lục' : 'hợp đồng'} *</label>
            <input
              className={fieldCls}
              value={f.ContractNo || ''}
              onChange={(e) => {
                setAutoNo(false);
                set({ ContractNo: e.target.value });
              }}
            />
          </div>
          <div>
            <label className={labelCls}>Ngày ký</label>
            <DateInput className={fieldCls} value={f.SignDate || ''} onChange={(e) => set({ SignDate: e.target.value || null })} />
          </div>
          <div>
            <label className={labelCls}>Hiệu lực từ ngày *</label>
            <DateInput className={fieldCls} value={f.StartDate || ''} onChange={(e) => set({ StartDate: e.target.value })} />
          </div>
          {!appendix && f.Type !== 'indefinite' && (
            <div>
              <label className={labelCls}>Đến hết ngày {f.Type === 'fixed' || f.Type === 'probation' ? '*' : ''}</label>
              <DateInput className={fieldCls} value={f.EndDate || ''} onChange={(e) => set({ EndDate: e.target.value || null })} />
              {f.StartDate && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(f.Type === 'probation' ? [6, 30, 60] : [12, 24, 36]).map((m) => (
                    <button key={m} type="button" className="h-7 px-2.5 rounded-md border border-[#d6c7b6] text-xs font-semibold hover:bg-[#f7f2ec]" onClick={() => set({ EndDate: f.Type === 'probation' ? endAfterDays(f.StartDate!, m) : endAfterMonths(f.StartDate!, m) })}>
                      {m} {f.Type === 'probation' ? 'ngày' : 'tháng'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {warnings.map((w) => (
          <p key={w} className="rounded-lg bg-[#ffe7c7] text-[#6b3a10] px-3 py-2">
            {w}
          </p>
        ))}
        {appendix ? (
          <div>
            <label className={labelCls}>Nội dung sửa đổi, bổ sung *</label>
            <textarea className={textareaCls} rows={6} value={f.Content || ''} onChange={(e) => set({ Content: e.target.value })} />
            <p className="text-xs text-[#7a6656] mt-1">Phụ lục không được sửa thời hạn hợp đồng. Muốn đổi thời hạn thì ký hợp đồng mới.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(
              [
                ['Position', 'Chức danh, công việc'],
                ['Workplace', 'Nơi làm việc'],
                ['WorkingTime', 'Thời giờ làm việc'],
              ] as const
            ).map(([k, label]) => (
              <div key={k}>
                <label className={labelCls}>{label}</label>
                <input className={fieldCls} value={(f[k] as string) || ''} placeholder={k === 'WorkingTime' ? 'Ví dụ: 8 giờ/ngày, 6 ngày/tuần' : k === 'Workplace' ? 'Để trống = địa chỉ công ty' : ''} onChange={(e) => set({ [k]: e.target.value })} />
              </div>
            ))}
          </div>
        )}
        {data.canSeeSalary && (
          <fieldset className="rounded-xl border border-[#e6dccf] p-4">
            <legend className="px-1 font-bold">Lương trong {appendix ? 'phụ lục' : 'hợp đồng'}</legend>
            {!payOn ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#5b4a3b]">Phần lương đang khoá. Lưu bây giờ sẽ giữ nguyên mức cũ.</span>
                <PayUnlockButton label="Mở để nhập" />
              </div>
            ) : !payEditable ? (
              <p className="text-[#5b4a3b]">{data.canSalary ? 'Đang tải mức lương...' : 'Cần quyền Sửa Bảng lương để nhập mức lương.'}</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {money('Mức lương / tháng', 'BaseSalary')}
                {money('Mức đóng BHXH', 'InsuranceSalary')}
                <div className="md:col-span-2">
                  <label className={labelCls}>Phụ cấp (ghi vào hợp đồng)</label>
                  <input className={fieldCls} value={f.AllowanceText || ''} onChange={(e) => set({ AllowanceText: e.target.value, ...(f.BaseSalary === undefined ? { BaseSalary: 0 } : {}) })} />
                </div>
                <label className="md:col-span-2 flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={!!f.ApplySalary} onChange={(e) => set({ ApplySalary: e.target.checked })} />
                  <span>Dùng 2 mức này để tính lương từ bây giờ (ghi vào hồ sơ lương của nhân viên)</span>
                </label>
              </div>
            )}
          </fieldset>
        )}
        <div>
          <label className={labelCls}>Bản scan đã ký</label>
          {(f.Files || []).map((x, i) => (
            <div key={x.url} className="flex items-center justify-between gap-2 border border-[#e6dccf] rounded-lg px-3 py-1.5 mb-1.5">
              <a href={x.url} target="_blank" rel="noreferrer" className="truncate text-[#a35f2c] underline underline-offset-2">
                {x.name}
              </a>
              <button type="button" className={rowIconBtnDanger} title="Bỏ tệp" onClick={() => set({ Files: f.Files!.filter((_, j) => j !== i) })}>
                <Icon name="x" />
              </button>
            </div>
          ))}
          <label className={`${btnSecondary} w-fit cursor-pointer ${uploading ? 'opacity-40 pointer-events-none' : ''}`}>
            <Icon name="upload" /> {uploading ? 'Đang tải lên...' : 'Chọn ảnh hoặc PDF'}
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="sr-only"
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <div>
          <label className={labelCls}>Ghi chú</label>
          <input className={fieldCls} value={f.Note || ''} onChange={(e) => set({ Note: e.target.value })} />
        </div>
      </div>
      {askPay && <PayPasswordModal onClose={() => setAskPay(false)} onUnlocked={() => setAskPay(false)} />}
    </Modal>
  );
}

function TerminateModal({ c, onClose, onSaved }: { c: ContractRow; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [date, setDate] = useState(c.TerminatedDate || todayStr());
  const [reason, setReason] = useState(c.TerminateReason);
  const [busy, setBusy] = useState(false);
  const send = async (d: string | null) => {
    setBusy(true);
    try {
      await api('/api/hr/contracts', { method: 'POST', body: { action: 'terminate', id: c.Id, date: d, reason } });
      toast(d ? 'Đã chấm dứt hợp đồng' : 'Đã huỷ chấm dứt');
      onSaved();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Chấm dứt hợp đồng"
      subtitle={`${c.ContractNo}, ${c.UserName}`}
      onClose={onClose}
      footer={
        <>
          {c.TerminatedDate && (
            <button className={`${btnSecondary} mr-auto`} disabled={busy} onClick={() => send(null)}>
              Huỷ chấm dứt
            </button>
          )}
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button className={btnPrimary} disabled={busy || !date || !reason.trim()} onClick={() => send(date)}>
            Chấm dứt
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-[13px]">
        <div>
          <label className={labelCls}>Ngày làm việc cuối theo hợp đồng *</label>
          <DateInput className={fieldCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Lý do *</label>
          <input className={fieldCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: hai bên thoả thuận" />
        </div>
        <p className="text-[#5b4a3b]">Chỉ kết thúc hợp đồng này. Nếu nhân viên nghỉ hẳn, ghi thêm ngày nghỉ việc ở Hồ sơ nhân viên để dừng chấm công và tính lương.</p>
      </div>
    </Modal>
  );
}
