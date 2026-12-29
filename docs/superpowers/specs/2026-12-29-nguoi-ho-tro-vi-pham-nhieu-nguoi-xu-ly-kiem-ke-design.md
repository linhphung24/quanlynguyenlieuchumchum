# Người hỗ trợ việc, vi phạm nhiều người, xử lý kiểm kê lệch

Ngày 29/12/2026. Trạng thái: chờ duyệt.

## Vì sao

- Lúc khẩn cấp cần kéo người ở tầng khác vào một việc, nhưng việc chỉ có 1 tổ + 1 người làm.
- Vi phạm lúc ghi chỉ gắn được tổ; cần gắn tổ kèm người ngoài tổ, hoặc chỉ 1 người.
- Kiểm kê cuối ca bị lệch thì chỉ lưu số, không ai được báo, không xử lý được, báo cáo chốt ca không nhắc tới.

## Người dùng đã chốt

- Thiếu hàng do nhân viên: CHỈ ghi vi phạm, không tự trừ lương.
- Hướng làm: người hỗ trợ thêm vào việc; vi phạm nhiều tổ / người; quản lý xử lý từng món lệch, kết quả hiện ở chốt ca.

Các mục còn lại là đề xuất của người thiết kế.

## Không làm

- Không tự đổi kho khi chưa có quản lý xác nhận.
- Không bắt chốt ca chờ kiểm kê xong.
- Không đưa tiền phạt vào bảng lương.
- Không chia tỷ lệ công việc giữa người làm chính và người hỗ trợ.

## Các cách đã cân nhắc

**Người hỗ trợ**
1. (Chọn) Bảng phụ, giữ nguyên người làm chính. Bản app cũ vẫn chạy, luồng tổ không đổi.
2. Đổi người làm thành danh sách ngang hàng (kiểu Plane). Phải sửa mọi chỗ đang dùng người làm chính (chia tab, thông báo, đổi tên nhân viên), không còn ai là người chịu trách nhiệm chính.

**Vi phạm**
1. (Chọn) Một vi phạm có nhiều đối tượng, mỗi đối tượng mức phạt riêng. Phản ánh và chốt chung một chỗ.
2. Mỗi người một vi phạm riêng. Một sự việc bị tách thành nhiều dòng, phản ánh rời rạc.

**Kiểm kê lệch**
1. (Chọn) Quản lý chọn cách xử lý từng món rồi xác nhận một lần cho cả phiếu.
2. Tự cân bằng kho khi đếm xong. Nhanh nhưng đếm sai là sai kho, và trái quy định "quản lý quyết định".
3. Chỉ hiện ở báo cáo ca, quản lý tự sang Kho thành phẩm sửa. Dễ quên, không nối được với phiếu.

## Phần 1. Người hỗ trợ

- Bảng `ProductionTaskHelpers (TaskId, UserName, AddedBy, AddedAt)`, khoá (TaskId, UserName). Tối đa 20 người / việc.
- Thêm / bớt khi tạo việc hoặc khi việc chưa xong, quyền Thêm `Menu_ProductionTasks`. Danh sách chọn: `/api/production/workers`, có lọc theo tổ và đánh dấu người đang trong ca.
- Việc trả thêm `Helpers: string[]`. Ghi nhật ký việc + AuditLog khi đổi.
- "Của tôi" (danh sách và Dashboard) gồm việc mình hỗ trợ.
- Bảng app: người hỗ trợ được xem như thuộc tổ đang giữ việc. Chế độ "Đang làm, Chờ nhận, Dự kiến" hiện việc ở tab Đang làm / Chờ nhận. Chế độ mỗi tab một tổ giữ nguyên tab, thẻ hiện "Hỗ trợ: ...", dùng lọc "Của tôi".
- Người mới thêm nhận thông báo "Bạn được gọi hỗ trợ: ..." (đẩy + chuông). Đổi nội dung, chuyển GẤP, bình luận cũng báo người hỗ trợ.
- Quyền làm bước không đổi (theo vai trò).
- Đổi họ tên nhân viên (`renameEmployeeAccount`) cập nhật bảng này. Tách việc khi bàn giao một phần thì chép người hỗ trợ sang việc mới.
- Giao diện: web (Tạo việc, khung chi tiết, thẻ), app (Lên việc / Sửa việc, chi tiết, thẻ).

## Phần 2. Vi phạm nhiều đối tượng

