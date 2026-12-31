# Chum Chum Bakery Constitution

Áp dụng cho web quản lý, app điện thoại (`mobile_tasks/`), app máy quầy (`desktop/pos/`) và các
công cụ Windows (`tools/`).

## Core Principles

### I. Số liệu đúng, một nguồn duy nhất

- Mỗi con số nghiệp vụ (tồn kho, công nợ, doanh thu, công, lương) PHẢI có đúng một nguồn tính.
  Màn hình mới PHẢI đọc từ nguồn đó, KHÔNG tự tính lại theo cách khác.
- Tồn và lô nguyên liệu PHẢI gom theo `ProductId`, KHÔNG theo tên. KHÔNG đọc cột cũ
  `Products.StockQty`.
- POS KHÔNG được ghi vào kho nguyên liệu. Kho thành phẩm (`FgMovements`) tách hẳn kho nguyên liệu.
- Thiếu dữ liệu thì hiện 0, trống hoặc báo lỗi. KHÔNG hiện số giả, KHÔNG đặt số tài khoản hay cấu
  hình dự phòng trong code.
- Kho chỉ được điều chỉnh khi có người xác nhận. Kết quả kiểm kê KHÔNG tự sửa kho.

Lý do: tiệm đã từng lệch tồn, mất phiếu công nợ và hiện số giả vì mỗi nơi tính một kiểu.

### II. Ghi dữ liệu an toàn, chạy lại không sai

- Thao tác có thể bị bấm hai lần hoặc chạy đồng thời (thanh toán, trừ kho, chốt ca, phát hành hóa
  đơn, gửi tin theo lịch) PHẢI chống trùng ở CSDL: `UPDATE ... WHERE <trạng thái cũ>` hoặc unique
  index.
- Nhiều lệnh ghi phụ thuộc nhau PHẢI nằm trong một transaction.
- Lệnh sửa PHẢI báo lỗi khi không trúng dòng nào. KHÔNG báo thành công giả.
- Việc phụ (thông báo đẩy, Zalo, hóa đơn điện tử, Trello) lỗi thì KHÔNG được làm hỏng việc chính,
  nhưng PHẢI để lại dấu vết lỗi.
- Thao tác tạo, sửa, xoá, duyệt PHẢI ghi AuditLog kèm đúng người thao tác. KHÔNG gỡ các lệnh ghi
  nhật ký đang có.

Lý do: lỗi trừ lô hai lần và lỗi lưu phiếu với `Id: 0` đều do thiếu các chốt chặn này.

### III. Máy chủ quyết định quyền và số tiền

- Quyền PHẢI được kiểm tra ở máy chủ. Ẩn nút trên giao diện KHÔNG được coi là phân quyền.
- Danh tính lấy từ phiên đăng nhập hoặc token, KHÔNG lấy từ dữ liệu máy khách gửi lên.
- Giá, tồn và tổng tiền PHẢI được máy chủ tính hoặc kiểm tra lại.
- Đường dẫn công khai mới PHẢI khai báo trong `src/middleware.ts` và có cách xác thực riêng (khoá,
  chữ ký) hoặc giới hạn tần suất.
- API đọc hội thoại chat PHẢI lọc theo tài khoản được phép. API lương PHẢI đi qua `requirePay`.
- Mật khẩu, khoá, chứng chỉ và `.env.local` KHÔNG được commit, KHÔNG được trả ra API.

Lý do: hệ thống giữ tiền, lương và dữ liệu cá nhân, một phần mở ra Internet.

### IV. AI và tự động hoá phải có người chốt

- AI chỉ được tạo bản nháp. KHÔNG tự gửi tin cho khách, tự lưu đơn hàng hay tự duyệt.
  Đơn từ nhân sự do bot tạo PHẢI ở trạng thái chờ duyệt.
- AI KHÔNG viết SQL. Hỏi đáp số liệu chỉ qua các hàm chỉ đọc đã khai báo.
- Mọi lời gọi AI PHẢI qua `callAI` để có hạn mức và nhật ký chi phí.
- Dữ liệu gửi cho AI hoặc bên thứ ba PHẢI ở mức tối thiểu, số điện thoại che theo cấu hình. Dịch vụ
  mới nhận dữ liệu khách PHẢI được bổ sung vào chính sách bảo mật.

Lý do: AI có thể sai, còn trách nhiệm với khách và với pháp luật thuộc về tiệm.

### V. Giao diện thống nhất, dễ dùng tại tiệm

- Chữ trên giao diện PHẢI là tiếng Việt, ngắn gọn. KHÔNG dùng emoji, KHÔNG dùng gradient.
- Trang quản lý PHẢI dùng `components/shared/ui` và `shared/controls`. Màn thao tác tại quầy PHẢI
  dùng `posUi`, vùng chạm từ 44px, dùng được ở 1024×768.
- Giữ bảng màu hiện có: nút chính nâu đậm, cam là điểm nhấn, xanh và đỏ chỉ dùng khi mang nghĩa.
- KHÔNG thêm thư viện giao diện mới.
- Ngày hiển thị dd/mm/yyyy và nhập bằng `DateInput`. Tiền hiển thị bằng `fmtVnd`, `fmtMoney` hoặc
  `fmtPrice`. Ô tìm kiếm danh sách dùng `SearchInput`.
- Lỗi PHẢI được báo cho người dùng. Mọi `startLoading()` PHẢI có `stopLoading()` trong `finally`.

Lý do: nhân viên dùng nhiều phân hệ mỗi ngày, mỗi màn một kiểu sẽ gây thao tác nhầm.

### VI. Không làm hỏng bản đang chạy

- Thay đổi CSDL PHẢI tương thích dữ liệu cũ: cột mới cho phép trống hoặc có mặc định, tự thêm một
  cách an toàn khi chạy lại.
