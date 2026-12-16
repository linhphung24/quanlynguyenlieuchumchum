# ChumChum POS — app bán hàng Windows (Tauri 2)

App bọc trang POS trên web (`https://kho.chumchumbakery.com/?tab=pos-tables`) thành chương trình Windows chạy ổn định trên máy quầy 2 màn hình, cộng thêm:

- **In thẳng** bill K80/K57 và tem mã vạch, không hiện hộp thoại in (WebView2 in im lặng, hoặc gửi lệnh TSPL thẳng ra máy tem).
- **Mở két tiền** (lệnh ESC p qua máy in bill) khi thu tiền mặt.
- **Màn hình khách** tự mở toàn màn hình ở màn 2.
- **Chạy liên tục**: tự khởi động cùng Windows, chế độ kiosk, tự mở lại khi app bị lỗi / treo (watchdog), tự tải lại trang khi web không phản hồi.
- **Bán offline khi mất mạng**: bán mang về, tiền mặt, lưu trên máy, tự gửi lên server khi có mạng lại.

## Cài đặt trên máy POS

1. Lấy bộ cài `ChumChum POS_x.y.z_x64-setup.exe` (GitHub → Actions → "POS desktop (Windows)" → artifact `ChumChumPOS-setup`).
2. Chạy bộ cài (cần quyền admin, cài cho mọi tài khoản). Máy chưa có WebView2 thì bộ cài tự cài.
3. Mở app → đăng nhập POS như trên web → mở ca.
4. Bấm **Ctrl + Alt + S** (hoặc biểu tượng ở khay hệ thống → Cài đặt) để chọn máy in, két, màn khách.

## Cài đặt (Ctrl + Alt + S)

| Tab | Nội dung |
|---|---|
| Chung | Địa chỉ server, trang mở đầu, kiosk, tự khởi động cùng Windows, mã PIN (khoá cài đặt + thoát app) |
| In bill & két | Máy in bill (trống = máy mặc định), số liên, mở két khi thu tiền mặt, máy in nối két, in thử, mở két thử |
| In tem | Máy in tem, cách in (TSPL thẳng / qua driver), khe hở, độ đậm, tốc độ, đảo đen trắng, in tem thử |
| Màn hình khách | Bật/tắt, chọn màn hình |
| Bán offline | Tự in bill khi bán offline, số đơn chờ gửi, lần đồng bộ gần nhất |

Cấu hình lưu ở `%APPDATA%\com.chumchumbakery.pos\config.json`. Dữ liệu offline ở `%LOCALAPPDATA%\com.chumchumbakery.pos\offline\`.

Thoát app: Cài đặt → Thoát (nhập PIN nếu đã đặt). Đóng cửa sổ chính chỉ mở Cài đặt, không thoát.

## Bán offline

- App kiểm tra mạng mỗi 10 giây. Mất mạng → trang POS hiện băng đỏ "Chuyển sang bán offline" (hoặc khay hệ thống → Bán offline). Khởi động khi không có mạng mà đã có dữ liệu → vào thẳng màn offline.
- Dữ liệu cho offline (menu, giá, tồn kho thành phẩm, mẫu bill, ca đang mở) tự tải về mỗi 5 phút khi online.
- Màn offline: chọn món / quét mã → Thu tiền mặt → lưu đơn trên máy, mở két, in bill, màn khách hiện cảm ơn. Đơn hiện mã `OFF-YYYYMMDD-<máy><số>`. Huỷ được đơn chưa gửi (bắt buộc lý do).
- Có mạng lại: màn offline tự quay về web khi đang rảnh (10 giây); app gửi đơn chờ lên `POST /api/pos/offline-orders` mỗi 60 giây. Server chống trùng theo `OfflineId` → gửi lại nhiều lần không tạo đơn trùng. Đơn gắn vào ca chứa giờ thanh toán (ca đã chốt thì tính lại doanh thu ca), trừ kho thành phẩm, tự xuất hóa đơn bán lẻ như đơn thường.
- Giới hạn: chỉ bán mang về + tiền mặt; không tích điểm khách, không chuyển khoản QR, không in tem.

## Build

Máy dev cần Node 20 + Rust. Không có Visual Studio Build Tools thì dùng toolchain GNU + MinGW (WinLibs):

```bash
rustup default stable-x86_64-pc-windows-gnu
export PATH="$HOME/.cargo/bin:<thư mục WinLibs>/mingw64/bin:$PATH"
cd desktop/pos && npm install
cd src-tauri && cargo build          # bản debug: target/debug/chumchum-pos.exe
```

Bộ cài chính thức build trên GitHub Actions (`.github/workflows/pos-desktop.yml`, MSVC): chạy tay hoặc đẩy tag `pos-v1.0.0`. Tăng `version` trong `src-tauri/tauri.conf.json` + `Cargo.toml` mỗi lần phát hành.

Bản debug không chạy watchdog và không đăng ký tự khởi động.

## Cấu trúc

- `ui/` — trang cục bộ: `index.html` (khởi động), `offline.*` (bán offline), `customer.html` (màn khách khi offline), `print.html` (cửa sổ ẩn in HTML), `settings.html`.
- `src-tauri/src/` — `main.rs` (lệnh + cửa sổ + khay), `printing.rs` (winspool: liệt kê máy in, in RAW, TSPL, két), `webprint.rs` (in im lặng WebView2), `display.rs` (màn 2), `net.rs` (theo dõi mạng + heartbeat), `offline.rs` (lưu đơn offline), `watchdog.rs`, `config.rs`.
- **Lệnh tạo cửa sổ / chờ I/O phải `async`**: lệnh `#[tauri::command]` đồng bộ và event handler (khay, đóng cửa sổ) chạy trên luồng giao diện; gọi `WebviewWindowBuilder::build()` trong đó bị deadlock trên Windows (wry#583) → app "Not Responding". Event handler mở cửa sổ qua `tauri::async_runtime::spawn` (xem `spawn_settings`).
- **Quyền gọi lệnh**: trang web từ xa chỉ được gọi các lệnh trong `capabilities/web-pos.json` (+ `REMOTE_COMMANDS` trong `main.rs` khi đổi server). Thêm lệnh mới phải khai báo ở `build.rs` và capability tương ứng, nếu không Tauri từ chối.
- Phía web: `src/lib/desktop.ts`, `src/components/pos/DesktopBridge.tsx`, `src/lib/pos/offlineOrders.ts`, API `/api/pos/offline-cache`, `/api/pos/offline-orders`.

