# Kế hoạch: App giao việc sản xuất "Chum Chum Bếp" + Kho thành phẩm + Web cho khách

> **Trạng thái (17/11/2026):** đã làm backend **Giai đoạn 1** (công việc sản xuất + ảnh bánh đặt tự gửi khách) và **app Flutter `mobile_tasks/` bản 1.0.0** cho GĐ1 (đã build APK, CHƯA chạy thử với server thật; chưa có thông báo đẩy). Giai đoạn 2–3 chưa làm.

## Quyết định đã chốt

| Câu hỏi | Chọn |
|---|---|
| App riêng hay chung app Chat | **App Flutter riêng** (`mobile_tasks/`), dùng chung backend + đăng nhập token |
| Ảnh bánh đặt gửi khách | **Tự gửi ngay** khi thợ bấm Hoàn thành (không qua trực page duyệt) |
| Bánh lẻ / bán sẵn | **Có tồn thành phẩm thật**: bếp → quầy bằng phiếu xuất thành phẩm, POS bán thì trừ tồn |
| Web cho khách | **Giữ bánh online**: khách chọn chiếc gato có sẵn, điền tên/SĐT/giờ lấy → tạo đơn + khoá chiếc đó |

Hiện trạng: **chưa có web cho khách** (`/customer-display` chỉ là màn hình phụ POS). **Chưa có kho thành phẩm**: kho hiện là kho NGUYÊN LIỆU, POS đã tách khỏi kho, `PosMenuItems` không có tồn.

## Vai trò

| Vai trò | Làm gì |
|---|---|
| `thobanh` (mới) — Thợ bánh (bếp) | App Bếp: nhận việc, làm, chụp ảnh hoàn thành, lập phiếu xuất thành phẩm |
| `staff` — NV bán hàng (quầy) | App Bếp (tab Quầy): xác nhận nhận hàng theo phiếu; POS bán |
| `trucpage` | Xem tiến độ/ảnh bánh của đơn (đọc) |
| `manager` / `admin` | Giao việc bánh lẻ, phân người, xem tất cả |

Quyền: `Menu_ProductionTasks` (giai đoạn 1), `Menu_FinishedGoods` (giai đoạn 2), `Menu_ShopReservations` (giai đoạn 3).

---

## Giai đoạn 1 — Công việc sản xuất + bánh đặt (ĐÃ LÀM backend)

### Luồng bánh đặt
1. Trực page tạo đơn chat như hiện nay → chuyển đơn sang **Đã xác nhận** (hoặc Đang làm).
2. Server tự sinh **1 việc** `CV-yymmdd-###` kind `order` (index unique theo `ChatOrderId`, idempotent). Nội dung việc = mẫu đơn (tên, giờ nhận, sản phẩm, chữ trên bánh, phụ kiện) + ghi chú nội bộ. Hạn = giờ nhận.
3. Thợ mở app → **Nhận việc** (`start`) → đơn chat tự chuyển **Đang làm**.
4. Làm xong → **bắt buộc chụp ≥ 1 ảnh** → Hoàn thành:
   - Ảnh lưu như tệp chat (URL công khai).
   - Tự gửi ảnh + lời nhắn *"🎂 Chum Chum gửi bạn ảnh bánh của đơn … Bạn xem giúp tiệm bánh đã đúng ý chưa nhé!…"* vào **đúng hội thoại** của khách (Facebook / Zalo OA / Zalo cá nhân) → hiện luôn trong Hộp thư để trực page theo dõi khách phản hồi.
   - Thêm comment kèm link ảnh vào thẻ Trello của đơn.
   - Gửi lỗi (mất kết nối kênh, đơn không gắn hội thoại…) → việc VẪN hoàn thành, lỗi lưu ở `NotifyError`, app hiện cảnh báo + nút **Gửi lại**.
5. Đơn bị huỷ → việc chưa xong tự huỷ. Đơn mở lại → việc mở lại.

### Bảng `ProductionTasks` (tự tạo lần đầu dùng)
`Id, Code, Kind (order|retail), ChatOrderId, Title, Detail, Items (JSON), DueAt (UTC), AssignedTo, Status (todo|doing|done|cancelled), Photos (JSON [{id,url,name}]), StartedBy/At, CompletedBy/At, CustomerNotifiedAt, NotifyError, CreatedBy/At, UpdatedBy/At`

