# Phương án vận hành nhiều cửa hàng — sản xuất tập trung

Ngày chốt: 13/12/2026. Bối cảnh: mở thêm 2 cửa hàng (CH2, CH3). Xưởng sản xuất vẫn một chỗ, đặt chung với cửa hàng hiện tại (CH1). Bánh luân chuyển từ xưởng ra các cửa hàng.

## 1. Các quyết định đã chốt

| Vấn đề | Quyết định |
|---|---|
| Vị trí xưởng | Chung địa điểm với CH1 |
| Pháp lý | CH2, CH3 là **địa điểm kinh doanh** (cùng MST, cùng thành phố), không phải chi nhánh |
| Hóa đơn bán hàng | Dùng **chung 1 ký hiệu** hóa đơn máy tính tiền. Chỉ cần **tách được doanh thu** theo từng địa điểm (trên phần mềm) |
| Chuyển hàng | **Không giấy tờ**: quy trình công việc trên điện thoại, lưu lịch sử, in biên bản khi cần (không lập PXK VCNB) |
| Tài khoản nhận QR | **Chung** (tài khoản công ty). SMS tự xác nhận khớp theo mã đơn, không cần tách |
| Giá bán | **Như nhau** ở cả 3 cửa hàng → giữ 1 Menu bán (`PosMenuItems`) |
| Vận chuyển | **Xe nội bộ**, không phát sinh chi phí → không có phí vận chuyển |
| Lệch khi nhận | Có **nút "Báo cáo lệch"**: đánh dấu việc chuyển hàng là có lệch, báo quản lý xử lý |

## 2. Mô hình kho

```
Kho NVL (chỉ ở xưởng — giữ như hiện nay)
   │
   ▼
XƯỞNG ──► Kho TP XƯỞNG ──(chuyển hàng)──► Kho TP CH2 ──► POS CH2 / web
   │                     └─(chuyển hàng)─► Kho TP CH3 ──► POS CH3 / web
   └──────────────► Kho TP CH1 (cùng chỗ, nhập thẳng) ──► POS CH1 / web
```

- Mỗi địa điểm có **kho thành phẩm riêng**: tồn = SUM(`FgMovements.Qty`) theo `StoreId`.
- Xưởng và CH1 ở cùng chỗ: việc bếp có **cửa hàng đích**.
  - Đích là CH1: bước "tăng kho" nhập **thẳng vào kho CH1** (không qua chuyển hàng, giống hiện tại).
  - Đích là CH2/CH3: bước "tăng kho" nhập vào **kho Xưởng**, sau đó tạo việc chuyển hàng.
- Dữ liệu kho thành phẩm hiện có → gán cho **CH1**.
- Kho NVL, kế toán, công nợ: không đổi (một pháp nhân, kho NVL chỉ ở xưởng).

## 3. Luồng chuyển hàng (loại việc `transfer`) — KHÔNG giấy tờ

Chuyển hàng là **một việc trong Công việc bếp**, nhân viên làm trên điện thoại. Không lập phiếu xuất kho, không phát hành chứng từ MISA. Phần mềm lưu lịch sử đầy đủ (ai gửi, ai nhận, lúc nào, ảnh, số gửi / số nhận, lệch và cách xử lý). Khi cần thì in ra.

