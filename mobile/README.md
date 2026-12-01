> **NGỪNG PHÁT HÀNH (30/11/2026):** chức năng Chat đã chuyển vào app gộp "Chum Chum" ở `../mobile_tasks/` (`lib/features/chat/`). Thư mục này giữ để tham khảo, sửa Chat thì sửa ở app gộp.

# Chum Chum Chat — app điện thoại (Flutter)

App cho nhân viên trả lời tin nhắn Messenger / Zalo OA / Zalo cá nhân trên điện thoại. Dùng chung server Next.js (API `/api/chat/*`).

**Đã có (MVP):** đăng nhập bằng tài khoản phần mềm; hộp thư lọc theo kênh / tài khoản / chưa đọc / của tôi / đã xong, tìm kiếm; hội thoại: tải tin cũ khi cuộn lên, gửi chữ, gửi ảnh (thư viện / chụp), xem ảnh, mở tệp; nhận xử lý, đánh dấu xong; nhãn "Gửi từ: <tài khoản>" khi có nhiều tài khoản; realtime khi app mở; thông báo đẩy khi app ở nền / đã đóng, bấm vào mở đúng hội thoại.

**Chưa có (giai đoạn 2):** hồ sơ khách + liên kết khách, tạo đơn, danh sách đơn, danh bạ / nhắn chủ động, câu trả lời mẫu, gửi tệp không phải ảnh.

## 1. Cấu hình server (làm 1 lần)

Thêm vào `.env.local` (script deploy chép thành `.env.production`), rồi deploy lại:

```env
# Bắt buộc — khoá ký token đăng nhập app (≥ 32 ký tự, giữ bí mật, đổi = mọi điện thoại phải đăng nhập lại)
AUTH_JWT_SECRET=
# Tuỳ chọn — để gửi thông báo tới app (xem mục 2)
FCM_SERVICE_ACCOUNT_FILE=/var/www/chumchum-secrets/firebase-service-account.json
```

Sinh khoá: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

Đặt file service account **ngoài** thư mục app (deploy xoá sạch `/var/www/chumchum-web`).

Bảng `AuthRefreshTokens` và cột `ChatPushSubscriptions.Platform` tự tạo ở lần dùng đầu.

## 2. Firebase (thông báo đẩy)

1. Tạo project tại https://console.firebase.google.com
2. Thêm app Android, package `com.chumchumbakery.chumchum_chat`; thêm app iOS, bundle id giống vậy (hoặc theo bundle id bạn chọn ở bước 3).
3. iOS: Apple Developer → Keys → tạo **APNs Auth Key** (.p8) → Firebase → Project settings → Cloud Messaging → tải key lên.
4. Project settings → Service accounts → **Generate new private key** → đưa file JSON lên VPS theo đường dẫn `FCM_SERVICE_ACCOUNT_FILE`.

Không cấu hình Firebase thì app vẫn chạy, chỉ không có thông báo khi app đóng.

## 3. Dựng project Flutter

Cần Flutter 3.24+ (Dart 3.4+). Trong thư mục `mobile/`:

```bash
# Sinh thư mục android/ ios/ (giữ nguyên lib/ và pubspec.yaml đã có)
flutter create . --org com.chumchumbakery --project-name chumchum_chat --platforms android,ios
flutter pub get

# Gắn Firebase: tạo google-services.json (Android) + GoogleService-Info.plist (iOS) và plugin Gradle
dart pub global activate flutterfire_cli
flutterfire configure
# App gọi Firebase.initializeApp() không truyền options → đọc file native ở trên; file lib/firebase_options.dart sinh ra không cần dùng.

flutter analyze   # code được viết khi máy chưa có Flutter — chạy bước này đầu tiên và sửa nếu báo lỗi
flutter run
```

Đã làm sẵn (11/2026, Flutter 3.47.2): `flutter create`, quyền INTERNET trong `AndroidManifest.xml`, mô tả quyền ảnh/camera + `remote-notification` trong `ios/Runner/Info.plist`, tên app "Chum Chum Chat". `flutter analyze` sạch, `flutter test` qua.

Còn phải làm:
- `flutterfire configure --project=chumchum-app` (cần `firebase login`) để có `google-services.json` / `GoogleService-Info.plist`.
- `android/app/build.gradle.kts`: nếu Firebase báo lỗi minSdk thì đặt `minSdk = 23`.
- Xcode → Runner → Signing & Capabilities: thêm **Push Notifications** (và kiểm tra Background Modes → Remote notifications).

Địa chỉ server mặc định ở `lib/config.dart` (`kDefaultServerUrl`), đổi được ở màn đăng nhập ("Đổi địa chỉ server").

## 4. Phát hành nội bộ

- Android: `flutter build apk --release` rồi gửi file APK, hoặc CH Play → Internal testing.
- iOS: `flutter build ipa` → TestFlight (cần tài khoản Apple Developer).

## Cấu trúc

```
lib/
  main.dart            MaterialApp, chuyển giữa Đăng nhập ↔ Hộp thư theo Session
  app_services.dart    Session + realtime + push dùng chung (AppScope)
  config.dart          server mặc định, màu thương hiệu
  models.dart          ChatThread, ChatMessage, ChatAccount (JSON PascalCase từ MSSQL)
  api/api_client.dart  Dio + Bearer token, 401 token_invalid → tự đổi refresh token rồi gửi lại
  services/
    session.dart       đăng nhập / đăng xuất (thu hồi refresh token + gỡ thiết bị)
    realtime.dart      SSE /api/chat/stream, tự nối lại, dừng khi app ở nền
    push.dart          FCM: đăng ký thiết bị, banner khi app mở, bấm thông báo mở hội thoại
  ui/                  login, home_shell, inbox, thread, settings, widgets
```

## API phía server dành cho app

| Endpoint | Ghi chú |
|---|---|
| `POST /api/auth/token` | `{ username, password, deviceName }` → `accessToken` (1 giờ) + `refreshToken` (60 ngày). Chỉ tài khoản có quyền Chat |
| `POST /api/auth/refresh` | `{ refreshToken }` → cặp token mới, token cũ bị thu hồi |
| `POST /api/auth/logout` | `{ refreshToken }` |
| `/api/chat/*` | Gửi `Authorization: Bearer <accessToken>`. `src/middleware.ts` xác thực và ghi đè `x-user` / `x-user-role` theo token |
| `POST/DELETE/GET /api/chat/push/device` | Đăng ký / gỡ / xem thiết bị FCM; `{ action: 'test', token }` gửi thử |