### API
| Method | Đường dẫn | Quyền |
|---|---|---|
| GET | `/api/production/tasks?status=open\|todo\|doing\|done\|cancelled\|all&kind=&mine=1&from=&to=` | view |
| POST | `/api/production/tasks` `{ title, detail?, items?, dueAt?, assignedTo? }` — việc bánh lẻ | create |
| GET | `/api/production/tasks/:id` | view |
| PATCH | `/api/production/tasks/:id` `{ action: start \| update \| cancel \| resend }` | edit |
| POST | `/api/production/tasks/:id/complete` multipart `photos` (1–10 ảnh) | edit |

Đăng nhập app: `POST /api/auth/token { username, password, app: 'tasks' }` (và `refresh` cũng gửi `app: 'tasks'`) → kiểm tra quyền `Menu_ProductionTasks` thay vì quyền Chat. App Chat cũ không gửi `app` → giữ nguyên hành vi.

### Code
- `src/lib/production/tasks.ts` — toàn bộ nghiệp vụ.
- `src/lib/chat/orders.ts` `updateChatOrderStatus` → gọi `ensureTaskForOrder` / `cancelTaskForOrder` (lỗi không chặn đổi trạng thái đơn).
- `src/lib/chat/send.ts` — thêm `sendStoredFilesToThread` (gửi tệp đã lưu sẵn).

---

## Bổ sung GĐ1 — Đơn sỉ + mức ưu tiên (ĐÃ LÀM, 17/11/2026)

- Loại việc thứ 3 `wholesale` (đơn sỉ: Men Mộc, đại lý đặt 80 lốc caramen...). Quản lý lên đơn trong app: tên khách, SĐT, địa chỉ, món + SL + ĐVT, giờ trả (bắt buộc). Hoàn thành bắt buộc ảnh, không tự gửi khách.
- Mọi việc có `Priority` 0–3 (Thấp / Bình thường / Cao / Gấp). Sắp theo ưu tiên trước rồi giờ hẹn. Chỉ quản lý đổi được ưu tiên/người làm/huỷ.
- Tương ứng các cột Trello "Đơn order hôm sau / hôm nay / Đang làm / Đã xong" = nhóm Ngày mai / Hôm nay + trạng thái trong app. Cột "Cửa hàng đã nhận" = bước quầy xác nhận ở GĐ2.

## Bổ sung GĐ1 — Trạng thái giao nhận + lên bánh đặt trong app (ĐÃ LÀM, 17/11/2026)
- Trạng thái `received` (Cửa hàng đã nhận) và `delivered` (Đã giao khách) — đúng các cột bảng Trello "GATO HÀNG ĐẶT". App hiển thị dạng bảng 7 cột.
- Quản lý lên bánh đặt trong app (khách gọi điện / tại quầy) → tạo đơn chat DHO + thẻ Trello + việc bếp.
- GĐ2 sẽ gắn bước "CH đã nhận" với phiếu xuất thành phẩm (ảnh + đối chiếu số lượng) và tồn thành phẩm.

## Giai đoạn 2 — Kho thành phẩm + phiếu xuất bếp → quầy (CHƯA LÀM)

Kho thành phẩm **tách hẳn** kho nguyên liệu (không ảnh hưởng NXT, lô FIFO, khoá sổ). Mặt hàng = `PosMenuItems`.

### Hai loại hàng
- **Bánh lẻ / bán sẵn** (bông lan, cookie, bánh mì…): quản lý theo **số lượng**.
- **Bánh gato bán sẵn**: quản lý **từng chiếc** (`CakeUnits`), mỗi chiếc 1 ảnh riêng, 1 mã (vd `GT-1117-03`), giá, size, chữ (nếu có). Đây là nguồn cho web khách chọn mẫu.

### Bảng
- `FgStock (MenuItemId PK, Qty, UpdatedAt)` — tồn quầy theo món.
- `FgMovements (Id, MenuItemId, Qty ±, Kind: transfer_in|pos_sale|pos_void|adjust|waste, RefType, RefId, CreatedBy, CreatedAt)` — sổ chi tiết, cho phép đối chiếu như thẻ kho.
- `FgTransfers (Id, Code XTP-yymmdd-###, TaskId?, Status: pending|received|partial|rejected, Items JSON [{menuItemId,name,qty,receivedQty}], Photos JSON, CreatedBy/At, ReceivedBy/At, ReceiveNote)`.
- `CakeUnits (Id, Code, MenuItemId, Name, Size, Price, PhotoUrl, Description, Status: pending|available|reserved|sold|discarded, TransferId, ReservationId?, PosOrderId?, CreatedAt, SoldAt)`.