1. **Tạo việc** (app: nút "Chuyển hàng" ở màn Công việc; web: bảng Công việc bếp): chọn kho đi (xưởng, hoặc cửa hàng khi chuyển ngang) → kho đến → món + số lượng (xem tồn của kho đi, có nút "Mọi món còn tồn" / "Hết"). Ai dùng được kho đi HOẶC kho đến đều tạo được (quyền xem Công việc).
2. **Quy trình mặc định** (sửa ở Quản trị → Quy trình sản xuất, loại "Chuyển hàng"): Soạn hàng → **Giao đi** (giảm kho đi, `transfer_out`, theo lô cũ nhất trước; chiếc bánh bày đi cùng) → **Cửa hàng nhận hàng** (bước cuối, tăng kho đến). Các bước gắn tổ của kho tương ứng. Hàng đã giao đi, chưa nhận = **đang trên đường**: không cửa hàng nào bán được.
3. **Nhận hàng**: bắt buộc chụp ảnh. Nhập **số thực nhận** từng món (mặc định = số gửi, cho phép 0). Kho đến được cộng **đúng số thực nhận** (`transfer_in`), giữ nguyên ngày làm / lô.
4. **Lệch**: số nhận khác số gửi → bắt buộc ghi lý do → việc được đánh dấu **BÁO CÁO LỆCH** (`ProductionTasks.Discrepancy`) và gửi thông báo cho quản lý + người tạo việc. Quản lý chọn cách xử lý (web hoặc app):
   - phần thiếu: *ghi hao hụt* (sổ hủy hàng) / *trả lại kho đi* / *cửa hàng đếm sót, nhận thêm*,
   - phần thừa: *kho đi gửi thừa, trừ thêm kho đi* / *cửa hàng đếm nhầm, trừ lại kho đến*.
5. **Hoàn tác / huỷ**: huỷ việc trước khi nhận → hàng về lại kho đi. Hoàn tác bước nhận → bỏ phần đã cộng kho đến. Đã xử lý lệch thì không hoàn tác được.
6. **Lịch sử + in** (web): Kho thành phẩm → tab "Chuyển hàng" (lọc kỳ, kho, có lệch...). In **Biên bản giao nhận hàng nội bộ** A4 cho từng chuyến, hoặc **bảng kê** cả kỳ, chỉ khi cần.

## 4. Chứng từ

- **Không dùng PXK VCNB của MISA.** Hàng chỉ di chuyển giữa các địa điểm kinh doanh cùng MST, xe nội bộ, cùng thành phố. Phần mềm lưu lịch sử điện tử của từng chuyến, in biên bản khi cơ quan thuế hoặc kế toán cần.
- Nếu sau này kế toán yêu cầu chứng từ điện tử: có thể phát hành PXK VCNB từ đúng dữ liệu việc chuyển hàng (MISA API có sẵn các trường), không phải đổi luồng thao tác.

## 5. POS theo cửa hàng

- Bảng `Stores` (Id, Code, Name, Kind `production|store`, Address, Phone, HrLocationId, IsActive). Khởi tạo: Xưởng, CH1, CH2, CH3.
- **Máy POS gắn cửa hàng**: lưu trên trình duyệt từng máy (chọn 1 lần, quản lý mới đổi được) + kiểm tra phía server theo quyền người dùng.
- `PosShifts.StoreId`: **mỗi cửa hàng 1 ca mở** (đổi `UX_PosShifts_Open` thành unique theo `StoreId`). Thanh toán gắn ca đang mở **của cửa hàng đó**.
- `PosTables.StoreId` (sơ đồ bàn riêng), `PosOrders.StoreId` (tách doanh thu).
- Bán POS trừ **kho thành phẩm của cửa hàng** (`deductFgForPosOrder`). Số "còn bán" trên khung bán hàng theo kho cửa hàng.
- Báo cáo doanh thu, chốt ca, sổ quỹ két: lọc / so sánh theo cửa hàng. Phiếu chi bán hàng gắn ca → tự có cửa hàng.
- Hóa đơn điện tử: chung ký hiệu, `EInvoices` lưu thêm `StoreId` để báo cáo doanh thu từng địa điểm.
- QR ngân hàng: chung tài khoản, không đổi. Màn hình phụ: theo máy, không đổi.

## 6. Tổ nhân sự và công việc theo cửa hàng

- Mỗi cửa hàng 1 **Tổ bán hàng** (`Stores.SalesGroupId`). Thay `ensureSalesGroupId` (đang lấy tổ đầu tiên có chữ "bán hàng") bằng tra theo cửa hàng.
- Áp cho: kiểm kê cuối ca (theo ca → theo cửa hàng), hủy hàng hết hạn (quét **từng kho cửa hàng**, mỗi cửa hàng 1 việc), nhận hàng chuyển đến, đơn web lấy tại cửa hàng.
- `ProductionTasks.StoreId` (cửa hàng đích / nơi thực hiện). App: tab theo tổ đã có sẵn → tổ bán hàng CH2 chỉ thấy việc của CH2.
- `Users.StoreIds` (NULL = mọi cửa hàng; kiểu giống `ChatAccountIds`): nhân viên chỉ thấy POS, kho, việc của cửa hàng mình. Chấm công đã có địa điểm (`HrLocations`) → liên kết `Stores.HrLocationId`.

