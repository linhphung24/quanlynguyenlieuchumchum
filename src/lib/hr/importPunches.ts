/**
 * Nhập dữ liệu chấm công từ file Excel (thay "Cập nhật dữ liệu chấm công" của HappyTime).
 * Mỗi dòng: mã nhân viên + ngày + giờ vào và/hoặc giờ ra (giờ VN). File đọc ở trình duyệt, gửi lên dạng JSON.
 * Nhân viên khớp theo Mã NV → mã chấm công máy vân tay → tên đăng nhập.
 * Giờ ra nhỏ hơn giờ vào → tính sang hôm sau (ca qua đêm). Lượt trùng ±3 phút với lượt đã có (vd máy vân tay) → bỏ qua.
 */
import { executeQuery } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { listEmployees } from './config';
import { normCode } from './devices';
import { insertImportPunch } from './punch';
import { atVn, isDateStr, isHhmm } from './time';

export interface ImportRowInput {
  code?: unknown;
  name?: unknown;
  date?: unknown;
  in?: unknown;
  out?: unknown;
  note?: unknown;
}

export interface ImportRowResult {
  row: number;
  code: string;
  name: string;
  date: string;
  in: string | null;
  out: string | null;
  /** ok = sẽ ghi / đã ghi · partial = 1 trong 2 giờ trùng · duplicate = cả 2 đã có · error */
  status: 'ok' | 'partial' | 'duplicate' | 'error';
  message: string;
}

export const MAX_IMPORT_ROWS = 5000;

const str = (v: unknown) => String(v ?? '').trim();

/** "7:5", "07:05", "7h05", "07:05:30" → "07:05"; rỗng → null; sai → undefined. */
function parseTime(v: unknown): string | null | undefined {
  const s = str(v).toLowerCase().replace('h', ':');
  if (!s) return null;
  const m = s.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (!m) return undefined;
  const t = `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}`;
  return isHhmm(t) ? t : undefined;
}

