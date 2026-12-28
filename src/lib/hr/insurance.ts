/**
 * Quản lý BHXH: sổ biến động (HrInsuranceChanges) là nguồn DUY NHẤT cho "ai đang đóng, mức nào".
 * Hệ thống so sổ với hồ sơ + đơn nghỉ không lương để gợi ý tăng / giảm / điều chỉnh, người phụ trách xác nhận mới ghi.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getCompanyInfo } from '@/lib/services/companyInfoService';
import { ensureHrSchema, parseJson } from './schema';
import { HrEmployee, listEmployees } from './config';
import { getRules, monthRange } from './settings';
import { approvedRequests } from './requests';
import { listContracts } from './contracts';
import { currentContract } from './contractRules';
import { addDays, isDateStr, vnDateStr, weekdayOf } from './time';
import {
  ChangeKind, DEFAULT_INSURANCE, FORM_LABELS, FormData, FormStatus, FormType, InsuranceChange, InsuranceConfig, InsuranceForm, InsurancePayment,
  InsurancePerson, InsuranceSuggestion, capFor, contributionOf, formColumns, formFields, payDeadline,
} from './insuranceForms';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const dmy = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
const my = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;
const isMonth = (m: unknown): m is string => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
/** Nghỉ không hưởng lương từ 14 ngày làm việc trong tháng → không đóng BHXH tháng đó. */
const UNPAID_LIMIT = 14;

