/**
 * Hợp đồng nhân sự (bảng HrContracts, tự tạo): mỗi người nhiều hợp đồng + phụ lục.
 * Bản đang dùng được chép sang HrEmployees.ContractNo / ContractStart / ContractEnd để các màn khác đọc.
 * Mức lương trong hợp đồng chỉ trả ra khi người xem có quyền Bảng lương VÀ đã mở khoá phần lương (kiểm tra ở route).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getPermissionsByRole } from '@/lib/services/permissionService';
import { ensureHrSchema, parseJson } from './schema';
import { getEmployee, listEmployees } from './config';
import { addDays, isDateStr, vnDateStr, vnTimeStr } from './time';
import { notifyHrUsers } from './push';
import {
  CONTRACT_TYPES, ContractLite, ContractStatus, ContractType, EXPIRING_DAYS, EXPIRY_MARKS, contractStatus, currentContract, daysBetween, effectiveEnd, overlapping,
} from './contractRules';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export interface ContractFile {
  url: string;
  name: string;
}
export interface HrContract extends ContractLite {
  UserName: string;
  /** Phụ lục: hợp đồng gốc. */
  ParentId: number | null;
  SignDate: string | null;
  Position: string;
  Workplace: string;
  WorkingTime: string;
  /** Phụ lục: nội dung sửa đổi. */
  Content: string;
  Files: ContractFile[];
  Note: string;
  TerminateReason: string;
  /** Không có khi phần lương đang khoá. */
  BaseSalary?: number;
  InsuranceSalary?: number;
  AllowanceText?: string;
  Status: ContractStatus;
  DaysLeft: number | null;
  CreatedBy: string;
  CreatedAt: string;
  UpdatedBy: string | null;
  UpdatedAt: string | null;
}

