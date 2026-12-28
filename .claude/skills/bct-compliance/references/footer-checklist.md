# Checklist Footer & Các Lỗi Hay Bị Trả Hồ Sơ

## 1. Thông tin bắt buộc tại Footer (mọi trang)
- [ ] **Tên đơn vị** đúng 100% theo Giấy CN ĐKKD (VD: `CÔNG TY TNHH THƯƠNG MẠI VÀ DỊCH VỤ ABC`).
- [ ] **Mã số doanh nghiệp / MST** (10 hoặc 13 số).
- [ ] **Ngày cấp lần đầu** (+ lần thay đổi gần nhất nếu có) & **Nơi cấp** (VD: *Phòng Đăng ký kinh doanh và Quản lý doanh nghiệp – Sở Tài chính tỉnh X*).
- [ ] **Địa chỉ trụ sở** khớp từng chữ với ĐKKD (kể cả dấu phẩy, "Lô 36-03, đường …").
- [ ] **Hotline & Email** hoạt động thực tế.
- [ ] **Người đại diện theo pháp luật** + chức danh.
- [ ] **8 đường dẫn chính sách** (HTTP 200, không `href="#"`): bảo mật · điều khoản giao dịch · vận chuyển/giao nhận · cung cấp dịch vụ, đổi trả & hoàn tiền · thanh toán · **giá** · **điều kiện cung cấp dịch vụ** · **giải quyết khiếu nại**.
- [ ] Đã kiểm tra trên **web thật bằng trình duyệt**, cả trang có footer HTML tĩnh (blog/landing) — xem `deploy-verify-pitfalls.md`.

## 2. Checkout
- [ ] Bước rà soát đơn trước khi tạo đơn/thanh toán.
- [ ] Checkbox (bắt buộc) đồng ý **Điều khoản giao dịch chung, Chính sách bảo mật, Chính sách đổi trả** có link mở tab mới.
- [ ] Giá VNĐ rõ ràng, số tiền QR khớp giá gói.

## 3. Bẫy hay bị chuyên viên trả hồ sơ
1. **Thiếu Ngày cấp & Nơi cấp ĐKKD ở footer** — chỉ ghi `MST: 0312345678`.
2. **Chỉ làm 5 chính sách theo mẫu cũ** — cổng hiện yêu cầu 8 mục (thêm *giải quyết khiếu nại*, *chính sách giá*, *điều kiện/hạn chế cung cấp*); thiếu là không bấm gửi được.
3. **Bán dịch vụ/sản phẩm số nhưng chính sách chỉ nói giao hàng vật lý** — phải có *phương thức cung cấp dịch vụ* và *chấm dứt dịch vụ & hoàn tiền*.
4. **Chính sách vận chuyển thiếu mục "phân định trách nhiệm logistics về chứng từ hàng hóa"**.
5. **Chính sách bảo mật thiếu 6 mục** (thời gian lưu trữ, người được tiếp cận, địa chỉ đơn vị quản lý, công cụ chỉnh sửa dữ liệu…).
6. **Gắn logo "Đã thông báo BCT" trước khi được duyệt.**
7. **Ngành hàng có điều kiện** thiếu giấy phép con (TPCN, mỹ phẩm, thiết bị y tế, giáo dục…); hoặc khai ngành không có trên ĐKKD.
8. **Thông tin web không khớp hồ sơ** (tên, địa chỉ, SĐT/email) — SĐT/email trên ĐKKD thường khác hotline web: khai đúng từng ô.
9. **Thiếu giấy tờ chứng minh tên miền.**
10. **Text mẫu / giá 0đ / link chính sách tiếng Anh / link 403-404.**
11. **"Giá đã gồm VAT"** viết sẵn trong chính sách giá mà doanh nghiệp thực tế cộng VAT riêng — luôn hỏi lại người dùng.