/** "dd/mm/yyyy", "d/m/yyyy", "yyyy-mm-dd" → "yyyy-mm-dd". */
function parseDate(v: unknown): string | null {
  const s: string = str(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isDateStr(s) ? s : null;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isDateStr(d) && !Number.isNaN(Date.parse(d)) ? d : null;
}

export async function importPunches(input: ImportRowInput[], actor: string, dryRun: boolean) {
  if (!Array.isArray(input) || !input.length) throw Object.assign(new Error('File không có dòng dữ liệu'), { status: 400 });
  if (input.length > MAX_IMPORT_ROWS) throw Object.assign(new Error(`Tối đa ${MAX_IMPORT_ROWS} dòng / lần`), { status: 400 });

  const employees = (await listEmployees()).filter((e) => e.Configured && !e.NotStaff);
  const byEmpCode = new Map<string, (typeof employees)[number]>();
  const byUser = new Map<string, (typeof employees)[number]>();
  for (const e of employees) {
    if (e.EmployeeCode) byEmpCode.set(e.EmployeeCode.trim().toUpperCase(), e);
    if (e.Username) byUser.set(e.Username.trim().toUpperCase(), e);
  }
  // Mã chấm công máy vân tay
  const codeRows = await executeQuery<any>(`SELECT UserId, AttendanceCode FROM HrEmployees WHERE AttendanceCode IS NOT NULL AND AttendanceCode <> ''`);
  const byAttCode = new Map<string, number>();
  for (const r of codeRows) byAttCode.set(normCode(r.AttendanceCode), Number(r.UserId));
  const empById = new Map(employees.map((e) => [e.UserId, e]));

  const results: ImportRowResult[] = [];
  const seen = new Set<string>();
  // Ghi theo thứ tự thời gian của từng người → lượt ra khớp đúng lượt vào vừa nhập
  const tasks: { res: ImportRowResult; emp: (typeof employees)[number]; inAt: Date | null; outAt: Date | null; note: string }[] = [];

  input.forEach((raw, i) => {
    const code = str(raw.code);
    const res: ImportRowResult = {
      row: i + 2,
      code,
      name: str(raw.name),
      date: '',
      in: null,
      out: null,
      status: 'ok',
      message: '',
    };
    results.push(res);
    const fail = (m: string) => {
      res.status = 'error';
      res.message = m;
    };
    if (!code) return fail('Thiếu mã nhân viên');
    const key = code.toUpperCase();
    const emp = byEmpCode.get(key) || empById.get(byAttCode.get(normCode(code)) ?? -1) || byUser.get(key);
    if (!emp) return fail('Không tìm thấy nhân viên (mã NV / mã chấm công / tên đăng nhập)');
    res.name = emp.Name;
    const date = parseDate(raw.date);
    if (!date) return fail('Ngày không hợp lệ (dd/mm/yyyy)');
    res.date = date;
    const tin = parseTime(raw.in);
    const tout = parseTime(raw.out);
    if (tin === undefined) return fail('Giờ vào không hợp lệ (HH:mm)');
    if (tout === undefined) return fail('Giờ ra không hợp lệ (HH:mm)');
    if (!tin && !tout) return fail('Thiếu cả giờ vào và giờ ra');
    res.in = tin;
    res.out = tout;
    if (emp.EndDate && date > emp.EndDate) return fail(`Nhân viên đã nghỉ việc từ ${emp.EndDate}`);
    const dupKey = `${emp.UserId}|${date}|${tin}|${tout}`;
    if (seen.has(dupKey)) return fail('Dòng trùng trong file');
    seen.add(dupKey);
    const inAt = tin ? atVn(date, tin) : null;
    let outAt = tout ? atVn(date, tout) : null;
    if (inAt && outAt && outAt <= inAt) outAt = new Date(outAt.getTime() + 86_400_000);
    if ((inAt || outAt)! > new Date(Date.now() + 5 * 60_000)) return fail('Giờ chấm ở tương lai');
    tasks.push({ res, emp, inAt, outAt, note: str(raw.note) });
  });

  tasks.sort((a, b) => a.emp.UserId - b.emp.UserId || ((a.inAt || a.outAt)!.getTime() - (b.inAt || b.outAt)!.getTime()));

  let imported = 0;
  for (const t of tasks) {
    const parts: { kind: 'in' | 'out'; at: Date }[] = [];
    if (t.inAt) parts.push({ kind: 'in', at: t.inAt });
    if (t.outAt) parts.push({ kind: 'out', at: t.outAt });
    let ok = 0;
    let dup = 0;
    try {
      for (const p of parts) {
        const r = await insertImportPunch({
          userId: t.emp.UserId,
          userName: t.emp.Name,
          shiftIds: t.emp.ShiftIds,
          at: p.at,
          kind: p.kind,
          actor,
          note: t.note,
          dryRun,
        });
        if (r.status === 'duplicate') dup++;
        else ok++;
      }
      imported += ok;
      if (!ok) {
        t.res.status = 'duplicate';
        t.res.message = 'Đã có lượt chấm này (trùng ±3 phút) — bỏ qua';
      } else if (dup) {
        t.res.status = 'partial';
        t.res.message = `${dryRun ? 'Sẽ ghi' : 'Đã ghi'} ${ok} lượt, ${dup} lượt đã có`;
      } else {
        t.res.message = dryRun ? `Sẽ ghi ${ok} lượt` : `Đã ghi ${ok} lượt`;
      }
    } catch (e: any) {
      t.res.status = 'error';
      t.res.message = (ok ? `Đã ghi ${ok} lượt, lỗi: ` : '') + (e?.message || String(e));
      imported += ok;
    }
  }

  const count = (s: ImportRowResult['status']) => results.filter((r) => r.status === s).length;
  const summary = { rows: results.length, ok: count('ok'), partial: count('partial'), duplicate: count('duplicate'), error: count('error'), punches: imported };
  if (!dryRun && imported) {
    await logAudit(actor, actor, 'create', 'HrPunch', 'import', `Nhập chấm công từ Excel: ${imported} lượt (${summary.rows} dòng, ${summary.error} lỗi)`);
  }
  return { dryRun, summary, results };
}
