# Phân hệ Nhân sự & Chấm công — kế hoạch

Thay phần mềm chấm công HappyTime bằng phân hệ trong hệ thống Chum Chum: nhân viên chấm trên app "ChumChumBakery" (ô **Chấm công** ở Dashboard), quản lý trên web (phân hệ **Nhân sự**). Nhân viên = tài khoản `Users`, nên chấm công gắn sẵn với tổ / Công việc bếp.

## Yêu cầu đã chốt (03/12/2026)

- Cách chấm: **GPS trong bán kính**, **Wi-Fi của tiệm**, **mã QR tại quầy**, **ảnh selfie**. Mỗi địa điểm chọn các cách chấm, chỉ cần thoả 1 cách; selfie bắt buộc hay không đặt theo địa điểm
- Nhiều loại ca cho hành chính, xưởng, bán hàng, part-time
- Phạm vi: hồ sơ nhân viên, đơn từ, bảng công tháng + Excel, tính lương
- Khác HappyTime: gắn với tổ / Công việc bếp

## Giai đoạn 1 — Chấm công (ĐÃ LÀM)

**Dữ liệu** (`src/lib/hr/schema.ts`, tự tạo bảng khi dùng lần đầu):

| Bảng | Nội dung |
|------|----------|
| `HrLocations` | Địa điểm: toạ độ + bán kính, danh sách Wi-Fi (tên + BSSID), cách chấm, bắt buộc selfie, khoá ký QR |
| `HrShifts` | Ca: `fixed` (giờ vào/ra, nghỉ giữa ca, số công, cho phép muộn/sớm, chấm vào sớm tối đa, ngày áp dụng) hoặc `flex` (tính giờ) |
| `HrEmployees` | Thiết lập theo `Users.Id`: bật chấm công, mã NV, bộ phận, loại HĐ, ngày vào làm, các ca được chấm, địa điểm được chấm |
| `HrPunches` | Từng lượt chấm vào / ra: giờ (UTC), ngày công (VN), ca, địa điểm, cách chấm, toạ độ / khoảng cách / Wi-Fi, selfie, thiết bị, phút muộn / sớm. Chỉ huỷ có lý do, không xoá |

**Logic chấm công** (`src/lib/hr/punch.ts`):
- Tự xác định vào / ra: có lượt **vào** chưa **ra** trong 20 giờ → lượt này là ra
- Kiểm tra theo thứ tự: QR → Wi-Fi (so BSSID, không khai BSSID thì so tên) → GPS (bán kính + sai số GPS, cộng thêm tối đa 50 m). Vị trí giả lập (Android) → từ chối
- Mã QR: `CCHR1.<địa điểm>.<bước 20s>.<HMAC>`, nhận mã trong 80 giây gần nhất. Màn hình `/cham-cong-qr?loc=ID` (cần đăng nhập web + quyền xem Nhân sự)
- Gắn ca khi chấm vào: chọn ca cố định có khung [giờ vào − chấm sớm tối đa, giờ ra] chứa giờ chấm, gần giờ vào nhất (xét cả hôm qua cho ca qua đêm); không có thì ca tính giờ; không có nữa thì ghi "ngoài ca". Ngày công = ngày bắt đầu ca
- Muộn = phút trễ so với giờ vào nếu vượt mức cho phép; về sớm tương tự với giờ ra
- Chặn bấm 2 lần trong 60 giây

**API**: `POST /api/hr/attendance/punch` (multipart, tệp `selfie`), `GET /api/hr/attendance/me?month=`, `GET /api/hr/attendance?board=1 | from&to`, `POST /api/hr/attendance/:id {action:'void'}`, `/api/hr/shifts`, `/api/hr/locations` (+ `rotate_qr`), `/api/hr/locations/:id/qr`, `/api/hr/employees`. Quyền `Menu_HR` (xem / sửa)

**App**: module `attendance` (server bật khi `HrEmployees.Enabled = 1`, không theo vai trò / ô Dashboard → nhân viên chỉ chấm công vẫn đăng nhập được app). Màn Chấm công: đồng hồ, nút CHẤM VÀO / CHẤM RA, quét QR, lượt chấm hôm nay, tổng hợp tháng (ngày đi làm, giờ làm, lần muộn, quên chấm ra), nút xem GPS + Wi-Fi của máy để khai báo địa điểm

**Web** (phân hệ Nhân sự): Chấm công hằng ngày (bảng hôm nay + nhật ký, ảnh selfie, huỷ lượt sai, xuất Excel), Nhân viên chấm công, Ca làm & Địa điểm

