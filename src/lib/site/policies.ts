import type { LegalInfo, PolicyFacts } from './legal';
import { ceilMoney } from '@/lib/utils';
import { VND_PER_POINT_EARN, VND_PER_POINT_REDEEM } from '@/lib/chat/loyalty';

/**
 * Nội dung các trang chính sách của website bán hàng (shop.chumchumbakery.com/chinh-sach/<slug>) —
 * bộ điều kiện giao dịch chung phải công khai khi thông báo website TMĐT bán hàng.
 * Phần phụ thuộc cấu hình (thanh toán, giao hàng, giờ mở cửa) đọc từ Cài đặt cửa hàng online.
 * Các con số cam kết dưới đây là bản đề xuất — chủ tiệm xem lại và sửa cho đúng trước khi nộp hồ sơ.
 */
export const POLICY_UPDATED = '22/12/2026';
/** Khách báo bánh lỗi / sai đơn trong vòng bao nhiêu giờ kể từ khi nhận */
export const REPORT_WINDOW_HOURS = 24;
/** Hoàn tiền trong bao nhiêu ngày làm việc kể từ khi tiệm xác nhận */
export const REFUND_DAYS = 7;
/** Phản hồi khiếu nại trong (giờ) / giải quyết xong trong (ngày làm việc) */
export const COMPLAINT_REPLY_HOURS = 24;
export const COMPLAINT_RESOLVE_DAYS = 7;

export type PolicyBlock = string | string[];
export interface PolicySection {
  heading: string;
  blocks: PolicyBlock[];
}
export interface Policy {
  slug: string;
  title: string;
  summary: string;
  sections: PolicySection[];
}

export const POLICY_LINKS: { slug: string; title: string }[] = [
  { slug: 'dieu-kien-giao-dich', title: 'Điều kiện giao dịch chung' },
  { slug: 'gia', title: 'Chính sách giá' },
  { slug: 'thanh-toan', title: 'Chính sách thanh toán' },
  { slug: 'giao-hang', title: 'Chính sách giao hàng' },
  { slug: 'doi-tra-hoan-tien', title: 'Chính sách đổi trả & hoàn tiền' },
  { slug: 'bao-mat', title: 'Chính sách bảo mật thông tin' },
  { slug: 'khieu-nai', title: 'Giải quyết khiếu nại' },
];

const vnd = (n: number) => ceilMoney(n).toLocaleString('vi-VN') + 'đ';

function contactLines(l: LegalInfo): string[] {
  return [
    `Đơn vị: ${l.companyName}`,
    l.address ? `Địa chỉ: ${l.address}` : '',
    l.phone ? `Điện thoại: ${l.phone}` : '',
    l.email ? `Email: ${l.email}` : '',
    ...l.stores.map((s) => `${s.name}${s.address ? ` — ${s.address}` : ''}${s.phone ? ` — ${s.phone}` : ''}`),
  ].filter(Boolean);
}