- Bảng `ProductionViolationTargets (Id, ViolationId, Phase 'initial'|'final', Type 'group'|'user', GroupId, UserName, Penalty)`.
- Ghi vi phạm: chọn 0..n tổ và 0..n người, tổng tối đa 20, không trùng. Mặc định chọn sẵn tổ của việc, bỏ được. Phải có ít nhất 1 đối tượng, trừ khi việc không xác định được tổ và yêu cầu đến từ app cũ.
- Chọn người từ mọi tài khoản có quyền xem Công việc, gồm nhân viên quầy.
- Mức phạt nhập riêng cho từng đối tượng. Phạt của tổ là số chung cho cả tổ, hệ thống không tự chia.
- Chốt lỗi: điền sẵn đối tượng ban đầu, thêm / bớt / đổi mức phạt được.
- Thông báo: thành viên các tổ được chọn + từng người được chọn + những người đang được báo như hiện nay. "Liên quan tôi" tính cả người được gắn.
- Tương thích app cũ: các cột cũ giữ đối tượng đầu tiên, `Penalty` là tổng. API vẫn nhận kiểu gửi cũ.
- Vi phạm cũ không có dòng đối tượng thì đọc từ cột cũ.
- Giao diện app: thay ô chọn 1 bằng chọn nhiều ở màn ghi và chốt. Web: khung chi tiết việc có mục "Vi phạm" để xem và ghi; phản ánh, chốt vẫn làm trên app.

## Phần 3. Xử lý kiểm kê lệch

- Cột `ProductionTasks.StocktakeReview` (JSON): người, giờ, ghi chú, từng món {menuItemId, chênh lệch, cách xử lý}.
- Trạng thái suy ra: chưa kiểm, khớp hết, lệch chờ xử lý, đã xử lý.
- Hoàn thành kiểm kê có lệch: báo quản lý (`managerNames`).
- `PATCH /api/production/tasks/:id {action:'resolve_stocktake', lines, note}`, quyền Thêm `Menu_ProductionTasks`. Phải chọn cách xử lý cho mọi món lệch, ghi chú bắt buộc.

| Lệch | Cách xử lý | Kho |
|---|---|---|
| Thiếu | Hỏng / vỡ chưa ghi huỷ | dòng `waste` bằng số thiếu, vào sổ huỷ hàng |
| Thiếu | Mất, thiếu | dòng `adjust` âm |
| Thừa | Nhập thiếu | dòng `adjust` dương |
| Cả hai | Đếm sai | không đổi |

- Ghi PHẦN CHÊNH LỆCH, không đặt tồn bằng số đếm, vì từ lúc kiểm tới lúc xử lý có thể đã bán hoặc nhập thêm.
- Dòng kho có `RefType 'stocktake'`, `RefId` = việc, unique (RefType, RefId, MenuItemId). Giành phiếu + ghi kho trong 1 transaction nên bấm 2 lần không trừ 2 lần.
- Thiếu làm tồn âm thì vẫn ghi và cảnh báo.
- Hỏng / mất: gỡ các chiếc đang bày trên web, cũ nhất trước (`removeUnitsForWaste`).
- Đã xử lý thì không hoàn tác được bước kiểm kê; sửa tiếp ở Kho thành phẩm.
- Sau khi xác nhận có nút "Ghi vi phạm": điền sẵn nội dung (món thiếu, mã ca) và số tiền = số thiếu × giá bán, chia đều cho những người được chọn, sửa được. Chỉ mở form, quản lý bấm lưu.
- Báo cáo chốt ca (`buildShiftReport`, web + app + in A4): mục "Kiểm kê thành phẩm" gồm trạng thái, số khớp / lệch, từng món lệch, cách xử lý, người xử lý. Lịch sử ca có nhãn "Kiểm kê lệch, chờ xử lý".
- Biên bản kiểm kê A4 in thêm cách xử lý. Bỏ câu "kho không tự đổi" ở khung chi tiết.
- Xử lý được từ web (khung chi tiết việc, báo cáo ca mở tới đó) và app (chi tiết việc).

## Kiểm thử

- Hàm thuần (chia tab người hỗ trợ, chuẩn hoá đối tượng, tính dòng kho từ cách xử lý) viết test trước.
- Chạy thử trên `ChumChumDB_Test`, không ghi vào CSDL thật: tạo việc có người hỗ trợ, vi phạm tổ + 2 người, kiểm kê lệch cả thiếu lẫn thừa, bấm xác nhận 2 lần, mở báo cáo ca.
- `npm run build`, `flutter analyze`. Đưa server lên trước khi phát hành app.

## Tham khảo

- [Plane](https://github.com/makeplane/plane): bảng người nhận việc riêng, một người không trùng 2 lần trên cùng việc.
- [ERPNext](https://github.com/frappe/erpnext) Stock Reconciliation: bỏ món không đổi, ghi chênh lệch khi duyệt phiếu. Không áp dụng phần hạch toán giá trị vì kho thành phẩm chỉ theo số lượng.
- Chỉ học ý tưởng, không chép code (AGPL / GPL).
