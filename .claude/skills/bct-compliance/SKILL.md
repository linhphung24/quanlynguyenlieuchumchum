---
name: bct-compliance
description: >-
  Chuẩn hóa website thương mại điện tử Việt Nam theo Luật Thương mại điện tử và
  Nghị định 248/2026/NĐ-CP (hiệu lực 01/07/2026) rồi nộp hồ sơ Thông báo (Mẫu 01)
  hoặc Đăng ký (Mẫu 02 & Đề án 05) trên online.gov.vn. Dùng khi người dùng muốn:
  tạo đủ 8 trang chính sách theo 8 mục tài liệu của cổng online.gov.vn, chuẩn hóa
  footer thông tin pháp nhân, thêm ô đồng ý điều khoản ở checkout, xuất bộ PDF hồ
  sơ có ô ký đóng dấu, soạn nội dung dán vào các ô trên cổng, triển khai và xác
  minh trên web thật (CDN cache, footer tĩnh), rà soát lỗi hay bị trả hồ sơ, hoặc
  phân loại Thông báo vs Đăng ký.
---

# BCT Auto-Compliance Skill (Nghị định 248/2026/NĐ-CP)

Áp dụng cho **mọi dự án web** (Next.js, Vite, Astro, Nuxt, WordPress, HTML tĩnh…). Bộ skill đã được kiểm chứng qua một lần nộp thực tế (12/2026) — làm theo đúng thứ tự dưới đây để không phải làm lại.

## Tài nguyên
| Loại | File |
| :--- | :--- |
| Phân loại thủ tục & thời hạn | [compliance-matrix.md](./references/compliance-matrix.md) |
| **Cổng online.gov.vn: 8 mục tài liệu, 7 ô văn bản, quy trình nộp** | [portal-online-gov-vn.md](./references/portal-online-gov-vn.md) |
| Checklist footer, checkout & lỗi hay bị trả hồ sơ | [footer-checklist.md](./references/footer-checklist.md) |
| **Bẫy triển khai & cách xác minh trên web thật** | [deploy-verify-pitfalls.md](./references/deploy-verify-pitfalls.md) |
| Cấu hình pháp nhân mẫu | [bct-config.example.json](./resources/bct-config.example.json) |
| Footer React/Tailwind (8 link) | [footer-bct.tsx](./resources/footer-bct.tsx) |
| 8 mẫu chính sách + hỗ trợ trực tuyến | `resources/chinh-sach-bao-mat.md`, `giai-quyet-khieu-nai.md`, `chinh-sach-gia.md`, `phuong-thuc-thanh-toan.md`, `dieu-kien-cung-cap-dich-vu.md`, `chinh-sach-doi-tra.md` (cung cấp dịch vụ + chấm dứt + hoàn tiền), `chinh-sach-van-chuyen.md`, `dieu-khoan-giao-dich.md`, `ho-tro-truc-tuyen.md` |
| Nội dung dán vào ô trên cổng | [noi-dung-dien-form.md](./resources/noi-dung-dien-form.md) |
| Xuất 8 PDF hồ sơ | `scripts/export-pdfs.cjs` |
| Xác minh footer trên web thật | `scripts/verify-footer.cjs` |

## Quy trình 7 bước

### 1. Khảo sát & phân loại
- Nhận diện framework, router, cách footer được render (**component/JS chèn** hay **HTML tĩnh** ở từng trang — thường là cả hai). Ghi chú nếu bản trên server mới hơn bản ở máy.
- Phân loại theo [compliance-matrix.md](./references/compliance-matrix.md): Miễn trừ / **Thông báo (Mẫu 01, UBND cấp tỉnh)** / Đăng ký (Mẫu 02 + Đề án 05, Bộ Công Thương).
- Xác định **loại sản phẩm**: hàng hóa vật lý, **sản phẩm số**, **dịch vụ/khóa học** hay hỗn hợp — quyết định nội dung mục 6 (giao hàng vs cung cấp/chấm dứt dịch vụ).

### 2. Thu thập thông tin pháp nhân → `bct-config.json`
- Xin **bản Giấy CN ĐKKD** (PDF/ảnh) và đọc trực tiếp: tên, MST, **ngày cấp lần đầu**, **lần thay đổi gần nhất**, **nơi cấp** (từ 2025 thường là *Phòng ĐKKD và Quản lý doanh nghiệp – Sở Tài chính tỉnh X*), địa chỉ (chép đúng từng dấu phẩy), người đại diện + chức danh, SĐT/email trên ĐKKD.
- Hỏi thêm: hotline/email hỗ trợ (có thể khác ĐKKD), giờ làm việc, phương thức thanh toán + tài khoản ngân hàng, **giá đã gồm VAT hay chưa**, thời hạn đổi trả/hoàn tiền.
- Không bịa; thiếu thì gắn `[CẦN ĐIỀN]` và hỏi.

