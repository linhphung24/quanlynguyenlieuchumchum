/**
 * Hồ sơ nhân sự mở rộng (kiểu HappyTime) — lưu JSON trong cột `HrEmployees.Profile`.
 * THUẦN (không import server) → dùng chung cho API lẫn form web.
 * Các trường đã có cột riêng (CCCD, MST, ngân hàng, hợp đồng, giới tính...) KHÔNG nằm ở đây.
 */

export interface HrAddress {
  province: string;
  ward: string;
  detail: string;
}
export interface HrTraining {
  school: string;
  major: string;
  from: string;
  to: string;
  desc: string;
}
export interface HrExperience {
  position: string;
  company: string;
  from: string;
  to: string;
  desc: string;
}
export interface HrFileRef {
  url: string;
  name: string;
}
export interface HrCertificate {
  name: string;
  number: string;
  from: string;
  to: string;
  note: string;
  links: string[];
  files: HrFileRef[];
}
export interface HrEmergencyContact {
  name: string;
  relation: string;
  phone: string;
  address: string;
}

export interface HrProfileExt {
  // 1. Cá nhân
  englishName: string;
  birthPlace: string;
  nationality: string;
  ethnicity: string;
  marital: string;
  companyEmail: string;
  workPhone: string;
  permanent: HrAddress;
  temporary: HrAddress;
  // 2. Định danh
  idFrontUrl: string;
  idBackUrl: string;
  passportType: string;
  passportNo: string;
  passportPlace: string;
  passportIssue: string;
  passportExpiry: string;
  passportUrl: string;
  // 3. Công việc
  recruitDate: string;
  seniorityDate: string;
  officialDate: string;
  concurrentPosition: string;
  minWageRegion: string;
  branch: string;
  /** null = theo cơ cấu tổ chức (tổ trưởng). */
  managerUserId: number | null;
  // 4. Học vấn
  eduLevel: string;
  gradYear: string;
  school: string;
  major: string;
  trainings: HrTraining[];
  // 5. Kinh nghiệm
  experiences: HrExperience[];
  // 6. Chứng chỉ
  certificates: HrCertificate[];
  // 7. Ngân hàng (số TK / ngân hàng / chủ TK ở cột riêng)
  bankBranch: string;
  // 8. BHXH
  bhxhCode: string;
  bhytNo: string;
  bhxhPrevMonths: number | null;
  bhxhProvince: string;
  bhxhWard: string;
  bhxhAddress: string;
  birthRegProvince: string;
  birthRegWard: string;
  kcbProvince: string;
  kcbHospital: string;
  workCondition: string;
  heavyFrom: string;
  heavyTo: string;
  // 9. Liên hệ khẩn cấp (người đầu tiên = cột EmergencyName / EmergencyPhone)
  emergency: HrEmergencyContact[];
}

