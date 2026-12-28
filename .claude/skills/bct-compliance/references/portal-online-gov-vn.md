# Nộp hồ sơ Thông báo trên online.gov.vn — 8 mục tài liệu & các ô nhập liệu

> Rút ra từ lần nộp thực tế (12/2026). Cổng **không** chia theo "5 trang chính sách" như mẫu cũ, mà chia **8 mục tài liệu** + **7 ô văn bản**. Chuẩn bị theo đúng cấu trúc này ngay từ đầu.

## 1. Giấy tờ phải có trước khi khai
| Giấy tờ | Ghi chú |
| :--- | :--- |
| Giấy chứng nhận ĐKDN / ĐKHKD (bản ký số hoặc scan) | Lấy **ngày cấp lần đầu**, **lần thay đổi gần nhất**, **nơi cấp** (từ 2025 nhiều tỉnh là *Phòng ĐKKD và Quản lý doanh nghiệp – Sở Tài chính*, không còn *Sở KH&ĐT*). |
| Chứng nhận quyền sở hữu **tên miền** | Hóa đơn mua/gia hạn hoặc trang thông tin chủ thể tên miền tại nhà đăng ký → PDF. Nên để chủ thể là pháp nhân. |
| Tài khoản online.gov.vn (loại Thương nhân/Tổ chức) | Email kích hoạt phải là email được đọc thường xuyên — kết quả duyệt gửi về đây. |

## 2. Tám mục tài liệu đính kèm (đúng thứ tự trên cổng)
| STT | Tên mục trên cổng | Bắt buộc | Trang web tương ứng | Template |
| :---: | :--- | :---: | :--- | :--- |
| 1 | Chính sách bảo mật | * | `/chinh-sach-bao-mat` | `chinh-sach-bao-mat.md` |
| 2 | Phương thức tiếp nhận và giải quyết phản ánh, yêu cầu, khiếu nại | * | `/giai-quyet-khieu-nai` | `giai-quyet-khieu-nai.md` |
| 3 | Chính sách giá | * | `/chinh-sach-gia` | `chinh-sach-gia.md` |
| 4 | Chính sách về thanh toán | * | `/phuong-thuc-thanh-toan` | `phuong-thuc-thanh-toan.md` |
| 5 | Các điều kiện hoặc hạn chế trong việc cung cấp hàng hóa hoặc dịch vụ | * | `/dieu-kien-cung-cap-dich-vu` (+ `/dieu-khoan-giao-dich`) | `dieu-kien-cung-cap-dich-vu.md` |
| 6 | Chính sách giao hàng, đổi trả và hoàn tiền (hàng hóa) **hoặc** phương thức cung cấp dịch vụ, chính sách **chấm dứt dịch vụ** và hoàn tiền (dịch vụ) | * | `/chinh-sach-doi-tra` + `/chinh-sach-van-chuyen` | `chinh-sach-doi-tra.md`, `chinh-sach-van-chuyen.md` |
| 7 | Hình thức hỗ trợ trực tuyến | | (gộp trong khiếu nại / liên hệ) | `ho-tro-truc-tuyen.md` |
| 8 | Tài liệu khác | | `/dieu-khoan-giao-dich` | `dieu-khoan-giao-dich.md` |

⇒ Website cần **8 route** (5 cũ + `giai-quyet-khieu-nai`, `chinh-sach-gia`, `dieu-kien-cung-cap-dich-vu`). Mục 6 với **sản phẩm số / dịch vụ / khóa học** bắt buộc có phần *Phương thức cung cấp dịch vụ* và *Chấm dứt dịch vụ* — template đổi trả đã có sẵn Phần A/B/C.

Xuất 8 file PDF đúng tên/thứ tự bằng `scripts/export-pdfs.cjs` (có tiêu đề công ty + quốc hiệu + ô ký đóng dấu). Người dùng phải **ký, đóng dấu (hoặc ký số)** trước khi tải lên.

## 3. Các ô nhập liệu dạng văn bản trên cổng
Ngoài file, cổng có các ô textarea cùng tên với mục 1–7 (*Chính sách bảo mật, Phương thức tiếp nhận…, Chính sách giá, Chính sách về thanh toán, Các điều kiện hoặc hạn chế…, Chính sách giao hàng… / chấm dứt dịch vụ…, Hình thức hỗ trợ trực tuyến*). Mỗi ô dán **tóm tắt 4–8 câu + URL trang chi tiết**. Sinh nội dung theo `resources/noi-dung-dien-form.md` và lưu thành file `.txt` trong thư mục hồ sơ để người dùng copy.

Các ô khác:
- **Loại hàng hóa hoặc dịch vụ**: chọn đúng nhóm (VD bán AI agent/khóa học → *Dịch vụ Công nghệ thông tin*; thêm *Giáo dục – đào tạo* nếu có khóa học và ĐKKD có ngành này).
- **Ngôn ngữ**: Tiếng Việt.
- **Cam kết theo đúng quy định tại Nghị định** (bắt buộc): "*[TÊN PHÁP NHÂN] cam kết chịu trách nhiệm về tính chính xác của các thông tin cung cấp nêu trên cùng các tài liệu kèm theo và cam kết tuân thủ các quy định của pháp luật về thương mại điện tử và pháp luật có liên quan./.*"

## 4. Quy trình nộp
1. Đăng ký/đăng nhập online.gov.vn → **Thông báo website TMĐT bán hàng** (*nền tảng TMĐT kinh doanh trực tiếp*).
2. Khai thông tin doanh nghiệp **đúng theo ĐKKD** (SĐT/email trên ĐKKD có thể khác hotline website — ô doanh nghiệp điền theo ĐKKD, ô liên hệ website điền hotline đang hiển thị).
3. Điền 7 ô văn bản, tải 8 mục tài liệu + ĐKKD + giấy tờ tên miền → Gửi.
4. Hồ sơ chuyển **UBND cấp tỉnh** nơi đặt trụ sở. Phản hồi ~**03 ngày làm việc**; yêu cầu bổ sung có **60 ngày** để sửa.
5. Được duyệt → cổng cấp **mã nhúng** dạng `<a href="https://online.gov.vn/nen-tang/<id>"><img src="https://fileserver.online.gov.vn/uploads/Resources/iconxacnhan/DaThongBao.png" …></a>` → điền `bctApprovalUrl`, gắn **nguyên mã** vào footer **mọi trang** (component JS *và* footer HTML tĩnh), rồi purge CDN + đổi phiên bản asset và kiểm tra logo hiển thị, link mở đúng trang xác nhận. Chưa duyệt tuyệt đối không gắn logo.
6. Thay đổi thông tin/chính sách sau này → cập nhật trên cổng trong **20 ngày làm việc**.