### 3. Tạo 8 trang chính sách (HTTP 200)
Theo đúng 8 mục của cổng (bảng chi tiết trong [portal-online-gov-vn.md](./references/portal-online-gov-vn.md)):
`/chinh-sach-bao-mat` · `/giai-quyet-khieu-nai` · `/chinh-sach-gia` · `/phuong-thuc-thanh-toan` · `/dieu-kien-cung-cap-dich-vu` · `/chinh-sach-doi-tra` · `/chinh-sach-van-chuyen` · `/dieu-khoan-giao-dich`
- Điền mẫu từ `resources/`, thay toàn bộ `{{...}}`, xóa comment `<!-- AI: ... -->`.
- Sản phẩm số/dịch vụ: giữ Phần A (phương thức cung cấp) & Phần B (chấm dứt dịch vụ) của trang đổi trả; chính sách vận chuyển nêu rõ bàn giao điện tử nhưng **vẫn giữ mục phân định trách nhiệm logistics về chứng từ**.
- Chính sách giá: lấy **giá thật** từ mã nguồn/CSDL; câu VAT theo xác nhận của người dùng.
- Livestream bán hàng → thêm `/quy-che-livestream`.

### 4. Footer toàn trang + checkout
- Footer mọi trang: tên pháp nhân, MST, ngày cấp (+ thay đổi gần nhất), nơi cấp, người đại diện, trụ sở, hotline, email, **8 link chính sách** (tham chiếu [footer-bct.tsx](./resources/footer-bct.tsx)).
- **Sửa cả footer HTML tĩnh** (blog, landing, trang copy tay) chứ không chỉ component — xem [deploy-verify-pitfalls.md](./references/deploy-verify-pitfalls.md) §1.
- Checkout: checkbox bắt buộc đồng ý Điều khoản giao dịch chung, Chính sách bảo mật, Chính sách đổi trả (link mở tab mới) trước nút tạo đơn/thanh toán.
- Không gắn logo BCT khi chưa có URL xác thực trên `online.gov.vn`.

### 5. Build, triển khai, xác minh trên web thật
- Chạy build/typecheck. Triển khai theo cách dự án đang dùng (tìm trong `.env*`, script, README; hỏi nếu không rõ). **Không ghi đè trang đang chạy** bằng bản local cũ hơn — chỉ thêm route mới và vá có sao lưu.
- Sau upload: kiểm tra quyền file (403), **purge CDN**, đổi phiên bản URL asset đã sửa.
- Chạy `node <skill>/scripts/verify-footer.cjs --base https://tenmien --sitemap [--channel msedge]`. Chỉ báo "đã lên" khi đạt trên URL thường. Trang bị CDN/WAF chặn trình duyệt tự động (⚠️ 403) → **không vượt chặn**, nhờ người dùng kiểm tra tay.

### 6. Xuất hồ sơ nộp
- `node <skill>/scripts/export-pdfs.cjs --config bct-config.json --base https://tenmien --out ho-so-bct [--local dist] [--channel msedge]` → `00-Bang-thong-tin-ke-khai.pdf` + `01…08` đúng thứ tự 8 mục trên cổng (có quốc hiệu, ô ký đóng dấu).
- Sinh `ho-so-bct/noi-dung-dien-form.txt` từ [noi-dung-dien-form.md](./resources/noi-dung-dien-form.md) và hiển thị trong chat dạng code block để copy vào 7 ô văn bản + ô cam kết.
- Chép kèm ĐKKD vào thư mục; nhắc chuẩn bị **giấy tờ tên miền**. Thêm `ho-so-bct/` vào `.gitignore`.

### 7. Hướng dẫn nộp & bàn giao
- Hướng dẫn từng bước theo [portal-online-gov-vn.md](./references/portal-online-gov-vn.md) §4 (đăng ký tài khoản, chọn loại hàng/ngôn ngữ, dán ô, tải 8 file, gửi).
- Báo cáo: diện thủ tục, 8 route + trạng thái xác minh, file hồ sơ, mục còn `[CẦN ĐIỀN]`, các điểm cần người dùng xác nhận (VAT, SĐT/email khai theo ĐKKD), ký/đóng dấu trước khi tải lên.
- Nhắc mốc: `03 ngày LV` phản hồi, `60 ngày` bổ sung, `20 ngày LV` báo thay đổi; được duyệt → gửi mã nhúng logo để gắn footer.
