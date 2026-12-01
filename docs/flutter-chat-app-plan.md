# Kế hoạch app điện thoại (Flutter) cho Chat đa kênh & CRM

> **Trạng thái (05/11/2026):** đã viết code giai đoạn 0 (token auth cho `/api/chat/*`, FCM, đăng ký thiết bị) và giai đoạn 1 (MVP trong `mobile/`). Chưa build / chạy trên máy thật — xem `mobile/README.md`.

> Phạm vi: app cho **nhân viên tiệm** trả lời tin nhắn Messenger / Zalo OA / Zalo cá nhân, xem hồ sơ khách và lên đơn trên điện thoại.
> Backend giữ nguyên Next.js + MSSQL hiện tại; app Flutter là một client mới gọi cùng API `/api/chat/*`.

## 0. Có cần làm app riêng ngay không?

Bản web hiện đã là PWA: cài được lên màn hình chính, có thông báo đẩy, giao diện điện thoại. Nên **cho nhân viên dùng PWA 2–4 tuần trước**, rồi mới đầu tư Flutter nếu gặp đúng những giới hạn mà chỉ app gốc giải quyết được:

| Nhu cầu | PWA hiện tại | Flutter |
|---|---|---|
| Thông báo khi đóng app | Android: tốt. iPhone: chỉ khi đã "Thêm vào MH chính", iOS 16.4+ | Ổn định trên cả 2 (FCM/APNs) |
| Âm báo riêng, kênh thông báo, nút trả lời nhanh trên thông báo | Hạn chế | Có |
| Gửi ảnh từ thư viện / camera | Có (input file) | Tốt hơn, nén ảnh trước khi gửi |
| Đăng lên App Store / CH Play | Không | Có (tốn phí tài khoản, duyệt app) |
| Chi phí bảo trì | 1 codebase | Thêm 1 codebase Dart |

Nếu PWA đủ dùng thì dừng ở đó. Nếu không, làm theo các giai đoạn dưới.

## 1. Việc bắt buộc ở backend trước khi làm app

### 1.1 Xác thực bằng token (ưu tiên cao nhất)
Hiện tại server **tin hoàn toàn vào header `x-user` / `x-user-role` do client gửi** (`src/lib/serverUtils.ts`). Ai biết URL đều có thể tự gửi `x-user-role: admin`. Với web nội bộ đã là rủi ro; app phát hành ra ngoài thì càng không chấp nhận được.

Đề xuất:
- `POST /api/auth/token` — nhận username/password, trả `accessToken` (JWT ký HS256, sống 15–60 phút) + `refreshToken` (lưu bảng `AuthRefreshTokens`, sống 30–90 ngày, thu hồi được khi đăng xuất / khoá tài khoản).
- `POST /api/auth/refresh`, `POST /api/auth/logout`.
- Hàm `requireUser(req)` dùng chung: đọc `Authorization: Bearer`, trả `{ user, role }` lấy từ token, **không** từ header tự khai. Áp dụng cho `/api/chat/*` trước, sau đó toàn bộ API.
- Web chuyển dần sang dùng cùng token (cookie httpOnly) để bỏ hẳn `x-user-role`.

### 1.2 Thông báo đẩy cho app gốc (FCM)
- Firebase project + FCM (Android) và APNs key (iOS, gửi qua FCM).
- Mở rộng `ChatPushSubscriptions`: thêm cột `Platform` (`web` | `fcm`) và `FcmToken`; `lib/chat/push.ts` gửi theo platform (FCM HTTP v1 với service account — gọi REST trực tiếp, không bắt buộc `firebase-admin`).
- Endpoint `POST /api/chat/push/device` `{ fcmToken, platform: 'android'|'ios', mode }` và `DELETE` khi đăng xuất.
- Payload giữ nguyên cấu trúc đang dùng cho web: `title`, `body`, `threadId`, `tag`.

### 1.3 Chuẩn hoá API cho client ngoài
- Viết tài liệu hợp đồng API (OpenAPI hoặc bảng markdown) cho các endpoint ở mục 4, kèm kiểu dữ liệu trả về.
- URL tệp đính kèm hiện là đường dẫn tương đối (`/api/chat/files/...`) → app ghép với base URL.
- Phân trang tin nhắn đã có (`before` / `after` / `limit`); thêm phân trang cho danh sách hội thoại (`beforeLastMessageAt`) thay vì `TOP 200`.

## 2. Kiến trúc app Flutter

```
chumchum_chat/
  lib/
    main.dart
    app/            router (go_router), theme (cam #c8773a, kem #fdf6ec)
    core/
      api/          Dio client, interceptor gắn Bearer + tự refresh token
      auth/         lưu token (flutter_secure_storage), trạng thái đăng nhập
      realtime/     SSE /api/chat/stream (tự kết nối lại), chỉ chạy khi app mở
      push/         firebase_messaging + flutter_local_notifications, mở đúng hội thoại khi bấm
    features/
      inbox/        danh sách hội thoại, bộ lọc kênh / tài khoản / chưa đọc
      thread/       màn hình chat, gửi văn bản / ảnh / tệp, câu trả lời mẫu
      customer/     hồ sơ khách, liên kết khách, điểm, thẻ
      orders/       tạo đơn từ hội thoại, danh sách đơn
      settings/     bật/tắt thông báo, chế độ "chỉ hội thoại của tôi", đăng xuất
    models/         Thread, Message, Contact, Customer, Order, ChatAccount (json_serializable)
```

