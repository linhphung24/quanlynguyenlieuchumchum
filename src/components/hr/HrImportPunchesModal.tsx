'use client';

/**
 * Tải lên dữ liệu chấm công từ file Excel (giống "Cập nhật dữ liệu chấm công" của HappyTime).
 * Tab 1: chọn file → kiểm tra (dryRun, không ghi) → xem kết quả từng dòng → Ghi.
 * Tab 2: tải tệp mẫu (cột Mã nhân viên · Họ tên · Ngày · Giờ vào · Giờ ra · Ghi chú), có thể kèm sẵn các ngày trong tháng.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Modal, Spinner, btnPrimary, btnSecondary, fieldCls, labelCls, tdCls, thCls, theadCls } from '@/components/shared/ui';
import { fmtDate, todayStr } from '@/lib/utils';
import { monthLabel } from '@/lib/month';
import { TsRow } from './hrTypes';

interface ParsedRow {
  code: string;
  name: string;
  date: string;
  in: string;
  out: string;
  note: string;
}

interface ResultRow {
  row: number;
  code: string;
  name: string;
  date: string;
  in: string | null;
  out: string | null;
  status: 'ok' | 'partial' | 'duplicate' | 'error';
  message: string;
}

interface ImportResponse {
  dryRun: boolean;
  summary: { rows: number; ok: number; partial: number; duplicate: number; error: number; punches: number };
  results: ResultRow[];
}

const STATUS: Record<ResultRow['status'], { label: string; tone: 'green' | 'amber' | 'neutral' | 'red' }> = {
  ok: { label: 'Hợp lệ', tone: 'green' },
  partial: { label: 'Trùng 1 phần', tone: 'amber' },
  duplicate: { label: 'Đã có', tone: 'neutral' },
  error: { label: 'Lỗi', tone: 'red' },
};

const pad = (n: number) => String(n).padStart(2, '0');
const norm = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .trim();

/** Ô ngày: Date (cellDates) / số serial Excel / chuỗi dd/mm/yyyy → "dd/mm/yyyy" hoặc chuỗi gốc. */
function dateCell(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${pad(v.getDate())}/${pad(v.getMonth() + 1)}/${v.getFullYear()}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = XLSX.SSF.parse_date_code(v);
    if (d) return `${pad(d.d)}/${pad(d.m)}/${d.y}`;
  }
  return String(v ?? '').trim();
}

/** Ô giờ: Date (giờ Excel) / phân số ngày / chuỗi → "HH:mm" hoặc chuỗi gốc. */
function timeCell(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === 'number' && v >= 0 && v < 1) {
    const m = Math.round(v * 24 * 60);
    return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  }
  return String(v ?? '').trim();
}

function parseSheet(ws: XLSX.WorkSheet): ParsedRow[] {
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' });
  // Tìm dòng tiêu đề trong 10 dòng đầu (có chữ "mã")
  let h = -1;
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    if ((grid[i] || []).some((c) => norm(c).startsWith('ma'))) {
      h = i;
      break;
    }
  }
  if (h < 0) throw new Error('Không thấy dòng tiêu đề (cột "Mã nhân viên") — dùng tệp mẫu');
  const head = (grid[h] || []).map(norm);
  const col = (pred: (s: string) => boolean) => head.findIndex(pred);
  const cCode = col((s) => s.startsWith('ma'));
  const cName = col((s) => s.includes('ten'));
  const cDate = col((s) => s.startsWith('ngay'));
  const cIn = col((s) => s.includes('vao'));
  const cOut = col((s) => s.includes(' ra') || s === 'ra' || s.startsWith('gio ra'));
  const cNote = col((s) => s.includes('ghi chu'));
  if (cCode < 0 || cDate < 0 || (cIn < 0 && cOut < 0)) throw new Error('Thiếu cột Mã nhân viên / Ngày / Giờ vào / Giờ ra — dùng tệp mẫu');
  const out: ParsedRow[] = [];
  for (let i = h + 1; i < grid.length; i++) {
    const r = grid[i] || [];
    const code = String(r[cCode] ?? '').trim();
    const tin = cIn >= 0 ? timeCell(r[cIn]) : '';
    const tout = cOut >= 0 ? timeCell(r[cOut]) : '';
    if (!code && !tin && !tout) continue;
    // Dòng mẫu chưa điền giờ → bỏ qua (không báo lỗi)
    if (code && !tin && !tout) continue;
    out.push({
      code,
      name: cName >= 0 ? String(r[cName] ?? '').trim() : '',
      date: dateCell(r[cDate]),
      in: tin,
      out: tout,
      note: cNote >= 0 ? String(r[cNote] ?? '').trim() : '',
    });
  }
  return out;
}