let ready: Promise<void> | null = null;
export function ensureContractSchema(): Promise<void> {
  if (!ready) {
    ready = ensureHrSchema()
      .then(() =>
        executeNonQuery(`
      IF OBJECT_ID('HrContracts') IS NULL
      BEGIN
        CREATE TABLE HrContracts (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          UserId INT NOT NULL,
          Kind VARCHAR(10) NOT NULL CONSTRAINT DF_HrContracts_Kind DEFAULT 'contract',
          ParentId INT NULL,
          Type VARCHAR(12) NOT NULL,
          ContractNo NVARCHAR(50) NOT NULL,
          SignDate DATE NULL,
          StartDate DATE NOT NULL,
          EndDate DATE NULL,
          Position NVARCHAR(200) NULL,
          Workplace NVARCHAR(300) NULL,
          WorkingTime NVARCHAR(300) NULL,
          BaseSalary DECIMAL(18,0) NOT NULL CONSTRAINT DF_HrContracts_Base DEFAULT 0,
          InsuranceSalary DECIMAL(18,0) NOT NULL CONSTRAINT DF_HrContracts_Ins DEFAULT 0,
          AllowanceText NVARCHAR(500) NULL,
          Content NVARCHAR(MAX) NULL,
          Files NVARCHAR(MAX) NULL,
          Note NVARCHAR(500) NULL,
          TerminatedDate DATE NULL,
          TerminateReason NVARCHAR(300) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrContracts_At DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
        CREATE INDEX IX_HrContracts_User ON HrContracts (UserId, StartDate);
        -- Chép ngày hợp đồng đã gõ trong hồ sơ cũ (1 lần, lúc tạo bảng)
        INSERT INTO HrContracts (UserId, Type, ContractNo, StartDate, EndDate, CreatedBy)
          SELECT UserId, CASE WHEN EmploymentType = 'probation' AND ContractEnd IS NOT NULL THEN 'probation' WHEN ContractEnd IS NULL THEN 'indefinite' ELSE 'fixed' END,
            ISNULL(ContractNo, N''), ContractStart, ContractEnd, N'Chuyển từ hồ sơ'
          FROM HrEmployees WHERE ContractStart IS NOT NULL;
      END
      IF OBJECT_ID('HrContractAlerts') IS NULL
        CREATE TABLE HrContractAlerts (
          ContractId INT NOT NULL,
          EndDate DATE NOT NULL,
          Mark INT NOT NULL,
          SentAt DATETIME2 NOT NULL CONSTRAINT DF_HrContractAlerts_At DEFAULT SYSUTCDATETIME(),
          CONSTRAINT PK_HrContractAlerts PRIMARY KEY (ContractId, EndDate, Mark)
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

const d10 = (v: any): string | null => (v ? new Date(v).toISOString().slice(0, 10) : null);

export async function listContracts(userId?: number): Promise<HrContract[]> {
  await ensureContractSchema();
  const rows = await executeQuery<any>(
    `SELECT c.*, ISNULL(NULLIF(u.FullName, N''), u.Username) AS UserName FROM HrContracts c JOIN Users u ON u.Id = c.UserId
     ${userId ? 'WHERE c.UserId = @U' : ''} ORDER BY c.StartDate DESC, c.Id DESC`,
    userId ? { U: { type: sql.Int, value: userId } } : {}
  );
  const today = vnDateStr();
  const list: HrContract[] = rows.map((r) => ({
    Id: Number(r.Id),
    UserId: Number(r.UserId),
    UserName: r.UserName,
    Kind: r.Kind === 'appendix' ? 'appendix' : 'contract',
    ParentId: r.ParentId ? Number(r.ParentId) : null,
    Type: r.Type as ContractType,
    ContractNo: r.ContractNo || '',
    SignDate: d10(r.SignDate),
    StartDate: d10(r.StartDate)!,
    EndDate: d10(r.EndDate),
    Position: r.Position || '',
    Workplace: r.Workplace || '',
    WorkingTime: r.WorkingTime || '',
    Content: r.Content || '',
    Files: parseJson<ContractFile[]>(r.Files, []),
    Note: r.Note || '',
    TerminatedDate: d10(r.TerminatedDate),
    TerminateReason: r.TerminateReason || '',
    BaseSalary: Number(r.BaseSalary) || 0,
    InsuranceSalary: Number(r.InsuranceSalary) || 0,
    AllowanceText: r.AllowanceText || '',
    Status: 'active',
    DaysLeft: null,
    CreatedBy: r.CreatedBy,
    CreatedAt: new Date(r.CreatedAt).toISOString(),
    UpdatedBy: r.UpdatedBy || null,
    UpdatedAt: r.UpdatedAt ? new Date(r.UpdatedAt).toISOString() : null,
  }));
  for (const c of list) {
    c.Status = contractStatus(c, list, today);
    const end = effectiveEnd(c);
    c.DaysLeft = end ? daysBetween(today, end) : null;
  }
  return list;
}

export function stripContractSalary(c: HrContract): HrContract {
  const { BaseSalary: _b, InsuranceSalary: _i, AllowanceText: _a, ...rest } = c;
  void _b, _i, _a;
  return rest;
}

/** Hợp đồng cần xử lý: sắp hết hạn trong 30 ngày hoặc đã hết hạn mà chưa ký tiếp, của người còn làm việc. */
export async function expiringContracts(): Promise<HrContract[]> {
  const today = vnDateStr();
  const [list, employees] = await Promise.all([listContracts(), listEmployees()]);
  const working = new Set(employees.filter((e) => !e.NotStaff && (!e.EndDate || e.EndDate >= today)).map((e) => e.UserId));
  return list
    .filter((c) => c.Kind === 'contract' && working.has(c.UserId) && (c.Status === 'expiring' || c.Status === 'expired'))
    .sort((a, b) => (a.DaysLeft ?? 0) - (b.DaysLeft ?? 0));
}

/** Chép hợp đồng đang dùng sang hồ sơ nhân viên. */
async function syncEmployee(userId: number) {
  const cur = currentContract(await listContracts(userId), vnDateStr());
  await executeNonQuery('UPDATE HrEmployees SET ContractNo=@N, ContractStart=@S, ContractEnd=@E WHERE UserId=@U', {
    U: { type: sql.Int, value: userId },
    N: { type: sql.NVarChar(50), value: cur?.ContractNo || null },
    S: { type: sql.Date, value: cur?.StartDate || null },
    E: { type: sql.Date, value: cur ? effectiveEnd(cur) : null },
  });
}

async function getOne(id: number): Promise<HrContract> {
  const c = (await listContracts()).find((x) => x.Id === id);
  if (!c) throw httpError('Không tìm thấy hợp đồng', 404);
  return c;
}

/**
 * Thêm / sửa hợp đồng hoặc phụ lục. `canSalary` = được ghi mức lương (route đã kiểm tra quyền + khoá);
 * không được thì giữ nguyên mức đang lưu. `ApplySalary` = chép mức lương sang hồ sơ lương.
 */
export async function saveContract(input: any, actor: string, canSalary: boolean): Promise<number> {
  await ensureContractSchema();
  const id = Number(input?.Id) || 0;
  const before = id ? await getOne(id) : null;
  const kind = input?.Kind === 'appendix' ? 'appendix' : 'contract';
  let userId = before?.UserId || Number(input?.UserId);
  let parent: HrContract | null = null;
  if (kind === 'appendix') {
    parent = await getOne(Number(input?.ParentId));
    if (parent.Kind !== 'contract') throw httpError('Phụ lục phải gắn với một hợp đồng');
    userId = parent.UserId;
  }
  const emp = userId ? await getEmployee(userId) : null;
  if (!emp) throw httpError('Chọn nhân viên');
  if (!emp.Configured) throw httpError(`${emp.Name} chưa có hồ sơ nhân sự. Lưu hồ sơ nhân viên trước rồi thêm hợp đồng.`);
  const type = parent ? parent.Type : (CONTRACT_TYPES as readonly string[]).includes(input?.Type) ? (input.Type as ContractType) : null;
  if (!type) throw httpError('Chọn loại hợp đồng');
  const no = str(input?.ContractNo, 50);
  if (!no) throw httpError('Nhập số hợp đồng');
  const start = isDateStr(input?.StartDate) ? input.StartDate : null;
  if (!start) throw httpError('Chọn ngày bắt đầu hiệu lực');
  const end = kind === 'appendix' || type === 'indefinite' ? null : isDateStr(input?.EndDate) ? input.EndDate : null;
  if (kind === 'contract' && (type === 'fixed' || type === 'probation') && !end) throw httpError('Loại hợp đồng này phải có ngày kết thúc');
  if (end && end < start) throw httpError('Ngày kết thúc phải sau ngày bắt đầu');
  if (parent && start < parent.StartDate) throw httpError('Phụ lục không thể có hiệu lực trước hợp đồng');
  const content = str(input?.Content, 10000);
  if (kind === 'appendix' && !content) throw httpError('Nhập nội dung sửa đổi của phụ lục');

  const all = await listContracts();
  const dup = all.find((c) => c.Id !== id && c.ContractNo.toLowerCase() === no.toLowerCase());
  if (dup) throw httpError(`Số ${no} đã dùng cho ${dup.UserName}`);
  const hit = overlapping({ Id: id, UserId: userId, Kind: kind, Type: type, ContractNo: no, StartDate: start, EndDate: end, TerminatedDate: before?.TerminatedDate || null }, all);
  if (hit) {
    const e = effectiveEnd(hit);
    const dmy = (d: string) => d.split('-').reverse().join('/');
    throw httpError(`Trùng thời gian với hợp đồng ${hit.ContractNo || 'chưa có số'} (${dmy(hit.StartDate)} đến ${e ? dmy(e) : 'không thời hạn'}). Chấm dứt hợp đồng đó trước hoặc đổi ngày bắt đầu.`);
  }

  const files = (Array.isArray(input?.Files) ? input.Files : [])
    .slice(0, 20)
    .map((f: any) => ({ url: str(f?.url, 300), name: str(f?.name, 150) || 'tệp' }))
    .filter((f: ContractFile) => f.url.startsWith('/api/chat/files/'));
  const money = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  const base = canSalary && input?.BaseSalary !== undefined ? money(input.BaseSalary) : before?.BaseSalary || 0;
  const ins = canSalary && input?.InsuranceSalary !== undefined ? money(input.InsuranceSalary) : before?.InsuranceSalary || 0;
  const allow = canSalary && input?.AllowanceText !== undefined ? str(input.AllowanceText, 500) : before?.AllowanceText || '';
  const P = {
    Id: { type: sql.Int, value: id },
    U: { type: sql.Int, value: userId },
    K: { type: sql.VarChar(10), value: kind },
    Par: { type: sql.Int, value: parent?.Id ?? null },
    T: { type: sql.VarChar(12), value: type },
    N: { type: sql.NVarChar(50), value: no },
    Sg: { type: sql.Date, value: isDateStr(input?.SignDate) ? input.SignDate : null },
    S: { type: sql.Date, value: start },
    E: { type: sql.Date, value: end },
    Pos: { type: sql.NVarChar(200), value: str(input?.Position, 200) || null },
    W: { type: sql.NVarChar(300), value: str(input?.Workplace, 300) || null },
    WT: { type: sql.NVarChar(300), value: str(input?.WorkingTime, 300) || null },
    B: { type: sql.Decimal(18, 0), value: base },
    I: { type: sql.Decimal(18, 0), value: ins },
    Al: { type: sql.NVarChar(500), value: allow || null },
    C: { type: sql.NVarChar(sql.MAX), value: content || null },
    F: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(files) },
    Nt: { type: sql.NVarChar(500), value: str(input?.Note, 500) || null },
    By: { type: sql.NVarChar(100), value: actor },
  };
  const rows = await executeQuery<any>(
    id
      ? `UPDATE HrContracts SET Type=@T, ContractNo=@N, SignDate=@Sg, StartDate=@S, EndDate=@E, Position=@Pos, Workplace=@W, WorkingTime=@WT,
           BaseSalary=@B, InsuranceSalary=@I, AllowanceText=@Al, Content=@C, Files=@F, Note=@Nt, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME()
         OUTPUT inserted.Id WHERE Id=@Id`
      : `INSERT INTO HrContracts (UserId, Kind, ParentId, Type, ContractNo, SignDate, StartDate, EndDate, Position, Workplace, WorkingTime, BaseSalary, InsuranceSalary, AllowanceText, Content, Files, Note, CreatedBy)
         OUTPUT inserted.Id VALUES (@U, @K, @Par, @T, @N, @Sg, @S, @E, @Pos, @W, @WT, @B, @I, @Al, @C, @F, @Nt, @By)`,
    P
  );
  const newId = Number(rows[0]?.Id);
  if (!newId) throw httpError('Không lưu được hợp đồng', 500);
  await syncEmployee(userId);
  await logAudit(actor, actor, id ? 'update' : 'create', 'HrContract', String(newId),
    `${emp.Name}: ${kind === 'appendix' ? 'phụ lục' : 'hợp đồng'} ${no}, từ ${start}${end ? ` đến ${end}` : ''}`);
  if (canSalary && input?.ApplySalary && (base > 0 || ins > 0)) {
    await executeNonQuery(
      `UPDATE HrEmployees SET BaseSalary = CASE WHEN @B > 0 THEN @B ELSE BaseSalary END, InsuranceSalary = @I,
         SalaryType = ISNULL(SalaryType, 'monthly') WHERE UserId=@U`,
      { U: P.U, B: P.B, I: P.I }
    );
    await logAudit(actor, actor, 'update', 'HrSalary', String(userId), `${emp.Name}: áp mức lương theo hợp đồng ${no}: ${base}, đóng BH ${ins}`);
  }
  return newId;
}

/** Chấm dứt trước hạn / huỷ chấm dứt (date = null). `date` = ngày làm việc cuối theo hợp đồng. */
export async function terminateContract(id: number, date: string | null, reason: string, actor: string) {
  await ensureContractSchema();
  const c = await getOne(id);
  if (c.Kind !== 'contract') throw httpError('Phụ lục hết hiệu lực theo hợp đồng gốc');
  if (date !== null) {
    if (!isDateStr(date)) throw httpError('Chọn ngày chấm dứt');
    if (date < c.StartDate) throw httpError('Ngày chấm dứt phải sau ngày bắt đầu');
    if (c.EndDate && date > c.EndDate) throw httpError('Ngày chấm dứt đã quá ngày hết hạn của hợp đồng');
    if (!reason.trim()) throw httpError('Nhập lý do chấm dứt');
  } else {
    const hit = overlapping({ ...c, TerminatedDate: null }, await listContracts(c.UserId));
    if (hit) throw httpError(`Không huỷ được: đã có hợp đồng ${hit.ContractNo} trùng thời gian`);
  }
  await executeNonQuery('UPDATE HrContracts SET TerminatedDate=@D, TerminateReason=@R, UpdatedBy=@By, UpdatedAt=SYSUTCDATETIME() WHERE Id=@Id', {
    Id: { type: sql.Int, value: id },
    D: { type: sql.Date, value: date },
    R: { type: sql.NVarChar(300), value: date ? str(reason, 300) : null },
    By: { type: sql.NVarChar(100), value: actor },
  });
  await syncEmployee(c.UserId);
  await logAudit(actor, actor, 'update', 'HrContract', String(id), `${c.UserName}: ${date ? `chấm dứt ${c.ContractNo} từ ${date} (${reason.trim()})` : `huỷ chấm dứt ${c.ContractNo}`}`);
}

export async function deleteContract(id: number, actor: string) {
  await ensureContractSchema();
  const c = await getOne(id);
  if ((await listContracts(c.UserId)).some((x) => x.ParentId === id)) throw httpError('Hợp đồng này có phụ lục. Xoá phụ lục trước.');
  await executeNonQuery('DELETE FROM HrContracts WHERE Id=@Id', { Id: { type: sql.Int, value: id } });
  await syncEmployee(c.UserId);
  await logAudit(actor, actor, 'delete', 'HrContract', String(id), `${c.UserName}: xoá ${c.Kind === 'appendix' ? 'phụ lục' : 'hợp đồng'} ${c.ContractNo}`);
}

/** Người phụ trách nhân sự = tài khoản có quyền Sửa `Menu_HR`. */
async function hrEditorIds(): Promise<number[]> {
  const users = await executeQuery<any>('SELECT Id, Role FROM Users');
  const roles = Array.from(new Set(users.map((u) => String(u.Role))));
  const ok = new Set<string>();
  for (const r of roles) if (r === 'admin' || (await getPermissionsByRole(r))['Menu_HR']?.canEdit) ok.add(r);
  return users.filter((u) => ok.has(String(u.Role))).map((u) => Number(u.Id));
}

let lastRunDay = '';
/**
 * Nhắc hợp đồng sắp hết hạn: 1 lần / ngày từ 08:00 giờ VN, ở mốc 30 / 15 / 7 ngày và khi đã quá hạn (mốc -1).
 * "Giành" từng mốc bằng khoá chính HrContractAlerts nên nhiều nguồn gọi cùng lúc không gửi trùng; đổi ngày hết hạn → nhắc lại từ đầu.
 */
export async function runContractReminders(now = new Date()): Promise<{ sent: number; contracts: number }> {
  const today = vnDateStr(now);
  if (vnTimeStr(now) < '08:00' || lastRunDay === today) return { sent: 0, contracts: 0 };
  const due = await expiringContracts();
  const fresh: HrContract[] = [];
  for (const c of due) {
    const left = c.DaysLeft ?? 0;
    const mark = left < 0 ? -1 : Math.min(...EXPIRY_MARKS.filter((m) => left <= m), EXPIRING_DAYS);
    const rows = await executeQuery<any>(
      `INSERT INTO HrContractAlerts (ContractId, EndDate, Mark) OUTPUT inserted.ContractId
       SELECT @C, @E, @M WHERE NOT EXISTS (SELECT 1 FROM HrContractAlerts WHERE ContractId=@C AND EndDate=@E AND Mark=@M)`,
      {
        C: { type: sql.Int, value: c.Id },
        E: { type: sql.Date, value: addDays(today, left) },
        M: { type: sql.Int, value: mark },
      }
    ).catch(() => []);
    if (rows.length) fresh.push(c);
  }
  lastRunDay = today;
  if (!fresh.length) return { sent: 0, contracts: 0 };
  const line = (c: HrContract) => {
    const left = c.DaysLeft ?? 0;
    return `${c.UserName}: ${left < 0 ? `quá hạn ${-left} ngày` : left === 0 ? 'hết hạn hôm nay' : `còn ${left} ngày`}`;
  };
  const body = fresh.slice(0, 5).map(line).join('\n') + (fresh.length > 5 ? `\nvà ${fresh.length - 5} người khác` : '');
  const title = fresh.length === 1 ? 'Hợp đồng cần xử lý' : `${fresh.length} hợp đồng cần xử lý`;
  return { sent: await notifyHrUsers(await hrEditorIds(), title, body, { hr: 'contracts' }), contracts: fresh.length };
}
