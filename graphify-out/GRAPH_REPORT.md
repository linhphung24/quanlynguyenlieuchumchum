# Graph Report - quanlynguyenlieuchumchum  (2026-12-01)

## Corpus Check
- 504 files · ~1,555,555 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 61 file(s) not represented in the graph (top: .xml 16, .plist 8, (none) 7)

## Summary
- 4569 nodes · 11852 edges · 200 communities (137 shown, 63 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 283 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d913ada7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- tasks.ts
- product_picker.dart
- react
- dashboard_screen.dart
- mobile_tasks/lib/models.dart
- source/route.ts
- chat/push.ts
- ui.tsx
- cashVoucherService.ts
- account_screen.dart
- thread_screen.dart
- models.dart
- SummaryPage.tsx
- Thay đổi đã thực hiện
- customerAuth.ts
- expense_screen.dart
- orders.ts
- inventoryReportService.ts
- zaloPersonal.ts
- mobile_tasks/lib/ui/widgets.dart
- mobile/lib/ui/widgets.dart
- package:flutter/material.dart
- production/push.ts
- Kế hoạch: App giao việc sản xuất "Chum Chum Bếp" + Kho thành phẩm + Web cho khách
- api_client.dart
- api.dart
- app/page.tsx
- tasks_screen.dart
- chatClient.ts
- package.json
- ShopApp.tsx
- chat/ui/inbox_screen.dart
- lib/ui/inbox_screen.dart
- lib/push.dart
- dependencies
- common.ts
- import_ipos_menu.js
- logAudit
- review_common.dart
- realtime.dart
- AppDelegate
- einvoices/[id]/route.ts
- PosOrderDrawer.tsx
- pngIcon.ts
- compilerOptions
- String?
- ChumChumBakery_SQLServer.sql
- edit_order_screen.dart
- review.ts
- task_detail_screen.dart
- paidEdit.ts
- MISA ESIGN Open API (V1.0.0)
- Kế hoạch app điện thoại (Flutter) cho Chat đa kênh & CRM
- String?
- migrate_data.js
- Kỹ năng Quản lý Kiến thức và Tự động Test
- fgUnits.ts
- Chum Chum Chat — app điện thoại (Flutter)
- migration_batches.sql
- config.dart
- ref_crypto
- models_test.dart
- files.ts
- shifts.ts
- channel_orders
- DateInput.tsx
- lib/session.dart
- analysis_options.yaml
- cron_zalo_low_stock.js
- finishedGoods.ts
- groups.ts
- mssql
- chat/models.dart
- migrate_trim_product_and_stock_names.js
- meinvoice.ts
- step_screen.dart
- bus.ts
- chumchum_chat/MainActivity.kt
- next.config.js
- sw.js/route.ts
- autonomous.md
- .claude/CLAUDE.md
- deploy_vps.sh
- GEMINI.md
- LaunchImage.imageset/README.md
- migrate_barcode_schema.js
- cakes.ts
- migrate_customers_and_notes.js
- useApp
- migration_stock_opening_adj.sql
- migration_customers.sql
- import_ton_dau_t5_2026.sql
- migration_facebook_connections.sql
- migration_integration_config.sql
- migration_user_groups.sql
- migration_zalo_oauth.sql
- mobile_tasks/pubspec.yaml
- create_task_screen.dart
- Chum Chum Bakery — Quản lý Nguyên liệu
- getCurrentUser
- task_extras.dart
- sales_screen.dart
- mobileAuthService.ts
- next
- send.ts
- hoa-don/layout.tsx
- shifts.ts
- mobile_tasks/analysis_options.yaml
- Chum Chum Bếp (app giao việc sản xuất)
- EInvoicesPage.tsx
- authToken.ts
- Tạo hóa đơn nháp
- mobile_tasks/ios/Runner/Assets.xcassets/LaunchImage.imageset/README.md
- fifoBatchService.ts
- chat/ui/thread_screen.dart
- token/route.ts
- seed_pos_products.js
- wasteTasks.ts
- review_tab.dart
- MISA MEINVOICE Open API (V1.0.0)
- DebtsPage.tsx
- app_services.dart
- KitchenAppPage.tsx
- AppContext.tsx
- purge_stock_and_invoices.js
- [token]/page.tsx
- test_fifo_opening_and_export.js
- Tra cứu & tải hóa đơn
- Biên lai điện tử
- Luồng sử dụng (Use cases)
- Phát hành hóa đơn ký bằng USB Token/File
- settings.ts
- Lấy thông tin xác thực
- chat/store.ts
- index.ts
- Phát hành hóa đơn
- meinvoice-error-codes.md
- summaryReportService.ts
- ImageUpload.tsx
- shop/orders.ts
- einvoice/store.ts
- board.ts
- customerRequest.ts
- chat/ui/widgets.dart
- migrate_chat_schema.js
- migrate_optimize_product_indexes.js
- WorkflowsPage.tsx
- workflows.ts
- chumchum_bep/MainActivity.kt
- shop/layout.tsx
- dependencies
- InvoiceVoucherModal.tsx
- CashVoucherModal.tsx
- userService.ts
- CreateTaskScreen
- scripts
- InvoicesPage.tsx
- sendToCustomer.ts
- display-settings/route.ts
- otp.ts
- next
- check_schema.js
- opening/route.ts
- getInventorySummary
- TextPicker.tsx
- normalizeProductName

## God Nodes (most connected - your core abstractions)
1. `executeNonQuery()` - 251 edges
2. `useApp()` - 165 edges
3. `next` - 155 edges
4. `logAudit()` - 141 edges
5. `Icon()` - 138 edges
6. `react` - 104 edges
7. `executeQuery()` - 102 edges
8. `requirePermission()` - 99 edges
9. `Spinner()` - 61 edges
10. `Thay đổi đã thực hiện` - 56 edges

## Surprising Connections (you probably didn't know these)
- `ProductsPage.tsx — Nhà cung cấp` --references--> `Product`  [INFERRED]
  CLAUDE.md → src/types/index.ts
- `Phân hệ Chat đa kênh & CRM (bản MSSQL — thay thế code Supabase cũ đã mất)` --references--> `saveMessage()`  [INFERRED]
  CLAUDE.md → src/lib/chat/store.ts
- `Chat: ngắt Zalo cá nhân kèm tuỳ chọn xoá lịch sử + danh bạ` --references--> `purgeAccountData()`  [INFERRED]
  CLAUDE.md → src/lib/chat/store.ts
- `Sổ công nợ NCC: chỉ tính công nợ phát sinh từ nhập hàng + gọn giao diện` --references--> `fmtDate()`  [INFERRED]
  CLAUDE.md → src/lib/utils.ts
- `Bảo mật: phiên đăng nhập web bằng cookie, chặn API chưa đăng nhập, băm mật khẩu` --references--> `getCurrentUser()`  [INFERRED]
  CLAUDE.md → src/lib/serverUtils.ts

## Import Cycles
- None detected.

## Communities (200 total, 63 thin omitted)

### Community 0 - "tasks.ts"
Cohesion: 0.07
Nodes (82): App 2.2.0: quyền dashboard theo người dùng + cuộc gọi chat + chưa đọc + tổ / sắp xếp / Giao hàng, App Bếp 1.6.0: quản lý sửa việc / đơn + chọn sản phẩm từ Menu bán, App Bếp 1.7.0: tab cấu hình được + nhóm nhân sự (Quản trị → "App Bếp: tab & nhóm", trang `admin-kitchen-app`, quyền `Menu_Workflows`), App Bếp 1.8.0: mỗi việc 1 món + bước quy trình gắn tổ + bánh bán sẵn bán TỪNG CHIẾC trên web, App điện thoại: tên "ChumChumBakery" + icon logo tiệm (2.2.1), Công việc sản xuất (app "Chum Chum Bếp") — Giai đoạn 1 backend, Cửa hàng online cho khách (`/shop`) — tồn theo kho thành phẩm, trừ kho theo quy trình, graphify (+74 more)

### Community 1 - "product_picker.dart"
Cohesion: 0.07
Nodes (26): b, build, _cache, _cacheAt, _cat, createState, d, _error (+18 more)

### Community 2 - "react"
Cohesion: 0.06
Nodes (78): react, xlsx, Filter, Item, Settings, Tab, TAB_LABEL, WorkflowLite (+70 more)

### Community 3 - "dashboard_screen.dart"
Cohesion: 0.03
Nodes (47): _accountCard, alert, big, bigLabel, build, _chatSub, _chatTile, color (+39 more)

### Community 4 - "mobile_tasks/lib/models.dart"
Cohesion: 0.02
Nodes (117): accessories, actor, actorLabels, address, assignedGroupId, assignedGroupName, assignedTo, at (+109 more)

### Community 5 - "source/route.ts"
Cohesion: 0.24
Nodes (7): dynamic, runtime, allocate(), buildInvoiceData(), BuiltInvoice, MisaInvoiceDetail, OPTION_USER_DEFINED

### Community 6 - "chat/push.ts"
Cohesion: 0.12
Nodes (35): Fix: ChannelsPage "Đang tải..." treo ở lần đầu vào (phải F5), Thông báo đẩy (Web Push) + PWA, DELETE(), dynamic, GET(), POST(), runtime, DELETE() (+27 more)

### Community 7 - "ui.tsx"
Cohesion: 0.08
Nodes (82): Giao diện chung phân hệ Kho + Kế toán (`src/components/shared/ui.tsx`), Quy ước code, BoardTabsEditor(), GroupsEditor(), KitchenAppPage(), NewUserModal(), ShopAdminPage(), k() (+74 more)

### Community 8 - "cashVoucherService.ts"
Cohesion: 0.06
Nodes (44): dynamic, GET(), dynamic, GET(), POST(), dynamic, GET(), DELETE() (+36 more)

### Community 9 - "account_screen.dart"
Cohesion: 0.05
Nodes (40): AccountScreen, _AccountScreenState, action, _address, _apply, _birthday, _busy, _changeAvatar (+32 more)

### Community 10 - "thread_screen.dart"
Cohesion: 0.05
Nodes (40): accountName, _api, _applyThread, _base, _buildComposer, _buildMessages, createState, _customerName (+32 more)

### Community 11 - "models.dart"
Cohesion: 0.05
Nodes (40): accountActive, accountAvatar, accountId, accountName, asBool, asDate, asInt, assignedTo (+32 more)

### Community 12 - "SummaryPage.tsx"
Cohesion: 0.14
Nodes (24): AuditCell(), Icon(), ICON_PATHS, Kpi(), KpiButton(), ProductsPage(), StockCardModal(), Icon() (+16 more)

### Community 13 - "Thay đổi đã thực hiện"
Cohesion: 0.05
Nodes (39): AI tự động trả lời tin nhắn (Facebook + Zalo), App Flutter: build & ký bản cài đặt (Android), Bài học: TypeScript non-optional field gây lỗi compile, Bảo mật: phiên đăng nhập web bằng cookie, chặn API chưa đăng nhập, băm mật khẩu, Chat: ngắt Zalo cá nhân kèm tuỳ chọn xoá lịch sử + danh bạ, Chỉnh sửa Tồn đầu theo tháng (SummaryPage), Cảnh báo Tồn đầu ÂM (Summary), Danh mục SP: ghi đúng người thao tác + cột Người tạo / Người sửa (+31 more)

### Community 14 - "customerAuth.ts"
Cohesion: 0.13
Nodes (45): dynamic, fail(), GET(), noStore, POST(), PUT(), runtime, dynamic (+37 more)

### Community 15 - "expense_screen.dart"
Cohesion: 0.05
Nodes (36): _add, _amount, _amountValue, build, _busy, _cancel, _changed, _content (+28 more)

### Community 16 - "orders.ts"
Cohesion: 0.08
Nodes (49): AI chốt đơn → tạo card Trello (auto + thủ công), Chat: đơn hàng theo mẫu tiệm (Tên / Sđt / Ngày giờ nhận / Địa chỉ / Sản phẩm / Nội dung / Phí ship / Tổng bill / Phụ kiện), dynamic, PATCH(), POST(), runtime, dynamic, POST() (+41 more)

### Community 17 - "inventoryReportService.ts"
Cohesion: 0.15
Nodes (24): Đối chiếu tồn kho + bỏ số giả trên Tổng quan Tài chính, GET(), AGING_BUCKETS, AgingBucketKey, AgingRow, eff(), emptyBuckets(), ExpiryRow (+16 more)

### Community 18 - "zaloPersonal.ts"
Cohesion: 0.10
Nodes (39): DELETE(), dynamic, maxDuration, POST(), runtime, dynamic, GET(), runtime (+31 more)

### Community 19 - "mobile_tasks/lib/ui/widgets.dart"
Cohesion: 0.04
Nodes (49): _Bubble, _DayChip, _ImageViewer, _Bubble, _CallLine, _DayChip, _ImageViewer, _InfoRow (+41 more)

### Community 20 - "mobile/lib/ui/widgets.dart"
Cohesion: 0.08
Nodes (24): AccountTag, avatar, bold, build, channel, channelColor, ChatAvatar, day (+16 more)

### Community 21 - "package:flutter/material.dart"
Cohesion: 0.06
Nodes (23): AppServices, build, ChumChumApp, init, main, services, session, build (+15 more)

### Community 22 - "production/push.ts"
Cohesion: 0.29
Nodes (14): DELETE(), dynamic, POST(), runtime, isFcmConfigured(), groupMemberNames(), deleteProductionDevice(), DeviceRow (+6 more)

### Community 23 - "Kế hoạch: App giao việc sản xuất "Chum Chum Bếp" + Kho thành phẩm + Web cho khách"
Cohesion: 0.12
Nodes (16): API, Bảng, Bảng `ProductionTasks` (tự tạo lần đầu dùng), Bổ sung GĐ1 — Trạng thái giao nhận + lên bánh đặt trong app (ĐÃ LÀM, 17/11/2026), Bổ sung GĐ1 — Đơn sỉ + mức ưu tiên (ĐÃ LÀM, 17/11/2026), Giai đoạn 1 — Công việc sản xuất + bánh đặt (ĐÃ LÀM backend), Giai đoạn 2 — Kho thành phẩm + phiếu xuất bếp → quầy (CHƯA LÀM), Giai đoạn 3 — Web cho khách (CHƯA LÀM) (+8 more)

### Community 24 - "api_client.dart"
Cohesion: 0.06
Nodes (28): absoluteUrl, accessToken, ApiClient, ApiException, AuthStore, baseUrl, clear, delete (+20 more)

### Community 25 - "api.dart"
Cohesion: 0.06
Nodes (31): absoluteUrl, accessToken, ApiClient, AuthStore, baseUrl, clear, delete, deviceName (+23 more)

### Community 26 - "app/page.tsx"
Cohesion: 0.11
Nodes (48): AccountingDashboardPage, AuditLogPage, BatchesPage, CashReportPage, CashVouchersPage, ChatCustomersPage, ChatInboxPage, ChatOrdersPage (+40 more)

### Community 27 - "tasks_screen.dart"
Cohesion: 0.04
Nodes (51): ad, _applyBoard, bd, BoardColumn, boardColumns, boardIcons, busy, _busyIds (+43 more)

### Community 28 - "chatClient.ts"
Cohesion: 0.09
Nodes (56): ShopCategoriesTab(), Channel, CHANNEL_META, ChatStreamEvent, fmtDateTime(), fmtTime(), initialsOf(), OPEN_THREAD_EVENT (+48 more)

### Community 29 - "package.json"
Cohesion: 0.10
Nodes (27): devDependencies, autoprefixer@^10.0.1, eslint@^8, eslint-config-next@14.2.5, postcss@^8, tailwindcss@^3.4.1, @types/node@^20, @types/qrcode@^1.5.5 (+19 more)

### Community 30 - "ShopApp.tsx"
Cohesion: 0.06
Nodes (79): Cửa hàng online: bánh đặt theo mẫu + tài khoản khách bằng SĐT (01/12/2026), CakeOrderPage(), metadata, metadata, TrackOrderPage(), ShopPage(), AccountPage(), metadata (+71 more)

### Community 31 - "chat/ui/inbox_screen.dart"
Cohesion: 0.04
Nodes (44): _openThread, build, _openThread, build, _accountId, _accounts, build, _buildList (+36 more)

### Community 32 - "lib/ui/inbox_screen.dart"
Cohesion: 0.05
Nodes (35): _accountId, _accounts, _buildList, _channel, _channelAccounts, createState, didChangeDependencies, dispose (+27 more)

### Community 33 - "lib/push.dart"
Cohesion: 0.05
Nodes (37): android, DefaultFirebaseOptions, api, available, _loadMode, mode, PushService, register (+29 more)

### Community 34 - "dependencies"
Cohesion: 0.08
Nodes (23): dependencies, cached_network_image, dio, firebase_core, firebase_messaging, flutter, flutter_secure_storage, image_picker (+15 more)

### Community 35 - "common.ts"
Cohesion: 0.18
Nodes (21): dynamic, GET(), dynamic, GET(), POST(), runtime, fetchJson(), signState() (+13 more)

### Community 36 - "import_ipos_menu.js"
Cohesion: 0.17
Nodes (13): APPLY, args, clean(), config, crypto, downloadImage(), fetchMenu(), fs (+5 more)

### Community 37 - "logAudit"
Cohesion: 0.06
Nodes (61): Chặn hàng ngoài danh mục + gán lại dòng "lạc", Fix QUAN TRỌNG: lô FIFO bị trừ 2 lần ("Lô lệch phiếu"), POST(), GET(), DELETE(), GET(), PUT(), GET() (+53 more)

### Community 38 - "review_common.dart"
Cohesion: 0.06
Nodes (31): askReason, build, ctl, highDiscountPercent, list, n, needsApproval, ok (+23 more)

### Community 39 - "realtime.dart"
Cohesion: 0.06
Nodes (29): api, _cancel, ChatEvent, _ctl, data, direction, events, _gen (+21 more)

### Community 40 - "AppDelegate"
Cohesion: 0.08
Nodes (9): Flutter, AppDelegate, SceneDelegate, RunnerTests, AppDelegate, SceneDelegate, RunnerTests, UIKit (+1 more)

### Community 41 - "einvoices/[id]/route.ts"
Cohesion: 0.21
Nodes (19): dynamic, GET(), POST(), runtime, dynamic, GET(), POST(), runtime (+11 more)

### Community 42 - "PosOrderDrawer.tsx"
Cohesion: 0.05
Nodes (90): POS: màn hình phụ (khách nhìn) theo trạng thái + fix popup đóng nhầm ngăn kéo bàn, CustomerDisplayPage(), DisplaySettings, modeOf(), Row(), vnd(), EditLine, EditPaidOrderModal() (+82 more)

### Community 43 - "pngIcon.ts"
Cohesion: 0.15
Nodes (16): GET(), runtime, SIZES, cache, chunk(), crc32(), CRC_TABLE, CREAM (+8 more)

### Community 44 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 45 - "String?"
Cohesion: 0.11
Nodes (13): api, baseUrl, displayName, init, isLoggedIn, login, logout, notice (+5 more)

### Community 46 - "ChumChumBakery_SQLServer.sql"
Cohesion: 0.12
Nodes (26): AuditLog, BatchDeductions, Batches, DailyLog, InvoiceDetails, Invoices, IX_BatchDeductions_BatchId, IX_BatchDeductions_InvoiceId (+18 more)

### Community 47 - "edit_order_screen.dart"
Cohesion: 0.06
Nodes (31): _addItem, build, _cash, createState, data, dispose, EditOrderScreen, _EditOrderScreenState (+23 more)

### Community 48 - "review.ts"
Cohesion: 0.15
Nodes (32): Duyệt tay hóa đơn điện tử đơn POS — CHỈ hóa đơn công ty (trang "Duyệt đơn bán & HĐĐT"), Zalo nhắn khách luôn từ tài khoản "Chum Chum" + hóa đơn công ty gửi bản NHÁP qua Zalo trước khi duyệt (01/12/2026), dynamic, GET(), guard(), POST(), runtime, GET() (+24 more)

### Community 49 - "task_detail_screen.dart"
Cohesion: 0.05
Nodes (38): _action, _actions, api, _body, bold, build, _busy, _canEdit (+30 more)

### Community 50 - "paidEdit.ts"
Cohesion: 0.16
Nodes (18): POST(), getDbPool(), ensurePosOrderSchema(), adjustCustomer(), describeChanges(), detailToLine(), editPaidOrder(), getActiveEInvoice() (+10 more)

### Community 51 - "MISA ESIGN Open API (V1.0.0)"
Cohesion: 0.09
Nodes (21): Authentication, Changelog, Chứng thư số, Các mã lỗi thường gặp, GET /Error — Mô tả các mã lỗi hay gặp, GET /esign/v1/certificates/by-certId — Lấy thông tin chi tiết chứng thư số, GET /esign/v1/certificates/by-userId — Lấy danh sách chứng thư số, GET /esign/v1/signing/status/{transaction_id} — Lấy trạng thái ký (+13 more)

### Community 52 - "Kế hoạch app điện thoại (Flutter) cho Chat đa kênh & CRM"
Cohesion: 0.17
Nodes (11): 0. Có cần làm app riêng ngay không?, 1.1 Xác thực bằng token (ưu tiên cao nhất), 1.2 Thông báo đẩy cho app gốc (FCM), 1.3 Chuẩn hoá API cho client ngoài, 1. Việc bắt buộc ở backend trước khi làm app, 2. Kiến trúc app Flutter, 3. Lộ trình, 4. API app sẽ dùng (đã có sẵn) (+3 more)

### Community 53 - "String?"
Cohesion: 0.05
Nodes (33): build, _busy, createState, didChangeDependencies, dispose, _error, _pass, _server (+25 more)

### Community 54 - "migrate_data.js"
Cohesion: 0.18
Nodes (9): { createClient }, env, fetchAll(), fs, migrate(), sb, sql, sqlConfig (+1 more)

### Community 55 - "Kỹ năng Quản lý Kiến thức và Tự động Test"
Cohesion: 0.20
Nodes (7): 1. Thông tin kết nối, 2. Quy tắc thiết kế/viết code DB, Quy tắc Cơ sở dữ liệu, 1. Kiến thức Nghiệp vụ và Code (Knowledge Base), 2. Quy trình Tự động Test (Auto Testing Workflow), 3. Tiêu chí Báo cáo (Reporting), Kỹ năng Quản lý Kiến thức và Tự động Test

### Community 56 - "fgUnits.ts"
Cohesion: 0.19
Nodes (18): dynamic, GET(), PATCH(), runtime, availableUnitsByItem(), closeUnit(), createUnitsForStep(), ensureUnitSchema() (+10 more)

### Community 57 - "Chum Chum Chat — app điện thoại (Flutter)"
Cohesion: 0.25
Nodes (7): 1. Cấu hình server (làm 1 lần), 2. Firebase (thông báo đẩy), 3. Dựng project Flutter, 4. Phát hành nội bộ, API phía server dành cho app, Chum Chum Chat — app điện thoại (Flutter), Cấu trúc

### Community 58 - "migration_batches.sql"
Cohesion: 0.42
Nodes (8): batch_deductions, batches, idx_batches_exp_date, idx_batches_inv_id, idx_batches_product_date, idx_batches_remaining, idx_bd_batch_id, idx_bd_inv_id

### Community 59 - "config.dart"
Cohesion: 0.15
Nodes (10): Brand, brown, cream, kDefaultServerUrl, orange, Brand, brown, cream (+2 more)

### Community 60 - "ref_crypto"
Cohesion: 0.40
Nodes (5): config, crypto, hashPassword(), main(), sql

### Community 62 - "files.ts"
Cohesion: 0.12
Nodes (27): dynamic, GET(), runtime, dynamic, POST(), POST(), dynamic, IMG (+19 more)

### Community 63 - "shifts.ts"
Cohesion: 0.08
Nodes (55): Phiếu chi bán hàng lập trên app (thay thu/chi két trên web) — app 2.3.0, GET(), POST(), dynamic, GET(), runtime, dynamic, GET() (+47 more)

### Community 64 - "channel_orders"
Cohesion: 0.36
Nodes (7): channel_orders, idx_channel_orders_sig, idx_channel_orders_thread, channel_messages, channel_threads, idx_channel_messages_thread, idx_channel_threads_channel_time

### Community 65 - "DateInput.tsx"
Cohesion: 0.60
Nodes (4): DateInput(), DateInputProps, toDisplay(), toISO()

### Community 66 - "lib/session.dart"
Cohesion: 0.05
Nodes (34): absoluteUrl, api, AppModule, avatarUrl, baseUrl, canAssign, chat, displayName (+26 more)

### Community 67 - "analysis_options.yaml"
Cohesion: 0.50
Nodes (3): analyzer, exclude, include

### Community 69 - "finishedGoods.ts"
Cohesion: 0.12
Nodes (20): dynamic, POST(), runtime, dynamic, GET(), runtime, dynamic, GET() (+12 more)

### Community 70 - "groups.ts"
Cohesion: 0.16
Nodes (19): DELETE(), dynamic, PUT(), runtime, dynamic, GET(), POST(), runtime (+11 more)

### Community 71 - "mssql"
Cohesion: 0.08
Nodes (13): mssql, config, sql, config, sql, config, sql, config (+5 more)

### Community 72 - "chat/models.dart"
Cohesion: 0.05
Nodes (40): accountActive, accountAvatar, accountId, accountName, asBool, asDate, asInt, assignedTo (+32 more)

### Community 74 - "meinvoice.ts"
Cohesion: 0.17
Nodes (27): Hóa đơn điện tử bán hàng (MISA meInvoice), connInfo(), dynamic, GET(), POST(), PUT(), runtime, authed() (+19 more)

### Community 75 - "step_screen.dart"
Cohesion: 0.05
Nodes (34): _addTile, build, _camera, _canPartial, _checklistLeft, createState, dispose, _fileName (+26 more)

### Community 76 - "bus.ts"
Cohesion: 0.19
Nodes (10): dynamic, GET(), runtime, register(), startChatBackground(), ChatEvent, g, getChatBus() (+2 more)

### Community 95 - "cakes.ts"
Cohesion: 0.13
Nodes (31): dynamic, GET(), POST(), runtime, sizesText(), dynamic, GET(), runtime (+23 more)

### Community 97 - "useApp"
Cohesion: 0.10
Nodes (25): AccountingDashboardPage(), DashboardData, Conflict, ConflictMode, ProductOption, Props, qty(), RemapProductModal() (+17 more)

### Community 98 - "migration_stock_opening_adj.sql"
Cohesion: 0.83
Nodes (3): set_updated_at(), stock_opening_adj, trg_stock_opening_adj_updated_at

### Community 125 - "mobile_tasks/pubspec.yaml"
Cohesion: 0.06
Nodes (31): dependencies, cached_network_image, dio, firebase_core, firebase_messaging, flutter, flutter_localizations, flutter_secure_storage (+23 more)

### Community 126 - "create_task_screen.dart"
Cohesion: 0.03
Nodes (68): _accessories, _addRefPhotos, _address, _assignee, build, _busy, _cakeMsg, createState (+60 more)

### Community 127 - "Chum Chum Bakery — Quản lý Nguyên liệu"
Cohesion: 0.15
Nodes (12): Chum Chum Bakery — Quản lý Nguyên liệu, Chạy dev, Cấu trúc project, Database tables (Supabase), Email Alerts (`POST /api/alerts`), Env vars cần có, FIFO Batch Tracking, Không làm (+4 more)

### Community 128 - "getCurrentUser"
Cohesion: 0.07
Nodes (54): POST(), DELETE(), PUT(), POST(), DELETE(), GET(), getSafeHeaderUser(), POST() (+46 more)

### Community 129 - "task_extras.dart"
Cohesion: 0.05
Nodes (40): LoginScreen, InboxScreen, ThreadScreen, LoginScreen, SettingsScreen, _add, _adding, api (+32 more)

### Community 130 - "sales_screen.dart"
Cohesion: 0.05
Nodes (34): _LoginScreenState, _InboxScreenState, _ThreadScreenState, bold, children, color, createState, _CurrentShiftTab (+26 more)

### Community 131 - "mobileAuthService.ts"
Cohesion: 0.07
Nodes (43): App 2.5.0: Tài khoản của tôi (hồ sơ, ảnh đại diện, đổi mật khẩu) + tên/ảnh/chức vụ ở góc app, App điện thoại Flutter (`mobile/`) + đăng nhập bằng token, App điện thoại gộp "Chum Chum" 2.0.0 (Dashboard: Chat · Giao việc · Bán hàng), dynamic, POST(), runtime, GET(), dynamic (+35 more)

### Community 132 - "next"
Cohesion: 0.09
Nodes (43): Bánh bán sẵn: bàn giao một phần ở bước "chụp từng chiếc" (app 2.2.2), dynamic, GET(), runtime, dynamic, POST(), runtime, DELETE() (+35 more)

### Community 133 - "send.ts"
Cohesion: 0.21
Nodes (16): Chat: gửi ảnh & tệp đính kèm, Chat: nhiều tài khoản Zalo cá nhân + hiển thị tài khoản gửi/nhận, dynamic, POST(), runtime, sendFbAttachment(), sendFbText(), MAX_FILES_PER_SEND (+8 more)

### Community 135 - "shifts.ts"
Cohesion: 0.15
Nodes (32): POS: ca bán hàng + báo cáo chốt ca (làm lại), POS: đối soát chuyển khoản khi chốt ca + sửa đơn đã thanh toán + chiết khấu % từng món + nút cảm ứng, chatSummary(), dynamic, GET(), num(), salesSummary(), taskSummary() (+24 more)

### Community 136 - "mobile_tasks/analysis_options.yaml"
Cohesion: 0.33
Nodes (5): analyzer, exclude, include, linter, rules

### Community 137 - "Chum Chum Bếp (app giao việc sản xuất)"
Cohesion: 0.20
Nodes (9): Build, Bản 2.0.0 — Dashboard, Bản 2.1.0 — Bán hàng bước 2 (Quản lý / Kế toán / Thủ kho), Bảng theo cột (bản 1.3.0) — giống Trello "GATO HÀNG ĐẶT", Chum Chum (app gộp: Chat khách hàng · Giao việc bếp · Bán hàng), Chức năng (bản 1.0.0), Phân hệ Công việc (lịch sử app Chum Chum Bếp), Thay Trello (bản 1.4.0) (+1 more)

### Community 138 - "EInvoicesPage.tsx"
Cohesion: 0.23
Nodes (23): Buyer, BuyerFields(), buyerOf(), EInvoice, einvoiceApi(), invNumber(), openInvoicePdf(), SOURCE_LABEL (+15 more)

### Community 139 - "authToken.ts"
Cohesion: 0.11
Nodes (27): ACCESS_TOKEN_TTL_SEC, AccessTokenPayload, b64url(), b64urlDecode(), enc, getSecret(), hmacKey(), SESSION_COOKIE (+19 more)

### Community 140 - "Tạo hóa đơn nháp"
Cohesion: 0.18
Nodes (11): DELETE /invoiceweb/delete — Xóa hóa đơn nháp, GET /invoiceweb/viewrefid — Xem trước hóa đơn (RefID), POST /invoiceweb/getlist — Lấy DS hóa đơn (RefID), POST /invoiceweb/insert — Tạo hóa đơn nháp, POST /invoiceweb/paging/calculating — Lấy phân trang HĐ từ MTT, POST /invoiceweb/paging — Lấy phân trang HĐ thường, POST /invoiceweb/preview — Xem trước hóa đơn (json), POST /invoiceweb/templates — Lấy DS mẫu hóa đơn (+3 more)

### Community 145 - "fifoBatchService.ts"
Cohesion: 0.15
Nodes (19): GET(), GET(), POST(), summarize(), GET(), computeFifoPlan(), FifoPriceResult, FifoRebuildPlan (+11 more)

### Community 146 - "chat/ui/thread_screen.dart"
Cohesion: 0.05
Nodes (40): accountName, _api, _applyThread, _base, _buildComposer, _buildMessages, createState, _customerName (+32 more)

### Community 147 - "token/route.ts"
Cohesion: 0.23
Nodes (17): dynamic, POST(), runtime, dynamic, POST(), runtime, dynamic, POST() (+9 more)

### Community 148 - "seed_pos_products.js"
Cohesion: 0.40
Nodes (3): config, items, sql

### Community 149 - "wasteTasks.ts"
Cohesion: 0.05
Nodes (83): Kho thành phẩm: hạn dùng (date) + cảnh báo hết hạn + huỷ hàng, Thông báo Zalo tồn kho: nhiều giờ gửi trong ngày + làm lại giao diện, Zalo báo hạn dùng bánh mỗi sáng + POS bán tại quầy trừ kho thành phẩm, dynamic, GET(), POST(), dynamic, GET() (+75 more)

### Community 150 - "review_tab.dart"
Cohesion: 0.03
Nodes (58): _actions, _approve, _body, build, _busy, _buyer, _changed, createState (+50 more)

### Community 151 - "MISA MEINVOICE Open API (V1.0.0)"
Cohesion: 0.20
Nodes (9): Authentication, Changelog, Chứng thư số, GET /invoice/get-certificates — Lấy danh sách chứng thư số, GET /invoice/templates — Lấy danh sách mẫu hóa đơn, MISA MEINVOICE Open API (V1.0.0), Mẫu hóa đơn, Overview (+1 more)

### Community 152 - "DebtsPage.tsx"
Cohesion: 0.19
Nodes (17): DebtOpeningModal(), DebtPrintModal(), DebtPrintModalProps, DebtsPage(), Icon(), ICON_PATHS, Kpi(), StatusBadge() (+9 more)

### Community 153 - "app_services.dart"
Cohesion: 0.06
Nodes (20): accountCount, AppScope, messengerKey, navigatorKey, of, openThreadId, push, realtime (+12 more)

### Community 154 - "KitchenAppPage.tsx"
Cohesion: 0.08
Nodes (25): blank(), BoardConfig, BoardStatus, BoardTab, CandidateUser, DUE_LABELS, FULFILL_LABELS, Group (+17 more)

### Community 155 - "AppContext.tsx"
Cohesion: 0.07
Nodes (34): Vai trò mới: Nhân viên trực page (`trucpage`) tách khỏi Nhân viên bán hàng (`staff`), inter, metadata, RootLayout(), viewport, CalcPage(), Props, BatchesTab() (+26 more)

### Community 156 - "purge_stock_and_invoices.js"
Cohesion: 0.18
Nodes (14): args, beforeIndex, config, env, envPath, fs, getTodayStamp(), handleDryRun() (+6 more)

### Community 157 - "[token]/page.tsx"
Cohesion: 0.33
Nodes (8): EMPTY, Field(), Form, Info, InvoiceRequestPage(), money(), Notice(), Shell()

### Community 159 - "Tra cứu & tải hóa đơn"
Cohesion: 0.29
Nodes (7): POST /invoice/Download — Tải dữ liệu hóa đơn, POST /invoice/paging — Lấy hóa đơn theo ký hiệu, POST /invoice/publishview — Xem HĐ sau phát hành, POST /invoice/sendemail — Gửi email cho khách hàng, POST /invoice/status — Lấy trạng thái hóa đơn, POST /invoice/voucher-paper — Chuyển đổi hóa đơn giấy, Tra cứu & tải hóa đơn

### Community 160 - "Biên lai điện tử"
Cohesion: 0.33
Nodes (6): Biên lai điện tử, GET /receipt123/templates — Lấy danh sách mẫu biên lai, POST /receipt123/Download — Tải dữ liệu biên lai, POST /receipt123 — Phát hành biên lai, POST /receipt123/status — Lấy trạng thái biên lai, POST /receipt123/token — Lấy token biên lai

### Community 161 - "Luồng sử dụng (Use cases)"
Cohesion: 0.33
Nodes (6): Luồng sử dụng (Use cases), Lưu ý khi bắt đầu, Phát hành hóa đơn lên cloud, Phát hành hóa đơn lên Cloud (ký số bằng USB token), Tạo hóa đơn nháp lên web app Meinvoice, Xử lý Response

### Community 162 - "Phát hành hóa đơn ký bằng USB Token/File"
Cohesion: 0.40
Nodes (5): Phát hành hóa đơn ký bằng USB Token/File, POST {computerName}:12019/api/SignXML — Ký số dữ liệu XML, POST /invoice/publishing/token — Phát hành XML đã ký số, POST /invoice/publishing/token — Tạo XML hóa đơn, Message

### Community 163 - "settings.ts"
Cohesion: 0.11
Nodes (35): Cửa hàng online: bỏ iPOS — nhập menu 1 lần + tự quản lý danh mục, POS: trang "Đơn đặt hàng web" + quy trình đơn web mới + tồn thành phẩm dùng chung POS ↔ web (01/12/2026), dynamic, GET(), PUT(), runtime, dynamic, GET() (+27 more)

### Community 164 - "Lấy thông tin xác thực"
Cohesion: 0.50
Nodes (4): Lấy thông tin xác thực, POST /invoice/2fa — Xác thực tài khoản bước 2, POST /invoice/token — Lấy mã xác thực, POST /invoice/token/refresh — Làm mới mã xác thực

### Community 165 - "chat/store.ts"
Cohesion: 0.11
Nodes (37): Kết nối nhanh Zalo OA (OAuth 1 chạm, giống Facebook), dynamic, GET(), dynamic, POST(), runtime, Attachment, CHANNEL_LABELS (+29 more)

### Community 166 - "index.ts"
Cohesion: 0.08
Nodes (27): AppContext.tsx, dynamic, GET(), CompanyInfoPage(), AppContextValue, getSupplierDebtDetail(), getSupplierDebtSummary(), AppModule (+19 more)

### Community 167 - "Phát hành hóa đơn"
Cohesion: 0.67
Nodes (3): Phát hành hóa đơn, POST /invoice/publishing — Phát hành hóa đơn/vé, POST /invoice/unpublishview — Xem HĐ trước phát hành

### Community 169 - "summaryReportService.ts"
Cohesion: 0.23
Nodes (9): Xuất Excel dạng báo cáo: Kho hàng & Giá vốn + NXT chi tiết, GET(), GET(), getPeriodMovements(), getStockCardReport(), PeriodMovement, StockCardItem, StockCardReport (+1 more)

### Community 171 - "shop/orders.ts"
Cohesion: 0.10
Nodes (27): Cửa hàng online: khu "Bánh gato" chia tab theo giá + lọc "Chỉ hiện còn hàng", dynamic, GET(), runtime, dynamic, POST(), runtime, dynamic (+19 more)

### Community 172 - "einvoice/store.ts"
Cohesion: 0.12
Nodes (24): dynamic, PUT(), runtime, EInvoiceLineInput, clearCompanyRequest(), CreateInput, DEFAULT_SETTINGS, EInvoiceRow (+16 more)

### Community 173 - "board.ts"
Cohesion: 0.07
Nodes (43): DELETE(), dynamic, GET(), PUT(), runtime, dynamic, GET(), POST() (+35 more)

### Community 174 - "customerRequest.ts"
Cohesion: 0.16
Nodes (19): dynamic, GET(), runtime, dynamic, GET(), POST(), runtime, getRequestInfo() (+11 more)

### Community 175 - "chat/ui/widgets.dart"
Cohesion: 0.08
Nodes (24): AccountTag, avatar, bold, build, channel, channelColor, ChatAvatar, day (+16 more)

### Community 176 - "migrate_chat_schema.js"
Cohesion: 0.40
Nodes (3): config, sql, steps

### Community 178 - "WorkflowsPage.tsx"
Cohesion: 0.07
Nodes (80): ACTORS, blankDraft(), Draft, FlowStrip(), KIND_HINT, newStep(), PHASE_RANK, PHASES (+72 more)

### Community 179 - "workflows.ts"
Cohesion: 0.08
Nodes (37): DELETE(), dynamic, PUT(), runtime, dynamic, GET(), POST(), runtime (+29 more)

### Community 181 - "shop/layout.tsx"
Cohesion: 0.40
Nodes (3): metadata, serif, viewport

### Community 182 - "dependencies"
Cohesion: 0.15
Nodes (13): dependencies, mssql@^12.7.0, next@^14.2.5, qrcode@^1.5.4, react@^18, react-dom@^18, web-push@^3.6.7, xlsx@^0.18.5 (+5 more)

### Community 183 - "InvoiceVoucherModal.tsx"
Cohesion: 0.18
Nodes (14): Giao diện Quản lý Kho & Mang WinForms lên Web, Tồn kho + lô FIFO gom theo mã sản phẩm (ProductId), KHÔNG theo tên, RecipeCalcPage(), InvoiceVoucherModalProps, RecipesPage(), DecimalInput(), DecimalInputProps, ProductPickerProps (+6 more)

### Community 185 - "CashVoucherModal.tsx"
Cohesion: 0.24
Nodes (13): CashVoucherModalProps, AccountCell(), CashVouchersPage(), Icon(), ICON_PATHS, Kpi(), VoucherPrintModal(), VoucherPrintModalProps (+5 more)

### Community 186 - "userService.ts"
Cohesion: 0.09
Nodes (47): Chat: phân quyền tài khoản chat theo từng người dùng, dynamic, GET(), runtime, dynamic, GET(), dynamic, GET() (+39 more)

### Community 188 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, db:purge-stock, dev, dev:3001, dev:3005, lint, start

### Community 189 - "InvoicesPage.tsx"
Cohesion: 0.29
Nodes (12): InvoicePrintModal(), InvoicePrintModalProps, Icon(), ICON_PATHS, InvoicesPage(), Kpi(), StatusBadge(), TabButton() (+4 more)

### Community 190 - "sendToCustomer.ts"
Cohesion: 0.30
Nodes (13): CUSTOMER_ZALO_SETTING, CustomerTarget, findByPhoneOnPersonal(), findOnAnyAccount(), findThreadOnAccount(), getCustomerZaloAccount(), phoneVariants(), plain() (+5 more)

### Community 191 - "display-settings/route.ts"
Cohesion: 0.31
Nodes (9): dynamic, GET(), PUT(), runtime, DEFAULTS, ensureSchema(), getDisplaySettings(), PosDisplaySettings (+1 more)

### Community 192 - "otp.ts"
Cohesion: 0.21
Nodes (10): isHashedPassword(), MIN_PASSWORD_LENGTH, verifyPassword(), consumeOtp(), ensureOtpSchema(), hashCode(), OTP_PURPOSES, otpKey() (+2 more)

### Community 193 - "next"
Cohesion: 0.06
Nodes (47): next, dynamic, POST(), dynamic, GET(), PUT(), dynamic, GET() (+39 more)

### Community 195 - "opening/route.ts"
Cohesion: 0.48
Nodes (6): dynamic, GET(), POST(), getSupplierOpeningDebts(), saveBulkSupplierOpeningDebts(), saveSupplierOpeningDebt()

### Community 196 - "getInventorySummary"
Cohesion: 0.67
Nodes (3): Phân hệ Kế toán: nhóm menu "Báo cáo" (mẫu báo cáo tồn kho kiểu MISA), GET(), getInventorySummary()

### Community 200 - "normalizeProductName"
Cohesion: 0.70
Nodes (4): NameSuggestion, normalizeProductName(), suggestProducts(), tokens()

## Knowledge Gaps
- **1115 isolated node(s):** `b`, `build`, `_cache`, `_cacheAt`, `_cat` (+1110 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2131 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **63 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `next` to `getCurrentUser`, `mobileAuthService.ts`, `next`, `send.ts`, `chat/push.ts`, `source/route.ts`, `cashVoucherService.ts`, `shifts.ts`, `hoa-don/layout.tsx`, `authToken.ts`, `customerAuth.ts`, `orders.ts`, `fifoBatchService.ts`, `zaloPersonal.ts`, `token/route.ts`, `inventoryReportService.ts`, `wasteTasks.ts`, `production/push.ts`, `app/page.tsx`, `AppContext.tsx`, `package.json`, `ShopApp.tsx`, `common.ts`, `settings.ts`, `chat/store.ts`, `index.ts`, `logAudit`, `einvoices/[id]/route.ts`, `summaryReportService.ts`, `shop/orders.ts`, `einvoice/store.ts`, `board.ts`, `customerRequest.ts`, `review.ts`, `paidEdit.ts`, `workflows.ts`, `shop/layout.tsx`, `dependencies`, `fgUnits.ts`, `userService.ts`, `files.ts`, `shifts.ts`, `display-settings/route.ts`, `opening/route.ts`, `getInventorySummary`, `finishedGoods.ts`, `groups.ts`, `meinvoice.ts`, `bus.ts`, `cakes.ts`?**
  _High betweenness centrality (0.117) - this node is a cross-community bridge._
- **What connects `b`, `build`, `_cache` to the rest of the system?**
  _1115 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `tasks.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07375844842785777 - nodes in this community are weakly interconnected._
- **Why does `executeNonQuery()` connect `getCurrentUser` to `tasks.ts`, `mobileAuthService.ts`, `next`, `chat/push.ts`, `shifts.ts`, `cashVoucherService.ts`, `customerAuth.ts`, `orders.ts`, `zaloPersonal.ts`, `token/route.ts`, `wasteTasks.ts`, `production/push.ts`, `common.ts`, `settings.ts`, `logAudit`, `chat/store.ts`, `index.ts`, `einvoices/[id]/route.ts`, `shop/orders.ts`, `einvoice/store.ts`, `board.ts`, `review.ts`, `paidEdit.ts`, `workflows.ts`, `fgUnits.ts`, `userService.ts`, `files.ts`, `shifts.ts`, `display-settings/route.ts`, `next`, `otp.ts`, `opening/route.ts`, `finishedGoods.ts`, `groups.ts`, `meinvoice.ts`, `cakes.ts`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Should `product_picker.dart` be split into smaller, more focused modules?**
  _Cohesion score 0.07142857142857142 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `ui.tsx`, `EInvoicesPage.tsx`, `SummaryPage.tsx`, `DebtsPage.tsx`, `KitchenAppPage.tsx`, `app/page.tsx`, `AppContext.tsx`, `[token]/page.tsx`, `chatClient.ts`, `package.json`, `ShopApp.tsx`, `index.ts`, `PosOrderDrawer.tsx`, `ImageUpload.tsx`, `WorkflowsPage.tsx`, `dependencies`, `InvoiceVoucherModal.tsx`, `CashVoucherModal.tsx`, `InvoicesPage.tsx`, `DateInput.tsx`, `TextPicker.tsx`, `useApp`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Should `react` be split into smaller, more focused modules?**
  _Cohesion score 0.06019766397124888 - nodes in this community are weakly interconnected._