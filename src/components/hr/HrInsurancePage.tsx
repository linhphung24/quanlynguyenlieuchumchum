'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import DateInput from '@/components/shared/DateInput';
import { ItemName, MonthNav, Tabs } from '@/components/shared/controls';
import {
  Badge, Icon, Kpi, KpiGrid, Modal, SearchInput, Spinner, btnIcon, btnPrimary, btnSecondary, fieldCls, fmtMoney, labelCls, pageCls, rowIconBtnDanger, tableWrapCls, tdCls, tfootCls,
  thCls, theadCls, toolbarCls,
} from '@/components/shared/ui';
import {
  CHANGE_KIND_LABELS, ChangeKind, FORM_LABELS, FORM_STATUS_LABELS, FormStatus, FormType, InsuranceCap, InsuranceChange, InsuranceConfig, InsuranceForm, InsurancePayment, InsurancePerson,
  InsuranceSuggestion,
} from '@/lib/hr/insuranceForms';
import { fetchCompanyLines, buildReportSheet, fileName, writeWorkbook } from '@/lib/excelReport';
import { fmtDate, todayStr } from '@/lib/utils';
import { monthLabel } from '@/lib/month';
import { PayPage } from './PayLock';
import InsuranceFormEditor from './InsuranceFormEditor';

interface Data {
  month: string;
  config: InsuranceConfig;
  cap: InsuranceCap;
  deadline: string;
  people: InsurancePerson[];
  suggestions: InsuranceSuggestion[];
  changes: InsuranceChange[];
  hasLedger: boolean;
  payment: InsurancePayment | null;
  forms: InsuranceForm[];
  warnings: string[];
  rights: { create: boolean; edit: boolean };
}
type Tab = 'people' | 'changes' | 'pay' | 'forms';

const stripVn = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const KIND_TONE = { opening: 'neutral', increase: 'green', decrease: 'red', adjust: 'amber' } as const;
export const FORM_TONE = { draft: 'neutral', submitted: 'blue', accepted: 'green', rejected: 'red' } as const;

export default function HrInsurancePage() {
  return (
    <PayPage>
      <Content />
    </PayPage>
  );
}