### Luồng
1. Quản lý giao việc bánh lẻ (kind `retail`, có `items` gắn `menuItemId`) hoặc thợ tự lập.
2. Thợ làm xong → **Lập phiếu xuất thành phẩm**: số lượng từng món + **ảnh chụp cả mẻ** (bắt buộc). Gato: **chụp riêng từng chiếc** → mỗi ảnh sinh 1 `CakeUnit` trạng thái `pending`.
3. Quầy nhận thông báo (FCM) → mở phiếu, xem ảnh, đếm → **Xác nhận đủ** hoặc nhập số thực nhận (`partial`) / từ chối kèm ghi chú.
4. Xác nhận → `FgStock += receivedQty` (ghi `FgMovements`), `CakeUnits` → `available` (lên web khách ngay).
5. **POS bán** (`pos/orders/[id]/pay`): trừ `FgStock` theo món (cho phép âm + cảnh báo, không chặn bán ở quầy); món gato phải chọn chiếc cụ thể (quét mã / chọn ảnh) → `CakeUnit.sold`. Huỷ đơn POS → hoàn tồn.
6. Cuối ngày: quầy kiểm đếm → phiếu điều chỉnh (`adjust`) / huỷ hàng hỏng (`waste`).

> Lưu ý: CLAUDE.md đã ghi "POS KHÔNG được ghi vào Products/Invoices/Batches". Kho thành phẩm dùng bảng riêng `Fg*` nên vẫn đúng quy tắc này.

---

## Giai đoạn 3 — Web cho khách (CHƯA LÀM)

Cùng app Next.js, route công khai `/shop` (không cần đăng nhập, đăng ký trong `middleware.ts` PUBLIC + chống spam).

- **Trang chủ**: bánh có sẵn hôm nay (theo `FgStock > 0`) + **Bánh gato có sẵn** (lưới ảnh từng chiếc `CakeUnits.available`, giá, size).
- **Chi tiết chiếc gato**: ảnh lớn, nút **Giữ chiếc này** → form tên, SĐT, giờ lấy (trong ngày / hôm sau), giao hay lấy, ghi chú, chữ muốn viết thêm.
- Giữ bánh: transaction `UPDATE CakeUnits SET Status='reserved' WHERE Id=@Id AND Status='available'` (chống 2 khách giữ cùng 1 chiếc) → tạo `ChatOrders` (Channel `web`, Status `new`) → thông báo trực page (bus chat + push) → trang cảm ơn kèm mã đơn + nút nhắn Zalo/Messenger.
- Giữ chỗ hết hạn sau N giờ nếu trực page chưa xác nhận → tự trả về `available`.
- Bảo vệ: rate limit theo IP + SĐT, honeypot, SĐT VN hợp lệ. Không thu tiền online ở bản đầu.
- Ảnh phục vụ qua `/api/chat/files/...` (đã công khai) hoặc route ảnh riêng có resize.

---

## Giai đoạn 4 — App Flutter `mobile_tasks/` (CHƯA LÀM)

Project Flutter riêng, tái dùng phần `api_client.dart` / `session.dart` / `push.dart` của `mobile/` (copy, đổi `app: 'tasks'`).

Màn hình:
- **Đăng nhập** (token, `app: 'tasks'`).
- **Việc của tôi / Tất cả việc**: nhóm Hôm nay / Ngày mai / Trễ hạn, lọc bánh đặt / bánh lẻ, đếm ngược giờ nhận.
- **Chi tiết việc**: nội dung đơn, chữ trên bánh, phụ kiện, ghi chú → Nhận việc → **Chụp ảnh** (camera, nén ~1600px trước khi gửi) → Hoàn thành. Hiện trạng thái "Đã gửi khách" / lỗi + Gửi lại.
- **Phiếu xuất thành phẩm** (GĐ2): lập phiếu, chụp mẻ, chụp từng gato.
- **Quầy** (GĐ2, vai trò staff): phiếu chờ nhận → xem ảnh → xác nhận.
- **Thông báo FCM**: việc mới / việc sắp trễ (thợ), phiếu chờ nhận (quầy). Dùng chung bảng `ChatPushSubscriptions` thêm cột `App` để không bắn thông báo chat sang app Bếp và ngược lại.

Cần làm thêm ở backend cho GĐ4: bus sự kiện `production` + SSE/FCM cho việc mới; endpoint đăng ký thiết bị có `app`.

## Thứ tự đề xuất
1. ✅ GĐ1 backend → 2. ✅ App Flutter tối thiểu cho GĐ1 (thợ dùng được ngay luồng bánh đặt) → 3. GĐ2 kho thành phẩm + POS trừ tồn → 4. Màn Quầy trong app → 5. GĐ3 web khách.
