# Làm lại giao diện Bán hàng tại quầy — phương án B

## Mục đích

Thu ngân tìm món và thu tiền nhanh hơn trên màn cảm ứng 1024×768. Hiện danh mục bị khuất phải vuốt ngang, giỏ hàng bị các ô ít dùng chiếm chỗ, chữ 9–11px khó đọc.

## Phạm vi

Làm: sơ đồ bàn (`PosTablesPage`), khung bán hàng (`PosOrderDrawer`), popup tiền mặt, popup chuyển khoản QR, chốt ca (`PosShiftsPage`), bộ nút cảm ứng `posUi.ts`.

Không làm: API, CSDL, cách tính tiền, trừ kho, luật mở ca, hóa đơn điện tử, bill in, màn hình khách, app điện thoại. Không thêm thư viện. Giữ bộ màu "Đậm & rõ".

Coi là hỏng nếu: quét mã chậm hoặc sai hơn trước, bán được khi hết hàng / chưa mở ca, hoặc thao tác thường dùng phải chạm nhiều hơn.

## Phương án đã xem xét

- A. Danh mục nằm ngang, xuống dòng: ô món rộng hơn, nhưng càng nhiều danh mục càng đẩy món xuống.
- **B. Danh mục thành cột dọc bên trái (đã chọn)**: luôn ở một chỗ, thấy nhiều nhóm cùng lúc; ô món hẹp hơn một chút.

## Thiết kế

### Khung bán hàng

Ba cột ở màn ≥ 768px: danh mục (khoảng 120px) · món · giỏ (22–26rem như hiện nay). Dưới 768px danh mục trở lại một hàng vuốt ngang, giỏ nằm dưới.

- **Danh mục:** nút cao ≥ 48px, tên dài xuống tối đa 2 dòng, cột tự cuộn. Mục đang chọn nền nâu đậm.
- **Một ô "Quét mã hoặc gõ tên món"** thay hai ô. Gõ tới đâu lọc tới đó, tìm không cần dấu, theo tên / mã / mã vạch, tìm trong mọi danh mục. Enter:
  - đúng mã món, mã vạch hoặc tem `U…` → xử lý như hiện nay rồi xoá ô;
  - không khớp mà là chuỗi máy quét bắn vào (các ký tự cách nhau < 150ms) → báo không tìm thấy, xoá ô;
  - chữ gõ tay → giữ kết quả lọc.
  - Ô còn chữ cũ mà quét tiếp: chỉ lấy chuỗi vừa quét, không ghép với chữ cũ.
  - Giữ F2, quét khi ô không được chọn, nút Camera. "Giữ tiêu điểm" chuyển vào "⋯".
- **Ô món:** bỏ khối hình giả và đường kẻ. Tên 14px, giá 16px đậm, "Còn N" / "Hết" ở góc dưới. Món trong giỏ có viền nâu đậm và số lượng. Hết hàng ghi rõ "Hết" và không bấm thêm được.
- **Đầu giỏ:** tên bàn, số lượng, nút "⋯", nút đóng. "⋯" gồm: Lưu đơn, In tạm tính, Đổi/gộp bàn, Màn hình phụ, Giữ tiêu điểm ô quét, Xoá hết món, Huỷ bàn (hai mục cuối màu đỏ, vẫn hỏi xác nhận). Đơn tại bàn vốn tự lưu nên đưa Lưu đơn vào đây không làm mất đơn; đơn mang về không tự lưu, giữ như hiện nay. Phím Esc đóng "⋯" trước, rồi mới đóng khung bán hàng.
- **Ba nút Khách · Ghi chú · Hóa đơn:** chạm mới mở phần nhập. Đã có dữ liệu thì nút đổi nền và hiện tên khách / nội dung / MST rút gọn. Khách đã chọn vẫn hiện một dòng điểm và nút dùng điểm.
- **Dòng món:** tên + thành tiền, rồi − số lượng +, Giảm giá, Ghi chú, Bỏ món. Giữ vùng chạm 44px.
- **Cuối giỏ:** dòng giảm giá chỉ hiện khi có. Tổng cộng 28px. Hai nút Tiền mặt / Chuyển khoản cao 56px (48px màn thấp), nâu đậm chữ trắng. Chưa mở ca: thông báo thay chỗ hai nút, kèm nút "Mở ca" sang trang chốt ca.

### Sơ đồ bàn

- Một hàng điều khiển: khu vực, lọc trạng thái kèm số bàn, "Bán mang về", "⋯" (màn hình phụ, cài đặt bàn), tải lại. Bỏ hàng số liệu trùng.
- Bàn trống: ô thấp, chỉ tên bàn và số chỗ. Bàn có khách: nền trắng viền nâu đậm, số tiền 20px, số món, tên khách. Giữ thứ tự bàn để nhân viên nhớ vị trí.

### Thanh toán và chốt ca

- Tiền mặt: số phải thu và tiền thừa là hai số lớn nhất; giữ mệnh giá nhanh và mở két.
- Chuyển khoản: QR và số tiền lên đầu, tài khoản thu gọn bên dưới, giữ tự nhận tiền và xác nhận tay.
- Chốt ca: nút chính nâu đậm, chữ nhỏ nhất 12px, tiêu đề cột viết thường, bỏ khoảng hở phía trên hàng số liệu. Giữ nguyên các bước và kiểm tra khi chốt.

### Chữ và màu

Chữ nhỏ nhất 12px. Số tiền dùng font của trang với chữ số đều cột (`tabular-nums`), bỏ font mono. Chữ trắng không đặt trên nền cam. Cam chỉ làm điểm nhấn. Sửa mọi chỗ "₫ đ" trong `src/components/pos`.

## Kiểm tra

- So ảnh trước / sau ở 1024×768, 1440×900 và 390×844 trên CSDL thử nghiệm.
- Thử: chọn danh mục, tìm không dấu, quét đúng / sai mã, quét khi ô còn chữ, thêm / bớt món, giảm giá, ghi chú, chọn khách, "⋯", mở popup tiền mặt và QR, chưa mở ca, hết hàng.
- `npx tsc --noEmit` không thêm lỗi mới, `npm run build`, `npm run test:e2e`.
- Chưa thử được ở đây: máy quét, máy in, két và màn cảm ứng thật.
