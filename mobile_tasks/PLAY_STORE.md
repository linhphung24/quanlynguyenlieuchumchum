# Phát hành app ChumChumBakery lên Google Play

App: `mobile_tasks/` · package `com.chumchumbakery.chumchum_bep` · build bằng GitHub Actions (`.github/workflows/android.yml`).

Có 3 phần: **A. làm 1 lần trên Play Console** → **B. nối GitHub Actions với Play** → **C. mỗi lần phát hành**.

---

## A. Làm 1 lần trên Google Play Console

### A1. Tài khoản nhà phát triển (25 USD, 1 lần)
https://play.google.com/console/signup

| Loại | Điều kiện để lên **Production** (ai cũng tải được) |
|---|---|
| Cá nhân (tạo sau 11/2023) | Phải chạy **Closed testing ≥ 12 người thử liên tục 14 ngày** rồi mới xin được quyền Production — người thử dùng server riêng, xem [TEST_ENV.md](TEST_ENV.md) |
| Tổ chức | Cần số **D-U-N-S** của công ty (miễn phí, chờ vài ngày đến 2 tuần). Không bị luật 12 người |

**Khuyên dùng cho app nội bộ:** phát hành ở **Internal testing** (tối đa 100 người, KHÔNG cần Google duyệt, cài từ Play như app thường, tự cập nhật). Nhân viên nhận link mời → bấm "Tham gia" → cài. Đủ dùng cho tiệm, không vướng luật 12 người. Lên Production sau nếu cần.

### A2. Tạo app
Play Console → **Tạo ứng dụng**:
- Tên: `ChumChumBakery` · Ngôn ngữ mặc định: **Tiếng Việt – vi** · Ứng dụng · Miễn phí
- Tích các cam kết → Tạo

### A3. Play App Signing — CHỌN TRƯỚC KHI TẢI BẢN ĐẦU
Google giữ "khoá ký app"; mình chỉ ký bằng "khoá upload". Khoá hiện tại của tiệm:
`D:\source_code\chumchum-keys\chumchum-upload.jks` (SHA-256 `53:B3:3D:30:…:94:46`).

Các máy nhân viên **đang cài APK** ký bằng khoá này. Chọn 1 trong 2:

- **Cách 1 — đơn giản (khuyên dùng):** để Google tự tạo khoá ký app, dùng `chumchum-upload.jks` làm khoá upload.
  → Bản Play có chữ ký khác APK cũ: mỗi máy **gỡ app cũ 1 lần** rồi cài từ Play, sau đó đăng nhập lại (dữ liệu nằm trên server, không mất gì). Từ đó chỉ phát hành qua Play, ngừng gửi APK.
- **Cách 2 — không phải gỡ app:** Play App Signing → "Use a different key" → "Export and upload a key from Java keystore" → làm theo hướng dẫn công cụ **PEPK** để nộp chính `chumchum-upload.jks` làm khoá ký app. Bản Play cập nhật đè lên APK cũ được, và vẫn tự phát APK ngoài được. Đổi lại Google giữ bản sao khoá này.

### A4. Tải bản đầu tiên BẰNG TAY (API của Play không tải được cho app chưa có bản nào)
1. Lấy file `.aab`: chạy workflow **Android build** với track = `none` → tải artifact `chumchum-android-…` (hoặc build ở máy: `cd mobile_tasks; D:\flutter\bin\flutter build appbundle --release` → `build/app/outputs/bundle/release/app-release.aab`).
2. Play Console → **Kiểm thử → Kiểm thử nội bộ** → **Tạo bản phát hành** → tải `.aab` lên → Lưu → Xem lại → **Bắt đầu phát hành**.
3. Tab **Người kiểm thử** → tạo danh sách email (Gmail nhân viên) → copy **link tham gia** gửi nhân viên.

> Máy Windows báo `failed to strip debug symbols` khi build: cài **Android SDK Command-line Tools** (Android Studio → SDK Manager → SDK Tools). File `.aab` vẫn được tạo và ký đúng, chỉ to hơn.

### A5. Các mục bắt buộc (Bảng điều khiển → "Thiết lập ứng dụng")