export function buildPolicy(slug: string, l: LegalInfo, f: PolicyFacts): Policy | null {
  const transfer = f.payMode !== 'cod';
  const contact = contactLines(l);

  switch (slug) {
    case 'dieu-kien-giao-dich':
      return {
        slug,
        title: 'Điều kiện giao dịch chung',
        summary: 'Quy định chung khi mua hàng tại website của Chum Chum Bakery.',
        sections: [
          {
            heading: '1. Thông tin người bán',
            blocks: [
              [
                `Tên doanh nghiệp: ${l.companyName}`,
                l.taxCode
                  ? `Mã số doanh nghiệp / MST: ${l.taxCode}${l.bizRegDate ? `, cấp ngày ${l.bizRegDate}` : ''}${l.bizRegPlace ? ` tại ${l.bizRegPlace}` : ''}`
                  : '',
                l.representative ? `Người đại diện: ${l.representative}` : '',
                l.address ? `Địa chỉ trụ sở: ${l.address}` : '',
                l.phone ? `Điện thoại: ${l.phone}` : '',
                l.email ? `Email: ${l.email}` : '',
              ].filter(Boolean),
            ],
          },
          {
            heading: '2. Phạm vi áp dụng',
            blocks: [
              'Điều kiện này áp dụng cho mọi đơn hàng đặt qua website của Chum Chum Bakery (bánh có sẵn trên quầy và bánh đặt theo mẫu). Khi đặt hàng, khách hàng được coi là đã đọc và đồng ý với điều kiện giao dịch chung cùng các chính sách thanh toán, giao hàng, đổi trả, bảo mật và giải quyết khiếu nại được công bố trên website.',
            ],
          },
          {
            heading: '3. Sản phẩm và giá',
            blocks: [
              [
                'Thông tin, hình ảnh và giá sản phẩm được niêm yết trên website. Giá niêm yết là giá bán lẻ đã bao gồm thuế giá trị gia tăng, chưa bao gồm phí giao hàng (nếu có).',
                'Bánh làm thủ công nên màu sắc, kích thước và chi tiết trang trí có thể chênh lệch nhỏ so với hình ảnh minh họa.',
                'Số lượng bánh có sẵn hiển thị theo tủ bánh thực tế tại cửa hàng và được cập nhật liên tục.',
              ],
            ],
          },
          {
            heading: '4. Quy trình đặt hàng',
            blocks: [
              [
                'Bước 1: Chọn sản phẩm (hoặc chọn mẫu bánh, kích thước, vị, lời chúc trên bánh) và số lượng.',
                'Bước 2: Nhập thông tin người nhận, chọn hình thức nhận hàng (tại cửa hàng hoặc giao tận nơi) và thời gian nhận.',
                `Bước 3: Chọn hình thức thanh toán${transfer ? ' (chuyển khoản QR' + (f.payMode === 'both' ? ' hoặc thanh toán khi nhận hàng)' : ')') : ' (thanh toán khi nhận hàng)'} và xác nhận đặt hàng.`,
                'Bước 4: Website hiển thị mã đơn hàng. Khách hàng tra cứu tình trạng đơn bằng mã đơn và số điện thoại tại mục "Tra cứu đơn hàng". Cửa hàng có thể liên hệ lại qua điện thoại hoặc Zalo để xác nhận chi tiết.',
              ],
              f.cakeEnabled
                ? 'Đơn bánh đặt theo mẫu yêu cầu khách hàng đăng nhập tài khoản và xác minh số điện thoại để cửa hàng liên hệ khi cần.'
                : '',
            ].filter(Boolean),
          },
          {
            heading: '5. Xác lập hợp đồng',
            blocks: [
              'Hợp đồng mua bán được xác lập khi website hiển thị mã đơn hàng thành công. Cửa hàng có quyền từ chối hoặc huỷ đơn khi sản phẩm hết hàng, thông tin đặt hàng không chính xác, không liên lạc được với khách hàng hoặc đơn chuyển khoản không được thanh toán trong thời hạn giữ đơn; khi đó khoản tiền đã thanh toán (nếu có) được hoàn lại đầy đủ.',
            ],
          },
          {
            heading: '6. Quyền và nghĩa vụ của khách hàng',
            blocks: [
              [
                'Cung cấp thông tin đặt hàng chính xác, có mặt nhận hàng đúng thời gian đã chọn.',
                'Kiểm tra sản phẩm khi nhận và báo ngay cho cửa hàng nếu có sai sót.',
                'Bảo mật mật khẩu tài khoản; chịu trách nhiệm với các đơn đặt từ tài khoản của mình.',
                'Được cung cấp thông tin đầy đủ về sản phẩm, được đổi trả và khiếu nại theo chính sách đã công bố.',
              ],
            ],
          },
          {
            heading: '7. Quyền và nghĩa vụ của cửa hàng',
            blocks: [
              [
                'Cung cấp sản phẩm đúng mô tả, bảo đảm vệ sinh an toàn thực phẩm và đúng thời gian đã xác nhận.',
                'Công khai giá, phí giao hàng, phương thức thanh toán và các chính sách liên quan.',
                'Bảo mật thông tin khách hàng theo Chính sách bảo mật thông tin.',
                'Xuất hóa đơn điện tử theo quy định khi khách hàng yêu cầu.',
              ],
            ],
          },
          { heading: '8. Liên hệ', blocks: [contact] },
        ],
      };

    case 'gia':
      return {
        slug,
        title: 'Chính sách giá',
        summary: 'Cách niêm yết giá, thuế, phí và thay đổi giá trên website.',
        sections: [
          {
            heading: '1. Niêm yết giá',
            blocks: [
              [
                'Giá sản phẩm được niêm yết bằng đồng Việt Nam (VNĐ) ngay tại từng sản phẩm trên website.',
                'Giá niêm yết là giá bán lẻ cuối cùng, ĐÃ BAO GỒM thuế giá trị gia tăng (VAT), CHƯA bao gồm phí giao hàng (nếu có).',
                'Giá bánh có sẵn trên website bằng giá bán tại cửa hàng.',
                f.cakeEnabled
                  ? 'Bánh đặt theo mẫu có giá theo từng kích thước (size) của mẫu; giá hiển thị khi khách chọn kích thước, trước khi xác nhận đặt hàng.'
                  : '',
              ].filter(Boolean),
            ],
          },
          {
            heading: '2. Phí phát sinh',
            blocks: [
              [
                f.allowDelivery
                  ? f.shippingFee
                    ? `Phí giao hàng ${vnd(f.shippingFee)}/đơn, hiển thị trước khi khách xác nhận đặt hàng.`
                    : 'Phí giao hàng tính theo quãng đường thực tế của đối tác vận chuyển, được cửa hàng báo cho khách trước khi giao.'
                  : 'Đơn nhận tại cửa hàng không phát sinh phí giao hàng.',
                'Ngoài giá sản phẩm và phí giao hàng (nếu có), cửa hàng không thu thêm bất kỳ khoản phí nào khác. Yêu cầu trang trí, chữ trên bánh theo mẫu đã được tính trong giá niêm yết; yêu cầu riêng phát sinh chi phí sẽ được báo giá và khách đồng ý trước khi làm.',
              ],
            ],
          },
          {
            heading: '3. Thay đổi giá và khuyến mãi',
            blocks: [
              [
                'Giá có thể thay đổi theo thời điểm. Đơn hàng đã được xác lập (website hiển thị mã đơn) giữ nguyên giá tại thời điểm đặt.',
                'Chương trình khuyến mãi (nếu có) được công bố rõ thời gian, điều kiện áp dụng trên website hoặc kênh chính thức của cửa hàng.',
                'Trường hợp giá hiển thị sai do lỗi kỹ thuật, cửa hàng sẽ liên hệ báo lại cho khách; khách có quyền tiếp tục mua theo giá đúng hoặc huỷ đơn và được hoàn lại toàn bộ số tiền đã thanh toán.',
              ],
            ],
          },
          { heading: '4. Liên hệ', blocks: [contact] },
        ],
      };

    case 'thanh-toan':
      return {
        slug,
        title: 'Chính sách thanh toán',
        summary: 'Các hình thức thanh toán khi đặt hàng trên website.',
        sections: [
          {
            heading: '1. Hình thức thanh toán',
            blocks: [
              [
                f.payMode !== 'transfer'
                  ? 'Thanh toán khi nhận hàng: trả tiền mặt hoặc chuyển khoản khi nhận bánh tại cửa hàng hoặc khi bánh được giao tới.'
                  : '',
                transfer
                  ? `Chuyển khoản qua mã QR (VietQR): sau khi đặt hàng, website hiển thị mã QR, số tài khoản và nội dung chuyển khoản (là mã đơn hàng). Khi tiền về tài khoản, đơn hàng được tự động xác nhận "Đã thanh toán".`
                  : '',
              ].filter(Boolean),
            ],
          },
          ...(transfer
            ? [
                {
                  heading: '2. Lưu ý khi chuyển khoản',
                  blocks: [
                    [
                      'Vui lòng giữ nguyên nội dung chuyển khoản là mã đơn hàng để hệ thống tự đối soát.',
                      f.payTimeoutMinutes
                        ? `Đơn chọn chuyển khoản được giữ trong ${f.payTimeoutMinutes} phút. Quá thời hạn mà chưa nhận được thanh toán, đơn tự huỷ để trả lại hàng cho khách khác.`
                        : '',
                      'Nếu đã chuyển khoản mà đơn chưa được xác nhận (ví dụ ghi sai nội dung), vui lòng liên hệ cửa hàng kèm ảnh giao dịch để được hỗ trợ.',
                      'Tài khoản nhận tiền là tài khoản của cửa hàng hiển thị trên mã QR. Cửa hàng không yêu cầu chuyển tiền vào tài khoản cá nhân khác.',
                    ].filter(Boolean),
                  ],
                },
              ]
            : []),
          {
            heading: `${transfer ? '3' : '2'}. Phí giao hàng`,
            blocks: [
              f.allowDelivery
                ? f.shippingFee
                  ? `Đơn giao tận nơi tính phí giao hàng ${vnd(f.shippingFee)}/đơn, hiển thị trước khi khách xác nhận đặt hàng.`
                  : 'Phí giao hàng được cửa hàng báo cho khách khi xác nhận đơn, tính theo quãng đường thực tế. Với đơn gửi qua tài xế đối tác, phí có thể được thanh toán trực tiếp cho tài xế.'
                : 'Hiện cửa hàng chỉ nhận đơn lấy tại cửa hàng, không phát sinh phí giao hàng.',
            ],
          },
          {
            heading: `${transfer ? '4' : '3'}. Hóa đơn`,
            blocks: [
              'Cửa hàng xuất hóa đơn điện tử theo quy định. Khách hàng cần hóa đơn cho công ty vui lòng cung cấp mã số thuế, tên đơn vị, địa chỉ và email nhận hóa đơn khi đặt hàng hoặc liên hệ cửa hàng trong ngày mua hàng.',
            ],
          },
          {
            // Khoản 3 Điều 10 NĐ 248/2026: công khai cách hình thành / sử dụng điểm, phạm vi, điều kiện,
            // tỷ lệ, giới hạn quy đổi, trách nhiệm các bên; điểm không quy đổi ra tiền mặt.
            // Số liệu lấy từ lib/chat/loyalty.ts (dùng chung POS + đơn chat/web) — đổi quy tắc ở đó thì trang này tự đổi theo.
            heading: `${transfer ? '5' : '4'}. Chương trình tích điểm khách hàng thân thiết`,
            blocks: [
              'Đối tượng và phạm vi áp dụng',
              [
                'Áp dụng cho khách hàng có thông tin khách hàng (theo số điện thoại) tại cửa hàng: mua tại cửa hàng (báo số điện thoại khi thanh toán), đặt hàng trên website hoặc qua các kênh nhắn tin của cửa hàng.',
                'Khách hàng có tài khoản trên website đã xác minh số điện thoại được gộp chung điểm với số điện thoại đó và xem lịch sử mua hàng tại mục Tài khoản.',
                'Tham gia miễn phí, không bắt buộc. Khách không cung cấp số điện thoại vẫn mua hàng bình thường nhưng không được tích điểm.',
              ],
              'Cách tích điểm',
              [
                `Cứ mỗi ${vnd(VND_PER_POINT_EARN)} khách thực trả (sau giảm giá) được 1 điểm, làm tròn xuống, không tính phần lẻ dưới ${vnd(VND_PER_POINT_EARN)}.`,
                'Đơn mua tại cửa hàng được cộng điểm ngay khi thanh toán. Đơn đặt trên website hoặc qua kênh nhắn tin được cộng điểm khi đơn hoàn thành (đã giao / khách đã nhận).',
                'Đơn bị huỷ không được tích điểm. Đơn đã cộng điểm mà sau đó bị huỷ hoặc hoàn tiền thì điểm đã cộng bị thu hồi tương ứng.',
              ],
              'Cách sử dụng điểm',
              [
                `1 điểm được dùng để giảm ${vnd(VND_PER_POINT_REDEEM)} trên giá trị đơn hàng mua tại cửa hàng hoặc đặt qua nhân viên cửa hàng (kênh nhắn tin). Khách báo số điện thoại và số điểm muốn dùng khi thanh toán / khi chốt đơn.`,
                'Số tiền giảm bằng điểm không vượt quá giá trị hàng hóa của đơn và không vượt quá số điểm khách đang có. Không dùng điểm để trừ phí giao hàng.',
                'Điểm đã dùng cho đơn bị huỷ (chưa thanh toán / chưa giao) được hoàn lại vào tài khoản điểm của khách.',
                'Hiện website chưa hỗ trợ tự trừ điểm khi đặt hàng online; khách muốn dùng điểm cho đơn online vui lòng liên hệ cửa hàng trước khi thanh toán.',
              ],
              'Giới hạn và điều kiện',
              [
                'Điểm KHÔNG được quy đổi thành tiền mặt, không được chuyển khoản, không được chuyển nhượng cho số điện thoại khác.',
                'Điểm không có giá trị thanh toán khi chương trình khuyến mại riêng có ghi rõ không áp dụng cùng tích điểm.',
                'Cửa hàng có thể điều chỉnh tỷ lệ tích / đổi điểm hoặc kết thúc chương trình; thay đổi được công bố trên trang này trước khi áp dụng và không làm mất số điểm khách đã tích trước thời điểm thay đổi.',
              ],
              'Trách nhiệm các bên',
              [
                'Cửa hàng ghi nhận đầy đủ, chính xác điểm cộng / trừ theo từng đơn hàng; khách hàng được tra cứu số điểm, lịch sử tích / dùng điểm tại cửa hàng hoặc qua hotline.',
                'Khách hàng cung cấp đúng số điện thoại của mình và tự bảo mật thông tin tài khoản. Cửa hàng không chịu trách nhiệm với điểm bị sử dụng do khách tiết lộ số điện thoại / mật khẩu cho người khác.',
                'Thắc mắc, sai lệch về điểm được tiếp nhận và giải quyết theo Chính sách giải quyết khiếu nại.',
              ],
            ],
          },
        ],
      };

    case 'giao-hang':
      return {
        slug,
        title: 'Chính sách giao hàng',
        summary: 'Hình thức nhận hàng, thời gian và phí giao hàng.',
        sections: [
          {
            heading: '1. Hình thức nhận hàng',
            blocks: [
              [
                'Nhận tại cửa hàng: khách chọn thời gian nhận khi đặt hàng; bánh được chuẩn bị sẵn theo mã đơn.',
                f.allowDelivery
                  ? 'Giao tận nơi: bánh được giao bởi nhân viên cửa hàng hoặc tài xế của đối tác vận chuyển (như Ahamove, Lalamove) tới địa chỉ khách cung cấp.'
                  : '',
              ].filter(Boolean),
            ],
          },
          {
            heading: '2. Thời gian',
            blocks: [
              `Cửa hàng nhận và giao đơn trong khung giờ ${f.openTime}–${f.closeTime} hằng ngày. Thời gian nhận hàng sớm nhất hiển thị khi đặt hàng, tùy theo thời gian chuẩn bị của từng loại bánh (bánh đặt theo mẫu cần đặt trước nhiều giờ hơn). Thời gian giao có thể chậm hơn dự kiến do thời tiết hoặc giao thông; cửa hàng sẽ chủ động thông báo cho khách.`,
            ],
          },
          ...(f.allowDelivery
            ? [
                {
                  heading: '3. Phí giao hàng',
                  blocks: [
                    f.shippingFee
                      ? `Phí giao hàng ${vnd(f.shippingFee)}/đơn, hiển thị trước khi xác nhận đặt hàng.`
                      : 'Phí giao hàng tính theo quãng đường thực tế, được báo cho khách trước khi giao. Với đơn gửi qua tài xế đối tác, khách có thể trả phí trực tiếp cho tài xế.',
                  ],
                },
              ]
            : []),
          {
            heading: `${f.allowDelivery ? '4' : '3'}. Kiểm tra khi nhận hàng`,
            blocks: [
              [
                'Khách hàng vui lòng kiểm tra bánh (đúng mẫu, đúng lời chúc, tình trạng bánh) ngay khi nhận.',
                'Bánh bị móp, đổ vỡ do vận chuyển hoặc sai đơn: chụp ảnh và báo ngay cho cửa hàng để được làm lại hoặc hoàn tiền theo Chính sách đổi trả & hoàn tiền.',
                'Bánh kem cần bảo quản lạnh và giữ thăng bằng khi di chuyển; cửa hàng không chịu trách nhiệm với hư hỏng phát sinh sau khi khách đã nhận bánh.',
              ],
            ],
          },
        ],
      };

    case 'doi-tra-hoan-tien':
      return {
        slug,
        title: 'Chính sách đổi trả & hoàn tiền',
        summary: 'Điều kiện đổi bánh, huỷ đơn và hoàn tiền.',
        sections: [
          {
            heading: '1. Trường hợp được đổi hoặc hoàn tiền',
            blocks: [
              'Bánh là thực phẩm tươi, làm trong ngày nên cửa hàng không nhận đổi trả vì lý do thay đổi ý định sau khi đã nhận hàng. Cửa hàng làm lại bánh mới hoặc hoàn tiền trong các trường hợp:',
              [
                'Giao sai sản phẩm, sai kích thước, sai lời chúc so với đơn đã xác nhận.',
                'Bánh hư hỏng, đổ vỡ do cửa hàng hoặc trong quá trình giao hàng của cửa hàng / đối tác vận chuyển.',
                'Bánh có vấn đề về chất lượng, vệ sinh an toàn thực phẩm (có dị vật, có mùi lạ, quá hạn sử dụng).',
                'Cửa hàng không giao được bánh đúng thời gian đã xác nhận mà khách không đồng ý nhận muộn.',
              ],
            ],
          },
          {
            heading: '2. Thời hạn và cách báo',
            blocks: [
              `Khách hàng báo cho cửa hàng trong vòng ${REPORT_WINDOW_HOURS} giờ kể từ khi nhận bánh, kèm mã đơn và hình ảnh / video sản phẩm, qua điện thoại, Zalo, email hoặc trực tiếp tại cửa hàng. Vui lòng giữ lại sản phẩm để cửa hàng kiểm tra khi cần.`,
            ],
          },
          {
            heading: '3. Huỷ đơn',
            blocks: [
              [
                'Khách muốn huỷ đơn vui lòng liên hệ cửa hàng càng sớm càng tốt. Đơn chưa được chuẩn bị được huỷ miễn phí và hoàn lại toàn bộ số tiền đã thanh toán.',
                'Bánh đặt theo mẫu đã bắt đầu làm thì không thể huỷ; cửa hàng sẽ trao đổi với khách để lùi thời gian nhận hoặc giữ bánh nếu có thể.',
              ],
            ],
          },
          {
            heading: '4. Hoàn tiền',
            blocks: [
              `Tiền được hoàn bằng chuyển khoản vào tài khoản do khách cung cấp (hoặc tiền mặt tại cửa hàng) trong vòng ${REFUND_DAYS} ngày làm việc kể từ khi cửa hàng xác nhận yêu cầu hoàn tiền hợp lệ.`,
            ],
          },
        ],
      };

    case 'bao-mat':
      return {
        slug,
        title: 'Chính sách bảo mật thông tin khách hàng',
        summary: 'Cách cửa hàng thu thập, sử dụng và bảo vệ thông tin cá nhân của khách hàng.',
        sections: [
          {
            heading: '1. Thông tin thu thập',
            blocks: [
              [
                'Thông tin đặt hàng: họ tên, số điện thoại, địa chỉ nhận hàng, thời gian nhận, lời chúc trên bánh, ghi chú và ảnh tham khảo khách gửi.',
                'Thông tin tài khoản (nếu đăng ký): số điện thoại, họ tên, email, ngày sinh, địa chỉ do khách cung cấp; mật khẩu được lưu dưới dạng mã hóa một chiều.',
                'Thông tin xuất hóa đơn (nếu yêu cầu): mã số thuế, tên đơn vị, địa chỉ, email nhận hóa đơn.',
                'Lịch sử đơn hàng, điểm tích lũy và thông tin thanh toán (số tiền, nội dung chuyển khoản). Cửa hàng không thu thập, không lưu số thẻ hay mật khẩu ngân hàng.',
              ],
            ],
          },
          {
            heading: '2. Mục đích sử dụng',
            blocks: [
              [
                'Xử lý, xác nhận, giao đơn hàng và liên hệ với khách về đơn hàng.',
                'Gửi mã xác minh số điện thoại, thông báo tình trạng đơn và ảnh bánh hoàn thành qua Zalo / tin nhắn.',
                'Xuất hóa đơn điện tử, tích điểm và chăm sóc khách hàng thân thiết.',
                'Giải quyết khiếu nại và thực hiện nghĩa vụ theo quy định của pháp luật.',
              ],
            ],
          },
          {
            heading: '3. Thời gian lưu trữ',
            blocks: [
              'Thông tin được lưu trong thời gian khách sử dụng dịch vụ và theo thời hạn lưu trữ chứng từ kế toán, hóa đơn mà pháp luật quy định. Khách hàng có thể yêu cầu xoá tài khoản và thông tin cá nhân không thuộc diện bắt buộc lưu trữ.',
            ],
          },
          {
            heading: '4. Chia sẻ thông tin',
            blocks: [
              'Cửa hàng không bán, không trao đổi thông tin cá nhân của khách hàng. Thông tin chỉ được chia sẻ ở mức cần thiết cho:',
              [
                'Đối tác vận chuyển (tên, số điện thoại, địa chỉ người nhận) để giao hàng.',
                'Đơn vị cung cấp hóa đơn điện tử để lập và gửi hóa đơn.',
                'Nền tảng nhắn tin (Zalo, Facebook) khi cửa hàng liên hệ khách qua các kênh này.',
                'Cơ quan nhà nước có thẩm quyền khi có yêu cầu theo quy định của pháp luật.',
              ],
            ],
          },
          {
            heading: '5. Cookie và lưu trữ trên trình duyệt',
            blocks: [
              'Website dùng cookie phiên đăng nhập (bảo mật, không đọc được bằng mã trang) và bộ nhớ của trình duyệt để lưu giỏ hàng, thông tin nhận hàng gần nhất, giúp khách không phải nhập lại. Website không dùng cookie quảng cáo của bên thứ ba.',
            ],
          },
          {
            heading: '6. Bảo vệ thông tin',
            blocks: [
              'Dữ liệu được truyền qua kết nối mã hóa HTTPS, lưu trên máy chủ của cửa hàng, chỉ nhân viên có phân quyền mới được truy cập. Cửa hàng áp dụng giới hạn số lần đăng nhập sai, mã xác minh có thời hạn và ghi nhật ký thao tác để phòng chống truy cập trái phép.',
            ],
          },
          {
            heading: '7. Quyền của khách hàng',
            blocks: [
              'Khách hàng có quyền xem, chỉnh sửa thông tin tại mục Tài khoản, yêu cầu cung cấp, đính chính, hạn chế xử lý hoặc xoá dữ liệu cá nhân, rút lại sự đồng ý theo quy định về bảo vệ dữ liệu cá nhân. Mọi yêu cầu vui lòng gửi về:',
              contact,
            ],
          },
        ],
      };

    case 'khieu-nai':
      return {
        slug,
        title: 'Cơ chế giải quyết khiếu nại, tranh chấp',
        summary: 'Cách tiếp nhận và xử lý phản ánh, khiếu nại của khách hàng.',
        sections: [
          { heading: '1. Kênh tiếp nhận', blocks: ['Khách hàng gửi phản ánh, khiếu nại kèm mã đơn hàng và hình ảnh (nếu có) qua:', contact] },
          {
            heading: '2. Quy trình xử lý',
            blocks: [
              [
                `Bước 1: Cửa hàng tiếp nhận và phản hồi khách trong vòng ${COMPLAINT_REPLY_HOURS} giờ.`,
                'Bước 2: Cửa hàng kiểm tra thông tin đơn hàng, sản phẩm và trao đổi với khách hàng.',
                `Bước 3: Đưa ra phương án xử lý (làm lại bánh, hoàn tiền, bồi thường) theo các chính sách đã công bố, trong vòng ${COMPLAINT_RESOLVE_DAYS} ngày làm việc kể từ khi nhận đủ thông tin.`,
              ],
            ],
          },
          {
            heading: '3. Giải quyết tranh chấp',
            blocks: [
              'Cửa hàng ưu tiên giải quyết bằng thương lượng, hòa giải. Trường hợp không thỏa thuận được, các bên có thể đề nghị cơ quan quản lý nhà nước về bảo vệ quyền lợi người tiêu dùng hỗ trợ hoặc giải quyết tại Tòa án có thẩm quyền theo quy định của pháp luật Việt Nam.',
            ],
          },
        ],
      };
  }
  return null;
}