- API PHẢI tiếp tục phục vụ bản app cũ đang cài. Trường mới là tuỳ chọn.
- Máy chủ PHẢI được deploy trước khi phát hành app phụ thuộc vào nó.
- Sửa quy trình sản xuất chỉ áp dụng cho việc tạo sau. Việc đang chạy giữ bản chụp các bước.
- Ngày phía máy khách KHÔNG lấy bằng `toISOString()`. PHẢI phân biệt cột giờ lưu UTC với cột lưu
  giờ Việt Nam (`GETDATE()`).

Lý do: tiệm bán hàng liên tục và app trên máy nhân viên không cập nhật cùng lúc.

### VII. Tham khảo trước, làm đơn giản

- Tính năng mới PHẢI tham khảo dự án mã nguồn mở chất lượng cùng bài toán trước khi thiết kế, rồi
  tóm tắt đã học gì, áp dụng gì, bỏ gì và vì sao. Không tìm được thì nói rõ. Sửa lỗi nhỏ, chỉnh
  giao diện, đổi chữ được miễn.
- KHÔNG chép code có giấy phép không tương thích. KHÔNG thêm thư viện chỉ vì dự án tham khảo dùng.
- PHẢI dùng lại hàm và thành phần sẵn có trước khi viết mới.
- Giữ chiều phụ thuộc: `lib/services` KHÔNG import `lib/users`, `lib/mobile`, `lib/hr`, `lib/pos`,
  `lib/stores`. `components/shared` KHÔNG import từ thư mục của một phân hệ.

Lý do: hệ thống nhiều phân hệ, người bảo trì ít.

### VIII. Kiểm thử là bắt buộc

- Quy tắc nghiệp vụ mới hoặc sửa (tính tiền, công, lương, kho, công nợ, trạng thái, quyền) PHẢI
  tách thành hàm thuần và có kiểm thử trong `tests/`.
- Sửa lỗi PHẢI kèm kiểm thử tái hiện lỗi đó.
- Kiểm thử hỏng hoặc còn lỗi kiểu TypeScript thì KHÔNG được deploy. KHÔNG bật lại
  `ignoreBuildErrors`, KHÔNG dùng `any` hay `@ts-ignore` để né lỗi.
- Phần không kiểm thử tự động được (giao diện, máy in, dịch vụ ngoài) PHẢI ghi rõ đã thử tay gì,
  chưa thử gì.

Lý do: lỗi tiền và lỗi kho chỉ lộ ra sau nhiều ngày bán, sửa dữ liệu tốn hơn nhiều so với kiểm thử.

## Ràng buộc kỹ thuật

- **Web**: Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS. Trạng thái dùng `useApp()`,
  không dùng Redux hay Zustand. Font lưu trong repo, không dùng `next/font/google`.
- **CSDL**: Microsoft SQL Server qua `mssql`, truy vấn PHẢI dùng tham số. Mức tương thích hiện tại
  không có `STRING_SPLIT` và `OPENJSON`.
- **Vận hành**: VPS, PM2 chạy MỘT tiến trình vì sự kiện realtime và các khoá tuần tự nằm trong bộ
  nhớ tiến trình.
- **API**: route đọc CSDL mà `GET` không dùng `req` PHẢI có `export const dynamic = 'force-dynamic'`.
- **App**: Flutter ở `mobile_tasks/`, Tauri 2 ở `desktop/pos/`. WinForms đã ngừng, không cần giữ
  tương thích.
- **Tệp tải lên**: lưu qua `saveUpload`, nằm ngoài thư mục app để không mất khi deploy.
- **Pháp lý**: trang thu thông tin khách PHẢI có ô đồng ý không tích sẵn và lưu bằng chứng đồng ý.

## Quy trình phát triển

1. Đặc tả nêu rõ ai dùng, quyền nào, và các trường hợp huỷ, hoàn tác, chạy trùng.
2. Kế hoạch PHẢI qua mục Constitution Check. Vi phạm có chủ đích PHẢI ghi lý do ở Complexity
   Tracking.
3. `tasks.md` PHẢI có việc kiểm thử theo nguyên tắc VIII, dù mẫu của Spec Kit ghi là tuỳ chọn.
4. Trước khi báo xong PHẢI chạy `npm run build` (gồm kiểm thử và kiểm tra kiểu) và đạt.
5. Thay đổi rủi ro PHẢI thử trên bản test trước bản thật. KHÔNG thử nghiệm trên CSDL thật.
6. Chỉ commit, push, deploy hoặc phát hành khi chủ dự án yêu cầu.
7. Quy ước hay bài học mới PHẢI được ghi vào `CLAUDE.md`. Sửa code xong chạy `graphify update .`.

## Governance

- Tài liệu này là chuẩn để xét đặc tả và kế hoạch của Spec Kit. `CLAUDE.md` là hướng dẫn chi tiết
  khi viết code. Hai bên mâu thuẫn thì dừng lại hỏi chủ dự án, rồi sửa cho khớp.
- Sửa đổi qua `/speckit-constitution`, nêu lý do và ảnh hưởng, có chủ dự án đồng ý.
- Đánh số phiên bản: MAJOR khi bỏ hoặc đổi nghĩa nguyên tắc, MINOR khi thêm nguyên tắc hoặc mục,
  PATCH khi chỉ sửa câu chữ.
- Mỗi kế hoạch và mỗi lần review PHẢI đối chiếu với các nguyên tắc trên. Phần cũ chưa đạt không bắt
  buộc sửa ngay, nhưng phần mới KHÔNG được làm lệch thêm.

**Version**: 1.1.0 | **Ratified**: 2026-12-31 | **Last Amended**: 2026-12-31
