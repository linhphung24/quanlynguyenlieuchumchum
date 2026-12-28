/**
 * Quy tắc hợp đồng lao động — THUẦN, dùng chung web + máy chủ.
 * Căn cứ Bộ luật Lao động 2019 (45/2019/QH14): Điều 20 (loại hợp đồng, tối đa 36 tháng, ký xác định thời hạn tối đa 2 lần),
 * Điều 22 (phụ lục không được sửa thời hạn hợp đồng), Điều 25 (thời gian thử việc).
 */
export const CONTRACT_TYPES = ['probation', 'fixed', 'indefinite', 'training', 'service'] as const;
export type ContractType = (typeof CONTRACT_TYPES)[number];
export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  probation: 'Thử việc',
  fixed: 'Xác định thời hạn',
  indefinite: 'Không xác định thời hạn',
  training: 'Học nghề, tập nghề',
  service: 'Dịch vụ, cộng tác viên',
};
export const CONTRACT_NO_SUFFIX: Record<ContractType | 'appendix', string> = {
  probation: 'HĐTV',
  fixed: 'HĐLĐ',
  indefinite: 'HĐLĐ',
  training: 'HĐĐT',
  service: 'HĐDV',
  appendix: 'PLHĐ',
};

/** Nhắc trước khi hết hạn (ngày). */
export const EXPIRY_MARKS = [30, 15, 7] as const;
export const EXPIRING_DAYS = 30;

export type ContractStatus = 'upcoming' | 'active' | 'expiring' | 'expired' | 'renewed' | 'terminated';
export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  upcoming: 'Chưa hiệu lực',
  active: 'Đang hiệu lực',
  expiring: 'Sắp hết hạn',
  expired: 'Đã hết hạn',
  renewed: 'Đã ký tiếp',
  terminated: 'Đã chấm dứt',
};

export interface ContractLite {
  Id: number;
  UserId: number;
  Kind: 'contract' | 'appendix';
  Type: ContractType;
  ContractNo: string;
  StartDate: string;
  EndDate: string | null;
  TerminatedDate: string | null;
}

const dayNo = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86_400_000;
export const daysBetween = (from: string, to: string) => dayNo(to) - dayNo(from);

/** Cộng N tháng, ngày cuối kỳ = trước 1 ngày (01/01/2026 + 12 tháng → 31/12/2026). */
export function endAfterMonths(start: string, months: number): string {
  const [y, m, d] = start.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const v = new Date(Date.UTC(y, m - 1 + months, Math.min(d, last + 1)) - 86_400_000);
  return v.toISOString().slice(0, 10);
}

/** Thời hạn N ngày tính cả ngày đầu (thử việc: 01/01 + 60 ngày → 01/03). */
export function endAfterDays(start: string, days: number): string {
  return new Date((dayNo(start) + days - 1) * 86_400_000).toISOString().slice(0, 10);
}

/** Ngày cuối có hiệu lực thật (tính cả chấm dứt trước hạn). null = không thời hạn. */
export function effectiveEnd(c: Pick<ContractLite, 'EndDate' | 'TerminatedDate'>): string | null {
  if (c.TerminatedDate && (!c.EndDate || c.TerminatedDate < c.EndDate)) return c.TerminatedDate;
  return c.EndDate;
}

export function contractStatus(c: ContractLite, all: ContractLite[], today: string): ContractStatus {
  if (c.TerminatedDate && c.TerminatedDate < today) return 'terminated';
  if (c.StartDate > today) return 'upcoming';
  const end = effectiveEnd(c);
  const next = all.some((x) => x.Id !== c.Id && x.UserId === c.UserId && x.Kind === 'contract' && x.StartDate > c.StartDate);
  if (end && end < today) return next ? 'renewed' : 'expired';
  if (end && !next && daysBetween(today, end) <= EXPIRING_DAYS) return 'expiring';
  return 'active';
}

/** Hợp đồng đang dùng của 1 người: đang hiệu lực, không có thì bản gần nhất chưa chấm dứt. */
export function currentContract<T extends ContractLite>(list: T[], today: string): T | null {
  const own = list.filter((c) => c.Kind === 'contract').sort((a, b) => b.StartDate.localeCompare(a.StartDate));
  return own.find((c) => c.StartDate <= today && (effectiveEnd(c) ?? '9999') >= today) || own.find((c) => !c.TerminatedDate) || null;
}

/** Hợp đồng khác của cùng người có thời gian giao với bản đang nhập. */
export function overlapping(c: ContractLite, all: ContractLite[]): ContractLite | null {
  if (c.Kind !== 'contract') return null;
  const end = effectiveEnd(c) ?? '9999-12-31';
  return (
    all.find(
      (x) => x.Id !== c.Id && x.UserId === c.UserId && x.Kind === 'contract' && x.StartDate <= end && (effectiveEnd(x) ?? '9999-12-31') >= c.StartDate
    ) || null
  );
}

/** Cảnh báo (vẫn cho lưu): cần người phụ trách kiểm tra lại theo luật. */
export function contractWarnings(c: ContractLite, all: ContractLite[]): string[] {
  const out: string[] = [];
  if (c.Kind !== 'contract' || !c.StartDate) return out;
  if (c.Type === 'fixed' && c.EndDate && c.EndDate > endAfterMonths(c.StartDate, 36)) {
    out.push('Hợp đồng xác định thời hạn không được quá 36 tháng.');
  }
  if (c.Type === 'fixed') {
    const before = all.filter((x) => x.Id !== c.Id && x.UserId === c.UserId && x.Kind === 'contract' && x.Type === 'fixed' && x.StartDate < c.StartDate).length;
    if (before >= 2) out.push(`Đã ký ${before} hợp đồng xác định thời hạn trước đó. Lần này phải ký không xác định thời hạn (trừ trường hợp luật cho phép).`);
  }
  if (c.Type === 'probation' && c.EndDate && daysBetween(c.StartDate, c.EndDate) + 1 > 60) {
    out.push('Thử việc quá 60 ngày chỉ áp dụng cho chức danh quản lý doanh nghiệp (tối đa 180 ngày).');
  }
  if (c.Type === 'service') out.push('Nếu công việc có trả công và chịu sự quản lý của tiệm, luật vẫn coi là hợp đồng lao động dù tên gọi khác.');
  return out;
}

/** Số hợp đồng gợi ý: 001/2026/HĐLĐ, đếm riêng theo năm và loại. */
export function suggestContractNo(kind: 'contract' | 'appendix', type: ContractType, start: string, all: Pick<ContractLite, 'ContractNo'>[]): string {
  const suffix = CONTRACT_NO_SUFFIX[kind === 'appendix' ? 'appendix' : type];
  const year = (start || new Date().toISOString()).slice(0, 4);
  let max = 0;
  for (const c of all) {
    const m = c.ContractNo.match(/^(\d+)\/(\d{4})\/(.+)$/);
    if (m && m[2] === year && m[3] === suffix) max = Math.max(max, Number(m[1]));
  }
  return `${String(max + 1).padStart(3, '0')}/${year}/${suffix}`;
}
