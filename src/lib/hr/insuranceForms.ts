/**
 * BHXH — phần THUẦN dùng chung web + máy chủ: tỷ lệ, mức trần, cách tính số phải nộp, cột / ô của từng tờ khai.
 * Mẫu theo QĐ 366/QĐ-BHXH (TK1-TS, TK3-TS, D02-LT) và 01B-HSB. Bố cục lấy từ trang hướng dẫn, CHƯA đối chiếu bản gốc:
 * kế toán đối chiếu trước lần nộp đầu. Hệ thống chỉ lập tờ khai, không nộp điện tử.
 */
import { ceilMoney } from '@/lib/utils';

export interface InsuranceCap {
  /** Áp dụng từ tháng 'YYYY-MM'. */
  from: string;
  /** Mức đóng BHXH, BHYT tối đa (20 × mức tham chiếu). */
  social: number;
  /** Mức đóng BHTN tối đa (20 × lương tối thiểu vùng). */
  unemployment: number;
}

export interface InsuranceConfig {
  unitCode: string;
  agency: string;
  representative: string;
  representativeTitle: string;
  representativeId: string;
  contactAddress: string;
  email: string;
  businessType: string;
  industry: string;
  payMethod: '1' | '3' | '6';
  bankAccount: string;
  bankName: string;
  /** % người sử dụng lao động: BHXH (gồm TNLĐ-BNN), BHYT, BHTN. */
  er: { bhxh: number; bhyt: number; bhtn: number };
  /** % người lao động. */
  ee: { bhxh: number; bhyt: number; bhtn: number };
  caps: InsuranceCap[];
}

export const DEFAULT_INSURANCE: InsuranceConfig = {
  unitCode: '', agency: '', representative: '', representativeTitle: 'Giám đốc', representativeId: '', contactAddress: '', email: '',
  businessType: 'Công ty TNHH', industry: '', payMethod: '1', bankAccount: '', bankName: '',
  er: { bhxh: 17.5, bhyt: 3, bhtn: 1 },
  ee: { bhxh: 8, bhyt: 1.5, bhtn: 1 },
  caps: [
    { from: '2025-01', social: 46_800_000, unemployment: 99_200_000 },
    { from: '2026-01', social: 46_800_000, unemployment: 106_200_000 },
    { from: '2026-07', social: 50_600_000, unemployment: 106_200_000 },
  ],
};

export function capFor(cfg: InsuranceConfig, month: string): InsuranceCap {
  const sorted = [...cfg.caps].sort((a, b) => a.from.localeCompare(b.from));
  return [...sorted].reverse().find((c) => c.from <= month) || sorted[0] || DEFAULT_INSURANCE.caps[0];
}

export interface Contribution {
  salary: number;
  er: { bhxh: number; bhyt: number; bhtn: number; total: number };
  ee: { bhxh: number; bhyt: number; bhtn: number; total: number };
  total: number;
}
/** Số phải nộp 1 người 1 tháng, đã áp mức trần. Làm tròn từng khoản tới đồng. */
export function contributionOf(salary: number, cfg: InsuranceConfig, month: string): Contribution {
  const cap = capFor(cfg, month);
  const s = Math.min(salary, cap.social);
  const u = Math.min(salary, cap.unemployment);
  const part = (r: InsuranceConfig['er']) => {
    const bhxh = Math.round((s * r.bhxh) / 100);
    const bhyt = Math.round((s * r.bhyt) / 100);
    const bhtn = Math.round((u * r.bhtn) / 100);
    return { bhxh, bhyt, bhtn, total: bhxh + bhyt + bhtn };
  };
  const er = part(cfg.er);
  const ee = part(cfg.ee);
  return { salary, er, ee, total: er.total + ee.total };
}