Thư viện đề xuất (ít, phổ biến, dễ bảo trì): `dio`, `flutter_riverpod`, `go_router`, `flutter_secure_storage`, `firebase_core` + `firebase_messaging`, `flutter_local_notifications`, `cached_network_image`, `image_picker`, `file_picker`, `intl`, `json_serializable`. Lưu tạm offline (giai đoạn 3): `drift` hoặc `hive`.

Realtime:
- App đang mở: SSE `/api/chat/stream` (sự kiện chỉ chứa ID → tải lại như web). Có fallback làm mới 30 giây như web.
- App ở nền / đã đóng: chỉ dựa vào FCM. Không giữ kết nối nền (iOS sẽ chặn).

## 3. Lộ trình

| Giai đoạn | Nội dung | Ước lượng (1 dev) |
|---|---|---|
| 0. Backend | Token auth (1.1), FCM + đăng ký thiết bị (1.2), tài liệu API (1.3) | 1–1,5 tuần |
| 1. MVP | Đăng nhập; danh sách hội thoại + lọc kênh / tài khoản / chưa đọc / của tôi; màn hình chat (văn bản, ảnh, tệp, tải tin cũ); đánh dấu đọc, nhận xử lý, xong; nhãn "Gửi từ: tài khoản"; thông báo đẩy + bấm mở đúng hội thoại; badge số chưa đọc | 3–4 tuần |
| 2. Nghiệp vụ | Hồ sơ khách + liên kết khách; tạo đơn (form như `ChatOrderModal`, đổi điểm); danh sách đơn + đổi trạng thái; danh bạ + nhắn chủ động; câu trả lời mẫu đồng bộ server (hiện đang lưu localStorage) | 2–3 tuần |
| 3. Hoàn thiện & phát hành | Cache offline hội thoại gần nhất, nén ảnh trước khi gửi, xử lý mất mạng; Android: CH Play nội bộ (Internal testing); iOS: TestFlight → App Store; chính sách quyền riêng tư | 1–2 tuần + thời gian duyệt app |

Tổng: khoảng **7–10 tuần** cho 1 lập trình viên quen Flutter.

Chi phí cố định: tài khoản Apple Developer 99 USD/năm, Google Play 25 USD một lần. Firebase FCM miễn phí.

Phân phối gợi ý: app chỉ dùng nội bộ → Android cài qua Internal testing hoặc file APK; iOS dùng TestFlight (90 ngày/bản) hoặc Apple Business Manager (Custom App) để khỏi lên chợ công khai.

## 4. API app sẽ dùng (đã có sẵn)

| Chức năng | Endpoint |
|---|---|
| Tài khoản kênh (lọc theo tài khoản) | `GET /api/chat/accounts` |
| Danh sách hội thoại | `GET /api/chat/threads?channel=&accountId=&filter=unread\|mine\|done&search=&user=` |
| Tin nhắn | `GET /api/chat/threads/{id}?limit=&before=&after=` |
| Đọc / gán / xong | `PATCH /api/chat/threads/{id}` `{ read, assignTo, status }` |
| Gửi văn bản / tệp | `POST /api/chat/threads/{id}/send` (JSON `{text}` hoặc multipart `text` + `files`) |
| Danh bạ, mở hội thoại | `GET /api/chat/contacts`, `POST /api/chat/contacts/{id}` `{action:'open-thread'}` |
| Khách hàng | `GET /api/chat/customers`, `GET/PUT /api/chat/customers/{id}` |
| Đơn hàng | `GET/POST /api/chat/orders`, `PATCH/POST /api/chat/orders/{id}` |
| Realtime | `GET /api/chat/stream` (SSE) |
| Tệp đính kèm | `GET /api/chat/files/{id}` |

Cấu hình kênh (kết nối Facebook, Zalo OA, quét QR Zalo cá nhân, Trello) **giữ trên web** — chỉ quản lý làm, ít khi dùng, không cần đưa vào app.

## 5. Rủi ro

- **Xác thực theo header** (mục 1.1): phải xong trước khi phát hành app, nếu không coi như mở API cho bất kỳ ai.
- **Zalo cá nhân dùng thư viện không chính thức** (`zca-js`): Zalo có thể khoá số hoặc đổi giao thức; app chỉ hiển thị nên không làm rủi ro này tăng thêm, nhưng cần có phương án nếu kênh này ngừng.
- **Server 1 tiến trình** (PM2 1 instance, bus sự kiện trong RAM): đủ cho quy mô tiệm; nếu sau này chạy nhiều instance phải chuyển bus sang Redis / SQL.
- **Duyệt App Store**: app nội bộ có màn đăng nhập cần cung cấp tài khoản demo cho Apple; nên chọn TestFlight / Custom App để tránh.
- **Mạng di động chập chờn**: SSE dễ đứt — đã có tự kết nối lại + làm mới định kỳ; thông báo vẫn qua FCM.

## 6. Bước tiếp theo đề xuất

1. Cho nhân viên dùng PWA (Hộp thư → nút 🔔 bật thông báo; iPhone "Thêm vào MH chính") và ghi nhận vướng mắc trong 2–4 tuần.
2. Dù có làm Flutter hay không, làm ngay mục 1.1 (token auth) — đây là lỗ hổng của cả bản web.
3. Nếu quyết định làm app: chốt danh sách tính năng MVP ở giai đoạn 1, tạo Firebase project, rồi bắt đầu giai đoạn 0.