export default function HrImportPunchesModal({
  month,
  rows,
  onClose,
  onDone,
}: {
  month: string;
  rows: TsRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [tab, setTab] = useState<'upload' | 'template'>('upload');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedRow[] | null>(null);
  const [check, setCheck] = useState<ImportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Tab tệp mẫu
  const [withDays, setWithDays] = useState(false);
  const [emps, setEmps] = useState<{ code: string; name: string }[] | null>(null);
  useEffect(() => {
    if (tab !== 'template' || emps) return;
    api<{ employees: { Username: string; EmployeeCode: string; Name: string; Enabled: boolean; NotStaff?: boolean; EndDate: string | null }[] }>(
      '/api/hr/employees',
    )
      .then((r) =>
        setEmps(
          r.employees
            .filter((e) => e.Enabled && !e.NotStaff && (!e.EndDate || e.EndDate >= `${month}-01`))
            .map((e) => ({ code: e.EmployeeCode || e.Username, name: e.Name })),
        ),
      )
      .catch(() => setEmps(rows.map((r) => ({ code: r.EmployeeCode, name: r.Name }))));
  }, [tab, emps, api, month, rows]);

  const readFile = async (f: File) => {
    if (!/\.(xlsx|xls)$/i.test(f.name)) return toast('Chỉ nhận file Excel (.xlsx, .xls)', 'error');
    if (f.size > 5 * 1024 * 1024) return toast('File tối đa 5 MB', 'error');
    setBusy(true);
    setCheck(null);
    setParsed(null);
    setFileName(f.name);
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const list = parseSheet(ws);
      if (!list.length) throw new Error('File không có dòng nào có giờ vào / giờ ra');
      setParsed(list);
      setCheck(await api<ImportResponse>('/api/hr/attendance/import', { method: 'POST', body: { rows: list, dryRun: true } }));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const commit = async () => {
    if (!parsed || !check) return;
    const writable = check.summary.ok + check.summary.partial;
    if (!writable) return toast('Không có dòng nào để ghi', 'error');
    if (check.summary.error && !confirm(`Có ${check.summary.error} dòng lỗi sẽ bị bỏ qua. Ghi ${writable} dòng hợp lệ?`)) return;
    setBusy(true);
    try {
      const r = await api<ImportResponse>('/api/hr/attendance/import', { method: 'POST', body: { rows: parsed, dryRun: false } });
      setCheck(r);
      toast(`Đã ghi ${r.summary.punches} lượt chấm công${r.summary.error ? ` · ${r.summary.error} dòng lỗi` : ''}`);
      if (!r.summary.error) onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const list = emps || [];
    const header = ['Mã nhân viên', 'Họ tên', 'Ngày (dd/mm/yyyy)', 'Giờ vào (HH:mm)', 'Giờ ra (HH:mm)', 'Ghi chú'];
    const body: string[][] = [];
    if (withDays) {
      const [y, m] = month.split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      const today = todayStr();
      for (const e of list) {
        for (let d = 1; d <= last; d++) {
          const iso = `${month}-${pad(d)}`;
          if (iso > today) break;
          body.push([e.code, e.name, `${pad(d)}/${pad(m)}/${y}`, '', '', '']);
        }
      }
    } else {
      for (const e of list) body.push([e.code, e.name, '', '', '', '']);
    }
    const ws = XLSX.utils.aoa_to_sheet([header, ...body]);
    ws['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 24 }];
    // Cột Ngày / Giờ dạng văn bản để Excel không tự đổi định dạng
    for (let r = 1; r <= body.length; r++) {
      for (const c of [2, 3, 4]) {
        const ref = XLSX.utils.encode_cell({ r, c });
        ws[ref] = { t: 's', v: body[r - 1][c], z: '@' };
      }
    }
    const guide = XLSX.utils.aoa_to_sheet([
      ['HƯỚNG DẪN NHẬP DỮ LIỆU CHẤM CÔNG'],
      [''],
      ['• Mỗi dòng = 1 ngày làm của 1 nhân viên. Làm 2 ca tách rời trong ngày → ghi 2 dòng.'],
      ['• Mã nhân viên: mã NV (vd CCB0014) hoặc mã chấm công trên máy vân tay hoặc tên đăng nhập.'],
      ['• Ngày: dd/mm/yyyy. Giờ vào / Giờ ra: HH:mm (24 giờ). Có thể chỉ điền 1 trong 2 giờ.'],
      ['• Giờ ra nhỏ hơn giờ vào → tính sang hôm sau (ca qua đêm).'],
      ['• Dòng chưa điền giờ sẽ được bỏ qua. Lượt trùng (±3 phút) với lượt đã có, vd máy vân tay đã gửi, sẽ không ghi lại.'],
      ['• Tháng đã khoá bảng công không nhập được.'],
    ]);
    guide['!cols'] = [{ wch: 110 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Chấm công');
    XLSX.utils.book_append_sheet(wb, guide, 'Hướng dẫn');
    XLSX.writeFile(wb, `Mau_cham_cong_${month}.xlsx`);
  };

  const shown = (check?.results || []).filter((r) => !onlyIssues || r.status !== 'ok');
  const writable = check ? check.summary.ok + check.summary.partial : 0;

  return (
    <Modal
      title="Tải lên dữ liệu chấm công"
      subtitle="Nhập giờ vào / giờ ra từ file Excel — kiểm tra trước, xác nhận mới ghi"
      onClose={onClose}
      width="max-w-4xl"
      footer={
        tab === 'upload' ? (
          <>
            <button className={btnSecondary} onClick={onClose}>
              {check && !check.dryRun ? 'Đóng' : 'Huỷ'}
            </button>
            {check?.dryRun && (
              <button className={btnPrimary} disabled={busy || !writable} onClick={commit}>
                <Icon name="check" /> Ghi {writable} dòng
              </button>
            )}
            {check && !check.dryRun && (
              <button className={btnPrimary} onClick={onDone}>
                Xong
              </button>
            )}
          </>
        ) : (
          <>
            <button className={btnSecondary} onClick={onClose}>
              Huỷ
            </button>
            <button className={btnPrimary} disabled={!emps} onClick={downloadTemplate}>
              <Icon name="download" /> Tải tệp tin
            </button>
          </>
        )
      }
    >
      <div className="flex border-b border-slate-200 px-5">
        {(
          [
            ['upload', 'Cập nhật dữ liệu chấm công'],
            ['template', 'Tải tệp tin mẫu'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 -mb-px ${tab === id ? 'border-[#c8773a] text-[#a35f2c]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'upload' ? (
        <div className="p-5 space-y-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files?.[0];
              if (f) readFile(f);
            }}
            onClick={() => !busy && fileRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer ${drag ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-300 hover:border-[#c8773a]'}`}
          >
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
            {busy ? (
              <div className="flex justify-center">
                <Spinner />
              </div>
            ) : (
              <>
                <div className="text-[#c8773a] flex justify-center mb-1">
                  <Icon name="upload" size={22} />
                </div>
                <p className="text-sm font-semibold text-[#a35f2c]">{fileName || 'Tải lên file xlsx'}</p>
                <p className="text-xs text-slate-500 mt-0.5">Hoặc kéo và thả tệp vào đây (tối đa 5 MB) · dùng tệp ở tab &quot;Tải tệp tin mẫu&quot;</p>
              </>
            )}
          </div>

          {check && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700">
                  {check.dryRun ? 'Kết quả kiểm tra' : 'Kết quả ghi'} · {check.summary.rows} dòng:
                </span>
                <Badge tone="green">{check.summary.ok} hợp lệ</Badge>
                {!!check.summary.partial && <Badge tone="amber">{check.summary.partial} trùng 1 phần</Badge>}
                {!!check.summary.duplicate && <Badge>{check.summary.duplicate} đã có</Badge>}
                {!!check.summary.error && <Badge tone="red">{check.summary.error} lỗi</Badge>}
                {!check.dryRun && <Badge tone="green">Đã ghi {check.summary.punches} lượt</Badge>}
                <label className="ml-auto flex items-center gap-1.5 text-slate-600">
                  <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> Chỉ dòng cần xem
                </label>
              </div>
              <div className="border border-slate-200 rounded-md max-h-[45vh] overflow-auto">
                <table className="w-full text-[13px]">
                  <thead className={theadCls}>
                    <tr className="text-left">
                      <th className={thCls}>Dòng</th>
                      <th className={thCls}>Mã</th>
                      <th className={thCls}>Nhân viên</th>
                      <th className={thCls}>Ngày</th>
                      <th className={thCls}>Vào</th>
                      <th className={thCls}>Ra</th>
                      <th className={thCls}>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.row} className="border-b border-slate-100">
                        <td className={`${tdCls} text-slate-500`}>{r.row}</td>
                        <td className={`${tdCls} tabular-nums`}>{r.code}</td>
                        <td className={tdCls}>{r.name}</td>
                        <td className={`${tdCls} tabular-nums`}>{r.date ? fmtDate(r.date) : ''}</td>
                        <td className={`${tdCls} tabular-nums`}>{r.in || ''}</td>
                        <td className={`${tdCls} tabular-nums`}>{r.out || ''}</td>
                        <td className={tdCls}>
                          <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                          {r.message && <span className="ml-1.5 text-xs text-slate-500">{r.message}</span>}
                        </td>
                      </tr>
                    ))}
                    {!shown.length && (
                      <tr>
                        <td colSpan={7} className="p-4 text-center text-slate-500">
                          Không có dòng cần xem
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="p-5 space-y-3 text-[13px]">
          <div>
            <label className={labelCls}>Phạm vi</label>
            <div className={`${fieldCls} flex items-center bg-slate-50`}>
              Toàn công ty · nhân viên đang chấm công {emps ? `(${emps.length} người)` : ''}
            </div>
          </div>
          <label className="flex items-start gap-2 text-slate-700">
            <input type="checkbox" className="mt-0.5" checked={withDays} onChange={(e) => setWithDays(e.target.checked)} />
            <span>
              Kèm sẵn các ngày đã qua của tháng {monthLabel(month)} (mỗi nhân viên mỗi ngày 1 dòng, chỉ cần điền giờ)
              <span className="block text-xs text-slate-500">Không tick: mỗi nhân viên 1 dòng, tự điền ngày và thêm dòng.</span>
            </span>
          </label>
          <p className="text-xs text-slate-500">
            Cột: Mã nhân viên · Họ tên · Ngày (dd/mm/yyyy) · Giờ vào (HH:mm) · Giờ ra (HH:mm) · Ghi chú. Dòng không điền giờ sẽ được bỏ qua khi tải lên.
          </p>
        </div>
      )}
    </Modal>
  );
}
