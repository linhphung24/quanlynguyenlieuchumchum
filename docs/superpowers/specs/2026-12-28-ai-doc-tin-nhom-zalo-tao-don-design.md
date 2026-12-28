# AI đọc tin nhóm Zalo và tạo đơn từ

> **Đổi hướng 28/12/2026:** dùng Zalo Bot riêng thay cho đọc mọi tin bằng Zalo cá nhân. Nhân viên nhắc tên bot thì bot mới nhận tin, nên bỏ lọc từ khoá, bỏ đọc tin trước đó và bỏ "Lấy danh sách từ Zalo". Thiếu thông tin thì bot hỏi lại trong nhóm. Phần AI đọc, tạo đơn chờ duyệt và Tin cần xem giữ nguyên. Chi tiết hiện hành ở CLAUDE.md, mục "Bot Zalo nhận đơn từ trong nhóm".

**Mục đích.** Nhân viên quen xin nghỉ bằng tin nhắn trong nhóm "CÔNG VÀ LƯƠNG". Hệ thống đọc tin đó và tạo đơn từ,
quản lý không phải gõ lại. Quản lý vẫn là người duyệt.

**Không làm.** Không tự duyệt. Không tạo đơn khi không chắc ai xin / ngày nào. Không đọc các nhóm khác, không đọc tin riêng.

## Cách làm đã cân nhắc
1. **Tạo đơn chờ duyệt (đã chọn).** AI hiểu nhầm thì chỉ mất 1 lần bấm Từ chối.
2. Tạo và duyệt luôn: nhanh hơn, nhưng hiểu nhầm là sai công và lương.
3. Chỉ gợi ý, quản lý tự bấm tạo: an toàn nhất nhưng không bớt được bao nhiêu việc.

## Luồng
Tin nhóm mới (không phải tin tự gửi, không phải tin đồng bộ lịch sử) của đúng nhóm đã chọn
→ lọc từ khoá trên server → ghi `HrZaloIntake` (unique `MessageId`, mỗi tin xử lý 1 lần)
→ AI trả JSON → server kiểm tra → `createRequest` (đủ mọi ràng buộc sẵn có) → trả lời vào nhóm.

Đưa vào "Tin cần xem" thay vì tạo đơn khi: người gửi chưa gắn nhân viên · xin hộ người khác · AI không chắc · báo huỷ đơn ·
đổi ca · thiếu giờ (quên chấm, tăng ca) · trùng đơn · AI lỗi / hết hạn mức · mọi lỗi của `createRequest`.

- Nghỉ: còn đủ phép → Nghỉ phép năm, không đủ / không có phép → Nghỉ không lương. Nhân viên nói rõ "không lương" thì theo đó.
- Không nói lý do → "Xin nghỉ qua nhóm Zalo". Lý do luôn kèm nguyên văn tin.
- Ngày "hôm nay / mai" tính theo lúc GỬI tin, giờ Việt Nam.
- Nội dung gửi AI: tin đang xét + tối đa 5 tin trước đó trong 3 giờ; người gửi ghi là "Người gửi" / "Người khác"; che SĐT theo cấu hình AI.

## Dữ liệu
- `HrSettings.zalo_intake` `{enabled, threadId, reply}` — mặc định TẮT.
- `HrZaloMembers (AccountId, ZaloUid)` → `UserId` | `Ignored`. Mã Zalo có thể khác nhau theo tài khoản nhìn nên khoá theo cả tài khoản.
- `HrZaloIntake`: tin, trạng thái (processing / created / review / ignored / dismissed), kết quả AI, ghi chú, đơn đã tạo.

## Giao diện
- Ca làm & Quy định → Quy định: bật / tắt, chọn nhóm, trả lời vào nhóm, gắn thành viên với nhân viên, ô thử đọc (không ghi gì).
- Đơn từ: dải báo "N tin nhóm Zalo cần xem" → danh sách, "Tạo đơn" mở form tạo hộ điền sẵn, hoặc "Bỏ qua".

## Giới hạn
Zalo cá nhân dùng thư viện không chính thức: mất kết nối thì tin trong lúc đó có thể sót. Đơn tạo trên app vẫn như cũ.