**Giới hạn hiện tại**
- iPhone không đọc được Wi-Fi (cần thêm quyền "Access WiFi Information" vào provisioning profile) → người dùng iPhone chấm bằng GPS hoặc QR
- Số giờ trong ngày = tổng các cặp vào → ra, chưa trừ nghỉ giữa ca, chưa tính công
- Chưa có xếp ca theo tuần: nhân viên có nhiều ca thì app tự chọn ca gần giờ chấm nhất
- Selfie chỉ lưu để quản lý xem lại, chưa nhận diện khuôn mặt

## Quy định đã chốt (03/12/2026)

- Đi muộn và về sớm: phạt **50.000 đ mỗi lần** (mỗi lượt vào muộn / ra sớm quá mức cho phép của ca; có đơn "Xin đi muộn / về sớm" được duyệt thì không phạt). Đi muộn KHÔNG trừ công
- Thưởng **500.000 đ mỗi ngày lễ** (ngày lễ đánh dấu "có thưởng", trong tháng tính lương, nhân viên đã vào làm trước ngày đó)
- Thưởng **sinh nhật 500.000 đ** vào lương tháng sinh nhật (ngày sinh ở hồ sơ)
- **Phép năm 12 ngày** (BLLĐ 2019 Điều 113), +1 ngày mỗi 5 năm (Điều 114), năm đầu tính theo số tháng làm việc (làm tròn 0,5). Mặc định chỉ hợp đồng Chính thức có phép
- **Part-time làm tròn giờ**: mỗi ngày làm tròn XUỐNG bội 15 phút (đổi được: 0/5/10/15/30/60 phút, xuống / gần nhất / lên)
- Tự chọn (chưa được chốt, sửa được ở Quy định): **công chuẩn 26 ngày/tháng**, hệ số làm thêm 1,5, BH người lao động 10,5% lương đóng BH, trưởng tổ được duyệt đơn của tổ, nhắc chấm công trước 10' / sau giờ ra 30'

Tất cả nằm ở Nhân sự → Ca làm & Quy định → tab **Quy định công & lương** (bảng `HrSettings` key `rules`).

## Giai đoạn 2 — Xếp ca, đơn từ, bảng công (ĐÃ LÀM)

**Dữ liệu** (thêm trong `SCHEMA_V2` của `schema.ts`): `HrSettings`, `HrHolidays` (ngày, tên, có lương, có thưởng), `HrSchedules` (người × ngày × ca; `ShiftId = 0` = xếp ngày nghỉ), `HrRequests`, `HrTimesheetLocks`, `HrPushDevices`, `HrReminderLog`

- **Xếp ca** (`schedules.ts`, trang `hr-schedule`): lưới tuần, bấm ô chọn ca (áp 1 ngày hoặc cả tuần), chép tuần trước, điền ca mặc định, bỏ xếp. Ngày có xếp → chấm công chỉ gắn vào ca đã xếp, không chấm thì tính **Vắng**; ngày không xếp → theo ca mặc định, không tính vắng (`shiftsForDate` trong `punch.ts`)
- **Đơn từ** (`requests.ts`, trang `hr-requests`, tab Đơn từ trên app): nghỉ phép năm, nghỉ không lương, công tác (khoảng ngày, nửa ngày; số ngày = ngày có ca trừ lễ), xin đi muộn / về sớm (miễn phạt), quên chấm công (duyệt → thêm lượt chấm `Source='request'`), đổi ca (duyệt → xếp lại ca ngày đó), làm thêm giờ. Duyệt: quản lý (quyền Sửa `Menu_HR`) hoặc trưởng tổ của người gửi (`ProductionGroupMembers.IsLeader`, nếu bật). Không tự duyệt đơn mình. Huỷ đơn đã duyệt: chỉ quản lý. Thông báo đẩy cho người duyệt khi có đơn mới và cho người gửi khi có kết quả
- **Bảng công** (`timesheet.ts`, trang `hr-timesheet`): tính trực tiếp, không lưu. Công = số công của ca cố định có đủ cặp vào → ra; giờ = tổng cặp vào → ra, làm tròn theo quy định; ký hiệu P / KP / CT / L / V / ?; đếm lần muộn / sớm (trừ lần có đơn), vắng, thiếu giờ ra, OT. Khoá bảng công theo tháng (`HrTimesheetLocks`) → không chấm bù, duyệt đơn, xếp ca, huỷ lượt chấm của tháng đó. Xuất Excel 2 sheet
- **Ngày lễ** (tab Ngày lễ): nút thêm 4 lễ dương lịch cố định; Tết âm lịch + Giỗ Tổ thêm tay từng năm
- **Nhắc chấm công** (`reminders.ts`): chạy mỗi phút trong `zaloAlertScheduler` + crontab dự phòng; trước giờ vào ca mà chưa chấm, sau giờ ra ca mà chưa chấm ra; bỏ qua ngày lễ / ngày nghỉ đã duyệt; mỗi (người, ngày, ca, loại) 1 lần
- **Gắn Công việc bếp**: `GET /api/production/workers` trả `onShift` (đang chấm vào, chưa ra) → app + web xếp người đang trong ca lên đầu danh sách chọn người làm; trưởng tổ duyệt đơn của tổ