## Tự cập nhật

- App kiểm tra `{máy chủ}/api/pos-desktop/update` khi mở máy (có bản mới → cài trước khi vào bán) và mỗi 3 giờ (tải sẵn → trang bán hàng hiện nút **Cập nhật**; tự cài khi tắt app bằng nút ✕). Cài: trình cài NSIS chế độ passive, app tắt rồi tự mở lại. Cài đặt máy POS → Chung → "Kiểm tra cập nhật".
- Bộ cài ký bằng khoá updater: khoá riêng `D:\source_code\chumchum-keys\pos-updater.key` (mật khẩu trong `pos-updater-README.txt`), khoá công khai trong `tauri.conf.json` → `plugins.updater.pubkey`. **Mất khoá = máy đã cài không cập nhật được nữa.**
- Phát hành: đẩy tag `pos-vX.Y.Z` → workflow `pos-desktop.yml` build bản X.Y.Z, ký, gửi lên `POST /api/pos-desktop/releases` (header `x-release-key` = env `POS_RELEASE_KEY` trên máy chủ). Máy chủ lưu ở env `POS_UPDATE_DIR` hoặc thư mục `pos-desktop` cạnh thư mục tệp chat (`/var/www/chumchum-uploads/pos-desktop`).
- Secrets GitHub cần có: `TAURI_SIGNING_PRIVATE_KEY` (nội dung tệp .key), `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `POS_RELEASE_URL` (`https://kho.chumchumbakery.com`), `POS_RELEASE_KEY`.
- Từ 1.0.2 cài theo người dùng (`installMode: currentUser`, vào `%LOCALAPPDATA%`) để cập nhật không hỏi quyền quản trị (UAC). Máy đã cài bản 1.0.0/1.0.1 (cài cho mọi người dùng) phải **gỡ bản cũ 1 lần** rồi cài bản mới.
- Trang web chỉ cập nhật cùng máy chủ (deploy web), không cần phát hành app; chỉ phát hành app khi sửa `desktop/pos/`.

## Nút – / ✕

Kiosk không có thanh tiêu đề → trang POS web (Header + màn đăng nhập, `DesktopWindowControls`) và màn bán offline có nút thu nhỏ (`window_minimize`) và tắt app (`app_quit`, máy có PIN phải nhập PIN). Mở lại cửa sổ đã thu nhỏ bằng thanh tác vụ / biểu tượng khay.
