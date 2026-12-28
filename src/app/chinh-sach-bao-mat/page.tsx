import type { Metadata } from 'next';
import { getCompanyInfo } from '@/lib/services/companyInfoService';

/**
 * Chính sách quyền riêng tư của app điện thoại "ChumChumBakery" (Google Play / App Store bắt buộc có URL công khai).
 * Trang tĩnh, không cần đăng nhập (middleware chỉ chặn /api/*). Thông tin liên hệ lấy từ Thông tin công ty.
 * Sửa nội dung khi app thu thập thêm loại dữ liệu mới — và khai báo lại mục "An toàn dữ liệu" trên Play Console.
 */
export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Chính sách quyền riêng tư — ChumChumBakery',
  description: 'Chính sách quyền riêng tư của ứng dụng nội bộ ChumChumBakery',
};

const UPDATED = '28/12/2026';

export default async function PrivacyPolicyPage() {
  const company = await getCompanyInfo();
  const name = company.Name || 'CHUM CHUM BAKERY';
  const email = (process.env.PRIVACY_CONTACT_EMAIL || '').trim();

  return (
    <main className="min-h-screen bg-[#fdf6ec] text-[#1a0f07]">
      <div className="mx-auto max-w-3xl px-5 py-10 leading-relaxed">
        <h1 className="text-2xl font-bold">Chính sách quyền riêng tư</h1>
        <p className="mt-1 text-sm text-gray-600">Ứng dụng ChumChumBakery · Cập nhật ngày {UPDATED}</p>

        <Section title="1. Giới thiệu">
          <p>
            ChumChumBakery là ứng dụng NỘI BỘ của {name}, chỉ dành cho nhân viên đã được cửa hàng cấp tài khoản. Ứng dụng dùng
            để chấm công, nhận và làm công việc bếp, trả lời tin nhắn khách hàng và xem số liệu bán hàng. Ứng dụng không cho
            phép tự đăng ký tài khoản, không hiển thị quảng cáo và không bán dữ liệu cho bên thứ ba.
          </p>
        </Section>

        <Section title="2. Dữ liệu chúng tôi thu thập">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <b>Thông tin tài khoản</b>: tên đăng nhập, họ tên, vai trò, chức vụ; thông tin bạn tự cập nhật (số điện thoại,
              email, ngày sinh, địa chỉ, ảnh đại diện).
            </li>
            <li>
              <b>Vị trí chính xác</b> (dữ liệu cá nhân nhạy cảm): lấy khi bạn bấm chấm công, để xác nhận bạn đang ở cửa hàng.
              Nếu cửa hàng bật tính năng tự chấm công ra và bạn đã chấm vào mà chưa chấm ra, ứng dụng kiểm tra thêm vài lần
              quanh giờ hết ca để xác nhận bạn còn ở cửa hàng. Khi ứng dụng chạy nền, việc này chỉ thực hiện được nếu bạn chọn
              quyền vị trí &quot;Luôn luôn&quot;; bạn có thể đổi lại trong cài đặt điện thoại bất cứ lúc nào và tự chấm công ra
              như bình thường. Ngoài các thời điểm trên, ứng dụng không theo dõi vị trí của bạn.
            </li>
            <li>
              <b>Tên và mã Wi-Fi đang kết nối</b>: cùng các thời điểm với vị trí ở trên, để đối chiếu với Wi-Fi của cửa hàng.
            </li>
            <li>
              <b>Camera và ảnh</b>: ảnh selfie khi chấm công (nếu cửa hàng bật), quét mã QR chấm công, ảnh bạn chủ động chụp
              hoặc chọn từ thư viện để gửi kèm công việc, phiếu chi, đơn từ, tin nhắn khách hàng.
            </li>
            <li>
              <b>Dữ liệu công việc</b>: lượt chấm công, đơn từ (nghỉ phép, làm thêm...), công việc, bình luận, phiếu chi, phiếu
              lương của bạn.
            </li>
            <li>
              <b>Tin nhắn khách hàng</b>: nội dung hội thoại với khách qua các kênh của cửa hàng (Facebook, Zalo) mà bạn được
              phân quyền xem và trả lời.
            </li>
            <li>
              <b>Thông tin thiết bị</b>: mã nhận thông báo đẩy (Firebase Cloud Messaging) và một mã thiết bị ngẫu nhiên do ứng
              dụng tạo, để gửi thông báo và nhận biết thiết bị chấm công. Không thu thập danh bạ, tin nhắn SMS hay số IMEI.
            </li>
          </ul>
        </Section>

        <Section title="3. Mục đích sử dụng">
          <ul className="list-disc space-y-1 pl-5">
            <li>Xác thực đăng nhập và phân quyền theo vai trò.</li>
            <li>Ghi nhận giờ công, tính bảng công và bảng lương.</li>
            <li>Giao việc, theo dõi tiến độ, gửi ảnh sản phẩm cho khách hàng của cửa hàng.</li>
            <li>Gửi thông báo về công việc mới, tin nhắn khách hàng, kết quả duyệt đơn.</li>
          </ul>
        </Section>

        <Section title="4. Lưu trữ và bảo mật">
          <p>
            Dữ liệu được truyền qua kết nối mã hoá HTTPS và lưu trên máy chủ do cửa hàng quản lý. Mật khẩu được lưu dưới dạng
            băm, không lưu dạng đọc được. Phiếu lương yêu cầu nhập lại mật khẩu trước khi xem. Dữ liệu chỉ những người được phân
            quyền trong cửa hàng mới truy cập được.
          </p>
        </Section>

        <Section title="5. Chia sẻ dữ liệu">
          <p>Chúng tôi không bán hay chia sẻ dữ liệu cá nhân cho mục đích quảng cáo. Dữ liệu chỉ đi qua các dịch vụ cần để vận hành:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Google Firebase Cloud Messaging — gửi thông báo đẩy.</li>
            <li>Nhà cung cấp dịch vụ trí tuệ nhân tạo (AI), có thể đặt máy chủ ở nước ngoài — khi cửa hàng bật trợ lý AI, để soạn nháp câu trả lời khách và đọc tin xin nghỉ gửi cho bot của cửa hàng.</li>
            <li>Facebook Messenger, Zalo — gửi tin nhắn / ảnh cho khách hàng khi bạn trả lời hoặc hoàn thành công việc.</li>
          </ul>
        </Section>

        <Section title="6. Thời gian lưu và xoá dữ liệu">
          <p>
            Dữ liệu chấm công, lương và chứng từ được lưu theo yêu cầu quản lý lao động và kế toán của cửa hàng. Khi bạn nghỉ
            việc hoặc muốn xoá tài khoản, hãy liên hệ quản lý cửa hàng: tài khoản sẽ bị khoá hoặc xoá, ảnh đại diện và thông
            tin cá nhân tự khai được xoá; các chứng từ bắt buộc lưu theo pháp luật được giữ lại trong thời hạn quy định. Bạn có
            thể tự sửa thông tin cá nhân và gỡ ảnh đại diện trong mục Tài khoản của ứng dụng.
          </p>
        </Section>

        <Section title="7. Quyền của bạn">
          <p>
            Bạn có thể từ chối quyền vị trí, camera hoặc thông báo trong phần cài đặt của điện thoại; khi đó các chức năng tương
            ứng (chấm công bằng vị trí, chụp ảnh, nhận thông báo) sẽ không dùng được. Bạn có quyền yêu cầu xem, sửa hoặc xoá dữ
            liệu cá nhân của mình, rút lại sự đồng ý bằng cách liên hệ cửa hàng. Cửa hàng phản hồi trong 2 ngày làm việc; xử lý
            yêu cầu xem, sửa trong 10 ngày, rút lại đồng ý trong 15 ngày, xoá trong 20 ngày (dài hơn nếu cần phối hợp với bên
            thứ ba, theo quy định).
          </p>
        </Section>

        <Section title="8. Liên hệ">
          <p className="font-medium">{name}</p>
          {company.Address && <p>Địa chỉ: {company.Address}</p>}
          {company.Phone && <p>Điện thoại: {company.Phone}</p>}
          {email && (
            <p>
              Email: <a className="text-[#c8773a] underline" href={`mailto:${email}`}>{email}</a>
            </p>
          )}
        </Section>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
