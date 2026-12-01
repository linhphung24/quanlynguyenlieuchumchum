# Build app iOS bằng GitHub Actions (không cần máy Mac)

Workflow: `.github/workflows/ios.yml` — chạy trên máy macOS của GitHub, ký bằng chứng chỉ lưu trong
GitHub Secrets, xuất `.ipa` và đẩy lên TestFlight. Mọi bước dưới đây làm được trên Windows
(Git Bash có sẵn `openssl`).

Bundle ID: `com.chumchumbakery.chumchumBep`. Giữ các file khoá trong
`D:\source_code\chumchum-keys\ios\` (NGOÀI repo, cùng chỗ keystore Android) và sao lưu.

## 1. Apple Developer — App ID

developer.apple.com → Certificates, Identifiers & Profiles → **Identifiers** → `+` → App IDs → App:
- Bundle ID (Explicit): `com.chumchumbakery.chumchumBep`
- Capabilities: tick **Push Notifications**

Ghi lại **Team ID** (góc trên phải trang Membership / Identifiers, 10 ký tự).

## 2. Chứng chỉ Apple Distribution (tạo bằng openssl trên Windows)

Mở Git Bash:

```bash
mkdir -p /d/source_code/chumchum-keys/ios && cd /d/source_code/chumchum-keys/ios
openssl genrsa -out ios_dist.key 2048
openssl req -new -key ios_dist.key -out ios_dist.csr -subj "/CN=Chum Chum Bakery/C=VN"
```

Certificates → `+` → **Apple Distribution** → tải lên `ios_dist.csr` → tải về `distribution.cer` vào cùng thư mục, rồi:

```bash
openssl x509 -inform DER -in distribution.cer -out distribution.pem
# Mã hoá kiểu cũ (3DES/SHA1) để keychain macOS đọc được
openssl pkcs12 -export -inkey ios_dist.key -in distribution.pem -out ios_dist.p12 \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -passout pass:DAT_MAT_KHAU_O_DAY
base64 -w0 ios_dist.p12 > ios_dist.p12.b64
```

MẤT `ios_dist.key` = phải tạo chứng chỉ mới (không mất app, chỉ phải làm lại bước 2–3).

## 3. Provisioning profile (App Store)

Profiles → `+` → **App Store Connect** → chọn App ID ở bước 1 → chọn chứng chỉ bước 2 → đặt tên
(vd `ChumChum AppStore`) → tải về, rồi:

```bash
base64 -w0 ChumChum_AppStore.mobileprovision > profile.b64
```

Lưu ý: bật thêm capability cho App ID sau này → phải tạo lại profile và cập nhật secret.

## 4. App Store Connect — tạo app + API key (để đẩy TestFlight)

- appstoreconnect.apple.com → Apps → `+` New App → iOS, tên "ChumChumBakery", Bundle ID ở bước 1, SKU tuỳ ý.
- Users and Access → **Integrations → App Store Connect API** → Team Keys → `+` → quyền **App Manager**
  → tải `AuthKey_XXXXXXXXXX.p8` (chỉ tải được 1 lần). Ghi **Key ID** và **Issuer ID**.

## 5. GitHub Secrets

github.com/linhphung24/quanlynguyenlieuchumchum → Settings → Secrets and variables → Actions → New repository secret:

| Secret | Giá trị |
|---|---|
| `IOS_TEAM_ID` | Team ID 10 ký tự |
| `IOS_DIST_CERT_P12_BASE64` | nội dung `ios_dist.p12.b64` |
| `IOS_DIST_CERT_PASSWORD` | mật khẩu đặt ở `-passout` |
| `IOS_PROVISION_PROFILE_BASE64` | nội dung `profile.b64` |
| `ASC_KEY_ID` | Key ID |
| `ASC_ISSUER_ID` | Issuer ID |
| `ASC_PRIVATE_KEY` | toàn bộ nội dung file `.p8` (cả dòng BEGIN/END) |

## 6. Chạy build

- Actions → **iOS build** → Run workflow (tick/bỏ "Đẩy lên TestFlight"), hoặc
- `git tag ios-v2.5.0 && git push origin ios-v2.5.0`

Build number = số lần chạy workflow (`github.run_number`) → luôn tăng, không trùng. Tên phiên bản lấy từ
`version:` trong `pubspec.yaml`. File `.ipa` tải ở mục Artifacts của lần chạy (giữ 14 ngày).

Repo private: phút macOS tính gấp 10 lần phút Linux (gói Free 2.000 phút ≈ 200 phút macOS/tháng,
mỗi lần build khoảng 15–25 phút).

## 7. Cài lên iPhone

App Store Connect → app → **TestFlight** → Internal Testing → thêm tài khoản Apple ID của nhân viên
(phải được mời vào App Store Connect, tối đa 100 người, không cần Apple duyệt). Nhân viên cài app
**TestFlight** → nhận app. Bản TestFlight hết hạn sau 90 ngày → build lại định kỳ, hoặc phát hành
App Store dạng Unlisted.

## 8. Thông báo đẩy (FCM) trên iOS — CHƯA cấu hình

Hiện `lib/firebase_options.dart` chưa có cấu hình iOS → app chạy bình thường nhưng KHÔNG nhận thông báo
(`push.dart` bắt lỗi và bỏ qua). Để bật:

1. Apple Developer → **Keys** → `+` → Apple Push Notifications service (APNs) → tải `.p8`, ghi Key ID.
2. Firebase console → project `chumchum-app` → Add app → iOS, Bundle ID `com.chumchumbakery.chumchumBep`
   → tải `GoogleService-Info.plist`.
3. Firebase → Project settings → Cloud Messaging → Apple app configuration → tải lên APNs key (Key ID + Team ID).
4. Bổ sung cấu hình `ios` vào `lib/firebase_options.dart` từ các giá trị trong `GoogleService-Info.plist`
   (`API_KEY`, `GOOGLE_APP_ID`, `GCM_SENDER_ID`, `PROJECT_ID`, `STORAGE_BUCKET`, `BUNDLE_ID`), hoặc chạy
   `flutterfire configure --platforms=android,ios`.

Project đã có sẵn: `Runner.entitlements` (`aps-environment = production`), `UIBackgroundModes: remote-notification`.
