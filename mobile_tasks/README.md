# Chum Chum (app gộp: Chat khách hàng · Giao việc bếp · Bán hàng)

Từ bản **2.0.0** app này là app DUY NHẤT trên điện thoại (trước là "Chum Chum Bếp"). Giữ package `com.chumchumbakery.chumchum_bep`
→ máy đã cài app Bếp chỉ cần cập nhật đè. App "Chum Chum Chat" (`../mobile/`) NGỪNG phát hành: cài app này rồi gỡ app Chat.

## Bản 2.0.0 — Dashboard
- Đăng nhập gửi `app: 'hub'` → server chỉ cần tài khoản có ≥ 1 phân hệ, trả `user.modules` (`chat` | `tasks` | `sales`).
  Server PHẢI deploy trước khi phát hành app (server cũ hiểu `hub` là app Chat → thợ bánh không đăng nhập được).
- Màn chính = Dashboard (`lib/ui/dashboard_screen.dart`, số liệu `GET /api/mobile/dashboard`): mỗi phân hệ 1 ô + "Việc bếp cần chú ý".
  Chỉ có 1 phân hệ → vào thẳng phân hệ đó (`lib/ui/hub_shell.dart`).
- Cấu trúc: `lib/` gốc = lõi + phân hệ Công việc (giữ nguyên code app Bếp); `lib/features/chat/` = code app Chat chuyển sang
  (`ChatScope.of(context)` → `ChatServices` trong `Session`); `lib/features/sales/` = Bán hàng (mới, chỉ xem): ca đang mở, lịch sử ca,
  báo cáo chốt ca (`/api/pos/shifts`, `/api/pos/reports/shift/:id`, quyền Xem `Menu_POSShifts`).
- Thông báo (`lib/push.dart`): 1 mã FCM đăng ký ở `/api/production/push/device` (nếu có Công việc) và `/api/chat/push/device` (nếu có Chat,
  chế độ all/mine ở Cài đặt). Bấm thông báo: `taskId` → chi tiết việc, `threadId` → hội thoại. Realtime chat (SSE) chạy khi app mở.
- Cài đặt chung (`lib/ui/settings_screen.dart`): tài khoản, thông báo, gửi thử, đăng xuất.

## Bản 2.1.0 — Bán hàng bước 2 (Quản lý / Kế toán / Thủ kho)
- Tab **Duyệt HĐĐT**: đơn POS cần duyệt hóa đơn công ty / phát hành lại, chọn nhiều đơn → Duyệt & phát hành; "Không xuất" kèm lý do.
- Bấm 1 đơn (ở tab duyệt hoặc báo cáo ca) → chi tiết đơn → **Sửa đơn**: hình thức thanh toán, tiền khách đưa, món, SL, CK %, lý do bắt buộc.

## Phân hệ Công việc (lịch sử app Chum Chum Bếp)

App Flutter riêng cho thợ bánh / quản lý. Gọi API `/api/production/tasks*` của server Next.js. Thiết kế tổng thể: `../docs/production-app-plan.md`.

## Chức năng (bản 1.0.0)
- Đăng nhập bằng tài khoản web, gửi `app: 'tasks'` → server yêu cầu quyền **Công việc sản xuất** (`Menu_ProductionTasks`), không cần quyền Chat.
- Tab **Cần làm**: nhóm Trễ hạn / Hôm nay / Ngày mai / Sắp tới / Chưa hẹn giờ, lọc Bánh đặt / Bánh lẻ / Của tôi. Tab **Đã xong**: 7 ngày gần nhất.
- Chi tiết việc: nội dung đơn (chữ trên bánh, phụ kiện, giờ nhận), **Nhận việc**, **Chụp ảnh & hoàn thành** (bắt buộc ≥ 1 ảnh, tối đa 10, thu nhỏ 1600px trên máy).
- Bánh đặt: hoàn thành → server tự gửi ảnh cho khách. Gửi lỗi → hiện cảnh báo + nút **Gửi lại cho khách**.
- Quản lý (admin/manager): nút **Giao việc** → lên **Đơn sỉ** (khách, SĐT, địa chỉ, món + SL + ĐVT, giờ trả, chọn nhanh "Mai 8h"...) hoặc **Bánh lẻ**; chọn **mức ưu tiên** Gấp / Cao / Bình thường / Thấp. Đổi ưu tiên ở màn chi tiết (bấm nhãn ưu tiên). Việc gấp viền đỏ, xếp đầu nhóm, thông báo ghi GẤP.
- Thông báo đẩy (bản 1.1.0): việc mới / được giao việc → thông báo; bấm vào mở đúng việc; đang mở app thì hiện banner + tải lại. Menu tài khoản có "Gửi thông báo thử". Đã đăng ký app Android `com.chumchumbakery.chumchum_bep` trong project Firebase `chumchum-app` (`flutterfire configure`), server dùng chung service account FCM với app Chat. Ngoài ra vẫn tự tải lại mỗi 60 giây khi app mở.

## Bảng theo cột (bản 1.3.0) — giống Trello "GATO HÀNG ĐẶT"
Hôm sau → Tại CH · hôm nay → Đi ship · hôm nay → Đang làm → Đã xong → CH đã nhận → Đã giao (7 ngày). Việc chưa làm có hạn sau hôm nay ở "Hôm sau"; hôm nay / trễ / chưa hẹn chia theo hình thức nhận. Thẻ "Đã xong" có nút **CH đã nhận** / **Đã giao khách**, thẻ "CH đã nhận" có nút **Đã giao khách** (quầy, trực page bấm được). Quản lý hoàn tác 1 bước ở màn chi tiết. "Lên việc" có thêm **Bánh đặt** (tạo đơn DHO + thẻ Trello như web).

## Thay Trello (bản 1.4.0)

- Mỗi việc có **checklist** (tích từng bước, vuốt trái để xoá), **ảnh mẫu** khách gửi, **bình luận** kèm ảnh và **nhật ký hoạt động** (ai nhận, ai làm xong, ai giao...).
- Bình luận mới báo thông báo cho người làm, người tạo và những người đã bình luận.
- Màn Lên việc: chọn người làm từ danh sách thợ, đính kèm ảnh mẫu.
- Trên máy tính: web → phân hệ Chat → **Công việc bếp** (bảng kéo thả, cùng dữ liệu với app).

## Build
```powershell
cd mobile_tasks
D:\flutter\bin\flutter pub get
D:\flutter\bin\flutter analyze
D:\flutter\bin\flutter build apk --release
copy build\app\outputs\flutter-apk\app-release.apk dist\chumchum-<version>.apk
```
- Tăng `version:` trong `pubspec.yaml` mỗi lần phát hành để cài đè được.
- Ký release: `android/key.properties` (gitignore) — dùng CHUNG keystore với app Chat (`D:\source_code\chumchum-keys\chumchum-upload.jks`). Không có file này thì bản release ký bằng khoá debug.
- `android/gradle.properties` có `kotlin.incremental=false` (lỗi cache Kotlin trên Windows khi project ổ D, pub cache ổ C).

## Tài khoản
Tạo tài khoản vai trò **Thợ bánh (bếp)** (`thobanh`) ở trang Tài khoản trên web. Bộ lọc "Của tôi" so theo tên hiển thị (Họ tên, nếu trống thì tên đăng nhập) — khi giao việc gõ đúng tên đó.