**Chính sách quyền riêng tư:** `https://kho.chumchumbakery.com/chinh-sach-bao-mat`
(trang `src/app/chinh-sach-bao-mat/page.tsx`, công khai. Thông tin liên hệ lấy từ Thông tin công ty; muốn hiện email đặt env `PRIVACY_CONTACT_EMAIL`. Phải deploy web trước.)

**Quyền truy cập ứng dụng:** "Tất cả hoặc một số chức năng bị hạn chế" → thêm hướng dẫn:
- Tạo 1 tài khoản demo riêng (vd `playreview`, vai trò Nhân viên trực page + bật chấm công), KHÔNG dùng tài khoản thật.
- Ghi chú: "Ứng dụng nội bộ của tiệm bánh. Chấm công cần ở trong bán kính cửa hàng hoặc quét mã QR tại quầy nên người duyệt có thể không chấm công được; các màn hình còn lại dùng bình thường."

**Quảng cáo:** Không.

**Xếp hạng nội dung:** danh mục "Tiện ích, Năng suất, Giao tiếp hoặc Khác" → trả lời Không cho mọi câu bạo lực / tình dục / cờ bạc… Có "người dùng trao đổi với nhau" (chat với khách) → Có.

**Đối tượng mục tiêu:** 18 tuổi trở lên.

**Ứng dụng tin tức / Chính phủ / Tài chính / Sức khoẻ:** Không.

**An toàn dữ liệu (Data safety)** — khớp với trang chính sách:

| Loại dữ liệu | Thu thập | Chia sẻ | Mục đích | Bắt buộc |
|---|---|---|---|---|
| Vị trí chính xác | Có | Không | Chức năng ứng dụng (chấm công) | Không (có thể từ chối, dùng QR) |
| Tên, email, SĐT, địa chỉ (tự khai) | Có | Không | Quản lý tài khoản | Không |
| Ảnh | Có | Có* | Chức năng ứng dụng | Không |
| Tin nhắn trong ứng dụng | Có | Có* | Chức năng ứng dụng | Không |
| Mã thiết bị / mã khác | Có | Không | Chức năng ứng dụng, thông báo | Có |

\* Chia sẻ = ảnh / tin nhắn gửi cho khách qua Facebook / Zalo khi nhân viên chủ động gửi.
- Dữ liệu được mã hoá khi truyền: **Có**.
- Người dùng yêu cầu xoá dữ liệu được: **Có** (liên hệ cửa hàng). App không cho tự tạo tài khoản → không bắt buộc nút xoá tài khoản trong app.

**Quyền nhạy cảm:** app chỉ xin vị trí khi đang dùng (không chạy nền), camera, thông báo → KHÔNG cần tờ khai đặc biệt.

### A6. Trang thông tin trên cửa hàng (Store listing)
Cần trước khi lên Production (Internal testing chưa bắt buộc đủ).

- **Biểu tượng 512×512:** `mobile_tasks/store/icon-512.png`
- **Ảnh bìa 1024×500:** `mobile_tasks/store/feature-graphic-1024x500.png`
- **Ảnh chụp màn hình điện thoại:** ≥ 2 ảnh (tỉ lệ 9:16, cạnh ngắn ≥ 320px) — chụp trên máy thật: Dashboard, Nhân sự, Công việc bếp, Hộp thư (che SĐT / tên khách thật)
- **Mô tả ngắn** (≤ 80 ký tự):
  `Ứng dụng nội bộ Chum Chum Bakery: chấm công, công việc bếp, chat, bán hàng.`
- **Mô tả đầy đủ:**
  ```
  ChumChumBakery là ứng dụng nội bộ dành cho nhân viên Chum Chum Bakery.

  • Chấm công bằng vị trí, Wi-Fi cửa hàng hoặc mã QR tại quầy; xem bảng công, lịch làm, phiếu lương
  • Gửi đơn nghỉ phép, làm thêm giờ, công tác — quản lý duyệt ngay trên điện thoại
  • Nhận và làm công việc bếp theo quy trình, chụp ảnh bánh hoàn thành gửi khách
  • Gọi nguyên liệu từ kho, báo hủy hàng
  • Trả lời tin nhắn khách hàng từ Facebook, Zalo
  • Xem doanh thu ca bán hàng, duyệt hóa đơn điện tử

  Ứng dụng chỉ dùng được với tài khoản do cửa hàng cấp.
  ```