## 7. Đặt hàng nội bộ & kế hoạch sản xuất (giai đoạn 2)

- **Định mức tồn** (par level) từng món × từng cửa hàng, có thể khác theo thứ trong tuần.
- Cuối ca, sau kiểm kê, cửa hàng gửi **phiếu đặt hàng** cho ngày mai. Phần mềm gợi ý = định mức − tồn sau kiểm kê − hàng đang trên đường; cửa hàng chỉnh rồi gửi.
- Xưởng xem **bảng tổng hợp** món × cửa hàng → bấm tạo việc sản xuất (1 việc / món, có chia số lượng theo cửa hàng) → sáng hôm sau tự gợi ý việc chuyển hàng theo đúng phân chia.
- Về sau: gợi ý định mức theo lịch sử bán + tỷ lệ hủy từng cửa hàng.

## 8. Web shop & bánh đặt (giai đoạn 2)

- Khách chọn **cửa hàng nhận** (hoặc giao hàng — điểm lấy ship = cửa hàng gần nhất có hàng / xưởng).
- Số còn bán + gato bày từng chiếc (`FgUnits.StoreId`) theo cửa hàng đã chọn.
- Bánh đặt theo mẫu / đơn chat nhận ở CH2, CH3: quy trình thêm bước **"Chuyển ra cửa hàng"** (tạo việc chuyển hàng tự động) giữa "Làm xong" và "Khách nhận".
- Đơn web gắn tổ bán hàng của cửa hàng nhận.

## 9. Báo cáo (giai đoạn 3)

Doanh thu, lãi gộp (giá vốn hàng bán theo kho cửa hàng), tỷ lệ hủy, hao hụt vận chuyển, hàng đang trên đường, theo cửa hàng và so sánh giữa các cửa hàng.

## 10. Lộ trình

**Giai đoạn 1 — trước khai trương (bắt buộc)**
1. Bảng `Stores` + trang quản trị cửa hàng + `Users.StoreIds` + chọn cửa hàng cho máy POS.
2. `StoreId` cho `FgMovements`, `FgUnits` (dữ liệu cũ = CH1). Mọi hàm tồn kho thành phẩm nhận tham số cửa hàng (`computeFgExpiry`, `getShopItems`, `getPosStock`, kiểm kê, hủy, khai báo tồn đầu).
3. POS theo cửa hàng: ca, bàn, đơn, trừ kho, báo cáo chốt ca, doanh thu.
4. Loại việc `transfer` + nhận hàng + báo cáo lệch + xử lý lệch + lịch sử / in biên bản (đã làm).
5. ~~PXK VCNB qua MISA~~ — bỏ, thay bằng lịch sử chuyển hàng trên phần mềm.
6. Tổ bán hàng theo cửa hàng: kiểm kê cuối ca, hủy hàng hết hạn.
7. App điện thoại: chọn cửa hàng ở màn kho / hủy / nhận hàng; tab Bán hàng theo cửa hàng.

**Giai đoạn 2**: đặt hàng nội bộ + kế hoạch sản xuất; web shop + bánh đặt chọn cửa hàng nhận.

**Giai đoạn 3**: báo cáo so sánh, gợi ý định mức tự động.

## 11. Việc cần làm ngoài phần mềm

- Đăng ký 2 địa điểm kinh doanh với cơ quan thuế.
- Lập Tổ bán hàng CH2, CH3 + tài khoản nhân viên, địa điểm chấm công (GPS / Wi-Fi / máy vân tay nếu có).
- Máy POS, máy in bill, máy in tem cho mỗi cửa hàng (cài app "ChumChum In Tem").
- Quy định nội bộ: giờ chuyến xe, ai nhận hàng, thời hạn quản lý xử lý báo cáo lệch.