const S = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const D = (v: unknown) => {
  const s = S(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
};
const URL_ = (v: unknown) => {
  const s = S(v, 500);
  return s.startsWith('/api/chat/files/') ? s : '';
};
const LINK = (v: unknown) => {
  const s = S(v, 500);
  return /^https?:\/\//i.test(s) ? s : '';
};
const arr = <T>(v: unknown, max: number, map: (x: any) => T, keep: (x: T) => boolean): T[] =>
  (Array.isArray(v) ? v : []).slice(0, max).map((x) => map(x && typeof x === 'object' ? x : {})).filter(keep);
const addr = (v: any): HrAddress => ({ province: S(v?.province, 100), ward: S(v?.ward, 100), detail: S(v?.detail, 300) });

export function emptyProfile(): HrProfileExt {
  return normalizeProfile({});
}

export function normalizeProfile(raw: unknown): HrProfileExt {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  const months = Number(r.bhxhPrevMonths);
  const mgr = Number(r.managerUserId);
  return {
    englishName: S(r.englishName, 100),
    birthPlace: S(r.birthPlace, 150),
    nationality: S(r.nationality, 60) || 'Việt Nam',
    ethnicity: S(r.ethnicity, 40),
    marital: S(r.marital, 20),
    companyEmail: S(r.companyEmail, 200),
    workPhone: S(r.workPhone, 20),
    permanent: addr(r.permanent),
    temporary: addr(r.temporary),
    idFrontUrl: URL_(r.idFrontUrl),
    idBackUrl: URL_(r.idBackUrl),
    passportType: S(r.passportType, 30),
    passportNo: S(r.passportNo, 30),
    passportPlace: S(r.passportPlace, 100),
    passportIssue: D(r.passportIssue),
    passportExpiry: D(r.passportExpiry),
    passportUrl: URL_(r.passportUrl),
    recruitDate: D(r.recruitDate),
    seniorityDate: D(r.seniorityDate),
    officialDate: D(r.officialDate),
    concurrentPosition: S(r.concurrentPosition, 100),
    minWageRegion: ['1', '2', '3', '4'].includes(String(r.minWageRegion)) ? String(r.minWageRegion) : '',
    branch: S(r.branch, 100),
    managerUserId: Number.isInteger(mgr) && mgr > 0 ? mgr : null,
    eduLevel: S(r.eduLevel, 40),
    gradYear: /^\d{4}$/.test(S(r.gradYear, 4)) ? S(r.gradYear, 4) : '',
    school: S(r.school, 150),
    major: S(r.major, 150),
    trainings: arr(
      r.trainings,
      20,
      (x) => ({ school: S(x.school, 150), major: S(x.major, 150), from: D(x.from), to: D(x.to), desc: S(x.desc, 1000) }),
      (x) => !!(x.school || x.major || x.desc)
    ),
    experiences: arr(
      r.experiences,
      20,
      (x) => ({ position: S(x.position, 100), company: S(x.company, 150), from: D(x.from), to: D(x.to), desc: S(x.desc, 1000) }),
      (x) => !!(x.position || x.company || x.desc)
    ),
    certificates: arr(
      r.certificates,
      30,
      (x) => ({
        name: S(x.name, 150),
        number: S(x.number, 60),
        from: D(x.from),
        to: D(x.to),
        note: S(x.note, 500),
        links: arr(x.links, 10, (l) => l, () => true).map(LINK).filter(Boolean),
        files: arr(x.files, 10, (f) => ({ url: URL_(f.url), name: S(f.name, 150) || 'tệp' }), (f) => !!f.url),
      }),
      (x) => !!(x.name || x.number || x.files.length)
    ),
    bankBranch: S(r.bankBranch, 100),
    bhxhCode: S(r.bhxhCode, 20),
    bhytNo: S(r.bhytNo, 30),
    bhxhPrevMonths: Number.isFinite(months) && months > 0 ? Math.min(600, Math.round(months)) : null,
    bhxhProvince: S(r.bhxhProvince, 100),
    bhxhWard: S(r.bhxhWard, 100),
    bhxhAddress: S(r.bhxhAddress, 300),
    birthRegProvince: S(r.birthRegProvince, 100),
    birthRegWard: S(r.birthRegWard, 100),
    kcbProvince: S(r.kcbProvince, 100),
    kcbHospital: S(r.kcbHospital, 200),
    workCondition: S(r.workCondition, 40) || 'Bình thường',
    heavyFrom: D(r.heavyFrom),
    heavyTo: D(r.heavyTo),
    emergency: arr(
      r.emergency,
      10,
      (x) => ({ name: S(x.name, 100), relation: S(x.relation, 40), phone: S(x.phone, 20), address: S(x.address, 300) }),
      (x) => !!(x.name || x.phone)
    ),
  };
}

/** "Số nhà, phường, tỉnh" — ghi vào Users.Address để các màn khác vẫn đọc được. */
export function formatAddress(a: HrAddress): string {
  return [a.detail, a.ward, a.province].map((x) => x.trim()).filter(Boolean).join(', ');
}

/** 34 tỉnh / thành phố sau sắp xếp 01/07/2025. */
export const VN_PROVINCES = [
  'Hà Nội', 'TP Hồ Chí Minh', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ', 'Huế',
  'An Giang', 'Bắc Ninh', 'Cà Mau', 'Cao Bằng', 'Đắk Lắk', 'Điện Biên', 'Đồng Nai', 'Đồng Tháp', 'Gia Lai', 'Hà Tĩnh',
  'Hưng Yên', 'Khánh Hoà', 'Lai Châu', 'Lâm Đồng', 'Lạng Sơn', 'Lào Cai', 'Nghệ An', 'Ninh Bình', 'Phú Thọ', 'Quảng Ngãi',
  'Quảng Ninh', 'Quảng Trị', 'Sơn La', 'Tây Ninh', 'Thái Nguyên', 'Thanh Hoá', 'Tuyên Quang', 'Vĩnh Long',
];
