'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import DateInput from '@/components/shared/DateInput';
import { Badge, Icon, Modal, Spinner, btnDanger, btnPrimary, btnSecondary, fieldCls, labelCls, rowIconBtnDanger, thCls } from '@/components/shared/ui';
import { FORM_LABELS, FORM_STATUS_LABELS, FormStatus, FormType, cellText, formColumns, formFields } from '@/lib/hr/insuranceForms';
import { fmtDate, todayStr } from '@/lib/utils';
import { monthLabel } from '@/lib/month';
import { FormDoc, exportForm, printForm } from './insurancePrint';

const FORM_TONE = { draft: 'neutral', submitted: 'blue', accepted: 'green', rejected: 'red' } as const;

/** Xem / sửa 1 tờ khai: nháp thì sửa được mọi ô; đã nộp thì chỉ xem và cập nhật kết quả. */
export default function InsuranceFormEditor({ id, canCreate, canEdit, onClose, onChanged }: { id: number; canCreate: boolean; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<FormDoc | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submit, setSubmit] = useState<{ date: string; refNo: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setF((await api<{ form: FormDoc }>(`/api/hr/insurance?form=${id}`)).form);
      setDirty(false);
    } catch (e) {
      toast((e as Error).message, 'error');
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, toast, id]);
  useEffect(() => {
    load();
  }, [load]);

  if (!f) {
    return (
      <Modal title="Tờ khai" onClose={onClose} width="max-w-5xl">
        <div className="p-8">
          <Spinner />
        </div>
      </Modal>
    );
  }
  const type = f.FormType as FormType;
  const meta = FORM_LABELS[type];
  const editable = f.Status === 'draft' && canCreate;
  const cols = formColumns(type);
  const setField = (k: string, v: string) => {
    setDirty(true);
    setF({ ...f, Data: { ...f.Data, fields: { ...f.Data.fields, [k]: v } } });
  };
  const setCell = (i: number, k: string, v: string | number) => {
    setDirty(true);
    setF({ ...f, Data: { ...f.Data, rows: f.Data.rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)) } });
  };
  const post = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      await api('/api/hr/insurance', { method: 'POST', body: { id, ...body } });
      toast(ok);
      onChanged();
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const ok = await post({ action: 'save_form', Data: f.Data, Note: f.Note }, 'Đã lưu tờ khai');
    if (ok) setDirty(false);
    return ok;
  };
  const setStatus = async (status: FormStatus, extra: Record<string, unknown>, msg: string) => {
    if (await post({ action: 'form_status', status, ...extra }, msg)) {
      setSubmit(null);
      load();
    }
  };
  const close = () => {
    if (dirty && !window.confirm('Bỏ các thay đổi chưa lưu?')) return;
    onClose();
  };

  return (
    <Modal
      title={`${meta.code}, tháng ${monthLabel(f.YearMonth)}`}
      subtitle={f.UserName ? `${meta.name}: ${f.UserName}` : meta.name}
      onClose={close}
      width={cols.length ? 'max-w-[92rem]' : 'max-w-3xl'}
      footer={
        <>
          {f.Status === 'draft' && canEdit && (
            <button
              className={`${btnDanger} mr-auto`}
              disabled={busy}
              onClick={async () => {
                if (window.confirm('Xoá tờ khai nháp này?') && (await post({ action: 'delete_form' }, 'Đã xoá tờ khai'))) onClose();
              }}
            >
              Xoá nháp
            </button>
          )}
          {cols.length > 0 && (
            <button className={btnSecondary} onClick={() => exportForm(f)}>
              <Icon name="export" /> Xuất Excel
            </button>
          )}
          <button className={btnSecondary} onClick={() => !printForm(f) && toast('Trình duyệt đang chặn cửa sổ in', 'error')}>
            <Icon name="print" /> In
          </button>
          {editable && (
            <button className={dirty ? btnPrimary : btnSecondary} disabled={busy || !dirty} onClick={save}>
              Lưu
            </button>
          )}
          {canEdit && (f.Status === 'draft' || f.Status === 'rejected') && (
            <button
              className={dirty ? btnSecondary : btnPrimary}
              disabled={busy}
              onClick={async () => {
                if (dirty && !(await save())) return;
                setSubmit({ date: todayStr(), refNo: f.RefNo });
              }}
            >
              Đánh dấu đã nộp
            </button>
          )}
          {canEdit && f.Status === 'rejected' && (
            <button className={btnSecondary} disabled={busy} onClick={() => setStatus('draft', {}, 'Đã mở lại để sửa')}>
              Mở lại để sửa
            </button>
          )}
          {canEdit && f.Status === 'submitted' && (
            <>
              <button className={btnSecondary} disabled={busy} onClick={() => setStatus('draft', {}, 'Đã đưa về nháp')}>
                Đưa về nháp
              </button>
              <button className={btnSecondary} disabled={busy} onClick={() => setStatus('rejected', {}, 'Đã ghi bị trả lại')}>
                Bị trả lại
              </button>
              <button className={btnPrimary} disabled={busy} onClick={() => setStatus('accepted', {}, 'Đã ghi được chấp nhận')}>
                Được chấp nhận
              </button>
            </>
          )}
        </>
      }
    >
      <div className="p-5 space-y-5 text-[13px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Badge tone={FORM_TONE[f.Status]}>{FORM_STATUS_LABELS[f.Status]}</Badge>
          {f.SubmittedDate && <span>Nộp ngày {fmtDate(f.SubmittedDate)}</span>}
          {f.RefNo && <span>Mã hồ sơ {f.RefNo}</span>}
          {f.Status === 'draft' && <span className="text-[#5b4a3b]">Kiểm tra lại từng ô trước khi nhập lên phần mềm BHXH.</span>}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {formFields(type).map((x) => (
            <div key={x.key} className={x.wide ? 'md:col-span-2' : ''}>
              <label className={labelCls} htmlFor={`ff-${x.key}`}>
                {x.no ? `[${x.no}] ` : ''}
                {x.label}
              </label>
              {x.options ? (
                <select id={`ff-${x.key}`} className={fieldCls} disabled={!editable} value={f.Data.fields[x.key] || ''} onChange={(e) => setField(x.key, e.target.value)}>
                  <option value="">Chọn</option>
                  {x.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : (
                <input id={`ff-${x.key}`} className={fieldCls} disabled={!editable} value={f.Data.fields[x.key] || ''} onChange={(e) => setField(x.key, e.target.value)} />
              )}
            </div>
          ))}
        </div>
        {cols.length > 0 && (
          <div className="overflow-x-auto border border-[#e6dccf] rounded-xl">
            <table className="text-[13px]">
              <thead className="bg-[#faf6f1] text-[#5b4a3b] text-xs">
                <tr>
                  <th className={thCls}>STT</th>
                  {cols.map((c) => (
                    <th key={c.key} className={`${thCls} text-left align-bottom`} style={{ minWidth: `${Math.max(6.5, c.w * 0.62)}rem` }}>
                      {c.label}
                      {c.no && <span className="font-normal"> ({c.no})</span>}
                    </th>
                  ))}
                  {type === 'hsb01b' && editable && <th />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1e9df]">
                {f.Data.rows.map((r, i) => (
                  <tr key={i}>
                    <td className="px-3 text-center tabular-nums">{i + 1}</td>
                    {cols.map((c) => (
                      <td key={c.key} className="p-1">
                        {!editable ? (
                          <span className={`block px-2 py-1.5 ${c.num ? 'text-right tabular-nums' : ''}`}>{cellText(c, r[c.key])}</span>
                        ) : c.options ? (
                          <select aria-label={c.label} className={`${fieldCls} !px-2`} value={String(r[c.key] ?? '')} onChange={(e) => setCell(i, c.key, e.target.value)}>
                            <option value="">Chọn</option>
                            {c.options.map((o) => (
                              <option key={o}>{o}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            aria-label={c.label}
                            className={`${fieldCls} !px-2 ${c.num ? 'text-right tabular-nums' : ''}`}
                            inputMode={c.num ? 'numeric' : undefined}
                            placeholder={c.key === 'from' || c.key === 'to' ? (type === 'd02' ? 'mm/yyyy' : 'dd/mm/yyyy') : ''}
                            value={cellText(c, r[c.key])}
                            onChange={(e) => setCell(i, c.key, c.num ? Number(e.target.value.replace(/\D/g, '')) || '' : e.target.value)}
                          />
                        )}
                      </td>
                    ))}
                    {type === 'hsb01b' && editable && (
                      <td className="p-1">
                        <button
                          type="button"
                          className={rowIconBtnDanger}
                          title="Bỏ dòng"
                          disabled={f.Data.rows.length === 1}
                          onClick={() => {
                            setDirty(true);
                            setF({ ...f, Data: { ...f.Data, rows: f.Data.rows.filter((_, j) => j !== i) } });
                          }}
                        >
                          <Icon name="x" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {submit && (
        <Modal
          title="Đánh dấu đã nộp"
          onClose={() => setSubmit(null)}
          width="max-w-sm"
          footer={
            <>
              <button className={btnSecondary} onClick={() => setSubmit(null)}>
                Huỷ
              </button>
              <button className={btnPrimary} disabled={busy || !submit.date} onClick={() => setStatus('submitted', { SubmittedDate: submit.date, RefNo: submit.refNo }, 'Đã đánh dấu đã nộp')}>
                Đã nộp
              </button>
            </>
          }
        >
          <div className="p-5 space-y-3 text-[13px]">
            <p className="text-[#5b4a3b]">Chỉ ghi nhận bạn đã nộp ở phần mềm BHXH. Hệ thống không gửi tờ khai đi.</p>
            <div>
              <label className={labelCls}>Ngày nộp</label>
              <DateInput className={fieldCls} value={submit.date} onChange={(e) => setSubmit({ ...submit, date: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Mã hồ sơ (nếu có)</label>
              <input className={fieldCls} value={submit.refNo} onChange={(e) => setSubmit({ ...submit, refNo: e.target.value })} />
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