function Content() {
  const { toast } = useApp();
  const api = useChatApi();
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('people');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const [opening, setOpening] = useState(false);
  const [manual, setManual] = useState(false);
  const [paying, setPaying] = useState(false);
  const [newForm, setNewForm] = useState<FormType | null>(null);
  const [formId, setFormId] = useState<number | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const d = await api<Data>(`/api/hr/insurance?month=${month}`);
      if (n === seq.current) setData(d);
    } catch (e) {
      if (n === seq.current) toast((e as Error).message, 'error');
    }
  }, [api, toast, month]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  /** Gọi 1 thao tác ghi rồi nạp lại. Trả null khi lỗi. */
  const act = async <T,>(body: Record<string, unknown>, ok?: string): Promise<T | null> => {
    setBusy(true);
    try {
      const r = await api<T>('/api/hr/insurance', { method: 'POST', body });
      if (ok) toast(ok);
      await load();
      return r;
    } catch (e) {
      toast((e as Error).message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const joined = useMemo(() => (data?.people || []).filter((p) => p.Salary > 0), [data]);
  const sum = (f: (p: InsurancePerson) => number) => joined.reduce((s, p) => s + f(p), 0);
  const total = sum((p) => p.Contribution!.total);
  const eeTotal = sum((p) => p.Contribution!.ee.total);
  const lacking = joined.filter((p) => p.Missing.length).length;
  const pendingD02 = (data?.changes || []).filter((c) => c.Kind !== 'opening' && !c.FormId).length;
  const late = !!data && !data.payment && joined.length > 0 && todayStr() > data.deadline;
  const m = monthLabel(month);

  const exportPay = async () => {
    const company = await fetchCompanyLines();
    const c = data!.config;
    const cols = [
      { header: 'STT', width: 5 }, { header: 'Họ và tên', width: 26 }, { header: 'Mã số BHXH', width: 14 },
      ...['Mức đóng', `BHXH ${c.er.bhxh}%`, `BHYT ${c.er.bhyt}%`, `BHTN ${c.er.bhtn}%`, 'Công ty đóng', `BHXH ${c.ee.bhxh}%`, `BHYT ${c.ee.bhyt}%`, `BHTN ${c.ee.bhtn}%`, 'Người lao động đóng', 'Tổng'].map((header) => ({
        header, width: 14, format: 'money' as const,
      })),
    ];
    const nums = (p: InsurancePerson) => {
      const x = p.Contribution!;
      return [x.salary, x.er.bhxh, x.er.bhyt, x.er.bhtn, x.er.total, x.ee.bhxh, x.ee.bhyt, x.ee.bhtn, x.ee.total, x.total];
    };
    const all = joined.map(nums);
    const ws = buildReportSheet({
      title: `SỐ PHẢI NỘP BHXH, BHYT, BHTN THÁNG ${m}`,
      infoLines: company,
      columns: cols,
      rows: joined.map((p, i) => [i + 1, p.Name, p.BhxhCode, ...all[i]]),
      totalRow: ['', 'Cộng', '', ...cols.slice(3).map((_, k) => all.reduce((s, r) => s + r[k], 0))],
    });
    writeWorkbook([{ name: 'BHXH', ws }], fileName(`BHXH_phai_nop_${month}.xlsx`));
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="min-w-0 max-w-full flex flex-wrap items-center gap-2">
          <MonthNav value={month} onChange={setMonth} />
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            options={[
              ['people', 'Người tham gia'],
              ['changes', `Biến động${data?.suggestions.length ? ` (${data.suggestions.length} cần xác nhận)` : ''}`],
              ['pay', 'Phải nộp'],
              ['forms', 'Tờ khai'],
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'people' && <SearchInput value={q} onChange={setQ} placeholder="Tìm nhân viên" className="w-44" />}
          <button className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
          <button className={btnSecondary} onClick={() => setSettings(true)} disabled={!data}>
            <Icon name="settings" /> Thông tin đơn vị
          </button>
        </div>
      </div>

      {!data ? (
        <div className="p-8">
          <Spinner />
        </div>
      ) : (
        <>
          <KpiGrid cols={4}>
            <Kpi label="Đang đóng BHXH" value={joined.length} hint={lacking ? `${lacking} người thiếu thông tin` : undefined} />
            <Kpi label={`Phải nộp tháng ${m}`} value={fmtMoney(total)} hint={joined.length ? `Công ty ${fmtMoney(total - eeTotal)}, nhân viên ${fmtMoney(eeTotal)}` : undefined} />
            <Kpi
              label="Tình trạng nộp"
              value={data.payment ? 'Đã nộp' : joined.length ? (late ? 'Quá hạn' : 'Chưa nộp') : 'Chưa có'}
              hint={data.payment ? fmtDate(data.payment.PaidDate) : joined.length ? `Hạn ${fmtDate(data.deadline)}` : undefined}
              variant={data.payment ? 'good' : late ? 'danger' : 'plain'}
            />
            <Kpi
              label="Chờ xác nhận"
              value={data.suggestions.length}
              hint={pendingD02 ? `${pendingD02} người chưa lập D02-LT` : 'Tăng, giảm, đổi mức đóng'}
              variant={data.suggestions.length ? 'warn' : 'plain'}
              onClick={() => setTab('changes')}
            />
          </KpiGrid>
          {data.warnings.map((w) => (
            <p key={w} className="mx-4 md:mx-5 mb-3 rounded-xl bg-[#ffe7c7] text-[#6b3a10] px-4 py-2.5 text-[13px]">
              {w}
            </p>
          ))}
          {!data.hasLedger && (
            <div className="mx-4 md:mx-5 mb-3 rounded-xl bg-white px-4 py-3 text-[13px] flex flex-wrap items-center justify-between gap-3">
              <span className="max-w-[70ch]">Chưa khai ai đang đóng BHXH. Chọn những người đã tham gia sẵn để bắt đầu theo dõi, bước này không tạo tờ khai.</span>
              {data.rights.create && (
                <button className={btnPrimary} onClick={() => setOpening(true)}>
                  Khai người đang tham gia
                </button>
              )}
            </div>
          )}

          {tab === 'people' && <PeopleTable rows={data.people.filter((p) => (p.Salary > 0 || p.ProfileSalary > 0 || p.HasHistory) && (!q || stripVn(`${p.Name} ${p.EmployeeCode} ${p.BhxhCode}`).includes(stripVn(q))))} />}

          {tab === 'changes' && (
            <div className="flex-1 md:overflow-auto bg-white">
              <Suggestions key={`${month}-${data.suggestions.map((s) => s.UserId + s.Kind).join()}`} list={data.suggestions} canAdd={data.rights.create} busy={busy} onConfirm={(items) => act({ action: 'add_changes', month, items }, `Đã ghi ${items.length} biến động`)} />
              <div className="px-4 md:px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#e6dccf]">
                <h2 className="text-sm font-bold">Đã ghi trong tháng {m}</h2>
                <div className="flex flex-wrap gap-2">
                  {data.rights.create && data.hasLedger && (
                    <button className={btnSecondary} onClick={() => setOpening(true)}>
                      Khai người đang tham gia
                    </button>
                  )}
                  {data.rights.create && (
                    <button className={btnSecondary} onClick={() => setManual(true)}>
                      <Icon name="plus" /> Ghi biến động khác
                    </button>
                  )}
                  {data.rights.create && pendingD02 > 0 && (
                    <button
                      className={btnPrimary}
                      disabled={busy}
                      onClick={async () => {
                        const r = await act<{ id: number }>({ action: 'create_form', type: 'd02', month });
                        if (r) setFormId(r.id);
                      }}
                    >
                      Lập D02-LT ({pendingD02} người)
                    </button>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-[13px]">
                  <thead className={theadCls}>
                    <tr className="text-left">
                      <th className={`${thCls} !pl-5`}>Nhân viên</th>
                      <th className={thCls}>Loại</th>
                      <th className={`${thCls} text-right`}>Mức cũ</th>
                      <th className={`${thCls} text-right`}>Mức mới</th>
                      <th className={thCls}>Lý do</th>
                      <th className={thCls}>Tờ khai</th>
                      <th className={thCls} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data.changes.length && (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-slate-500">
                          Tháng {m} chưa ghi biến động nào
                        </td>
                      </tr>
                    )}
                    {data.changes.map((c) => (
                      <tr key={c.Id}>
                        <td className={`${tdCls} !pl-5 font-semibold`}>{c.UserName}</td>
                        <td className={tdCls}>
                          <Badge tone={KIND_TONE[c.Kind]}>{CHANGE_KIND_LABELS[c.Kind]}</Badge>
                        </td>
                        <td className={`${tdCls} text-right tabular-nums`}>{c.OldSalary ? fmtMoney(c.OldSalary) : ''}</td>
                        <td className={`${tdCls} text-right tabular-nums`}>{c.NewSalary ? fmtMoney(c.NewSalary) : ''}</td>
                        <td className={tdCls}>{c.Reason}</td>
                        <td className={tdCls}>
                          {c.FormId ? (
                            <button className="font-semibold underline underline-offset-4 decoration-[#c8773a]" onClick={() => setFormId(c.FormId)}>
                              Xem D02-LT
                            </button>
                          ) : c.Kind === 'opening' ? (
                            'Không cần'
                          ) : (
                            'Chưa lập'
                          )}
                        </td>
                        <td className={`${tdCls} text-right`}>
                          {data.rights.edit && !c.FormId && (
                            <button className={rowIconBtnDanger} title="Xoá biến động" disabled={busy} onClick={() => window.confirm(`Xoá biến động tháng ${m} của ${c.UserName}?`) && act({ action: 'delete_change', id: c.Id }, 'Đã xoá')}>
                              <Icon name="trash" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'pay' && (
            <>
              <div className="px-4 md:px-5 py-3 bg-white flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="text-[#5b4a3b]">
                  Mức đóng tối đa: BHXH, BHYT {fmtMoney(data.cap.social)} đ, BHTN {fmtMoney(data.cap.unemployment)} đ
                </span>
                <div className="flex flex-wrap gap-2">
                  <button className={btnSecondary} onClick={exportPay} disabled={!joined.length}>
                    <Icon name="export" /> Xuất Excel
                  </button>
                  {data.rights.edit && joined.length > 0 && (
                    <button className={data.payment ? btnSecondary : btnPrimary} onClick={() => setPaying(true)}>
                      {data.payment ? 'Sửa lần nộp' : 'Ghi đã nộp'}
                    </button>
                  )}
                </div>
              </div>
              <PayTable rows={joined} config={data.config} />
            </>
          )}

          {tab === 'forms' && (
            <div className="flex-1 md:overflow-auto bg-white">
              {data.rights.create && (
                <div className="px-4 md:px-5 py-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
                  {(Object.keys(FORM_LABELS) as FormType[]).map((t) => (
                    <button
                      key={t}
                      disabled={busy}
                      onClick={async () => {
                        if (t === 'tk1' || t === 'hsb01b') return setNewForm(t);
                        const r = await act<{ id: number }>({ action: 'create_form', type: t, month });
                        if (r) setFormId(r.id);
                      }}
                      className="text-left rounded-xl border border-[#ddd0c1] px-4 py-3 hover:bg-[#fdf8f1] disabled:opacity-50"
                    >
                      <span className="block text-sm font-bold">Lập {FORM_LABELS[t].code}</span>
                      <span className="block text-xs text-[#5b4a3b] mt-0.5">{FORM_LABELS[t].when}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-[13px]">
                  <thead className={theadCls}>
                    <tr className="text-left">
                      <th className={`${thCls} !pl-5`}>Tờ khai</th>
                      <th className={thCls}>Tháng</th>
                      <th className={thCls}>Gồm</th>
                      <th className={thCls}>Tình trạng</th>
                      <th className={thCls}>Ngày nộp</th>
                      <th className={thCls}>Mã hồ sơ</th>
                      <th className={thCls}>Người lập</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!data.forms.length && (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-slate-500">
                          Chưa lập tờ khai nào
                        </td>
                      </tr>
                    )}
                    {data.forms.map((f) => (
                      <tr key={f.Id} className="cursor-pointer hover:bg-slate-50" onClick={() => setFormId(f.Id)}>
                        <td className={`${tdCls} !pl-5`}>
                          <ItemName name={FORM_LABELS[f.FormType].code} sub={FORM_LABELS[f.FormType].name} onClick={() => setFormId(f.Id)} />
                        </td>
                        <td className={`${tdCls} tabular-nums`}>{monthLabel(f.YearMonth)}</td>
                        <td className={tdCls}>{f.UserName || (f.Rows ? `${f.Rows} người` : '')}</td>
                        <td className={tdCls}>
                          <Badge tone={FORM_TONE[f.Status as FormStatus]}>{FORM_STATUS_LABELS[f.Status]}</Badge>
                        </td>
                        <td className={`${tdCls} tabular-nums`}>{f.SubmittedDate ? fmtDate(f.SubmittedDate) : ''}</td>
                        <td className={tdCls}>{f.RefNo}</td>
                        <td className={tdCls}>{f.CreatedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {settings && <SettingsModal value={data.config} canEdit={data.rights.edit} onClose={() => setSettings(false)} onSave={async (config) => (await act({ action: 'save_config', config }, 'Đã lưu')) && setSettings(false)} />}
          {opening && (
            <PickModal
              title="Khai người đang tham gia sẵn"
              note={`Mức đóng lấy từ hồ sơ lương, tính từ tháng ${m}. Muốn tính từ tháng khác thì đóng lại và đổi tháng.`}
              people={data.people.filter((p) => !p.HasHistory && p.ProfileSalary > 0 && !p.Resigned)}
              empty="Mọi người có mức lương đóng BHXH đều đã được khai. Thêm mức lương đóng trong Hồ sơ nhân viên, mục Lương & phụ cấp."
              action={(n) => `Khai ${n} người`}
              preselect
              onClose={() => setOpening(false)}
              onPick={async (ps) =>
                (await act({ action: 'add_changes', month, items: ps.map((p) => ({ UserId: p.UserId, Kind: 'opening', NewSalary: p.ProfileSalary, Reason: 'Đã tham gia từ trước' })) }, `Đã khai ${ps.length} người`)) && setOpening(false)
              }
            />
          )}
          {manual && <ManualModal people={data.people} monthText={m} onClose={() => setManual(false)} onSave={async (item) => (await act({ action: 'add_changes', month, items: [item] }, 'Đã ghi biến động')) && setManual(false)} />}
          {paying && <PaymentModal value={data.payment} total={total} monthText={m} onClose={() => setPaying(false)} onSave={async (payment) => (await act({ action: 'payment', month, payment }, payment ? 'Đã ghi lần nộp' : 'Đã bỏ ghi nhận')) && setPaying(false)} />}
          {newForm && (
            <PickModal
              title={`Lập ${FORM_LABELS[newForm].code}`}
              note={newForm === 'tk1' ? 'Chọn 1 nhân viên. Thông tin lấy từ hồ sơ, sửa được trước khi in.' : 'Chọn những người nghỉ ốm, thai sản hoặc dưỡng sức trong đợt này. Chế độ và ngày nghỉ nhập ở bước sau.'}
              people={data.people.filter((p) => newForm === 'tk1' || p.Salary > 0 || p.HasHistory)}
              empty="Chưa có ai tham gia BHXH."
              single={newForm === 'tk1'}
              action={() => 'Lập tờ khai'}
              onClose={() => setNewForm(null)}
              onPick={async (ps) => {
                const r = await act<{ id: number }>({ action: 'create_form', type: newForm, month, userIds: ps.map((p) => p.UserId) });
                if (r) {
                  setNewForm(null);
                  setFormId(r.id);
                }
              }}
            />
          )}
          {formId && <InsuranceFormEditor id={formId} canCreate={data.rights.create} canEdit={data.rights.edit} onClose={() => setFormId(null)} onChanged={load} />}
        </>
      )}
    </div>
  );
}

function PeopleTable({ rows }: { rows: InsurancePerson[] }) {
  return (
    <div className={tableWrapCls}>
      <table className="w-full min-w-[56rem] text-[13px]">
        <thead className={theadCls}>
          <tr className="text-left">
            <th className={thCls}>Nhân viên</th>
            <th className={thCls}>Mã số BHXH</th>
            <th className={thCls}>Thẻ BHYT</th>
            <th className={thCls}>Nơi khám chữa bệnh</th>
            <th className={thCls}>Tình trạng</th>
            <th className={`${thCls} text-right`}>Mức đóng</th>
            <th className={thCls}>Còn thiếu</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {!rows.length && (
            <tr>
              <td colSpan={7} className="p-8 text-center text-slate-500">
                Không có ai phù hợp. Người tham gia cần có mức lương đóng BHXH trong Hồ sơ nhân viên.
              </td>
            </tr>
          )}
          {rows.map((p) => (
            <tr key={p.UserId}>
              <td className={tdCls}>
                <ItemName name={p.Name} code={p.EmployeeCode} sub={p.Position} />
              </td>
              <td className={`${tdCls} tabular-nums`}>{p.BhxhCode}</td>
              <td className={`${tdCls} tabular-nums`}>{p.BhytNo}</td>
              <td className={tdCls}>{p.Hospital}</td>
              <td className={tdCls}>
                {p.Salary ? (
                  <>
                    <Badge tone="green">Đang đóng</Badge>
                    {p.Since && <span className="block text-xs text-[#7a6656] mt-0.5">từ {monthLabel(p.Since)}</span>}
                  </>
                ) : (
                  <Badge>{p.HasHistory ? 'Đã dừng' : 'Chưa khai'}</Badge>
                )}
              </td>
              <td className={`${tdCls} text-right tabular-nums`}>
                {p.Salary ? fmtMoney(p.Salary) : ''}
                {p.ProfileSalary > 0 && p.ProfileSalary !== p.Salary && <span className="block text-xs text-[#7a6656]">Hồ sơ {fmtMoney(p.ProfileSalary)}</span>}
              </td>
              <td className={tdCls}>{p.Missing.length ? <span className="text-[#8c1d16]">{p.Missing.join(', ')}</span> : 'Đủ'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Suggestions({ list, canAdd, busy, onConfirm }: { list: InsuranceSuggestion[]; canAdd: boolean; busy: boolean; onConfirm: (items: InsuranceSuggestion[]) => void }) {
  const [off, setOff] = useState<Set<number>>(new Set());
  const picked = list.filter((s) => !off.has(s.UserId));
  if (!list.length) return <p className="px-4 md:px-5 py-5 text-[13px] text-[#5b4a3b]">Không có biến động nào cần xác nhận. Hệ thống so sổ với hồ sơ lương, ngày vào làm, ngày nghỉ việc và đơn nghỉ không lương đã duyệt.</p>;
  return (
    <section className="px-4 md:px-5 py-4">
      <h2 className="text-sm font-bold">Cần xác nhận</h2>
      <p className="text-[13px] text-[#5b4a3b] mt-0.5">Bỏ tích dòng chưa đúng. Chỉ những dòng xác nhận mới được ghi và đưa vào D02-LT.</p>
      <ul className="mt-3 divide-y divide-[#f1e9df] border border-[#e6dccf] rounded-xl">
        {list.map((s) => (
          <li key={s.UserId}>
            <label className="flex items-start gap-3 px-4 py-2.5 text-[13px] cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={!off.has(s.UserId)}
                disabled={!canAdd}
                onChange={() =>
                  setOff((p) => {
                    const n = new Set(p);
                    if (!n.delete(s.UserId)) n.add(s.UserId);
                    return n;
                  })
                }
              />
              <span className="flex-1 min-w-0">
                <b>{s.Name}</b> <Badge tone={KIND_TONE[s.Kind]}>{CHANGE_KIND_LABELS[s.Kind]}</Badge>
                <span className="block text-[#5b4a3b] mt-0.5">{s.Reason}</span>
              </span>
              <span className="tabular-nums text-right shrink-0">
                {s.Kind === 'adjust' && <span className="block text-xs text-[#7a6656]">từ {fmtMoney(s.OldSalary)}</span>}
                <b>{fmtMoney(s.Kind === 'decrease' ? s.OldSalary : s.NewSalary)}</b>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {canAdd && (
        <button className={`${btnPrimary} mt-3`} disabled={busy || !picked.length} onClick={() => onConfirm(picked)}>
          Xác nhận {picked.length} biến động
        </button>
      )}
    </section>
  );
}

function PayTable({ rows, config: c }: { rows: InsurancePerson[]; config: InsuranceConfig }) {
  const nums = (p: InsurancePerson) => {
    const x = p.Contribution!;
    return [x.salary, x.er.bhxh, x.er.bhyt, x.er.bhtn, x.er.total, x.ee.bhxh, x.ee.bhyt, x.ee.bhtn, x.ee.total, x.total];
  };
  const totals = rows.map(nums).reduce((a, r) => a.map((v, i) => v + r[i]), Array(10).fill(0) as number[]);
  const bold = (i: number) => (i === 4 || i === 8 || i === 9 ? 'font-bold' : '');
  const h = `${thCls} text-right`;
  return (
    <div className={tableWrapCls}>
      <table className="w-full min-w-[70rem] text-[13px]">
        <thead className={theadCls}>
          <tr>
            <th className={`${thCls} text-left`} rowSpan={2}>
              Nhân viên
            </th>
            <th className={h} rowSpan={2}>
              Mức đóng
            </th>
            <th className={`${thCls} text-center`} colSpan={4}>
              Công ty đóng
            </th>
            <th className={`${thCls} text-center`} colSpan={4}>
              Người lao động đóng
            </th>
            <th className={h} rowSpan={2}>
              Tổng
            </th>
          </tr>
          <tr>
            {[c.er, c.ee].map((r, i) => (
              <React.Fragment key={i}>
                <th className={h}>BHXH {r.bhxh}%</th>
                <th className={h}>BHYT {r.bhyt}%</th>
                <th className={h}>BHTN {r.bhtn}%</th>
                <th className={h}>Cộng</th>
              </React.Fragment>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {!rows.length && (
            <tr>
              <td colSpan={11} className="p-8 text-center text-slate-500">
                Tháng này chưa có ai đóng BHXH
              </td>
            </tr>
          )}
          {rows.map((p) => (
            <tr key={p.UserId}>
              <td className={`${tdCls} font-semibold`}>{p.Name}</td>
              {nums(p).map((v, i) => (
                <td key={i} className={`${tdCls} text-right tabular-nums ${bold(i)}`}>
                  {fmtMoney(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && (
          <tfoot className={tfootCls}>
            <tr className="font-bold">
              <td className={tdCls}>Cộng {rows.length} người</td>
              {totals.map((v, i) => (
                <td key={i} className={`${tdCls} text-right tabular-nums`}>
                  {fmtMoney(v)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function PickModal({
  title, note, people, empty, single, preselect, action, onClose, onPick,
}: {
  title: string;
  note: string;
  people: InsurancePerson[];
  empty: string;
  single?: boolean;
  preselect?: boolean;
  action: (n: number) => string;
  onClose: () => void;
  onPick: (p: InsurancePerson[]) => Promise<unknown>;
}) {
  const [sel, setSel] = useState<Set<number>>(() => new Set(preselect ? people.map((p) => p.UserId) : []));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = people.filter((p) => !q || stripVn(`${p.Name} ${p.EmployeeCode}`).includes(stripVn(q)));
  const toggle = (id: number) =>
    setSel((s) => {
      if (single) return new Set([id]);
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button
            className={btnPrimary}
            disabled={busy || !sel.size}
            onClick={async () => {
              setBusy(true);
              await onPick(people.filter((p) => sel.has(p.UserId)));
              setBusy(false);
            }}
          >
            {action(sel.size)}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-[13px]">
        <p className="text-[#5b4a3b]">{note}</p>
        {!people.length ? (
          <p>{empty}</p>
        ) : (
          <>
            <input className={fieldCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Gõ tên để lọc" aria-label="Lọc nhân viên" />
            <ul className="border border-[#e6dccf] rounded-xl divide-y divide-[#f1e9df]">
              {shown.map((p) => (
                <li key={p.UserId}>
                  <label className="flex items-center gap-3 px-3 py-2 cursor-pointer">
                    <input type={single ? 'radio' : 'checkbox'} name="pick-person" checked={sel.has(p.UserId)} onChange={() => toggle(p.UserId)} />
                    <span className="flex-1 min-w-0">
                      <b>{p.Name}</b> <span className="text-[#7a6656]">{p.EmployeeCode}</span>
                    </span>
                    {preselect && <span className="tabular-nums">{fmtMoney(p.ProfileSalary)}</span>}
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}

function ManualModal({ people, monthText, onClose, onSave }: { people: InsurancePerson[]; monthText: string; onClose: () => void; onSave: (item: { UserId: number; Kind: ChangeKind; NewSalary: number; Reason: string }) => void }) {
  const [id, setId] = useState(0);
  const p = people.find((x) => x.UserId === id);
  const [kind, setKind] = useState<ChangeKind>('increase');
  const [salary, setSalary] = useState(0);
  const [reason, setReason] = useState('');
  const kinds: ChangeKind[] = p?.Salary ? ['decrease', 'adjust'] : ['increase'];
  return (
    <Modal
      title={`Ghi biến động tháng ${monthText}`}
      onClose={onClose}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} disabled={!p || !reason.trim() || (kind !== 'decrease' && !salary)} onClick={() => onSave({ UserId: id, Kind: kind, NewSalary: salary, Reason: reason })}>
            Ghi
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-[13px]">
        <p className="text-[#5b4a3b]">Dùng khi hệ thống không tự nhận ra, ví dụ nghỉ thai sản hoặc nghỉ ốm từ 14 ngày làm việc trong tháng.</p>
        <div>
          <label className={labelCls}>Nhân viên *</label>
          <select
            className={fieldCls}
            value={id || ''}
            onChange={(e) => {
              const x = people.find((y) => y.UserId === Number(e.target.value));
              setId(x?.UserId || 0);
              setKind(x?.Salary ? 'decrease' : 'increase');
              setSalary(x?.ProfileSalary || 0);
            }}
          >
            <option value="">Chọn nhân viên</option>
            {people.map((x) => (
              <option key={x.UserId} value={x.UserId}>
                {x.Name} ({x.Salary ? 'đang đóng' : 'chưa đóng'})
              </option>
            ))}
          </select>
        </div>
        {p && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Loại</label>
              <select className={fieldCls} value={kind} onChange={(e) => setKind(e.target.value as ChangeKind)}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {CHANGE_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            {kind !== 'decrease' && (
              <div>
                <label className={labelCls}>Mức đóng mới *</label>
                <input className={`${fieldCls} text-right tabular-nums`} inputMode="numeric" value={salary ? salary.toLocaleString('vi-VN') : ''} onChange={(e) => setSalary(Number(e.target.value.replace(/\D/g, '')) || 0)} />
              </div>
            )}
          </div>
        )}
        <div>
          <label className={labelCls}>Lý do *</label>
          <input className={fieldCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: nghỉ thai sản từ 05/12/2026" />
        </div>
      </div>
    </Modal>
  );
}

function PaymentModal({ value, total, monthText, onClose, onSave }: { value: InsurancePayment | null; total: number; monthText: string; onClose: () => void; onSave: (p: { Amount: number; PaidDate: string; Note: string } | null) => void }) {
  const [amount, setAmount] = useState(value?.Amount ?? total);
  const [date, setDate] = useState(value?.PaidDate || todayStr());
  const [note, setNote] = useState(value?.Note || '');
  return (
    <Modal
      title={`Đã nộp BHXH tháng ${monthText}`}
      onClose={onClose}
      footer={
        <>
          {value && (
            <button className={`${btnSecondary} mr-auto`} onClick={() => onSave(null)}>
              Bỏ ghi nhận
            </button>
          )}
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} disabled={!amount || !date} onClick={() => onSave({ Amount: amount, PaidDate: date, Note: note })}>
            Lưu
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-[13px]">
        <p className="text-[#5b4a3b]">Chỉ ghi nhận để theo dõi, không tạo phiếu chi. Phần mềm tính {fmtMoney(total)} đ.</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Số tiền đã nộp *</label>
            <input className={`${fieldCls} text-right tabular-nums`} inputMode="numeric" value={amount ? amount.toLocaleString('vi-VN') : ''} onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '')) || 0)} />
          </div>
          <div>
            <label className={labelCls}>Ngày nộp *</label>
            <DateInput className={fieldCls} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {amount !== total && <p className="text-[#6b3a10]">Lệch {fmtMoney(Math.abs(amount - total))} đ so với số phần mềm tính.</p>}
        <div>
          <label className={labelCls}>Ghi chú</label>
          <input className={fieldCls} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

function SettingsModal({ value, canEdit, onClose, onSave }: { value: InsuranceConfig; canEdit: boolean; onClose: () => void; onSave: (c: InsuranceConfig) => void }) {
  const [c, setC] = useState(value);
  // Tỷ lệ gõ dạng chữ để nhập được số thập phân
  const [rates, setRates] = useState(() => ({ er: { bhxh: String(value.er.bhxh), bhyt: String(value.er.bhyt), bhtn: String(value.er.bhtn) }, ee: { bhxh: String(value.ee.bhxh), bhyt: String(value.ee.bhyt), bhtn: String(value.ee.bhtn) } }));
  const set = (p: Partial<InsuranceConfig>) => setC((x) => ({ ...x, ...p }));
  const text = (k: 'unitCode' | 'agency' | 'representative' | 'representativeTitle' | 'representativeId' | 'contactAddress' | 'email' | 'businessType' | 'industry' | 'bankAccount' | 'bankName', label: string) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input className={fieldCls} value={c[k]} onChange={(e) => set({ [k]: e.target.value })} />
    </div>
  );
  const save = () => {
    const n = (s: string) => Number(s.replace(',', '.'));
    const conv = (r: { bhxh: string; bhyt: string; bhtn: string }) => ({ bhxh: n(r.bhxh), bhyt: n(r.bhyt), bhtn: n(r.bhtn) });
    onSave({ ...c, er: conv(rates.er), ee: conv(rates.ee) });
  };
  const setCap = (i: number, p: Partial<InsuranceCap>) => set({ caps: c.caps.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <Modal
      title="Thông tin đơn vị và mức đóng"
      subtitle="Dùng để điền sẵn tờ khai và bản in hợp đồng"
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          {canEdit && (
            <button className={btnPrimary} onClick={save}>
              Lưu
            </button>
          )}
        </>
      }
    >
      <fieldset disabled={!canEdit} className="p-5 space-y-5 text-[13px]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {text('unitCode', 'Mã đơn vị BHXH')}
          {text('agency', 'Cơ quan BHXH quản lý')}
          {text('representative', 'Người đại diện theo pháp luật')}
          {text('representativeTitle', 'Chức vụ người đại diện')}
          {text('representativeId', 'Số định danh người đại diện')}
          {text('email', 'Email đơn vị')}
          {text('contactAddress', 'Địa chỉ liên hệ (trống = trụ sở)')}
          {text('businessType', 'Loại hình đơn vị')}
          {text('industry', 'Ngành kinh tế (mã cấp 3)')}
          <div>
            <label className={labelCls}>Phương thức đóng</label>
            <select className={fieldCls} value={c.payMethod} onChange={(e) => set({ payMethod: e.target.value as InsuranceConfig['payMethod'] })}>
              <option value="1">Hằng tháng</option>
              <option value="3">3 tháng một lần</option>
              <option value="6">6 tháng một lần</option>
            </select>
          </div>
          {text('bankAccount', 'Số tài khoản đơn vị')}
          {text('bankName', 'Ngân hàng')}
        </div>
        <p className="text-xs text-[#7a6656] !mt-2">Tên công ty, mã số thuế, địa chỉ, số điện thoại lấy từ Thông tin công ty.</p>
        <div>
          <h3 className="font-bold mb-2">Tỷ lệ đóng (%)</h3>
          <div className="grid grid-cols-[1fr_repeat(3,5.5rem)] gap-2 items-center">
            <span />
            {['BHXH', 'BHYT', 'BHTN'].map((x) => (
              <span key={x} className="text-xs font-semibold text-[#5b4a3b] text-right">
                {x}
              </span>
            ))}
            {(['er', 'ee'] as const).map((side) => (
              <React.Fragment key={side}>
                <span>{side === 'er' ? 'Công ty (BHXH gồm tai nạn lao động)' : 'Người lao động'}</span>
                {(['bhxh', 'bhyt', 'bhtn'] as const).map((k) => (
                  <input
                    key={k}
                    className={`${fieldCls} text-right tabular-nums`}
                    inputMode="decimal"
                    aria-label={`${side === 'er' ? 'Công ty' : 'Người lao động'} ${k.toUpperCase()}`}
                    value={rates[side][k]}
                    onChange={(e) => setRates((r) => ({ ...r, [side]: { ...r[side], [k]: e.target.value.replace(/[^\d.,]/g, '') } }))}
                  />
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>
        <div>
          <h3 className="font-bold">Mức đóng tối đa</h3>
          <p className="text-xs text-[#5b4a3b] mb-2">BHXH, BHYT bằng 20 lần mức tham chiếu. BHTN bằng 20 lần lương tối thiểu vùng. Khi nhà nước đổi mức thì thêm 1 dòng mới, giữ dòng cũ cho các tháng trước.</p>
          <div className="space-y-2">
            {c.caps.map((x, i) => (
              <div key={i} className="grid grid-cols-[7rem_1fr_1fr_2rem] gap-2 items-end">
                <div>
                  <label className={labelCls}>Từ tháng</label>
                  <input className={fieldCls} value={x.from} placeholder="2027-01" onChange={(e) => setCap(i, { from: e.target.value.trim() })} />
                </div>
                {(['social', 'unemployment'] as const).map((k) => (
                  <div key={k}>
                    <label className={labelCls}>{k === 'social' ? 'BHXH, BHYT' : 'BHTN'}</label>
                    <input className={`${fieldCls} text-right tabular-nums`} inputMode="numeric" value={x[k] ? x[k].toLocaleString('vi-VN') : ''} onChange={(e) => setCap(i, { [k]: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
                  </div>
                ))}
                <button type="button" className={`${rowIconBtnDanger} mb-1`} title="Bỏ dòng" disabled={c.caps.length === 1} onClick={() => set({ caps: c.caps.filter((_, j) => j !== i) })}>
                  <Icon name="x" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" className={`${btnSecondary} mt-2`} onClick={() => set({ caps: [...c.caps, { ...c.caps[c.caps.length - 1], from: '' }] })}>
            <Icon name="plus" /> Thêm mức
          </button>
        </div>
      </fieldset>
    </Modal>
  );
}
