# ChumChum Chấm Công (app Windows)

Đọc máy chấm công vân tay ZKTeco (đã thử kiểu ZLM60_TFT, firmware 6.60) trong mạng LAN của tiệm và gửi lượt chấm lên
hệ thống (Nhân sự → Chấm công). Thay cho HappyTime Supervisor.

## Cài trên máy tính ở tiệm

1. Trên web: **Nhân sự → Ca làm & Quy định → Máy chấm công → Thêm máy chấm công**. Chọn "Ghi công từ ngày" (mặc định
   hôm nay — lượt cũ hơn chỉ được lưu, không ghi vào bảng công). Chép **Khoá kết nối** (chỉ hiện 1 lần).
2. Chép thư mục `ChumChumChamCong` (hoặc file zip) sang máy tính cùng mạng với máy vân tay → chạy **`cai-dat.bat`**
   (tự xin quyền Administrator). App được chép vào `C:\ChumChumChamCong` và chạy nền bằng Task Scheduler (tài khoản
   SYSTEM, tự chạy khi bật máy, tự khởi động lại nếu bị tắt). Có lối tắt "ChumChum Cham Cong" trên màn hình + menu Start.
3. Bấm lối tắt → mở cửa sổ quản lý (Edge/Chrome chế độ app, không thanh địa chỉ; đóng cửa sổ app vẫn chạy nền) → **Cài đặt**: địa chỉ máy chủ, khoá kết nối, IP + cổng máy vân tay (máy tiệm đang dùng
   `192.168.88.119`, cổng `8818` — mặc định đã là 8818) → **Lưu** → **Kiểm tra máy chấm công** / **Kiểm tra máy chủ** → **Đồng bộ ngay**.
4. Trên web → **Mã chấm công**: gắn từng mã trên máy với nhân viên (nhân viên phải được bật chấm công ở Hồ sơ nhân viên).

Gỡ: chạy `go-cai-dat.bat` (giữ lại `C:\ChumChumChamCong\config.json` + nhật ký).

## Cách hoạt động

- Mỗi `intervalMinutes` (mặc định 5 phút) app kết nối máy, tải thông tin máy + danh sách mã + toàn bộ lượt chấm, ngắt kết nối,
  rồi gửi lượt mới (từ lượt mới nhất đã gửi lùi 2 ngày) lên `POST /api/hr/device-sync` theo phần 2000 lượt.
  Lần đầu gửi toàn bộ lượt trên máy. Server chống trùng theo (máy, mã, giờ) nên gửi lại không sao.
- Giờ trên máy là giờ VN; thư viện đọc theo múi giờ máy tính nên app lấy lại "giờ treo tường" → máy tính đặt múi giờ nào cũng đúng.
- Tải thiếu (thư viện hết giờ giữa chừng vẫn trả phần đã tải) → so với số lượt máy báo, vẫn gửi phần có được nhưng không dời mốc.
- Máy ZK thường chỉ cho 1 kết nối cùng lúc: nếu HappyTime còn chạy song song, thỉnh thoảng 1 lần đồng bộ báo lỗi "kết nối bị
  ngắt" — lần sau tự đồng bộ lại. Nên tắt tự đồng bộ của HappyTime sau khi chuyển hẳn.
- Máy có đặt mật khẩu kết nối (Comm Key) thì thư viện KHÔNG hỗ trợ → bỏ mật khẩu trên máy (Menu → Comm → mật khẩu = 0).
- "Chỉnh giờ máy": đặt giờ máy vân tay = giờ Việt Nam của máy tính.

Cấu hình (`config.json`), trạng thái (`state.json`), nhật ký (`cham-cong.log`, tự xoay vòng 2 MB) nằm cạnh file exe.
Trang quản lý chỉ nghe trên 127.0.0.1; lệnh POST đòi header `x-cc-agent: 1` (trang web lạ không gọi vào được).

## Phát triển

```bash
cd tools/cham-cong-agent
npm install
npm start            # chạy bằng node, dữ liệu ở ./data, giao diện đọc trực tiếp src/ui.html
npm run build        # → dist/ChumChumChamCong/ChumChumChamCong.exe (Node SEA, không cần cài Node) + script cài đặt
```

Build trên Windows (exe dùng chính `node.exe` đang chạy). Đổi phiên bản: `VERSION` trong `src/main.js` + `package.json`.
Thư viện giao tiếp máy: [`zkteco-js`](https://github.com/coding-libs/zkteco-js) (thuần JS, TCP với UDP dự phòng, không cần SDK zkemkeeper).
