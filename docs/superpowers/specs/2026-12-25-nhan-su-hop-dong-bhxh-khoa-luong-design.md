# Nhân sự: khoá phần lương, hợp đồng, BHXH (đã duyệt 25/12/2026)

**Vì sao:** lương là dữ liệu riêng tư, cần nhập lại mật khẩu; tiệm chưa theo dõi được hạn hợp đồng và phải lập tờ khai BHXH bằng tay.

**Phương án đã chọn:** làm trong phân hệ Nhân sự hiện có, lập tờ khai để nộp qua phần mềm BHXH tiệm đang dùng.
Không chọn nộp thẳng cổng BHXH (cần chữ ký số + tích hợp nhà cung cấp I-VAN). Không chỉ che màn hình khi khoá lương vì dữ liệu vẫn lộ qua API.

## 1. Khoá lương
- Web: máy chủ chặn API lương; nhập mật khẩu tài khoản → mở 15 phút tính từ thao tác lương gần nhất. Popup có nút đóng = rời phần lương.
- App: rời màn Bảng lương hoặc chuyển sang app khác → nhập lại.
- Phạm vi: bảng lương, QR, lương trong hồ sơ, tổng lương ở Tổng quan, lương trong hợp đồng, trang BHXH.

## 2. Hợp đồng
- Nhiều hợp đồng + phụ lục / người, bản scan, gia hạn, chấm dứt, in A4.
- Chặn trùng thời gian (học từ Odoo); cảnh báo quá 2 lần có thời hạn, quá 36 tháng, thử việc quá 60 ngày.
- Nhắc 30 / 15 / 7 ngày và khi quá hạn qua app cho người có quyền Sửa Nhân sự; số đỏ ở menu web.

## 3. BHXH
- Sổ biến động (tăng / giảm / điều chỉnh) là nguồn duy nhất cho "ai đang đóng, mức nào". Hệ thống gợi ý, người dùng xác nhận.
- Số phải nộp theo tỷ lệ + mức trần sửa được.
- Tờ khai TK1-TS, TK3-TS, D02-LT (QĐ 366/QĐ-BHXH), 01B-HSB: lưu bản chụp, sửa khi còn nháp, theo dõi trạng thái, in + Excel.

**Ngoài phạm vi:** nộp điện tử, ký số, tính tiền lãi chậm đóng, tự tính trợ cấp ốm đau / thai sản.
**Chưa chắc:** bố cục mẫu lấy từ trang hướng dẫn, chưa đối chiếu bản gốc.