let ready: Promise<void> | null = null;
function ensureInsuranceSchema(): Promise<void> {
  if (!ready) {
    ready = ensureHrSchema()
      .then(() =>
        executeNonQuery(`
      IF OBJECT_ID('HrInsuranceChanges') IS NULL
        CREATE TABLE HrInsuranceChanges (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          UserId INT NOT NULL,
          YearMonth CHAR(7) NOT NULL,
          Kind VARCHAR(10) NOT NULL,
          OldSalary DECIMAL(18,0) NOT NULL,
          NewSalary DECIMAL(18,0) NOT NULL,
          Reason NVARCHAR(300) NULL,
          FormId INT NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrInsuranceChanges_At DEFAULT SYSUTCDATETIME(),
          CONSTRAINT UX_HrInsuranceChanges UNIQUE (UserId, YearMonth)
        );
      IF OBJECT_ID('HrInsurancePayments') IS NULL
        CREATE TABLE HrInsurancePayments (
          YearMonth CHAR(7) NOT NULL PRIMARY KEY,
          Amount DECIMAL(18,0) NOT NULL,
          PaidDate DATE NOT NULL,
          Note NVARCHAR(300) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrInsurancePayments_At DEFAULT SYSUTCDATETIME()
        );
      IF OBJECT_ID('HrInsuranceForms') IS NULL
        CREATE TABLE HrInsuranceForms (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          FormType VARCHAR(10) NOT NULL,
          YearMonth CHAR(7) NOT NULL,
          UserId INT NULL,
          Status VARCHAR(10) NOT NULL CONSTRAINT DF_HrInsuranceForms_St DEFAULT 'draft',
          SubmittedDate DATE NULL,
          RefNo NVARCHAR(50) NULL,
          Note NVARCHAR(500) NULL,
          Data NVARCHAR(MAX) NOT NULL,
          RowsCount INT NOT NULL CONSTRAINT DF_HrInsuranceForms_Rows DEFAULT 0,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrInsuranceForms_At DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );`)
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

// ───────────────────────── Cấu hình ─────────────────────────

const pct = (v: unknown, d: number) => {
  const n = Number(v);
  return v !== '' && v !== null && v !== undefined && Number.isFinite(n) && n >= 0 && n <= 50 ? Math.round(n * 1000) / 1000 : d;
};
function normalizeConfig(r: any): InsuranceConfig {
  const D = DEFAULT_INSURANCE;
  const caps = (Array.isArray(r?.caps) ? r.caps : [])
    .filter((c: any) => isMonth(c?.from) && Number(c.social) > 0 && Number(c.unemployment) > 0)
    .map((c: any) => ({ from: String(c.from), social: Math.round(Number(c.social)), unemployment: Math.round(Number(c.unemployment)) }))
    .sort((a: any, b: any) => a.from.localeCompare(b.from))
    .slice(-30);
  const rate = (k: 'er' | 'ee') => ({ bhxh: pct(r?.[k]?.bhxh, D[k].bhxh), bhyt: pct(r?.[k]?.bhyt, D[k].bhyt), bhtn: pct(r?.[k]?.bhtn, D[k].bhtn) });
  return {
    unitCode: str(r?.unitCode, 30),
    agency: str(r?.agency, 200),
    representative: str(r?.representative, 100),
    representativeTitle: str(r?.representativeTitle ?? D.representativeTitle, 100),
    representativeId: str(r?.representativeId, 20),
    contactAddress: str(r?.contactAddress, 300),
    email: str(r?.email, 100),
    businessType: str(r?.businessType ?? D.businessType, 100),
    industry: str(r?.industry, 200),
    payMethod: ['1', '3', '6'].includes(String(r?.payMethod)) ? r.payMethod : '1',
    bankAccount: str(r?.bankAccount, 30),
    bankName: str(r?.bankName, 150),
    er: rate('er'),
    ee: rate('ee'),
    caps: caps.length ? caps : D.caps,
  };
}

export async function getInsuranceConfig(): Promise<InsuranceConfig> {
  await ensureHrSchema();
  const rows = await executeQuery<any>("SELECT Value FROM HrSettings WHERE [Key] = 'insurance'");
  return normalizeConfig(parseJson(rows[0]?.Value, {}));
}

export async function saveInsuranceConfig(input: any, actor: string) {
  const cfg = normalizeConfig(input);
  await executeNonQuery(
    `IF EXISTS (SELECT 1 FROM HrSettings WHERE [Key] = 'insurance') UPDATE HrSettings SET Value = @V, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = 'insurance'
     ELSE INSERT INTO HrSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('insurance', @V, @By, SYSUTCDATETIME())`,
    { V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(cfg) }, By: { type: sql.NVarChar(100), value: actor } }
  );
  await logAudit(actor, actor, 'update', 'HrInsurance', 'config', 'Sửa thông tin đơn vị, tỷ lệ và mức trần BHXH');
}

// ───────────────────────── Sổ biến động ─────────────────────────

async function listChanges(): Promise<InsuranceChange[]> {
  await ensureInsuranceSchema();
  const rows = await executeQuery<any>(
    `SELECT c.*, ISNULL(NULLIF(u.FullName, N''), u.Username) AS UserName FROM HrInsuranceChanges c LEFT JOIN Users u ON u.Id = c.UserId ORDER BY c.YearMonth, c.Id`
  );
  return rows.map((r) => ({
    Id: Number(r.Id),
    UserId: Number(r.UserId),
    UserName: r.UserName || `#${r.UserId}`,
    YearMonth: String(r.YearMonth),
    Kind: r.Kind as ChangeKind,
    OldSalary: Number(r.OldSalary) || 0,
    NewSalary: Number(r.NewSalary) || 0,
    Reason: r.Reason || '',
    FormId: r.FormId ? Number(r.FormId) : null,
    CreatedBy: r.CreatedBy,
  }));
}

/** Mức đang đóng tại 1 tháng theo sổ (0 = không đóng). `changes` đã xếp theo tháng tăng dần. */
export function stateAt(changes: InsuranceChange[], userId: number, month: string): { salary: number; since: string | null; last: InsuranceChange | null } {
  let salary = 0;
  let since: string | null = null;
  let last: InsuranceChange | null = null;
  for (const c of changes) {
    if (c.UserId !== userId || c.YearMonth > month) continue;
    last = c;
    if (c.Kind === 'decrease') {
      salary = 0;
      since = null;
    } else {
      if (!salary) since = c.YearMonth;
      salary = c.NewSalary;
    }
  }
  return { salary, since, last };
}

/** Số ngày làm việc (thứ 2 đến thứ 7) trong tháng mà người này không làm và không hưởng lương. */
function unpaidDays(e: HrEmployee, from: string, to: string, unpaid: { FromDate: string; ToDate: string; HalfDay: unknown }[]) {
  let notEmployed = 0;
  let leave = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (weekdayOf(d) === 7) continue; // chủ nhật
    if ((e.StartDate && d < e.StartDate) || (e.EndDate && d > e.EndDate)) notEmployed++;
    else {
      const r = unpaid.find((x) => x.FromDate <= d && x.ToDate >= d);
      if (r) leave += r.HalfDay ? 0.5 : 1;
    }
  }
  return { notEmployed, leave };
}

export function suggest(employees: HrEmployee[], changes: InsuranceChange[], unpaid: any[], month: string): InsuranceSuggestion[] {
  const { from, to } = monthRange(month);
  const out: InsuranceSuggestion[] = [];
  for (const e of employees) {
    const cur = stateAt(changes, e.UserId, month);
    // Đã có biến động trong tháng này hoặc các tháng sau → không gợi ý chồng lên
    if (changes.some((c) => c.UserId === e.UserId && c.YearMonth >= month)) continue;
    const want = e.Salary?.InsuranceSalary || 0;
    const u = unpaidDays(e, from, to, unpaid.filter((r) => r.UserId === e.UserId));
    const off = u.notEmployed + u.leave >= UNPAID_LIMIT;
    const base = { UserId: e.UserId, Name: e.Name, OldSalary: cur.salary };
    if (cur.salary) {
      if (off || !want) {
        const reason =
          e.EndDate && e.EndDate < to
            ? `Nghỉ việc, ngày làm cuối ${dmy(e.EndDate)}`
            : !want
              ? 'Hồ sơ không còn mức lương đóng BHXH'
              : `Nghỉ không lương ${u.leave} ngày làm việc trong tháng`;
        out.push({ ...base, Kind: 'decrease', NewSalary: 0, Reason: reason });
      } else if (want !== cur.salary) out.push({ ...base, Kind: 'adjust', NewSalary: want, Reason: 'Đổi mức lương đóng BHXH trong hồ sơ' });
    } else if (want && !off) {
      const reason = cur.last ? 'Đi làm lại' : e.StartDate && e.StartDate >= addDays(from, -31) ? `Vào làm ${dmy(e.StartDate)}` : 'Có mức lương đóng BHXH, chưa có trong sổ';
      out.push({ ...base, Kind: 'increase', NewSalary: want, Reason: e.EmploymentType === 'probation' ? `${reason}. Đang thử việc, kiểm tra có phải đóng không` : reason });
    }
  }
  return out.sort((a, b) => a.Name.localeCompare(b.Name, 'vi'));
}

/** Ghi biến động (đã được người phụ trách xác nhận). Trả số dòng đã ghi. */
export async function addChanges(month: string, items: any[], actor: string): Promise<number> {
  if (!isMonth(month)) throw httpError('Tháng không hợp lệ');
  if (!Array.isArray(items) || !items.length) throw httpError('Chọn ít nhất 1 người');
  const [changes, employees] = await Promise.all([listChanges(), listEmployees()]);
  if (items.length > 300) throw httpError('Mỗi lần ghi tối đa 300 người');
  // Kiểm tra hết trước, có dòng sai thì không ghi dòng nào
  const seen = new Set<number>();
  const list = items.map((i) => {
    const e = employees.find((x) => x.UserId === Number(i?.UserId));
    if (!e) throw httpError('Không tìm thấy nhân viên');
    if (seen.has(e.UserId)) throw httpError(`${e.Name} bị chọn 2 lần`);
    seen.add(e.UserId);
    const kind = String(i.Kind) as ChangeKind;
    if (!['opening', 'increase', 'decrease', 'adjust'].includes(kind)) throw httpError('Loại biến động không hợp lệ');
    const later = changes.find((c) => c.UserId === e.UserId && c.YearMonth >= month);
    if (later) throw httpError(`${e.Name} đã có biến động tháng ${my(later.YearMonth)}. Xoá dòng đó trước nếu cần ghi lại.`);
    const cur = stateAt(changes, e.UserId, month);
    const salary = kind === 'decrease' ? 0 : Math.round(Number(i.NewSalary) || 0);
    if (kind === 'opening' && cur.last) throw httpError(`${e.Name} đã có trong sổ biến động`);
    if (kind === 'increase' && cur.salary) throw httpError(`${e.Name} đang đóng BHXH rồi`);
    if ((kind === 'decrease' || kind === 'adjust') && !cur.salary) throw httpError(`${e.Name} chưa đóng BHXH`);
    if (kind !== 'decrease' && salary <= 0) throw httpError(`Nhập mức lương đóng của ${e.Name}`);
    if (kind === 'adjust' && salary === cur.salary) throw httpError(`Mức đóng mới của ${e.Name} giống mức cũ`);
    return { userId: e.UserId, name: e.Name, kind, old: cur.salary, salary, reason: str(i.Reason, 300) };
  });
  const params: Record<string, any> = { M: { type: sql.Char(7), value: month }, By: { type: sql.NVarChar(100), value: actor } };
  const values = list.map((x, i) => {
    params[`U${i}`] = { type: sql.Int, value: x.userId };
    params[`K${i}`] = { type: sql.VarChar(10), value: x.kind };
    params[`O${i}`] = { type: sql.Decimal(18, 0), value: x.old };
    params[`N${i}`] = { type: sql.Decimal(18, 0), value: x.salary };
    params[`R${i}`] = { type: sql.NVarChar(300), value: x.reason || null };
    return `SELECT @U${i}, @M, @K${i}, @O${i}, @N${i}, @R${i}, @By`;
  });
  try {
    // 1 câu lệnh INSERT = ghi hết hoặc không ghi dòng nào
    await executeNonQuery(`INSERT INTO HrInsuranceChanges (UserId, YearMonth, Kind, OldSalary, NewSalary, Reason, CreatedBy) ${values.join(' UNION ALL ')}`, params);
  } catch (e) {
    if (/UX_HrInsuranceChanges/.test((e as Error).message)) throw httpError('Có người vừa được ghi biến động tháng này. Nạp lại trang.', 409);
    throw e;
  }
  await logAudit(actor, actor, 'create', 'HrInsurance', month, `Biến động BHXH ${my(month)}: ${list.map((x) => `${x.name} ${x.kind} ${x.old} → ${x.salary}`).join('; ')}`.slice(0, 3000));
  return list.length;
}

export async function deleteChange(id: number, actor: string) {
  const changes = await listChanges();
  const c = changes.find((x) => x.Id === id);
  if (!c) throw httpError('Không tìm thấy biến động', 404);
  if (c.FormId) throw httpError('Biến động này đã nằm trong tờ khai D02-LT. Xoá tờ khai nháp trước.');
  if (changes.some((x) => x.UserId === c.UserId && x.YearMonth > c.YearMonth)) throw httpError('Người này có biến động ở tháng sau. Xoá dòng mới nhất trước.');
  const n = await executeQuery<any>('DELETE FROM HrInsuranceChanges OUTPUT deleted.Id WHERE Id = @Id AND FormId IS NULL', { Id: { type: sql.Int, value: id } });
  if (!n.length) throw httpError('Biến động vừa được đưa vào tờ khai. Nạp lại trang.', 409);
  await logAudit(actor, actor, 'delete', 'HrInsurance', String(id), `Xoá biến động ${c.UserName} ${my(c.YearMonth)}: ${c.Kind} ${c.OldSalary} → ${c.NewSalary}`);
}

// ───────────────────────── Tổng hợp theo tháng ─────────────────────────

function missingInfo(e: HrEmployee): string[] {
  const p = e.Profile;
  const m: string[] = [];
  if (!p.bhxhCode) m.push('mã số BHXH');
  if (!e.IdNumber) m.push('số CCCD');
  if (!e.Birthday) m.push('ngày sinh');
  if (!e.Gender) m.push('giới tính');
  if (!p.kcbHospital) m.push('nơi khám chữa bệnh');
  return m;
}
const bankOf = (e: HrEmployee) => [e.BankAccount, e.BankName].filter(Boolean).join(' - ');

export async function insuranceMonth(month: string) {
  if (!isMonth(month)) throw httpError('Tháng không hợp lệ');
  await ensureInsuranceSchema();
  const { from, to } = monthRange(month);
  const [cfg, changes, all, requests, rules, forms, pays] = await Promise.all([
    getInsuranceConfig(),
    listChanges(),
    listEmployees(),
    approvedRequests(from, to),
    getRules(),
    listForms(),
    executeQuery<any>('SELECT * FROM HrInsurancePayments WHERE YearMonth = @M', { M: { type: sql.Char(7), value: month } }),
  ]);
  const employees = all.filter((e) => e.Configured && !e.NotStaff);
  const today = vnDateStr();
  const people: InsurancePerson[] = employees.map((e) => {
    const s = stateAt(changes, e.UserId, month);
    return {
      UserId: e.UserId,
      Name: e.Name,
      EmployeeCode: e.EmployeeCode,
      Position: e.Position,
      BhxhCode: e.Profile.bhxhCode,
      BhytNo: e.Profile.bhytNo,
      Hospital: e.Profile.kcbHospital,
      IdNumber: e.IdNumber,
      Bank: bankOf(e),
      ProfileSalary: e.Salary?.InsuranceSalary || 0,
      Salary: s.salary,
      Since: s.since,
      HasHistory: changes.some((c) => c.UserId === e.UserId),
      Resigned: !!e.EndDate && e.EndDate < today,
      Missing: missingInfo(e),
      Contribution: s.salary ? contributionOf(s.salary, cfg, month) : null,
    };
  });
  const cap = capFor(cfg, month);
  const warnings: string[] = [];
  const eeTotal = Math.round((cfg.ee.bhxh + cfg.ee.bhyt + cfg.ee.bhtn) * 1000) / 1000;
  if (Math.abs(eeTotal - rules.insuranceRate) > 0.001) {
    warnings.push(`Phiếu lương đang trừ ${rules.insuranceRate}% nhưng ở đây người lao động đóng ${eeTotal}%. Sửa cho khớp ở Ca làm & Quy định, tab Thiết lập phiếu lương.`);
  }
  const low = people.filter((p) => p.Salary && p.Salary < cap.social / 20);
  if (low.length) warnings.push(`Mức đóng thấp hơn mức tối thiểu ${Math.round(cap.social / 20).toLocaleString('vi-VN')} đ: ${low.map((p) => p.Name).join(', ')}.`);
  const pay = pays[0];
  const payment: InsurancePayment | null = pay
    ? { YearMonth: month, Amount: Number(pay.Amount), PaidDate: new Date(pay.PaidDate).toISOString().slice(0, 10), Note: pay.Note || '', CreatedBy: pay.CreatedBy }
    : null;
  return {
    month,
    config: cfg,
    cap,
    deadline: payDeadline(month),
    people,
    suggestions: suggest(employees, changes, requests.filter((r) => r.Type === 'unpaid'), month),
    changes: changes.filter((c) => c.YearMonth === month),
    hasLedger: changes.length > 0,
    payment,
    forms,
    warnings,
  };
}

export async function savePayment(month: string, input: any, actor: string) {
  if (!isMonth(month)) throw httpError('Tháng không hợp lệ');
  await ensureInsuranceSchema();
  if (input === null) {
    await executeNonQuery('DELETE FROM HrInsurancePayments WHERE YearMonth = @M', { M: { type: sql.Char(7), value: month } });
    await logAudit(actor, actor, 'delete', 'HrInsurance', month, `Bỏ ghi nhận đã nộp BHXH ${my(month)}`);
    return;
  }
  const amount = Math.round(Number(input?.Amount) || 0);
  if (amount <= 0) throw httpError('Nhập số tiền đã nộp');
  if (!isDateStr(input?.PaidDate)) throw httpError('Chọn ngày nộp');
  await executeNonQuery(
    `IF EXISTS (SELECT 1 FROM HrInsurancePayments WHERE YearMonth = @M) UPDATE HrInsurancePayments SET Amount=@A, PaidDate=@D, Note=@N, CreatedBy=@By WHERE YearMonth=@M
     ELSE INSERT INTO HrInsurancePayments (YearMonth, Amount, PaidDate, Note, CreatedBy) VALUES (@M, @A, @D, @N, @By)`,
    {
      M: { type: sql.Char(7), value: month },
      A: { type: sql.Decimal(18, 0), value: amount },
      D: { type: sql.Date, value: input.PaidDate },
      N: { type: sql.NVarChar(300), value: str(input?.Note, 300) || null },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  await logAudit(actor, actor, 'update', 'HrInsurance', month, `Đã nộp BHXH ${my(month)}: ${amount}, ngày ${input.PaidDate}`);
}

// ───────────────────────── Tờ khai ─────────────────────────

const FORM_SELECT = `SELECT f.Id, f.FormType, f.YearMonth, f.UserId, f.Status, f.SubmittedDate, f.RefNo, f.Note, f.RowsCount, f.CreatedBy, f.CreatedAt,
  ISNULL(NULLIF(u.FullName, N''), u.Username) AS UserName`;
const mapForm = (r: any): InsuranceForm => ({
  Id: Number(r.Id),
  FormType: r.FormType,
  YearMonth: String(r.YearMonth),
  UserId: r.UserId ? Number(r.UserId) : null,
  UserName: r.UserName || '',
  Status: r.Status,
  SubmittedDate: r.SubmittedDate ? new Date(r.SubmittedDate).toISOString().slice(0, 10) : null,
  RefNo: r.RefNo || '',
  Note: r.Note || '',
  Rows: Number(r.RowsCount) || 0,
  CreatedBy: r.CreatedBy,
  CreatedAt: new Date(r.CreatedAt).toISOString(),
});

async function listForms(): Promise<InsuranceForm[]> {
  await ensureInsuranceSchema();
  return (await executeQuery<any>(`${FORM_SELECT.replace('SELECT', 'SELECT TOP 300')} FROM HrInsuranceForms f LEFT JOIN Users u ON u.Id = f.UserId ORDER BY f.Id DESC`)).map(mapForm);
}

export async function getForm(id: number): Promise<InsuranceForm & { Data: FormData }> {
  await ensureInsuranceSchema();
  const rows = await executeQuery<any>(`${FORM_SELECT}, f.Data FROM HrInsuranceForms f LEFT JOIN Users u ON u.Id = f.UserId WHERE f.Id = @Id`, { Id: { type: sql.Int, value: id } });
  if (!rows[0]) throw httpError('Không tìm thấy tờ khai', 404);
  return { ...mapForm(rows[0]), Data: parseJson<FormData>(rows[0].Data, { fields: {}, rows: [] }) };
}

/** Chỉ giữ đúng ô / cột của mẫu. */
function cleanData(type: FormType, d: any): FormData {
  const fields: Record<string, string> = {};
  for (const f of formFields(type)) fields[f.key] = str(d?.fields?.[f.key], 1000);
  const cols = formColumns(type);
  const rows = !cols.length
    ? []
    : (Array.isArray(d?.rows) ? d.rows : []).slice(0, 500).map((r: any) => Object.fromEntries(cols.map((c) => [c.key, c.num ? Math.round(Number(r?.[c.key]) || 0) || '' : str(r?.[c.key], 300)])));
  return { fields, rows };
}

const D02_KIND: Record<string, string> = { increase: 'Tăng', decrease: 'Giảm', adjust: 'Điều chỉnh' };

/** Lập tờ khai nháp, điền sẵn từ hồ sơ. D02-LT gom mọi biến động của tháng chưa nằm trong tờ khai nào. */
export async function createForm(type: FormType, month: string, userIds: number[], actor: string): Promise<number> {
  if (!FORM_LABELS[type]) throw httpError('Loại tờ khai không hợp lệ');
  if (!isMonth(month)) throw httpError('Tháng không hợp lệ');
  const [cfg, company, employees, changes] = await Promise.all([getInsuranceConfig(), getCompanyInfo(), listEmployees(), listChanges()]);
  const unit = { unitName: company.Name || '', unitCode: cfg.unitCode };
  const chosen = userIds.map((id) => {
    const e = employees.find((x) => x.UserId === Number(id));
    if (!e) throw httpError('Không tìm thấy nhân viên');
    return e;
  });
  const hospital = (e: HrEmployee) => [e.Profile.kcbHospital, e.Profile.kcbProvince].filter(Boolean).join(', ');
  let data: FormData = { fields: {}, rows: [] };
  let linked: number[] = [];
  let userId: number | null = null;
  if (type === 'd02') {
    const list = changes.filter((c) => c.YearMonth === month && c.Kind !== 'opening' && !c.FormId);
    if (!list.length) throw httpError(`Tháng ${my(month)} không có biến động nào chưa lập tờ khai`);
    linked = list.map((c) => c.Id);
    const contracts = await listContracts();
    const at = monthRange(month).to;
    data = {
      fields: { ...unit },
      rows: list.map((c) => {
        const e = employees.find((x) => x.UserId === c.UserId);
        const k = currentContract(contracts.filter((x) => x.UserId === c.UserId), at);
        const span = k ? `${dmy(k.StartDate)}${k.EndDate ? ` - ${dmy(k.EndDate)}` : ''}` : '';
        return {
          name: e?.FullName || c.UserName,
          bhxhCode: e?.Profile.bhxhCode || '',
          birthday: dmy(e?.Birthday),
          position: e?.Position || k?.Position || '',
          salary: c.Kind === 'decrease' ? c.OldSalary : c.NewSalary,
          indefinite: k?.Type === 'indefinite' ? span : '',
          fixed: k?.Type === 'fixed' ? span : '',
          other: k && !['indefinite', 'fixed'].includes(k.Type) ? span : '',
          contractFrom: k ? dmy(k.StartDate) : '',
          from: my(c.YearMonth),
          hospital: e ? hospital(e) : '',
          receive: 'Bản điện tử',
          kind: D02_KIND[c.Kind],
          note: c.Reason,
        };
      }),
    };
  } else if (type === 'tk1') {
    if (chosen.length !== 1) throw httpError('Chọn 1 nhân viên');
    const e = chosen[0];
    userId = e.UserId;
    const p = e.Profile;
    data.fields = {
      bhxhCode: p.bhxhCode, name: e.FullName || e.Name, gender: e.Gender === 'male' ? 'Nam' : e.Gender === 'female' ? 'Nữ' : '', birthday: dmy(e.Birthday),
      idNumber: e.IdNumber || p.passportNo, ethnicity: p.ethnicity, nationality: p.nationality, phone: e.Phone, email: e.Email, hospital: hospital(e),
      receive: 'Bản điện tử', address: [p.bhxhAddress, p.bhxhWard, p.bhxhProvince].filter(Boolean).join(', '),
    };
  } else if (type === 'tk3') {
    data.fields = {
      unitCode: cfg.unitCode, name: company.Name || '', taxCode: company.TaxCode || '', address: company.Address || '', contactAddress: cfg.contactAddress || company.Address || '',
      email: cfg.email, phone: company.Phone || '', representative: cfg.representative, representativeId: cfg.representativeId, businessType: cfg.businessType, industry: cfg.industry,
      subject: 'BHXH, BHYT, BHTN bắt buộc', payMethod: cfg.payMethod === '1' ? 'Hằng tháng' : `${cfg.payMethod} tháng một lần`, agency: cfg.agency,
    };
  } else {
    if (!chosen.length) throw httpError('Chọn ít nhất 1 nhân viên');
    data = {
      fields: { ...unit, phone: company.Phone || '', batch: '1', bank: [cfg.bankAccount, cfg.bankName].filter(Boolean).join(' - ') },
      rows: chosen.map((e) => ({ benefit: 'Ốm đau', name: e.FullName || e.Name, bhxhCode: e.Profile.bhxhCode, bank: bankOf(e) })),
    };
  }
  data = cleanData(type, data);
  const rows = await executeQuery<any>(
    `SET XACT_ABORT ON; SET NOCOUNT ON;
     BEGIN TRAN;
     DECLARE @Id INT;
     INSERT INTO HrInsuranceForms (FormType, YearMonth, UserId, Data, RowsCount, CreatedBy) VALUES (@T, @M, @U, @D, @R, @By);
     SET @Id = SCOPE_IDENTITY();
     ${linked.length ? `UPDATE HrInsuranceChanges SET FormId = @Id WHERE FormId IS NULL AND Id IN (${linked.join(',')});
     IF @@ROWCOUNT <> ${linked.length} BEGIN ROLLBACK; SELECT 0 AS Id; RETURN; END` : ''}
     COMMIT;
     SELECT @Id AS Id;`,
    {
      T: { type: sql.VarChar(10), value: type },
      M: { type: sql.Char(7), value: month },
      U: { type: sql.Int, value: userId },
      D: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(data) },
      R: { type: sql.Int, value: data.rows.length },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  const id = Number(rows[0]?.Id);
  if (!id) throw httpError('Biến động vừa được đưa vào tờ khai khác. Nạp lại trang.', 409);
  await logAudit(actor, actor, 'create', 'HrInsurance', `form-${id}`, `Lập tờ khai ${FORM_LABELS[type].code} tháng ${my(month)}`);
  return id;
}

export async function saveForm(id: number, input: any, actor: string) {
  const f = await getForm(id);
  if (f.Status !== 'draft') throw httpError('Chỉ sửa được tờ khai nháp');
  const data = cleanData(f.FormType, input?.Data);
  if (f.FormType === 'd02' && data.rows.length !== f.Data.rows.length) throw httpError('Dòng của D02-LT lấy từ sổ biến động. Muốn thêm hoặc bớt thì sửa ở tab Biến động.');
  const r = await executeQuery<any>(
    `UPDATE HrInsuranceForms SET Data=@D, RowsCount=@R, Note=@N, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() OUTPUT inserted.Id WHERE Id=@Id AND Status='draft'`,
    {
      Id: { type: sql.Int, value: id },
      D: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(data) },
      R: { type: sql.Int, value: data.rows.length },
      N: { type: sql.NVarChar(500), value: str(input?.Note, 500) || null },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  if (!r.length) throw httpError('Tờ khai vừa được đánh dấu đã nộp', 409);
  await logAudit(actor, actor, 'update', 'HrInsurance', `form-${id}`, `Sửa tờ khai ${FORM_LABELS[f.FormType].code} tháng ${my(f.YearMonth)}`);
}

const NEXT: Record<FormStatus, FormStatus[]> = { draft: ['submitted'], submitted: ['accepted', 'rejected', 'draft'], accepted: ['submitted'], rejected: ['draft', 'submitted'] };
export async function setFormStatus(id: number, status: FormStatus, input: any, actor: string) {
  const f = await getForm(id);
  if (!NEXT[f.Status]?.includes(status)) throw httpError('Không chuyển được sang trạng thái này');
  const date = status === 'draft' ? null : isDateStr(input?.SubmittedDate) ? input.SubmittedDate : f.SubmittedDate || vnDateStr();
  const r = await executeQuery<any>(
    'UPDATE HrInsuranceForms SET Status=@S, SubmittedDate=@D, RefNo=@R, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() OUTPUT inserted.Id WHERE Id=@Id AND Status=@P',
    {
      Id: { type: sql.Int, value: id },
      S: { type: sql.VarChar(10), value: status },
      P: { type: sql.VarChar(10), value: f.Status },
      D: { type: sql.Date, value: date },
      R: { type: sql.NVarChar(50), value: str(input?.RefNo ?? f.RefNo, 50) || null },
      By: { type: sql.NVarChar(100), value: actor },
    }
  );
  if (!r.length) throw httpError('Tờ khai vừa được người khác cập nhật. Nạp lại trang.', 409);
  await logAudit(actor, actor, 'update', 'HrInsurance', `form-${id}`, `Tờ khai ${FORM_LABELS[f.FormType].code} tháng ${my(f.YearMonth)}: ${f.Status} → ${status}`);
}

export async function deleteForm(id: number, actor: string) {
  const f = await getForm(id);
  if (f.Status !== 'draft') throw httpError('Chỉ xoá được tờ khai nháp');
  await executeQuery(
    `SET XACT_ABORT ON; BEGIN TRAN;
     DELETE FROM HrInsuranceForms WHERE Id=@Id AND Status='draft';
     IF @@ROWCOUNT = 1 UPDATE HrInsuranceChanges SET FormId = NULL WHERE FormId = @Id;
     COMMIT;`,
    { Id: { type: sql.Int, value: id } }
  );
  await logAudit(actor, actor, 'delete', 'HrInsurance', `form-${id}`, `Xoá tờ khai nháp ${FORM_LABELS[f.FormType].code} tháng ${my(f.YearMonth)}`);
}