- **Danh mục:** Kinh doanh · Email liên hệ: email của tiệm

---

## B. Nối GitHub Actions với Google Play (1 lần)

### B1. Service account cho Play API
1. https://console.cloud.google.com → chọn project **chumchum-app** (project Firebase sẵn có).
2. **APIs & Services → Library** → bật **Google Play Android Developer API**.
3. **IAM & Admin → Service Accounts → Create**: tên `github-play-upload`, KHÔNG cần gán role → Done.
4. Mở service account → **Keys → Add key → JSON** → tải file về (giữ kín, không commit).
5. Play Console (cấp tài khoản, không phải trong app) → **Người dùng và quyền → Mời người dùng mới** → dán email service account (`…@chumchum-app.iam.gserviceaccount.com`) → tab **Quyền ứng dụng** → thêm ChumChumBakery, tích:
   - Xem thông tin ứng dụng
   - Phát hành lên kênh thử nghiệm
   - Phát hành ứng dụng lên kênh chính thức (nếu muốn CI đẩy Production)
   → Mời người dùng. (Có thể mất vài phút mới có hiệu lực.)

### B2. GitHub Secrets
Repo → Settings → Secrets and variables → Actions → New repository secret:

| Secret | Giá trị |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | base64 của `chumchum-upload.jks` (lệnh bên dưới) |
| `ANDROID_KEYSTORE_PASSWORD` | `storePassword` trong `README-KEYSTORE.txt` |
| `ANDROID_KEY_PASSWORD` | `keyPassword` (để trống nếu giống store password) |
| `ANDROID_KEY_ALIAS` | `keyAlias` |
| `PLAY_SERVICE_ACCOUNT_JSON` | dán TOÀN BỘ nội dung file JSON ở B1 |

PowerShell — copy base64 của keystore vào clipboard:
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('D:\source_code\chumchum-keys\chumchum-upload.jks')) | Set-Clipboard
```
Hoặc dùng `gh` (đứng trong thư mục repo):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('D:\source_code\chumchum-keys\chumchum-upload.jks')) | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set PLAY_SERVICE_ACCOUNT_JSON < D:\duong-dan\file-service-account.json
gh secret set ANDROID_KEYSTORE_PASSWORD
gh secret set ANDROID_KEY_ALIAS
```

---

## C. Mỗi lần phát hành

1. Tăng `version:` trong `mobile_tasks/pubspec.yaml` — **số sau dấu `+` phải lớn hơn mọi bản đã tải lên Play** (vd `2.9.0+22` → `2.9.1+23`).
2. Sửa ghi chú phát hành `mobile_tasks/whatsnew/whatsnew-vi` (≤ 500 ký tự, hiện ở mục "Có gì mới").
3. Commit + push. **Nếu app dùng API mới → deploy server trước.**
4. Phát hành, chọn 1:
   - Đẩy tag: `git tag android-v2.9.1; git push origin android-v2.9.1` → tự lên **internal**.
   - Hoặc tab **Actions → Android build → Run workflow** → chọn track (`internal` / `alpha` = closed testing / `beta` = open testing / `production`).
5. Lên Production: Play Console → Kiểm thử nội bộ → bản đó → **Nâng cấp lên kênh chính thức** (không cần build lại). Bản Production phải qua Google duyệt (vài giờ đến vài ngày).

### Lỗi thường gặp
| Lỗi | Cách xử lý |
|---|---|
| `Version code 22 has already been used` | Tăng số sau `+` trong pubspec, hoặc nhập ô `build_number` khi chạy tay |
| `Only releases with status draft may be created on draft app` | App chưa từng xuất bản → chạy tay với status = `draft`, rồi vào Console bấm phát hành |
| `The caller does not have permission` | Service account chưa được mời vào Play Console / chưa tích quyền phát hành / chờ vài phút |
| `Package not found` | Chưa tải bản đầu bằng tay (bước A4) |
| `You uploaded an APK or Android App Bundle that is signed with the wrong key` | Secret keystore không phải khoá upload đã đăng ký ở Play App Signing |
| Máy cài APK cũ không cập nhật từ Play | Chọn Cách 1 ở A3 → gỡ app cũ rồi cài lại từ Play |
