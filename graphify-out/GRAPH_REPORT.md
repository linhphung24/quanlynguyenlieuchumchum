# Graph Report - quanlynguyenlieuchumchum  (2026-12-01)

## Corpus Check
- 507 files · ~1,557,037 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 63 file(s) not represented in the graph (top: .xml 16, (none) 8, .plist 8)

## Summary
- 4629 nodes · 11909 edges · 196 communities (133 shown, 63 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 283 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d261370e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- tasks.ts
- product_picker.dart
- react
- dashboard_screen.dart
- mobile_tasks/lib/models.dart
- env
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
- requirePermission
- lib/push.dart
- dependencies
- services/push.dart
- import_ipos_menu.js
- logAudit
- review_common.dart
- realtime.dart
- AppDelegate
- einvoice/store.ts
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
- mobile_tasks/lib/ui/login_screen.dart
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
- executeNonQuery
- groups.ts
- mssql
- chat/models.dart
- migrate_trim_product_and_stock_names.js
- meinvoice.ts
- step_screen.dart
- fgExpiryAlert.ts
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
- middleware.ts
- wasteTasks.ts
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
- fgExpiry.ts
- review_tab.dart
- MISA MEINVOICE Open API (V1.0.0)
- index.ts
- profileService.ts
- recipeService.ts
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
- zaloAlertService.ts
- Phát hành hóa đơn
- meinvoice-error-codes.md
- summaryReportService.ts
- ImageUpload.tsx
- graphify
- Build app iOS bằng GitHub Actions (không cần máy Mac)
- board.ts
- customerRequest.ts
- mobile/lib/firebase_options.dart
- migrate_chat_schema.js
- migrate_optimize_product_indexes.js
- WorkflowsPage.tsx
- workflows.ts
- chumchum_bep/MainActivity.kt
- dependencies
- access.ts
- CreateTaskScreen
- scripts
- sendToCustomer.ts
- serverAuth.ts
- userService.ts
- common.ts
- check_schema.js
- opening/route.ts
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
- `AppContext.tsx` --references--> `AppContextValue`  [INFERRED]
  CLAUDE.md → src/contexts/AppContext.tsx
- `Phân hệ Chat đa kênh & CRM (bản MSSQL — thay thế code Supabase cũ đã mất)` --references--> `saveMessage()`  [INFERRED]
  CLAUDE.md → src/lib/chat/store.ts
- `Chat: ngắt Zalo cá nhân kèm tuỳ chọn xoá lịch sử + danh bạ` --references--> `purgeAccountData()`  [INFERRED]
  CLAUDE.md → src/lib/chat/store.ts
- `Sổ công nợ NCC: chỉ tính công nợ phát sinh từ nhập hàng + gọn giao diện` --references--> `fmtDate()`  [INFERRED]
  CLAUDE.md → src/lib/utils.ts

## Import Cycles
- None detected.

## Communities (196 total, 63 thin omitted)

### Community 0 - "tasks.ts"
Cohesion: 0.07
Nodes (48): App 2.2.0: quyền dashboard theo người dùng + cuộc gọi chat + chưa đọc + tổ / sắp xếp / Giao hàng, App Bếp 1.8.0: mỗi việc 1 món + bước quy trình gắn tổ + bánh bán sẵn bán TỪNG CHIẾC trên web, Cửa hàng online cho khách (`/shop`) — tồn theo kho thành phẩm, trừ kho theo quy trình, StoredFile, sendPhotosToCustomer(), BoardTab, createUnitsForStep(), unitCount() (+40 more)

### Community 1 - "product_picker.dart"
Cohesion: 0.07
Nodes (26): b, build, _cache, _cacheAt, _cat, createState, d, _error (+18 more)

### Community 2 - "react"
Cohesion: 0.06
Nodes (76): react, Filter, Item, Settings, Tab, TAB_LABEL, WorkflowLite, Category (+68 more)

### Community 3 - "dashboard_screen.dart"
Cohesion: 0.04
Nodes (46): _accountCard, alert, big, bigLabel, build, _chatSub, _chatTile, color (+38 more)

### Community 4 - "mobile_tasks/lib/models.dart"
Cohesion: 0.02
Nodes (117): accessories, actor, actorLabels, address, assignedGroupId, assignedGroupName, assignedTo, at (+109 more)

### Community 5 - "env"
Cohesion: 0.04
Nodes (47): defaults, env, runs-on, steps, timeout-minutes, concurrency, cancel-in-progress, group (+39 more)

### Community 6 - "chat/push.ts"
Cohesion: 0.08
Nodes (46): Fix: ChannelsPage "Đang tải..." treo ở lần đầu vào (phải F5), Thông báo đẩy (Web Push) + PWA, DELETE(), dynamic, GET(), POST(), runtime, DELETE() (+38 more)

### Community 7 - "ui.tsx"
Cohesion: 0.08
Nodes (100): Giao diện chung phân hệ Kho + Kế toán (`src/components/shared/ui.tsx`), BoardTabsEditor(), KitchenAppPage(), ShopAdminPage(), k(), ShopCakesTab(), ShopCategoriesTab(), ShopCustomersTab() (+92 more)

### Community 8 - "cashVoucherService.ts"
Cohesion: 0.07
Nodes (41): dynamic, GET(), dynamic, GET(), POST(), dynamic, GET(), DELETE() (+33 more)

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
Cohesion: 0.10
Nodes (33): Fix: lọc kỳ lệch 1 ngày do múi giờ (phiếu ngày cuối tháng "mất" khỏi Công nợ), Phiếu thu/chi + Sổ quỹ tiền mặt: gọn giao diện + fix lọc kỳ múi giờ, Quy ước code, Xuất Excel dạng báo cáo: Kho hàng & Giá vốn + NXT chi tiết, xlsx, AuditCell(), Icon(), ICON_PATHS (+25 more)

### Community 13 - "Thay đổi đã thực hiện"
Cohesion: 0.05
Nodes (37): AI tự động trả lời tin nhắn (Facebook + Zalo), App Flutter: build & ký bản cài đặt (Android), App điện thoại Flutter (`mobile/`) + đăng nhập bằng token, AppContext.tsx, Bài học: TypeScript non-optional field gây lỗi compile, Chat: ngắt Zalo cá nhân kèm tuỳ chọn xoá lịch sử + danh bạ, Chỉnh sửa Tồn đầu theo tháng (SummaryPage), Cảnh báo Tồn đầu ÂM (Summary) (+29 more)

### Community 14 - "customerAuth.ts"
Cohesion: 0.06
Nodes (77): dynamic, fail(), GET(), noStore, POST(), PUT(), runtime, dynamic (+69 more)

### Community 15 - "expense_screen.dart"
Cohesion: 0.05
Nodes (36): _add, _amount, _amountValue, build, _busy, _cancel, _changed, _content (+28 more)

### Community 16 - "orders.ts"
Cohesion: 0.10
Nodes (40): AI chốt đơn → tạo card Trello (auto + thủ công), dynamic, PATCH(), POST(), runtime, dynamic, POST(), emitChat() (+32 more)

### Community 17 - "inventoryReportService.ts"
Cohesion: 0.15
Nodes (24): Đối chiếu tồn kho + bỏ số giả trên Tổng quan Tài chính, GET(), AGING_BUCKETS, AgingBucketKey, AgingRow, eff(), emptyBuckets(), ExpiryRow (+16 more)

### Community 18 - "zaloPersonal.ts"
Cohesion: 0.11
Nodes (36): DELETE(), dynamic, maxDuration, POST(), runtime, GET(), disconnectAccount(), getAccount() (+28 more)

### Community 19 - "mobile_tasks/lib/ui/widgets.dart"
Cohesion: 0.04
Nodes (50): _ThreadTile, _Bubble, _DayChip, _ImageViewer, _Bubble, _CallLine, _DayChip, _ImageViewer (+42 more)

### Community 20 - "mobile/lib/ui/widgets.dart"
Cohesion: 0.03
Nodes (55): AccountTag, avatar, bold, build, channel, channelColor, ChatAvatar, day (+47 more)

### Community 21 - "package:flutter/material.dart"
Cohesion: 0.07
Nodes (24): AppServices, build, ChumChumApp, init, main, services, session, build (+16 more)

### Community 22 - "production/push.ts"
Cohesion: 0.29
Nodes (15): DELETE(), dynamic, POST(), runtime, isFcmConfigured(), fmtPickupTime(), deleteProductionDevice(), DeviceRow (+7 more)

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
Cohesion: 0.10
Nodes (50): AccountingDashboardPage, AuditLogPage, BatchesPage, CashReportPage, CashVouchersPage, ChatCustomersPage, ChatInboxPage, ChatOrdersPage (+42 more)

### Community 27 - "tasks_screen.dart"
Cohesion: 0.04
Nodes (51): ad, _applyBoard, bd, BoardColumn, boardColumns, boardIcons, busy, _busyIds (+43 more)

### Community 28 - "chatClient.ts"
Cohesion: 0.07
Nodes (59): Chat: đơn hàng theo mẫu tiệm (Tên / Sđt / Ngày giờ nhận / Địa chỉ / Sản phẩm / Nội dung / Phí ship / Tổng bill / Phụ kiện), Channel, CHANNEL_META, ChatStreamEvent, fmtDateTime(), fmtTime(), initialsOf(), OPEN_THREAD_EVENT (+51 more)

### Community 29 - "package.json"
Cohesion: 0.10
Nodes (27): devDependencies, autoprefixer@^10.0.1, eslint@^8, eslint-config-next@14.2.5, postcss@^8, tailwindcss@^3.4.1, @types/node@^20, @types/qrcode@^1.5.5 (+19 more)

### Community 30 - "ShopApp.tsx"
Cohesion: 0.06
Nodes (79): Cửa hàng online: bánh đặt theo mẫu + tài khoản khách bằng SĐT (01/12/2026), CakeOrderPage(), metadata, metadata, TrackOrderPage(), ShopPage(), AccountPage(), metadata (+71 more)

### Community 31 - "chat/ui/inbox_screen.dart"
Cohesion: 0.03
Nodes (71): _accountId, _accounts, build, _buildList, _channel, _channelAccounts, createState, didChangeDependencies (+63 more)

### Community 32 - "requirePermission"
Cohesion: 0.12
Nodes (22): connInfo(), dynamic, GET(), POST(), PUT(), runtime, dynamic, GET() (+14 more)

### Community 33 - "lib/push.dart"
Cohesion: 0.10
Nodes (19): api, available, _chat, chatMode, _loadChatMode, of, PushService, PushTarget (+11 more)

### Community 34 - "dependencies"
Cohesion: 0.08
Nodes (23): dependencies, cached_network_image, dio, firebase_core, firebase_messaging, flutter, flutter_secure_storage, image_picker (+15 more)

### Community 35 - "services/push.dart"
Cohesion: 0.11
Nodes (14): api, available, _loadMode, mode, PushService, register, sendTest, serverConfigured (+6 more)

### Community 36 - "import_ipos_menu.js"
Cohesion: 0.17
Nodes (13): APPLY, args, clean(), config, crypto, downloadImage(), fetchMenu(), fs (+5 more)

### Community 37 - "logAudit"
Cohesion: 0.08
Nodes (54): Bảo mật: phiên đăng nhập web bằng cookie, chặn API chưa đăng nhập, băm mật khẩu, Chặn hàng ngoài danh mục + gán lại dòng "lạc", Danh mục SP: ghi đúng người thao tác + cột Người tạo / Người sửa, Fix QUAN TRỌNG: lô FIFO bị trừ 2 lần ("Lô lệch phiếu"), Thông báo Zalo tồn kho: nhiều giờ gửi trong ngày + làm lại giao diện, POST(), GET(), DELETE() (+46 more)

### Community 38 - "review_common.dart"
Cohesion: 0.06
Nodes (31): askReason, build, ctl, highDiscountPercent, list, n, needsApproval, ok (+23 more)

### Community 39 - "realtime.dart"
Cohesion: 0.06
Nodes (29): api, _cancel, ChatEvent, _ctl, data, direction, events, _gen (+21 more)

### Community 40 - "AppDelegate"
Cohesion: 0.08
Nodes (9): Flutter, AppDelegate, SceneDelegate, RunnerTests, AppDelegate, SceneDelegate, RunnerTests, UIKit (+1 more)

### Community 41 - "einvoice/store.ts"
Cohesion: 0.08
Nodes (44): dynamic, GET(), POST(), runtime, dynamic, GET(), POST(), runtime (+36 more)

### Community 42 - "PosOrderDrawer.tsx"
Cohesion: 0.07
Nodes (68): POS: màn hình phụ (khách nhìn) theo trạng thái + fix popup đóng nhầm ngăn kéo bàn, CustomerDisplayPage(), DisplaySettings, modeOf(), Row(), vnd(), EditLine, MenuItem (+60 more)

### Community 43 - "pngIcon.ts"
Cohesion: 0.15
Nodes (16): GET(), runtime, SIZES, cache, chunk(), crc32(), CRC_TABLE, CREAM (+8 more)

### Community 44 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 45 - "String?"
Cohesion: 0.06
Nodes (24): api, baseUrl, displayName, init, isLoggedIn, login, logout, notice (+16 more)

### Community 46 - "ChumChumBakery_SQLServer.sql"
Cohesion: 0.12
Nodes (26): AuditLog, BatchDeductions, Batches, DailyLog, InvoiceDetails, Invoices, IX_BatchDeductions_BatchId, IX_BatchDeductions_InvoiceId (+18 more)

### Community 47 - "edit_order_screen.dart"
Cohesion: 0.06
Nodes (31): _addItem, build, _cash, createState, data, dispose, EditOrderScreen, _EditOrderScreenState (+23 more)

### Community 48 - "review.ts"
Cohesion: 0.15
Nodes (33): Duyệt tay hóa đơn điện tử đơn POS — CHỈ hóa đơn công ty (trang "Duyệt đơn bán & HĐĐT"), Zalo nhắn khách luôn từ tài khoản "Chum Chum" + hóa đơn công ty gửi bản NHÁP qua Zalo trước khi duyệt (01/12/2026), GET(), dynamic, GET(), guard(), POST(), runtime (+25 more)

### Community 49 - "task_detail_screen.dart"
Cohesion: 0.05
Nodes (38): _action, _actions, api, _body, bold, build, _busy, _canEdit (+30 more)

### Community 50 - "paidEdit.ts"
Cohesion: 0.10
Nodes (27): dynamic, GET(), POST(), ALLOWED_ROLES, MODES, POST(), getDbPool(), adjustCustomer() (+19 more)

### Community 51 - "MISA ESIGN Open API (V1.0.0)"
Cohesion: 0.09
Nodes (21): Authentication, Changelog, Chứng thư số, Các mã lỗi thường gặp, GET /Error — Mô tả các mã lỗi hay gặp, GET /esign/v1/certificates/by-certId — Lấy thông tin chi tiết chứng thư số, GET /esign/v1/certificates/by-userId — Lấy danh sách chứng thư số, GET /esign/v1/signing/status/{transaction_id} — Lấy trạng thái ký (+13 more)

### Community 52 - "Kế hoạch app điện thoại (Flutter) cho Chat đa kênh & CRM"
Cohesion: 0.17
Nodes (11): 0. Có cần làm app riêng ngay không?, 1.1 Xác thực bằng token (ưu tiên cao nhất), 1.2 Thông báo đẩy cho app gốc (FCM), 1.3 Chuẩn hoá API cho client ngoài, 1. Việc bắt buộc ở backend trước khi làm app, 2. Kiến trúc app Flutter, 3. Lộ trình, 4. API app sẽ dùng (đã có sẵn) (+3 more)

### Community 53 - "mobile_tasks/lib/ui/login_screen.dart"
Cohesion: 0.07
Nodes (21): build, ChumChumApp, init, initializeDateFormatting, main, session, _Banner, build (+13 more)

### Community 54 - "migrate_data.js"
Cohesion: 0.18
Nodes (9): { createClient }, env, fetchAll(), fs, migrate(), sb, sql, sqlConfig (+1 more)

### Community 55 - "Kỹ năng Quản lý Kiến thức và Tự động Test"
Cohesion: 0.20
Nodes (7): 1. Thông tin kết nối, 2. Quy tắc thiết kế/viết code DB, Quy tắc Cơ sở dữ liệu, 1. Kiến thức Nghiệp vụ và Code (Knowledge Base), 2. Quy trình Tự động Test (Auto Testing Workflow), 3. Tiêu chí Báo cáo (Reporting), Kỹ năng Quản lý Kiến thức và Tự động Test

### Community 56 - "fgUnits.ts"
Cohesion: 0.21
Nodes (16): dynamic, GET(), PATCH(), runtime, availableUnitsByItem(), closeUnit(), ensureUnitSchema(), getUnits() (+8 more)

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
Nodes (27): Chat: gửi ảnh & tệp đính kèm, dynamic, GET(), runtime, DELETE(), dynamic, POST(), dynamic (+19 more)

### Community 63 - "shifts.ts"
Cohesion: 0.08
Nodes (68): Phiếu chi bán hàng lập trên app (thay thu/chi két trên web) — app 2.3.0, POS: ca bán hàng + báo cáo chốt ca (làm lại), POS: đối soát chuyển khoản khi chốt ca + sửa đơn đã thanh toán + chiết khấu % từng món + nút cảm ứng, chatSummary(), dynamic, GET(), num(), salesSummary() (+60 more)

### Community 64 - "channel_orders"
Cohesion: 0.36
Nodes (7): channel_orders, idx_channel_orders_sig, idx_channel_orders_thread, channel_messages, channel_threads, idx_channel_messages_thread, idx_channel_threads_channel_time

### Community 65 - "DateInput.tsx"
Cohesion: 0.60
Nodes (4): DateInput(), DateInputProps, toDisplay(), toISO()

### Community 66 - "lib/session.dart"
Cohesion: 0.03
Nodes (54): accountCount, AppScope, messengerKey, navigatorKey, of, openThreadId, push, realtime (+46 more)

### Community 67 - "analysis_options.yaml"
Cohesion: 0.50
Nodes (3): analyzer, exclude, include

### Community 69 - "executeNonQuery"
Cohesion: 0.05
Nodes (50): next, dynamic, POST(), dynamic, dynamic, PATCH(), dynamic, GET() (+42 more)

### Community 70 - "groups.ts"
Cohesion: 0.08
Nodes (36): GET(), dynamic, GET(), runtime, GET(), POST(), DELETE(), dynamic (+28 more)

### Community 71 - "mssql"
Cohesion: 0.08
Nodes (13): mssql, config, sql, config, sql, config, sql, config (+5 more)

### Community 72 - "chat/models.dart"
Cohesion: 0.05
Nodes (40): accountActive, accountAvatar, accountId, accountName, asBool, asDate, asInt, assignedTo (+32 more)

### Community 74 - "meinvoice.ts"
Cohesion: 0.26
Nodes (19): Hóa đơn điện tử bán hàng (MISA meInvoice), authed(), fail(), field(), getCertificates(), getStatus(), getTemplates(), getToken() (+11 more)

### Community 75 - "step_screen.dart"
Cohesion: 0.05
Nodes (34): _addTile, build, _camera, _canPartial, _checklistLeft, createState, dispose, _fileName (+26 more)

### Community 76 - "fgExpiryAlert.ts"
Cohesion: 0.20
Nodes (13): register(), baseUrl(), buildFgExpiryMessages(), ddmm(), FgAlertStatus, Group, groupLots(), money() (+5 more)

### Community 95 - "cakes.ts"
Cohesion: 0.16
Nodes (27): dynamic, GET(), POST(), runtime, sizesText(), CakeCategory, CakeDesign, CakeDesignInput (+19 more)

### Community 97 - "useApp"
Cohesion: 0.14
Nodes (14): Conflict, ConflictMode, ProductOption, Props, qty(), RemapProductModal(), Suggestion, hasRealIssue() (+6 more)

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
Cohesion: 0.10
Nodes (39): DELETE(), GET(), getSafeHeaderUser(), POST(), PUT(), DELETE(), GET(), PUT() (+31 more)

### Community 129 - "task_extras.dart"
Cohesion: 0.05
Nodes (35): _add, _adding, api, _attach, build, _busy, c, ChecklistSection (+27 more)

### Community 130 - "sales_screen.dart"
Cohesion: 0.04
Nodes (42): LoginScreen, _LoginScreenState, InboxScreen, _InboxScreenState, ThreadScreen, _ThreadScreenState, ReviewTab, _ReviewTabState (+34 more)

### Community 131 - "mobileAuthService.ts"
Cohesion: 0.12
Nodes (24): App 2.5.0: Tài khoản của tôi (hồ sơ, ảnh đại diện, đổi mật khẩu) + tên/ảnh/chức vụ ở góc app, App điện thoại gộp "Chum Chum" 2.0.0 (Dashboard: Chat · Giao việc · Bán hàng), dynamic, POST(), runtime, dynamic, POST(), runtime (+16 more)

### Community 132 - "next"
Cohesion: 0.08
Nodes (34): dynamic, GET(), runtime, dynamic, POST(), runtime, DELETE(), dynamic (+26 more)

### Community 133 - "send.ts"
Cohesion: 0.25
Nodes (14): dynamic, POST(), runtime, postFbMessage(), sendFbAttachment(), sendFbText(), MAX_FILES_PER_SEND, loadTarget() (+6 more)

### Community 134 - "middleware.ts"
Cohesion: 0.22
Nodes (13): config, isPublic(), isShopHost(), middleware(), PUBLIC_EXACT, PUBLIC_PREFIX, publicOrigin(), requestHost() (+5 more)

### Community 135 - "wasteTasks.ts"
Cohesion: 0.23
Nodes (12): POST(), FgLot, addDay(), AUTO_WASTE_USER, ddmm(), getPendingWasteByItem(), qtyStr(), round3() (+4 more)

### Community 136 - "mobile_tasks/analysis_options.yaml"
Cohesion: 0.33
Nodes (5): analyzer, exclude, include, linter, rules

### Community 137 - "Chum Chum Bếp (app giao việc sản xuất)"
Cohesion: 0.20
Nodes (9): Build, Bản 2.0.0 — Dashboard, Bản 2.1.0 — Bán hàng bước 2 (Quản lý / Kế toán / Thủ kho), Bảng theo cột (bản 1.3.0) — giống Trello "GATO HÀNG ĐẶT", Chum Chum (app gộp: Chat khách hàng · Giao việc bếp · Bán hàng), Chức năng (bản 1.0.0), Phân hệ Công việc (lịch sử app Chum Chum Bếp), Thay Trello (bản 1.4.0) (+1 more)

### Community 138 - "EInvoicesPage.tsx"
Cohesion: 0.21
Nodes (24): Buyer, BuyerFields(), buyerOf(), EInvoice, einvoiceApi(), invNumber(), openInvoicePdf(), SOURCE_LABEL (+16 more)

### Community 139 - "authToken.ts"
Cohesion: 0.22
Nodes (14): ACCESS_TOKEN_TTL_SEC, AccessTokenPayload, b64url(), b64urlDecode(), enc, getSecret(), hmacKey(), SESSION_COOKIE (+6 more)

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
Cohesion: 0.21
Nodes (18): dynamic, POST(), runtime, dynamic, POST(), runtime, dynamic, POST() (+10 more)

### Community 148 - "seed_pos_products.js"
Cohesion: 0.40
Nodes (3): config, items, sql

### Community 149 - "fgExpiry.ts"
Cohesion: 0.15
Nodes (26): Kho thành phẩm: hạn dùng (date) + cảnh báo hết hạn + huỷ hàng, dynamic, GET(), PUT(), runtime, addDays(), clampDays(), computeFgExpiry() (+18 more)

### Community 150 - "review_tab.dart"
Cohesion: 0.03
Nodes (56): _actions, _approve, _body, build, _busy, _buyer, _changed, createState (+48 more)

### Community 151 - "MISA MEINVOICE Open API (V1.0.0)"
Cohesion: 0.20
Nodes (9): Authentication, Changelog, Chứng thư số, GET /invoice/get-certificates — Lấy danh sách chứng thư số, GET /invoice/templates — Lấy danh sách mẫu hóa đơn, MISA MEINVOICE Open API (V1.0.0), Mẫu hóa đơn, Overview (+1 more)

### Community 152 - "index.ts"
Cohesion: 0.05
Nodes (87): Giao diện Quản lý Kho & Mang WinForms lên Web, CalcPage(), RecipeCalcPage(), AccountingDashboardPage(), DashboardData, DebtOpeningModal(), Props, DebtPrintModal() (+79 more)

### Community 153 - "profileService.ts"
Cohesion: 0.32
Nodes (10): dynamic, GET(), PUT(), bad(), dateStr(), getProfile(), pad(), profileBadge() (+2 more)

### Community 154 - "recipeService.ts"
Cohesion: 0.33
Nodes (8): GET(), DELETE(), GET(), POST(), deleteRecipe(), getAllRecipes(), getRecipeIngredients(), saveRecipe()

### Community 155 - "AppContext.tsx"
Cohesion: 0.05
Nodes (61): Vai trò mới: Nhân viên trực page (`trucpage`) tách khỏi Nhân viên bán hàng (`staff`), inter, metadata, RootLayout(), viewport, blank(), BoardConfig, BoardStatus (+53 more)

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
Cohesion: 0.08
Nodes (46): Cửa hàng online: bỏ iPOS — nhập menu 1 lần + tự quản lý danh mục, Hủy hàng thành phẩm bằng công việc (loại việc `waste`) — app 2.4.0, POS: trang "Đơn đặt hàng web" + quy trình đơn web mới + tồn thành phẩm dùng chung POS ↔ web (01/12/2026), dynamic, menuName(), PATCH(), POST(), runtime (+38 more)

### Community 164 - "Lấy thông tin xác thực"
Cohesion: 0.50
Nodes (4): Lấy thông tin xác thực, POST /invoice/2fa — Xác thực tài khoản bước 2, POST /invoice/token — Lấy mã xác thực, POST /invoice/token/refresh — Làm mới mã xác thực

### Community 165 - "chat/store.ts"
Cohesion: 0.10
Nodes (44): dynamic, GET(), POST(), runtime, dynamic, POST(), runtime, fetchJson() (+36 more)

### Community 166 - "zaloAlertService.ts"
Cohesion: 0.17
Nodes (27): Tồn kho + lô FIFO gom theo mã sản phẩm (ProductId), KHÔNG theo tên, Zalo báo hạn dùng bánh mỗi sáng + POS bán tại quầy trừ kho thành phẩm, dynamic, GET(), POST(), dynamic, GET(), POST() (+19 more)

### Community 167 - "Phát hành hóa đơn"
Cohesion: 0.67
Nodes (3): Phát hành hóa đơn, POST /invoice/publishing — Phát hành hóa đơn/vé, POST /invoice/unpublishview — Xem HĐ trước phát hành

### Community 169 - "summaryReportService.ts"
Cohesion: 0.21
Nodes (10): Phân hệ Kế toán: nhóm menu "Báo cáo" (mẫu báo cáo tồn kho kiểu MISA), GET(), GET(), GET(), getInventorySummary(), getPeriodMovements(), getStockCardReport(), PeriodMovement (+2 more)

### Community 171 - "graphify"
Cohesion: 0.10
Nodes (51): App Bếp 1.6.0: quản lý sửa việc / đơn + chọn sản phẩm từ Menu bán, App Bếp 1.7.0: tab cấu hình được + nhóm nhân sự (Quản trị → "App Bếp: tab & nhóm", trang `admin-kitchen-app`, quyền `Menu_Workflows`), App điện thoại: tên "ChumChumBakery" + icon logo tiệm (2.2.1), Build app iOS bằng GitHub Actions (không có máy Mac), Bánh bán sẵn: bàn giao một phần ở bước "chụp từng chiếc" (app 2.2.2), Công việc sản xuất (app "Chum Chum Bếp") — Giai đoạn 1 backend, Cửa hàng online: khu "Bánh gato" chia tab theo giá + lọc "Chỉ hiện còn hàng", graphify (+43 more)

### Community 172 - "Build app iOS bằng GitHub Actions (không cần máy Mac)"
Cohesion: 0.20
Nodes (9): 1. Apple Developer — App ID, 2. Chứng chỉ Apple Distribution (tạo bằng openssl trên Windows), 3. Provisioning profile (App Store), 4. App Store Connect — tạo app + API key (để đẩy TestFlight), 5. GitHub Secrets, 6. Chạy build, 7. Cài lên iPhone, 8. Thông báo đẩy (FCM) trên iOS — CHƯA cấu hình (+1 more)

### Community 173 - "board.ts"
Cohesion: 0.08
Nodes (37): DELETE(), dynamic, GET(), PUT(), runtime, dynamic, GET(), POST() (+29 more)

### Community 174 - "customerRequest.ts"
Cohesion: 0.13
Nodes (22): dynamic, runtime, dynamic, GET(), runtime, dynamic, GET(), POST() (+14 more)

### Community 175 - "mobile/lib/firebase_options.dart"
Cohesion: 0.28
Nodes (4): android, DefaultFirebaseOptions, android, DefaultFirebaseOptions

### Community 176 - "migrate_chat_schema.js"
Cohesion: 0.40
Nodes (3): config, sql, steps

### Community 178 - "WorkflowsPage.tsx"
Cohesion: 0.06
Nodes (82): BoardTab, ACTORS, blankDraft(), Draft, FlowStrip(), KIND_HINT, newStep(), PHASE_RANK (+74 more)

### Community 179 - "workflows.ts"
Cohesion: 0.09
Nodes (35): DELETE(), dynamic, PUT(), runtime, dynamic, GET(), POST(), runtime (+27 more)

### Community 182 - "dependencies"
Cohesion: 0.15
Nodes (13): dependencies, mssql@^12.7.0, next@^14.2.5, qrcode@^1.5.4, react@^18, react-dom@^18, web-push@^3.6.7, xlsx@^0.18.5 (+5 more)

### Community 186 - "access.ts"
Cohesion: 0.16
Nodes (21): Chat: phân quyền tài khoản chat theo từng người dùng, dynamic, GET(), runtime, GET(), dynamic, POST(), runtime (+13 more)

### Community 188 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, db:purge-stock, dev, dev:3001, dev:3005, lint, start

### Community 190 - "sendToCustomer.ts"
Cohesion: 0.14
Nodes (25): Chat: nhiều tài khoản Zalo cá nhân + hiển thị tài khoản gửi/nhận, dynamic, POST(), dynamic, GET(), cleanTags(), createCustomerFromChat(), listAllTags() (+17 more)

### Community 191 - "serverAuth.ts"
Cohesion: 0.12
Nodes (24): dynamic, GET(), runtime, dynamic, PUT(), runtime, dynamic, GET() (+16 more)

### Community 192 - "userService.ts"
Cohesion: 0.20
Nodes (20): DELETE(), GET(), POST(), roleOf(), parseChatAccess(), serializeChatAccess(), hashPassword(), isHashedPassword() (+12 more)

### Community 193 - "common.ts"
Cohesion: 0.09
Nodes (37): Kết nối nhanh Zalo OA (OAuth 1 chạm, giống Facebook), dynamic, GET(), PUT(), dynamic, GET(), html(), runtime (+29 more)

### Community 195 - "opening/route.ts"
Cohesion: 0.48
Nodes (6): dynamic, GET(), POST(), getSupplierOpeningDebts(), saveBulkSupplierOpeningDebts(), saveSupplierOpeningDebt()

### Community 200 - "normalizeProductName"
Cohesion: 0.70
Nodes (4): NameSuggestion, normalizeProductName(), suggestProducts(), tokens()

## Knowledge Gaps
- **1115 isolated node(s):** `b`, `build`, `_cache`, `_cacheAt`, `_cat` (+1110 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2175 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **63 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `executeNonQuery` to `getCurrentUser`, `mobileAuthService.ts`, `next`, `send.ts`, `chat/push.ts`, `middleware.ts`, `cashVoucherService.ts`, `authToken.ts`, `customerAuth.ts`, `orders.ts`, `fifoBatchService.ts`, `zaloPersonal.ts`, `token/route.ts`, `inventoryReportService.ts`, `fgExpiry.ts`, `production/push.ts`, `profileService.ts`, `recipeService.ts`, `AppContext.tsx`, `app/page.tsx`, `package.json`, `ShopApp.tsx`, `requirePermission`, `settings.ts`, `chat/store.ts`, `zaloAlertService.ts`, `logAudit`, `einvoice/store.ts`, `summaryReportService.ts`, `graphify`, `board.ts`, `customerRequest.ts`, `review.ts`, `paidEdit.ts`, `workflows.ts`, `dependencies`, `fgUnits.ts`, `access.ts`, `files.ts`, `sendToCustomer.ts`, `serverAuth.ts`, `common.ts`, `shifts.ts`, `opening/route.ts`, `userService.ts`, `groups.ts`, `cakes.ts`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **What connects `b`, `build`, `_cache` to the rest of the system?**
  _1115 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `tasks.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07312925170068027 - nodes in this community are weakly interconnected._
- **Why does `executeNonQuery()` connect `executeNonQuery` to `getCurrentUser`, `tasks.ts`, `mobileAuthService.ts`, `next`, `chat/push.ts`, `wasteTasks.ts`, `cashVoucherService.ts`, `customerAuth.ts`, `orders.ts`, `zaloPersonal.ts`, `token/route.ts`, `fgExpiry.ts`, `production/push.ts`, `index.ts`, `profileService.ts`, `recipeService.ts`, `requirePermission`, `settings.ts`, `logAudit`, `chat/store.ts`, `zaloAlertService.ts`, `einvoice/store.ts`, `graphify`, `board.ts`, `review.ts`, `paidEdit.ts`, `workflows.ts`, `fgUnits.ts`, `access.ts`, `sendToCustomer.ts`, `shifts.ts`, `serverAuth.ts`, `common.ts`, `files.ts`, `opening/route.ts`, `userService.ts`, `groups.ts`, `fgExpiryAlert.ts`, `cakes.ts`?**
  _High betweenness centrality (0.041) - this node is a cross-community bridge._
- **Should `product_picker.dart` be split into smaller, more focused modules?**
  _Cohesion score 0.07142857142857142 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `useApp`, `DateInput.tsx`, `TextPicker.tsx`, `ui.tsx`, `PosOrderDrawer.tsx`, `EInvoicesPage.tsx`, `SummaryPage.tsx`, `ImageUpload.tsx`, `WorkflowsPage.tsx`, `dependencies`, `[token]/page.tsx`, `index.ts`, `app/page.tsx`, `AppContext.tsx`, `chatClient.ts`, `package.json`, `ShopApp.tsx`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Should `react` be split into smaller, more focused modules?**
  _Cohesion score 0.06443298969072164 - nodes in this community are weakly interconnected._