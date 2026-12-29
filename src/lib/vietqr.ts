/**
 * Mã QR chuyển khoản VietQR (chuẩn EMVCo / Napas 247) tự dựng — THUẦN, không gọi dịch vụ ngoài.
 * Dùng cho dữ liệu riêng tư (lương): không gửi số tài khoản + số tiền sang img.vietqr.io.
 */

export interface VnBank {
  bin: string;
  name: string;
  /** Mã / tên viết khác, đã bỏ dấu + viết liền. Từ ngắn (≤ 4 ký tự) chỉ khớp nguyên từ. */
  alias: string[];
}

export const VN_BANKS: VnBank[] = [
  { bin: '970436', name: 'Vietcombank', alias: ['vcb', 'ngoaithuong'] },
  { bin: '970415', name: 'VietinBank', alias: ['icb', 'ctg', 'congthuong'] },
  { bin: '970418', name: 'BIDV', alias: ['dautuvaphattrien'] },
  { bin: '970405', name: 'Agribank', alias: ['vba', 'nongnghiep'] },
  { bin: '970407', name: 'Techcombank', alias: ['tcb', 'kythuong'] },
  { bin: '970422', name: 'MB Bank', alias: ['mb', 'quandoi'] },
  { bin: '970416', name: 'ACB', alias: ['achau'] },
  { bin: '970432', name: 'VPBank', alias: ['vpb', 'thinhvuong'] },
  { bin: '970423', name: 'TPBank', alias: ['tpb', 'tienphong'] },
  { bin: '970403', name: 'Sacombank', alias: ['stb', 'saigonthuongtin', 'saigontailoc'] },
  { bin: '970448', name: 'OCB', alias: ['phuongdong'] },
  { bin: '970437', name: 'HDBank', alias: ['hdb', 'phattrienthanhpho', 'phattrientphcm'] },
  { bin: '970441', name: 'VIB', alias: ['quocte'] },
  { bin: '970443', name: 'SHB', alias: ['saigonhanoi'] },
  { bin: '970426', name: 'MSB', alias: ['maritimebank', 'hanghai'] },
  { bin: '970440', name: 'SeABank', alias: ['seab', 'dongnama'] },
  { bin: '970431', name: 'Eximbank', alias: ['eib', 'xuatnhapkhau'] },
  { bin: '970449', name: 'LPBank', alias: ['lpb', 'lienvietpostbank', 'lienviet', 'locphat'] },
  { bin: '970428', name: 'Nam A Bank', alias: ['nab', 'nama'] },
  { bin: '970409', name: 'Bac A Bank', alias: ['bab', 'baca'] },
  { bin: '970425', name: 'ABBANK', alias: ['abb', 'anbinh'] },
  { bin: '970429', name: 'SCB', alias: [] },
  { bin: '970412', name: 'PVcomBank', alias: ['pvcb', 'daichung'] },
  { bin: '970419', name: 'NCB', alias: ['quocdan'] },
  { bin: '970427', name: 'VietABank', alias: ['vab', 'vieta'] },
  { bin: '970433', name: 'VietBank', alias: ['vietnamthuongtin'] },
  { bin: '970454', name: 'BVBank (Bản Việt)', alias: ['bvbank', 'vietcapitalbank', 'vccb', 'banviet'] },
  { bin: '970438', name: 'BaoVietBank', alias: ['bvb', 'baoviet'] },
  { bin: '970452', name: 'KienLongBank', alias: ['klb', 'kienlong'] },
  { bin: '970400', name: 'SaigonBank', alias: ['sgicb', 'saigoncongthuong'] },
  { bin: '970430', name: 'PGBank', alias: ['pgb'] },
  { bin: '970424', name: 'ShinhanBank', alias: ['shinhan'] },
  { bin: '546034', name: 'CAKE by VPBank', alias: ['cake', 'cakebyvpbank'] },
  { bin: '963388', name: 'Timo', alias: ['timo'] },
];

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');

/** Tên ngân hàng gõ tay ("Techcombank (TCB)", "NH Quân đội"...) → ngân hàng; không chắc → null. */
export function findBank(text: string): VnBank | null {
  const words = plain(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const joined = words.join('');
  if (!joined) return null;
  let best: { bank: VnBank; len: number } | null = null;
  for (const bank of VN_BANKS) {
    const own = plain(bank.name).toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const key of [own, ...bank.alias]) {
      const hit = joined === key || (key.length <= 4 ? words.includes(key) : joined.includes(key));
      // Khớp dài nhất thắng: "Sài Gòn Công Thương" không bị nhận là "Công Thương"
      if (hit && (!best || key.length > best.len)) best = { bank, len: key.length };
    }
  }
  return best?.bank || null;
}

/** Nội dung chuyển khoản: không dấu, chỉ chữ số + dấu cách, viết hoa. */
export const transferText = (s: string, max = 50) =>
  plain(s).replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max).trim();

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC-16/CCITT-FALSE */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Số tài khoản mẫu ghi sẵn lúc cài đặt, không phải của tiệm: không bao giờ đưa cho khách */
export const SAMPLE_ACCOUNT = '0988123456';

export function vietQrPayload(o: { bin: string; account: string; amount: number; content: string }): string {
  const account = tlv('00', o.bin) + tlv('01', o.account);
  const body =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('38', tlv('00', 'A000000727') + tlv('01', account) + tlv('02', 'QRIBFTTA')) +
    tlv('53', '704') +
    tlv('54', String(Math.round(o.amount))) +
    tlv('58', 'VN') +
    tlv('62', tlv('08', o.content)) +
    '6304';
  return body + crc16(body);
}
