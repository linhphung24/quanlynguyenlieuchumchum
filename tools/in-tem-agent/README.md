# ChumChum In Tem (app Windows)

App chạy nền trên máy quầy. Trang web (POS → **In tem mã vạch**) gửi tem sang app, app in thẳng ra máy in tem.
Không qua hộp thoại in của trình duyệt nên không bị lề, không in tiêu đề / ngày giờ / about:blank, không phụ thuộc
khổ giấy Chrome chọn (lỗi tem bị cắt mép, in lệch khi in bằng hộp thoại của trình duyệt).

## Cài trên máy quầy

1. Chép thư mục `ChumChumInTem` sang máy quầy đang cắm máy in tem → chạy **`cai-dat.bat`** (không cần quyền
   Administrator). App được chép vào `%LOCALAPPDATA%\ChumChumInTem`, tự chạy nền mỗi khi đăng nhập Windows
   (thư mục Startup). Có lối tắt "ChumChum In Tem" trên màn hình.
2. Cửa sổ app tự mở → chọn **Máy in** (máy in tem, vd iTP3300) → **Lưu** → **In tem thử**.
   - Tem thử có khung viền sát 4 mép + chữ thập giữa tem → đủ khung là chuẩn.
   - Ra giấy trắng / chữ lạ / không ra gì → máy không hiểu lệnh TSPL: đổi **Cách in** sang **Qua driver Windows**.
   - Tem nhảy (1 tem in, 1 tem trắng) → sửa **Khoảng cách giữa 2 tem** (thường 2 mm), tắt bật máy in để máy dò lại tem.
   - Tem ra âm bản (nền đen) → tích **Đảo đen trắng**.
3. Trên web: POS → In tem mã vạch → **Mẫu tem** → Cách in = **Qua app "ChumChum In Tem"** (mặc định). Khung xem
   trước hiện "App in tem: sẵn sàng · <tên máy in>". Lần đầu Chrome / Edge có thể hỏi cho trang **truy cập thiết bị
   trên mạng cục bộ** → bấm **Cho phép**.

Gỡ: chạy `go-cai-dat.bat` (giữ lại thư mục cài đặt + `config.json`).

## Cách hoạt động

- Web vẽ từng tem thành ảnh đen trắng 1-bit đúng số chấm đầu in (203 / 300 dpi) — giống hệt khung xem trước —
  rồi `POST http://127.0.0.1:8821/api/print` `{widthMm, heightMm, dpi, labels:[{w, h, data(base64), copies}]}`.
  Tem giống nhau liền nhau gửi 1 ảnh × số bản.
- **TSPL** (mặc định): app ghép lệnh `SIZE / GAP / DIRECTION / DENSITY / SPEED / CLS / BITMAP / PRINT` và gửi thẳng
  (RAW) vào hàng đợi in Windows. Hầu hết máy in tem giá rẻ (Xprinter, iPOS, Gprinter, TSC...) hiểu TSPL.
- **Qua driver Windows**: app vẽ ảnh qua `System.Drawing.Printing` với khổ giấy = khổ tem, lề 0, không hộp thoại.
  Một số driver bỏ qua khổ giấy app đặt → vào Tùy chọn in của driver đặt khổ mặc định đúng bằng tem.
- In bằng PowerShell + đoạn C# nhỏ (Add-Type) — không cần thư viện native.
- Bảo mật: chỉ nghe 127.0.0.1; lệnh in chỉ nhận từ trang `https://*.chumchumbakery.com` và `http://localhost:*`
  (kiểm tra Origin + CORS, có `Access-Control-Allow-Private-Network`). Trang quản lý chỉ nhận lệnh từ chính nó
  (header `x-cc-agent: 1`). Thêm tên miền khác: `extraOrigins` trong `config.json`.

Cấu hình (`config.json`) + nhật ký (`in-tem.log`, xoay vòng 2 MB) nằm cạnh file exe.

## Phát triển

```bash
cd tools/in-tem-agent
npm install
npm start            # chạy bằng node, dữ liệu ở ./data, trang quản lý http://localhost:8821
npm run build        # → dist/ChumChumInTem/ChumChumInTem.exe (Node SEA) + script cài đặt
```

Đổi phiên bản: `VERSION` trong `src/main.js` + `package.json`. Cổng 8821 ghi cứng cả ở web (`LABEL_AGENT_URL`,
`src/lib/labelPrint.ts`).