## Giai đoạn 3 — Hồ sơ & lương (ĐÃ LÀM)

- **Hồ sơ** (modal nhân viên, tab Hồ sơ): ngày sinh, giới tính, SĐT, địa chỉ, CCCD, MST cá nhân, ngân hàng, liên hệ khẩn cấp, số + thời hạn hợp đồng, ngày nghỉ việc (sau ngày đó không tính lương)
- **Mức lương** (tab Lương, chỉ người có quyền `Menu_Payroll`): lương tháng / theo ngày công / theo giờ, phụ cấp (theo tháng hoặc theo ngày công), lương đóng BH. Người không có quyền: API không trả lương
- **Bảng lương** (`payroll.ts`, trang `hr-payroll`): nháp → công bố → đã chi
  - Lương tháng = lương × (công + phép + công tác + lễ có lương) / công chuẩn; theo ngày = lương ngày × (công + phép + công tác); theo giờ = lương giờ × giờ làm tròn
  - Làm thêm = giờ OT × lương giờ quy đổi × hệ số; phụ cấp; thưởng lễ / sinh nhật (loại HĐ được thưởng); phạt muộn / sớm; BH; thưởng / khấu trừ / tạm ứng nhập tay (`HrPayAdjustments`)
  - Phiếu lương lưu bản chụp chi tiết (`HrPayslips.Detail`) → sửa quy định / mức lương sau không đổi phiếu đã công bố
  - Công bố = tính lại lần cuối + **khoá bảng công** + thông báo nhân viên; nhân viên xem phiếu trên app, bấm Xác nhận hoặc Phản hồi
  - Đã chi lương → tuỳ chọn lập **phiếu chi tiền mặt** (Nợ 334 / Có 1111, mỗi người 1 dòng) ở Thu chi tiền mặt
  - Xuất Excel: Bảng thanh toán tiền lương + chi tiết từng khoản
- Quyền `Menu_Payroll`: xem = bảng lương + lương từng người; thêm = tính lương, thưởng / khấu trừ; sửa = công bố / chi lương / sửa mức lương. Mặc định admin, manager đủ; ketoan xem / thêm / sửa

## App 2.8.0

Màn **Nhân sự** (ô "Chấm công & Nhân sự" trên Dashboard) chia tab: Chấm công · Lịch làm (21 ngày) · Đơn từ (phép năm còn lại, tạo / huỷ đơn) · Phiếu lương (xác nhận / phản hồi) · Duyệt (người duyệt được đơn: đơn chờ duyệt; quyền xem Nhân sự: ai đang trong ca hôm nay). Ô Dashboard báo số đơn chờ duyệt + phiếu lương mới. Thông báo đẩy Nhân sự đăng ký ở `/api/hr/push/device`, bấm thông báo mở đúng tab (`data.hr`).

## Chưa làm

- Thuế TNCN, xuất file chuyển khoản lương hàng loạt cho ngân hàng
- Chuyển dữ liệu cũ từ HappyTime
- Đính kèm tệp hợp đồng, lịch sử thay đổi chức vụ / lương (hiện chỉ ghi Nhật ký)
- Thông báo việc bếp mới chỉ gửi người đang trong ca (hiện vẫn gửi theo tổ / người được giao như cũ)
- Nhận diện khuôn mặt cho selfie; iPhone đọc Wi-Fi


## App 2.9.0 — giao diện theo HappyTime (03/12/2026)

- Trang chủ app kiểu HappyTime (thẻ ca hôm nay + công tháng, lưới Ứng dụng, Đơn từ của tôi, nút vân tay giữa đáy).
- Bảng công (Ngày công / Chấm công), Đơn từ (Của tôi / Cần duyệt / Tất cả, tạo đơn hộ, ảnh đính kèm, đơn làm thêm theo khoảng giờ), Bảng lương có nhập lại mật khẩu.
- Chưa làm: Khảo sát, Tài liệu (HappyTime có), bảng công tab "Quản lý" riêng cho trưởng tổ (hiện quản lý dùng tab Nhân viên).
