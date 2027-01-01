/**
 * Nội dung ô đồng ý trên các form khách tự điền (THUẦN — client + server dùng chung để câu khách đọc = câu lưu bằng chứng).
 * Căn cứ: Điều 9 Luật 91/2025/QH15, Điều 6 NĐ 356/2025/NĐ-CP — ô không tích sẵn, có link chính sách, lưu được ai / lúc nào / nội dung gì.
 */

/** Ngày cập nhật bộ chính sách = phiên bản khách đồng ý. Sửa nội dung chính sách thì đổi ngày này. */
export const POLICY_UPDATED = '01/01/2027';

export type ConsentKind = 'order' | 'account' | 'invoice';
/** Chuỗi = chữ thường, { slug, text } = link tới trang chính sách */
export type ConsentPart = string | { slug: string; text: string };

const PRIVACY = { slug: 'bao-mat', text: 'Chính sách bảo mật' };
const TERMS = { slug: 'dieu-kien-giao-dich', text: 'Điều kiện giao dịch chung' };
const RETURNS = { slug: 'doi-tra-hoan-tien', text: 'Chính sách đổi trả & hoàn tiền' };

export const CONSENT_PARTS: Record<ConsentKind, ConsentPart[]> = {
  order: ['Tôi đồng ý với ', TERMS, ', ', RETURNS, ' và đồng ý cho tiệm dùng thông tin trên để thực hiện đơn hàng theo ', PRIVACY, '.'],
  account: ['Tôi đồng ý với ', TERMS, ' và đồng ý cho tiệm lưu thông tin tài khoản, lịch sử mua hàng, điểm tích lũy theo ', PRIVACY, '.'],
  invoice: ['Tôi đồng ý cho tiệm dùng thông tin trên để lập và gửi hóa đơn điện tử theo ', PRIVACY, '.'],
};

export const consentText = (kind: ConsentKind) => CONSENT_PARTS[kind].map((p) => (typeof p === 'string' ? p : p.text)).join('');

export const CONSENT_REQUIRED = 'Vui lòng tích ô đồng ý trước khi gửi (nếu không thấy ô này, hãy tải lại trang)';