/** Hạn đóng theo tháng: ngày cuối tháng kế tiếp. */
export function payDeadline(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

export type ChangeKind = 'opening' | 'increase' | 'decrease' | 'adjust';
export const CHANGE_KIND_LABELS: Record<ChangeKind, string> = {
  opening: 'Đang tham gia sẵn',
  increase: 'Tăng',
  decrease: 'Giảm',
  adjust: 'Điều chỉnh mức đóng',
};

export type FormType = 'd02' | 'tk1' | 'tk3' | 'hsb01b';
export type FormStatus = 'draft' | 'submitted' | 'accepted' | 'rejected';
export const FORM_LABELS: Record<FormType, { code: string; name: string; when: string }> = {
  d02: { code: 'D02-LT', name: 'Danh sách lao động tham gia BHXH, BHYT, BHTN', when: 'Khi có người tăng, giảm hoặc đổi mức đóng' },
  tk1: { code: 'TK1-TS', name: 'Tờ khai tham gia, điều chỉnh thông tin của người lao động', when: 'Người chưa có mã số BHXH hoặc đổi thông tin cá nhân' },
  tk3: { code: 'TK3-TS', name: 'Tờ khai đơn vị tham gia, điều chỉnh thông tin', when: 'Đăng ký lần đầu hoặc đổi thông tin công ty' },
  hsb01b: { code: '01B-HSB', name: 'Danh sách đề nghị hưởng ốm đau, thai sản, dưỡng sức', when: 'Người lao động nghỉ ốm, thai sản cần hưởng chế độ' },
};
export const FORM_STATUS_LABELS: Record<FormStatus, string> = { draft: 'Bản nháp', submitted: 'Đã nộp', accepted: 'Được chấp nhận', rejected: 'Bị trả lại' };

export interface FormField {
  key: string;
  /** Số mục trên mẫu, vd [01]. */
  no: string;
  label: string;
  wide?: boolean;
  options?: string[];
}

const RECEIVE = ['Bản điện tử', 'Bản giấy'];

export const TK1_FIELDS: FormField[] = [
  { key: 'bhxhCode', no: '', label: 'Mã số BHXH (nếu đã có)' },
  { key: 'name', no: '01', label: 'Họ và tên' },
  { key: 'gender', no: '02', label: 'Giới tính', options: ['Nam', 'Nữ'] },
  { key: 'birthday', no: '03', label: 'Ngày, tháng, năm sinh' },
  { key: 'idNumber', no: '04', label: 'Số định danh cá nhân / Hộ chiếu' },
  { key: 'ethnicity', no: '05', label: 'Dân tộc' },
  { key: 'nationality', no: '06', label: 'Quốc tịch' },
  { key: 'phone', no: '07', label: 'Số điện thoại' },
  { key: 'email', no: '08', label: 'Email' },
  { key: 'hospital', no: '09', label: 'Nơi đăng ký khám bệnh, chữa bệnh ban đầu', wide: true },
  { key: 'receive', no: '10', label: 'Hình thức nhận kết quả', options: RECEIVE },
  { key: 'address', no: '11', label: 'Địa chỉ nhận bản giấy', wide: true },
  { key: 'payLevel', no: '12', label: 'Mức tiền đóng (để trống với người lao động trong công ty)' },
  { key: 'payMethod', no: '13', label: 'Phương thức đóng (để trống với người lao động trong công ty)' },
  { key: 'job', no: '14', label: 'Nghề nghiệp, nơi làm việc' },
  { key: 'subject', no: '15', label: 'Đối tượng tham gia' },
  { key: 'changeContent', no: '16', label: 'Nội dung đề nghị điều chỉnh', wide: true },
  { key: 'attachments', no: '17', label: 'Hồ sơ gửi kèm', wide: true },
];
export const TK3_FIELDS: FormField[] = [
  { key: 'unitCode', no: '', label: 'Mã đơn vị' },
  { key: 'name', no: '01', label: 'Tên đơn vị', wide: true },
  { key: 'taxCode', no: '02', label: 'Mã số thuế' },
  { key: 'address', no: '03', label: 'Địa chỉ trụ sở', wide: true },
  { key: 'contactAddress', no: '04', label: 'Địa chỉ liên hệ', wide: true },
  { key: 'email', no: '05', label: 'Email' },
  { key: 'phone', no: '06', label: 'Số điện thoại' },
  { key: 'representative', no: '07', label: 'Người đại diện theo pháp luật' },
  { key: 'representativeId', no: '08', label: 'Số định danh của người đại diện' },
  { key: 'businessType', no: '09', label: 'Loại hình đơn vị' },
  { key: 'industry', no: '10', label: 'Ngành kinh tế (mã cấp 3)' },
  { key: 'subject', no: '11', label: 'Đối tượng tham gia' },
  { key: 'payMethod', no: '12', label: 'Phương thức đóng', options: ['Hằng tháng', '3 tháng một lần', '6 tháng một lần'] },
  { key: 'agency', no: '13', label: 'Cơ quan BHXH nơi đăng ký', wide: true },
  { key: 'changeContent', no: '14', label: 'Nội dung điều chỉnh', wide: true },
  { key: 'attachments', no: '', label: 'Hồ sơ gửi kèm', wide: true },
];

export interface FormColumn {
  key: string;
  no: string;
  label: string;
  /** Độ rộng cột (ký tự). */
  w: number;
  num?: boolean;
  options?: string[];
}
export const D02_COLUMNS: FormColumn[] = [
  { key: 'name', no: 'B', label: 'Họ và tên', w: 24 },
  { key: 'bhxhCode', no: '1', label: 'Mã số BHXH', w: 14 },
  { key: 'birthday', no: '2', label: 'Ngày sinh', w: 12 },
  { key: 'position', no: '3', label: 'Chức danh nghề, chức vụ, nơi làm việc', w: 26 },
  { key: 'salary', no: '4', label: 'Tiền lương', w: 13, num: true },
  { key: 'reserve', no: '5', label: 'Hệ số chênh lệch bảo lưu', w: 9 },
  { key: 'posAllowance', no: '6', label: 'PC chức vụ', w: 9 },
  { key: 'overSeniority', no: '7', label: 'Thâm niên vượt khung (%)', w: 9 },
  { key: 'seniority', no: '8', label: 'Thâm niên nghề (%)', w: 9 },
  { key: 'allowance', no: '9', label: 'Phụ cấp lương, khoản bổ sung', w: 12, num: true },
  { key: 'indefinite', no: '10', label: 'HĐ không xác định thời hạn', w: 13 },
  { key: 'fixed', no: '11', label: 'HĐ xác định thời hạn', w: 14 },
  { key: 'other', no: '12', label: 'Khác (thử việc...)', w: 12 },
  { key: 'contractFrom', no: '13', label: 'HĐ, quyết định từ ngày', w: 12 },
  { key: 'from', no: '14', label: 'Từ tháng, năm', w: 10 },
  { key: 'to', no: '15', label: 'Đến tháng, năm', w: 10 },
  { key: 'hospital', no: '16', label: 'Nơi khám chữa bệnh ban đầu', w: 20 },
  { key: 'receive', no: '17', label: 'Hình thức nhận kết quả', w: 11, options: RECEIVE },
  { key: 'kind', no: '18', label: 'Tăng, giảm, điều chỉnh', w: 11, options: ['Tăng', 'Giảm', 'Điều chỉnh'] },
  { key: 'note', no: '19', label: 'Ghi chú', w: 22 },
];
export const HSB_BENEFITS = ['Ốm đau', 'Con ốm', 'Khám thai', 'Sinh con', 'Chồng nghỉ khi vợ sinh', 'Dưỡng sức sau ốm đau', 'Dưỡng sức sau thai sản'];
export const HSB_COLUMNS: FormColumn[] = [
  { key: 'benefit', no: '', label: 'Chế độ', w: 16, options: HSB_BENEFITS },
  { key: 'name', no: 'B', label: 'Họ và tên', w: 24 },
  { key: 'bhxhCode', no: '1', label: 'Mã số BHXH', w: 14 },
  { key: 'from', no: '2', label: 'Từ ngày', w: 12 },
  { key: 'to', no: '3', label: 'Đến ngày', w: 12 },
  { key: 'days', no: '4', label: 'Tổng số', w: 8 },
  { key: 'docCode', no: 'C', label: 'Mã hồ sơ, giấy tờ', w: 16 },
  { key: 'bank', no: 'D', label: 'Số tài khoản, ngân hàng', w: 26 },
  { key: 'note', no: 'E', label: 'Ghi chú', w: 18 },
];

export type FormRow = Record<string, string | number>;
/** Dữ liệu 1 tờ khai: bản chụp, sửa hồ sơ sau đó không làm đổi tờ đã lập. */
export interface FormData {
  /** Đầu mẫu (đơn vị) và các ô của TK1 / TK3. */
  fields: Record<string, string>;
  rows: FormRow[];
}
export const formColumns = (t: FormType): FormColumn[] => (t === 'd02' ? D02_COLUMNS : t === 'hsb01b' ? HSB_COLUMNS : []);
export const formFields = (t: FormType): FormField[] =>
  t === 'tk1'
    ? TK1_FIELDS
    : t === 'tk3'
      ? TK3_FIELDS
      : [
          { key: 'unitName', no: '', label: 'Tên đơn vị', wide: true },
          { key: 'unitCode', no: '', label: 'Mã đơn vị' },
          ...(t === 'hsb01b'
            ? [
                { key: 'phone', no: '', label: 'Số điện thoại' },
                { key: 'batch', no: '', label: 'Đợt' },
                { key: 'bank', no: '', label: 'Số tài khoản, ngân hàng của đơn vị', wide: true },
              ]
            : [{ key: 'attachments', no: '', label: 'Giấy tờ kèm theo', wide: true }]),
        ];

export const cellText = (c: FormColumn, v: string | number | undefined) =>
  v === undefined || v === '' ? '' : c.num ? ceilMoney(Number(v)).toLocaleString('vi-VN') : String(v);

export interface InsuranceForm {
  Id: number;
  FormType: FormType;
  YearMonth: string;
  UserId: number | null;
  UserName: string;
  Status: FormStatus;
  SubmittedDate: string | null;
  RefNo: string;
  Note: string;
  Rows: number;
  CreatedBy: string;
  CreatedAt: string;
}
export interface InsuranceChange {
  Id: number;
  UserId: number;
  UserName: string;
  YearMonth: string;
  Kind: ChangeKind;
  OldSalary: number;
  NewSalary: number;
  Reason: string;
  FormId: number | null;
  CreatedBy: string;
}
export interface InsuranceSuggestion {
  UserId: number;
  Name: string;
  Kind: Exclude<ChangeKind, 'opening'>;
  OldSalary: number;
  NewSalary: number;
  Reason: string;
}
export interface InsurancePerson {
  UserId: number;
  Name: string;
  EmployeeCode: string;
  Position: string;
  BhxhCode: string;
  BhytNo: string;
  Hospital: string;
  IdNumber: string;
  Bank: string;
  /** Mức lương đóng BH trong hồ sơ hiện tại. */
  ProfileSalary: number;
  /** Đang đóng trong tháng xem: mức theo sổ biến động, 0 = không đóng. */
  Salary: number;
  Since: string | null;
  HasHistory: boolean;
  Resigned: boolean;
  Missing: string[];
  Contribution: Contribution | null;
}
export interface InsurancePayment {
  YearMonth: string;
  Amount: number;
  PaidDate: string;
  Note: string;
  CreatedBy: string;
}
