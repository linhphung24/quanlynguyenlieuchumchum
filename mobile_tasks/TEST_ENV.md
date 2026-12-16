# Môi trường thử nghiệm `test.chumchumbakery.com` (cho 12 người thử trên Google Play)

Google Play bắt tài khoản nhà phát triển cá nhân chạy **Closed testing ≥ 12 người thử, liên tục 14 ngày** rồi mới xin được Production.
Người thử không phải nhân viên → cho họ dùng **server + CSDL riêng**, không đụng dữ liệu thật.

| | Bản thật | Bản thử nghiệm |
|---|---|---|
| Tên miền | kho.chumchumbakery.com | **test.chumchumbakery.com** |
| Thư mục / cổng / PM2 | `/var/www/chumchum-web` · 3005 · `chumchum-warehouse-web` | `/var/www/chumchum-test` · 3006 · `chumchum-test-web` |
| CSDL | ChumChumDB | **ChumChumDB_Test** (bản sao đã làm sạch) |
| Env | `.env.local` → `.env.production` | `/var/www/chumchum-secrets/chumchum-test.env` (chỉ nằm trên VPS) |
| Tệp tải lên | `/var/www/chumchum-uploads/chat` | `/var/www/chumchum-test-uploads/chat` |
| App | 1 bản chung (từ 2.14.0): app thử đăng nhập cả 2 server, tài khoản có ở đâu thì vào công ty đó | tài khoản test tự vào "Công ty ABC (thử nghiệm)" (env `APP_COMPANY_NAME`) |

## 1. DNS (làm 1 lần)
Nơi quản lý tên miền `chumchumbakery.com` → thêm bản ghi **A**: tên `test` → `103.163.214.101`. Chờ vài phút (kiểm tra: `nslookup test.chumchumbakery.com`).

## 2. Dựng server test (lần đầu)
Từ máy Windows, thư mục project:
```powershell
.\deploy_to_vps.ps1 -Target test -CreateDb
```
Script sẽ: build → upload → trên VPS tạo env test (khoá đăng nhập MỚI, trỏ `ChumChumDB_Test`) → **hỏi tài khoản + mật khẩu quản trị SQL Server (`sa`)** để sao lưu/khôi phục (login của app không có quyền này; mật khẩu không được lưu) → chép CSDL thật thành `ChumChumDB_Test` và làm sạch → chép ảnh → chạy PM2 cổng 3006 → Nginx + SSL.

DNS chưa có hiệu lực lúc chạy → SSL chưa cấp được; trỏ DNS xong chạy lại `.\deploy_to_vps.ps1 -Target test -SkipBuild`.

Cập nhật code bản test về sau: `.\deploy_to_vps.ps1 -Target test` (không đụng CSDL test).
Chép lại dữ liệu mới nhất từ bản thật (XOÁ dữ liệu test): `.\deploy_to_vps.ps1 -Target test -RecreateDb`.

### CSDL test được làm sạch những gì (`scripts/create_test_db.js`)
- Xoá tài khoản kênh chat (token Facebook / Zalo OA / phiên Zalo cá nhân), toàn bộ hội thoại + tin nhắn + danh bạ chat → server test **không nhắn được cho khách thật**
- Xoá thiết bị nhận thông báo đẩy + refresh token app → **không báo vào điện thoại nhân viên thật**
- Xoá Zalo bot cảnh báo tồn kho, Trello, khoá SMS ngân hàng; tắt hóa đơn điện tử, cửa hàng online, máy chấm công
- Ẩn danh khách hàng (tên/SĐT/email/địa chỉ), khách trên đơn chat, xoá tài khoản khách online
- Xoá CCCD / ngân hàng / lương nhân viên, bảng lương + phiếu lương; SĐT/email/ngày sinh của tài khoản
- Env test tắt thêm: Zalo cá nhân, lịch gửi Zalo, bộ phát hành HĐĐT; không có cấu hình MISA, không có crontab

Còn giữ: danh mục hàng, kho, phiếu nhập/xuất, menu bán, quy trình, công việc, **tài khoản nhân viên (mật khẩu như bản thật)**.

### Dữ liệu demo (`scripts/seed_test_demo.js`, đã chạy 09/12/2026)
Chạy SAU bước làm sạch: `node --env-file=.env.local scripts/create_test_db.js --scrub-only --target ChumChumDB_Test --apply` rồi
`node --env-file=.env.local scripts/seed_test_demo.js --db ChumChumDB_Test --apply` (1 transaction, lỗi = huỷ hết):
- Tên hàng → "<Danh mục> 0001" (Nguyên liệu 0001, Vật liệu 0001…), đồng bộ trên phiếu / lô / tồn đầu / định mức
- NCC → "Nhà cung cấp N"; khách → "Khách hàng 1…10" (SĐT 0900000001…)
- Xoá MỌI tài khoản cũ → `test1`…`test14`, mật khẩu chung `Test@2026`: test1 admin, test2 quản lý, test3 kế toán, test4 thủ kho,
  test5 bán hàng, test6 trực page, test7 thợ bánh, test8–14 quản lý. Đã bật chấm công + vào mọi tổ bếp
- Tên người thao tác cũ → "Test 1"; xoá nhật ký thao tác, bảng `Personnel`, bảng `*_Bak`

## 3. Tài khoản cho người thử
Đăng nhập web `https://test.chumchumbakery.com` bằng tài khoản admin (mật khẩu như bản thật) → Quản trị → Người dùng:
- Tạo 1 tài khoản / người thử (vd `tester01`…`tester12`), vai trò hạn chế (vd Nhân viên trực page / Thợ bánh), bật chấm công nếu muốn họ thử
- Tạo thêm `playreview` cho người duyệt của Google (khai ở Play Console → Quyền truy cập ứng dụng)
- Nên **khoá / đổi mật khẩu tài khoản nhân viên thật trong bản test** nếu người thử có thể đoán được

## 4. Build app bản thử nghiệm và đưa lên Closed testing
1. Tăng `version:` trong `mobile_tasks/pubspec.yaml` (versionCode phải lớn hơn mọi bản đã tải lên).
2. GitHub → Actions → **Android build** → Run workflow: **track = alpha** (Closed testing), status = completed. Từ 2.14.0 không còn chọn server — cùng 1 bản với bản thật, người thử đăng nhập tài khoản test là vào server test.
3. Play Console → Kiểm thử → **Kiểm thử kín (Closed testing)** → tab Người kiểm thử: thêm danh sách email Gmail của ≥ 12 người → gửi **link tham gia**. Mỗi người phải bấm tham gia + cài app từ Play, và **giữ app ≥ 14 ngày liên tục**.
4. Sau 14 ngày: Bảng điều khiển → **Đăng ký quyền truy cập bản phát hành công khai** (trả lời bảng câu hỏi về đợt thử).

### Lưu ý bản thật / bản test cùng 1 tên gói
- Bản Internal testing (nhân viên) build **server = prod**; bản Closed testing build **server = test**. Máy có cả 2 track sẽ nhận bản có versionCode cao hơn → nhân viên thật KHÔNG tham gia danh sách Closed testing.
- Người dùng vẫn đổi được server ở màn đăng nhập ("Đổi địa chỉ server").
- Khi lên Production: build lại **server = prod** với versionCode mới.
