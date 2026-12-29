# Người hỗ trợ, vi phạm nhiều đối tượng, xử lý kiểm kê lệch: kế hoạch làm

**Spec:** `docs/superpowers/specs/2026-12-29-nguoi-ho-tro-vi-pham-nhieu-nguoi-xu-ly-kiem-ke-design.md`

**Cách làm:** người dùng đã duyệt và bảo làm luôn, làm trực tiếp trong phiên. Quy tắc tính nằm ở tệp thuần, có test chạy bằng `npm run test:unit`; phần chạm CSDL thử qua API trên `ChumChumDB_Test`.

**Ràng buộc:** không thêm thư viện; kho chỉ đổi khi quản lý xác nhận; app cũ vẫn gọi được API; giao diện theo `shared/ui`, không emoji.

**Dễ hỏng nhất (phải thử):** bấm xác nhận 2 lần; hoàn tác bước kiểm kê sau khi xử lý; gắn trùng 1 người; app cũ gửi kiểu một tổ / một người; việc đã xong vẫn thêm người hỗ trợ.

- [ ] 1. `src/lib/production/taskHelpers.ts` + cột đọc `Helpers` ở `tasks.ts`, tab ở `board.ts`, thông báo ở `push.ts`, "của tôi" ở `listTasks` + dashboard, đổi tên ở `hr/config.ts`, chép khi tách việc
- [ ] 2. `src/lib/production/violationTargets.ts` (thuần) + `violations.ts`, API nhận `targets: [{type, groupId, user, penalty}]`
- [ ] 3. `src/lib/production/stocktakeRules.ts` (thuần) + `stocktakeReview.ts`, `PATCH {action:'resolve_stocktake', lines:[{menuItemId, action}], note}`, `buildShiftReport().stocktake`, `listClosedShifts()[].Stocktake`
- [ ] 4. Web: chọn người hỗ trợ, mục Vi phạm, xử lý lệch, báo cáo ca + A4
- [ ] 5. App: như trên + chọn nhiều đối tượng vi phạm
- [ ] 6. Test, thử API trên CSDL thử nghiệm, `npm run build`, `flutter analyze`, cập nhật CLAUDE.md
