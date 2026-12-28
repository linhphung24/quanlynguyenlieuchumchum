# Bẫy khi triển khai & cách xác minh "đã lên web thật"

> Rút ra từ lần triển khai thực tế trên Hostinger (Vite MPA + trang tĩnh sửa tay trên server). Áp dụng cho mọi hosting có CDN.

## 1. Footer không chỉ có một nguồn
- Footer có thể được **JS chèn** (component/script dùng chung) **và** được **viết cứng trong HTML** ở nhiều trang (bài blog, landing cũ, trang copy tay). Sửa component chưa đủ.
- Trang chủ hoặc landing có thể dùng **entry JS khác** không chạy code footer → footer HTML tĩnh giữ nguyên.
- ⇒ Sau khi sửa, **quét toàn bộ HTML** đang chạy: mọi file có `<footer` phải chứa đủ link chính sách; trang không có `<footer` phải được JS chèn footer. Nếu cần, chèn **khối link tĩnh ngay trước `</footer>`** (với `style="display:inline"` cho thẻ `a` nếu CSS footer đặt `display:block`).

## 2. CDN / cache trình duyệt
- Hostinger CDN (`server: hcdn`) cache file tĩnh `max-age=604800` (7 ngày). Sửa file JS/CSS trên server **không** làm khách thấy ngay; HTML thường `max-age=0` nên vẫn mới.
- **Sai lầm đã mắc:** kiểm tra bằng URL có `?nocache=random` → tưởng đã lên, thực tế khách vẫn thấy bản cũ.
- Cách xử lý đúng:
  1. **Purge CDN** (Hostinger API, token của người dùng trong `.env`):
     `DELETE https://developers.hostinger.com/api/hosting/v1/accounts/{username}/websites/{domain}/cdn/purge` (header `Authorization: Bearer <token>`).
  2. **Đổi phiên bản URL** asset đã sửa (`file.js?v=bctYYMMDD`) trong mọi HTML **và** trong mọi chunk JS import file đó (lan truyền tới khi không còn file nào đổi) — giữ **cùng một URL** cho cùng một module để tránh ES module chạy 2 lần (nhân đôi pixel, JSON-LD).
     - Cloudflare: Dashboard → Caching → Purge Everything (hoặc API `POST /zones/{zone_id}/purge_cache`). Vercel/Netlify: deploy mới tự vô hiệu cache.
  3. Ưu tiên build mới với hash mới thay vì sửa file đã cache, khi có thể.

## 3. Quyền file sau khi upload từ Windows
- `scp -r` từ Windows có thể tạo thư mục quyền `drwx------` → web trả **403 Forbidden**. Luôn `chmod 755` thư mục và `chmod 644` file vừa tải lên, rồi kiểm tra HTTP 200.

## 4. Bản trên server mới hơn bản ở máy
- Người dùng có thể sửa trực tiếp trên server (HTML, checkout, landing). **Không ghi đè cả trang** bằng bản build local. Chỉ upload route mới + asset mới, còn trang đang chạy thì **vá có chủ đích** (chèn khối, thay chuỗi) bằng script có **sao lưu** trước (`leads/backup-bct-<ngày>/` hoặc tương đương).
- Ghi chú lại để lần build/deploy toàn bộ sau phải đồng bộ trước.

## 5. Xác minh bằng trình duyệt thật
Dùng `scripts/verify-footer.cjs` (Playwright, có thể dùng `channel: "msedge"`/`"chrome"` khi chưa tải Chromium):
- Mỗi trang mở trong **context mới**, URL **không** kèm tham số chống cache.
- Kiểm tra: số link chính sách trong `footer` (≥ 8), số khối JSON-LD tổ chức = 1 (không chạy module 2 lần), không có `pageerror`.
- Kiểm tra cả: trang chủ, landing khóa học, sản phẩm, blog (vài bài), checkout, tài khoản, đăng nhập, các trang chính sách.
- Chỉ báo người dùng "đã lên" khi script báo đạt trên **URL thường**.

## 6. CDN/WAF chặn trình duyệt tự động (403)
- Hostinger (và nhiều CDN) có thể bật chặn bot: trình duyệt tự động (Playwright) nhận **403** dù người thật vào vẫn bình thường.
- **Không** tìm cách vượt (đổi UA, giả lập, proxy…). Thay vào đó:
  - Xuất PDF từ file nguồn: `export-pdfs.cjs --local dist` (hoặc thư mục dự án).
  - Xác minh footer: `verify-footer.cjs` sẽ đánh dấu ⚠️ trang bị chặn (exit code 2) → nhờ người dùng mở tab ẩn danh/điện thoại kiểm tra và gửi ảnh chụp. Không tuyên bố "đã xác minh" cho trang bị chặn.
