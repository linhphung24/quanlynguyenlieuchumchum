# Chum Chum Bakery — Quản lý Nguyên liệu

Ứng dụng quản lý kho & hoá đơn cho tiệm bánh. Single-page React app với Supabase backend.

## Tech stack

- **Framework**: Next.js 14 (App Router), React 18, TypeScript
- **Database**: Supabase (PostgreSQL) — client: `@supabase/supabase-js`
- **Styling**: Tailwind CSS — màu chủ đạo `#c8773a` (cam), `#1a0f07` (nâu tối), `#fdf6ec` (kem)
- **Font**: Playfair Display (tiêu đề), DM Sans (body)
- **Thư viện**: `xlsx` (export Excel), `nodemailer` (email alerts), `cloudinary` (ảnh hoá đơn)

## Cấu trúc project

```
src/
  app/
    page.tsx              ← Entry point, layout sidebar + routing
    layout.tsx
    globals.css
    api/
      admin/send-reset/   ← Reset password email
      alerts/             ← Email cảnh báo tồn kho + hết hạn lô
  components/
    layout/
      Nav.tsx             ← Sidebar dọc tối (w-56), nhóm theo chức năng
      Header.tsx          ← Header slim: tiêu đề trang + badge cảnh báo
    invoices/
      InvoicesPage.tsx    ← Nhập/Xuất hoá đơn + FIFO batch tracking
      BatchesTab.tsx      ← Xem tồn kho theo lô hàng
    products/
      ProductsPage.tsx    ← Dashboard sản phẩm (màn mặc định)
    summary/SummaryPage.tsx
    recipes/RecipesPage.tsx
    log/LogPage.tsx
    shared/
      ImageUpload.tsx     ← Upload ảnh lên Cloudinary (bắt buộc khi lưu HĐ)
      ProductPicker.tsx   ← Autocomplete chọn sản phẩm
      DateInput.tsx       ← Hybrid: gõ dd/mm/yyyy hoặc calendar picker
      TextPicker.tsx      ← Autocomplete text (NCC/KH)
  contexts/
    AppContext.tsx         ← Global state: user, profile, allProducts, recipes
  types/index.ts           ← Tất cả TypeScript interfaces
  lib/
    supabase.ts            ← Supabase client singleton
    utils.ts               ← fmtDate, fmtPrice, fmtNum, genCode, todayStr...
    constants.ts           ← UNITS, ROLE_LABELS, ACTION_LABELS
```

## Database tables (Supabase)

| Bảng | Mô tả |
|------|-------|
| `profiles` | User profiles (full_name, role: admin/manager/staff) |
| `products` | Sản phẩm: stock_qty, min_stock, cost_price, sell_price |
| `invoices` | Hoá đơn: type='in'/'out', items (JSONB), image_url |
| `batches` | Lô hàng: tạo tự động khi nhập, remaining_qty giảm dần khi xuất |
| `batch_deductions` | Ghi lại lô nào bị trừ khi xuất (để reverse khi xoá HĐ) |
| `recipes` | Công thức bánh: ingredients (JSONB) |
| `daily_log` | Nhật ký sản xuất hàng ngày |
| `audit_log` | Lịch sử thao tác (create/update/delete/login/logout) |

## Logic nghiệp vụ quan trọng

### FIFO Batch Tracking
- Mỗi **dòng hàng trong hoá đơn nhập** → tạo 1 `batch` record
- Khi **xuất hàng**: tự động trừ từ batch cũ nhất (theo `inv_date ASC`)
- Khi **xoá hoá đơn nhập**: xoá batch records tương ứng
- Khi **xoá hoá đơn xuất**: khôi phục `remaining_qty` trong `batch_deductions`
- Preview FIFO hiện ngay trong form xuất (auto-compute 400ms debounce)

### Stock Update (`updateStock`)
- Gọi mỗi khi lưu/xoá hoá đơn
- `multiplier=1` khi lưu, `multiplier=-1` khi xoá (đảo ngược)
- Match product theo `name` (case-insensitive)

### Email Alerts (`POST /api/alerts`)
- Query: products có `stock_qty < min_stock` + batches có `exp_date ≤ 30 ngày`
- Gửi qua Gmail SMTP (nodemailer)
- Cần env vars: `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_*`, `ALERT_EMAIL_TO`

## Env vars cần có

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=      # chỉ dùng server-side (API routes)
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=
NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=                      # Gmail App Password (16 ký tự)
ALERT_EMAIL_TO=
```

## Quy ước code

- **State management**: không dùng Redux/Zustand — dùng `useApp()` hook từ AppContext
- **Supabase client**: luôn lấy từ `useApp().sb` (client-side) hoặc tạo mới với service key (server/API)
- **Loading**: dùng `startLoading()` / `stopLoading()` từ AppContext (hiển thị LoadingBar)
- **Toast**: dùng `toast(message, type?)` từ AppContext
- **Audit log**: gọi `writeAudit(action, entity, entityId, detail)` sau mỗi thao tác quan trọng
- **Formatter functions**: dùng `fmtPrice`, `fmtNum`, `fmtDate` từ `@/lib/utils`
- **Màu sắc**: giữ nguyên palette warm bakery, không tự ý đổi màu chủ đạo

## Không làm

- Không xoá/thay `image_url` (ảnh hoá đơn bắt buộc khi lưu)
- Không bỏ `writeAudit` khỏi các thao tác CRUD
- Không dùng `useEffect` thừa — batch queries khi có thể
- Không thêm thư viện UI mới (giữ thuần Tailwind)
- Không commit `.env.local`

## Chạy dev

```bash
npm run dev   # http://localhost:3000
npm run build # kiểm tra trước khi deploy
```

## SQL migration

File `supabase/migration_batches.sql` — chạy trong Supabase Dashboard → SQL Editor để tạo bảng `batches` và `batch_deductions`.

Thêm cột `image_url` cho bảng `invoices` (nếu chưa có):
```sql
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS image_url TEXT;
```

File `supabase/reset_and_import_products.sql` — xoá sạch products/batches/batch_deductions rồi import ~430 sản phẩm mới (NL + VL categories).

## Thay đổi đã thực hiện

### Quy ước fix lỗi silent-fail (đã áp dụng toàn bộ)
- Mọi hàm `handleSave`/`handleCreate`/`handleDelete` phải có `try-catch`
- `if (!user) return` → phải hiển thị toast, KHÔNG silent return
- `.update()` phải dùng `.select().single()` để detect silent RLS failure (khi `data=null, error=null`)
- Sau update: kiểm tra `if (!updated) { toast('Không thể cập nhật — kiểm tra quyền...') }`

### ProductsPage.tsx
- Thêm category `'Vật liệu'` vào `CATEGORIES` array và `CAT_COLORS` (màu orange)
- Fix `handleSave`: thêm toast khi `!user`, thêm try-catch, thêm `.select().single()` cho update

### ImageUpload.tsx
- Thêm check env vars `CLOUD_NAME`/`UPLOAD_PRESET` — hiển thị lỗi rõ ràng nếu thiếu

### ProductPicker.tsx
- Fix scroll đóng dropdown: thêm `dropdownRef`, bỏ qua scroll event khi xảy ra bên trong dropdown
- Dùng `position: fixed` để thoát `overflow:hidden` container

### RecipesPage.tsx
- Fix `handleSave`: bỏ check `!profile` (không dùng, gây silent fail), thêm try-catch, `.select().single()`

### InvoicesPage.tsx
- Fix `handleSave`: thêm toast khi `!user`, bọc toàn bộ logic insert trong try-catch

### ProductsPage.tsx — Nhà cung cấp
- Thêm field `supplier?: string` (optional) vào `Product` interface trong `types/index.ts`
- Thêm input "Nhà cung cấp" vào form slide-over (sau Mã sản phẩm)
- Card view: hiển thị `🏭 Tên NCC` nhỏ bên cạnh badge danh mục
- Table view: thêm cột "Nhà CC" giữa Danh mục và ĐVT
- SQL cần chạy: `ALTER TABLE products ADD COLUMN IF NOT EXISTS supplier TEXT NOT NULL DEFAULT '';`

### Bài học: TypeScript non-optional field gây lỗi compile
- Thêm field bắt buộc (`supplier: string`) vào interface → Next.js compile lỗi → overlay đỏ che toàn trang → mọi click đều không hoạt động
- **Quy tắc**: field mới từ DB luôn khai báo optional (`supplier?: string`) cho đến khi chắc chắn cột tồn tại trong tất cả môi trường

### UsersPage.tsx — Xoá người dùng
- Thêm nút 🗑 Xoá trong cột Thao tác — chỉ hiện với `profile.role === 'admin'`
- Không thể xoá chính mình (`p.id !== profile?.id`)
- Gọi API `POST /api/admin/delete-user` (dùng service role key)
- API xoá profile trước, sau đó gọi `auth.admin.deleteUser()` để xoá khỏi auth.users
- Cập nhật `allProfiles` state ngay sau khi xoá thành công (không cần reload)
- Ghi audit log sau khi xoá

### AppContext.tsx
- Thêm `setAllProfiles` vào `AppContextValue` interface và `value` object để các trang có thể cập nhật danh sách user locally

### src/app/api/admin/delete-user/route.ts (mới)
- POST endpoint nhận `{ userId }`
- Dùng service role key để gọi `adminClient.auth.admin.deleteUser(userId)`
- Xoá profile trước (phòng trường hợp không có CASCADE FK)

### Tab Nhân sự (PersonnelPage)
- Trang mới `src/components/personnel/PersonnelPage.tsx`
- Quyền truy cập: manager + admin
- Fields: full_name, dob, position, department, phone, is_active, notes
- Highlight sinh nhật tháng hiện tại (banner + icon 🎂 trên avatar)
- CRUD đầy đủ với slide-over form, dùng `DateInput` cho ngày sinh
- Audit log cho create/update/delete

### Trello Birthday Card
- API: `POST /api/trello/birthday-card`
- Query nhân sự `is_active=true`, lọc theo tháng hiện tại
- Tạo thẻ Trello: tên "🎂 Sinh nhật tháng X/YYYY", mô tả danh sách tên + ngày + chức vụ
- Env vars cần thêm: `TRELLO_API_KEY`, `TRELLO_TOKEN`, `TRELLO_LIST_ID`
- Lấy credentials: https://trello.com/app-key → API Key + Token; List ID từ URL board `.json`
- Scheduled task: chạy 8h sáng ngày 1 mỗi tháng (tạo qua Claude Code Scheduled Tasks)

### SQL cần chạy (Supabase Dashboard)
```sql
CREATE TABLE IF NOT EXISTS personnel (
  id          SERIAL PRIMARY KEY,
  full_name   TEXT NOT NULL,
  dob         DATE NOT NULL,
  position    TEXT,
  department  TEXT,
  phone       TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  notes       TEXT,
  created_by  TEXT NOT NULL DEFAULT '',
  updated_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ
);
```

### Fix: Loading state stuck (nút lưu mất phản hồi sau vài lần thao tác)
**Nguyên nhân**: `stopLoading()` đặt sau `try-catch` thay vì trong `finally` → khi async throw exception, `stopLoading()` không bao giờ được gọi → `loading=true` mãi mãi → UI bị khoá.

**Quy tắc bắt buộc**: MỌI handler có `startLoading()` đều PHẢI có `stopLoading()` trong `finally`:
```tsx
startLoading()
try {
  // ... async operations
} catch (e) {
  toast('Lỗi: ' + (e as Error).message, 'error')
} finally {
  stopLoading()  // ← LUÔN được gọi dù có lỗi hay không
}
```

**Đã fix trong**: `ProductsPage.tsx` (handleSave, handleDelete), `RecipesPage.tsx` (handleSave, handleDelete, handleCreate), `InvoicesPage.tsx` (handleDelete)

### Fix: Crash khi tìm kiếm sản phẩm (`p.code.toLowerCase()` trên null)
- `code` field được đổi thành `null` (thay vì `''`) để tránh duplicate key constraint
- `useMemo` filter trong ProductsPage gọi `p.code.toLowerCase()` → crash `TypeError: Cannot read properties of null`
- **Fix**: dùng `(p.code ?? '').toLowerCase()` để fallback về chuỗi rỗng khi null

### Fix: React Hooks violation trong PersonnelPage
- `useEffect` bị đặt SAU `if (profile?.role !== 'admin' ...) return` → vi phạm Rules of Hooks → crash toàn app khi re-render
- **Quy tắc**: Tất cả hooks (`useEffect`, `useMemo`, `useState`...) phải được gọi TRƯỚC bất kỳ `return` sớm nào
- **Fix**: chuyển `useEffect` lên trên, đặt role check BÊN TRONG effect body

### Fix: Bug case-sensitive matching khi xuất FIFO
- **Triệu chứng**: User gõ "Cam" (hoa) nhưng batch lưu "cam" (thường) → `.in('product_name', ['Cam'])` của Postgres case-sensitive → không tìm thấy → "Không có tồn kho" dù có hàng
- **Fix InvoicesPage.tsx** ở 4 chỗ: `computeBatchPreviews`, `deductBatchesFifo`, `handleSave validation` — thay `.in()` bằng query song song `.ilike()` (1/name); group key trong byProduct/oldestBatch luôn lowercase; `createBatchRecords` chuẩn hoá `product_name` về tên gốc trong products table

### Fix: Floating-point làm batch hiển thị 0 nhưng status "Còn hàng"
- **Triệu chứng**: Lô hiển thị `0 kg` còn lại nhưng badge vẫn "Còn hàng" → không xuất tiếp được
- **Nguyên nhân**: `toFixed(6)` lưu `0.000001` thay vì `0` vào DB → so sánh `<= 0` sai
- **Fix BatchesTab.tsx**: thêm helper `eff = (qty) => parseFloat(qty.toFixed(2))`, dùng cho `getBatchStatus`, `filtered`, `stats`
- **Fix InvoicesPage.tsx**: `toFixed(6)` → `toFixed(2)` khi lưu newRemaining + restored; FIFO preview/validation bỏ qua batch có `eff(remaining_qty) <= 0`

### Fix: Data inconsistency products.stock_qty vs batches.remaining_qty
- **Triệu chứng**: Tổng kết hiện tồn 36 nhưng FIFO báo "Không có lô tồn kho"
- **Nguyên nhân**:
  1. Một số sản phẩm seed qua SQL có `stock_qty > 0` nhưng không có batch
  2. Bug case-sensitive trước đây cho phép xuất "ảo" — validation `if (!batch) continue` silent pass khi không tìm thấy batch
  3. Kết quả: `products.stock_qty` cứ trừ đều, batches cạn từ lâu
- **Fix code** (`InvoicesPage.tsx` handleSave): thay `if (!batch) continue` bằng `violations.push(...)` → CHẶN xuất khi không có batch
- **Fix dữ liệu**: chạy `supabase/init_batches_for_existing_stock.sql` để tạo batch INIT (inv_id=0, inv_code='INIT-{product_id}') cho phần thiếu = `stock_qty - SUM(remaining_qty)`
- **An toàn**: batch INIT có `inv_id=0` nên không bị xoá khi xoá hoá đơn nào khác

### SummaryPage performance + search
- Thay 1 query `select('*')` toàn bộ lịch sử → 2 query song song có filter ngày (`gte/lte` trong tháng + `gt` sau tháng)
- Thêm ô search tên/mã SP trong bảng tổng hợp (client-side useMemo, không reload)
- Thêm try-catch-finally cho `loadData`, spinner xoay khi loading

### Khoá sửa tay stock_qty / cost_price (ProductsPage)
- **Lý do**: 2 field này quyết định Summary (`tonCuoi`, `tonDau`, `donGia`, `tienCuoi`). Sửa tay = phá lệch dữ liệu, gây tồn đầu âm như đã gặp.
- **Form ProductsPage**: 2 input đổi thành ô **read-only** (bg xám, icon 🔒, ghi chú "Tự động cập nhật từ HĐ")
- **handleSave**:
  - CREATE: ép `stock_qty=0, cost_price=0` (sẽ tự cập nhật ở HĐ nhập đầu)
  - UPDATE: STRIP `stock_qty` và `cost_price` khỏi payload bằng destructuring → dù bypass UI vẫn không ghi DB
- `sell_price` không ảnh hưởng Summary → vẫn cho sửa bình thường

### Cảnh báo Tồn đầu ÂM (Summary)
- **Triệu chứng**: Cột "Tồn đầu" trong Tổng kết hiển thị số âm
- **Nguyên nhân**: dữ liệu lệch giữa `products.stock_qty` và lịch sử `invoices` — thường do:
  1. Bug case-sensitive cũ cho phép xuất "ảo" (đã fix code, nhưng dữ liệu cũ còn lệch)
  2. Sản phẩm tạo mới với `stock_qty=0` nhưng đã có HĐ cũ
  3. HĐ nhập có `inv_date` ghi sai sang tháng tương lai
- **Fix UI** (`SummaryPage.tsx`): cell "Tồn đầu" tô đỏ + `bg-red-50` + tooltip giải thích khi giá trị âm
- **SQL chẩn đoán**: `supabase/diagnose_negative_opening_stock.sql` — 4 phần:
  - PHẦN 1: liệt kê SP có tồn đầu âm trong tháng X năm Y
  - PHẦN 2: soi chi tiết HĐ của 1 sản phẩm cụ thể
  - PHẦN 3: đối chiếu `stock_qty` vs (Σnhập − Σxuất) toàn lịch sử
  - PHẦN 4 (commented): đồng bộ stock_qty về đúng lịch sử → chạy LẠI `init_batches_for_existing_stock.sql`

### Chỉnh sửa Tồn đầu theo tháng (SummaryPage)
- **Bảng DB mới**: `stock_opening_adj` — lưu override tồn đầu theo `(product_name, year, month)`
- **Migration**: `supabase/migration_stock_opening_adj.sql` — chạy trong Supabase Dashboard trước
- **UX**: admin/manager click vào ô "Tồn đầu" → input inline → Enter lưu / Esc huỷ
- **Logic**: nếu có override thì `tonDau = adj_qty`, `tonCuoi = adj_qty + nhap - xuat`; không có override → tính bình thường theo lịch sử
- Cell override hiển thị nền vàng nhạt + icon ✏; click lại icon ✏ để xoá override (hoàn về tính toán)
- RLS: chỉ role admin/manager được upsert/delete; tất cả authenticated user đọc được

### Kết nối nhanh Zalo OA (OAuth 1 chạm, giống Facebook)
- **Lý do**: Zalo OA Access Token chỉ sống ~1h → nhập tay token sẽ chết sau 1 giờ. OAuth tự lấy + tự refresh (refresh_token ~3 tháng).
- **Route mới** `src/app/api/channels/zalo/oauth/start/route.ts`: xác thực admin → sinh PKCE `code_verifier` (lưu cookie httpOnly `zalo_cv`, path `/api/channels/zalo/oauth`, 10') → trả URL trang cấp quyền Zalo
- **Callback** `zalo/oauth/callback/route.ts`: đọc `code` + `state` + cookie `zalo_cv` → `verifyState` (HMAC, tái dùng `signState/verifyState` của `lib/facebook.ts`) → `exchangeZaloCode(code, verifier)` → lưu token vào bảng `channel_oauth`
- **lib/zalo.ts**: thêm `getZaloAppCreds()` (đọc `zalo_app_id`/`zalo_secret` từ `integration_config`), `genCodeVerifier`/`codeChallengeS256` (PKCE S256), `buildZaloOAuthUrl`. `exchangeZaloCode`/`refreshAccessToken` giờ đọc creds từ DB thay vì env (`ZALO_APP_ID`/`ZALO_APP_SECRET_KEY`/`ZALO_CODE_VERIFIER` KHÔNG còn cần)
- **UI IntegrationsPage**: Zalo tách 2 bước như Facebook — Bước 1 nhập App ID/Secret Key/OA ID + Lưu; Bước 2 nút "🔗 Kết nối / Cấp quyền Zalo OA". Bỏ ô nhập tay OA Access Token/Refresh Token (token auto-managed trong `channel_oauth`)
- **Cấu hình Zalo Developers**: thêm Callback URL `{origin}/api/channels/zalo/oauth/callback` vào Official Account (app hiển thị sẵn URL để copy)
- Không cần SQL mới (đã có `channel_oauth` + `integration_config`)

### Trang callback Zalo: nút quay lại + tự redirect 5s
- `zalo/oauth/callback/route.ts`: trang HTML thành công có nút "↩ Quay lại ứng dụng" + đếm ngược tự về `/` sau 5s (chỉ khi thành công). URL về lấy động từ header `host` + `x-forwarded-proto`

### AI tự động trả lời tin nhắn (Facebook + Zalo)
- **Provider-agnostic** (`src/lib/ai.ts`): 1 hàm `generateReply` gọi 1 trong 4 nhà cung cấp qua REST — **Gemini** (mặc định, rẻ nhất/free tier), **DeepSeek** (tương thích OpenAI, chỉ khác base URL `api.deepseek.com/chat/completions`, model `deepseek-chat`), **Anthropic Claude**, **OpenAI**. DeepSeek + OpenAI dùng chung `callOpenAICompatible(url, label)`. Đổi provider/model/key trong UI, không sửa code. KHÔNG chạy local được (Vercel serverless không host LLM)
- **Tiết kiệm token**: `buildProductContext` chỉ truy vấn products khớp từ khoá trong tin của khách (ilike, cap 25 SP) — KHÔNG dump toàn bộ 430 SP mỗi request. System prompt gồm thông tin tiệm (`ai_shop_info`) + SP liên quan + giá/tồn
- **Cấu hình** lưu trong `integration_config` (keys `ai_*`): `ai_enabled`, `ai_auto_reply` (false=chỉ gợi ý), `ai_provider`, `ai_api_key`, `ai_model`, `ai_shop_info`
- **Auto-reply** (`src/lib/ai-reply.ts` → `maybeAutoReply`): gọi cuối webhook FB/Zalo sau khi lưu tin ĐẾN. Check `ai_enabled` + `ai_auto_reply` + `thread.ai_enabled` → sinh trả lời → gửi qua `lib/channel-send.ts` → lưu tin 'out' (`sent_by='AI'`). Bọc try-catch, KHÔNG throw (webhook luôn trả 200). Await (không fire-and-forget vì serverless freeze sau response)
- **Công tắc từng thread**: cột `channel_threads.ai_enabled` (default true). UI ChannelsPage có nút 🤖/🙅 ở header thread để nhân viên tự tiếp quản
- **Nút gợi ý ✨** (`/api/channels/ai-suggest`): sinh nháp KHÔNG gửi → điền vào ô trả lời cho nhân viên xem/sửa. Luôn dùng được kể cả khi tắt auto-reply
- **Refactor**: tách `sendFacebook`/`sendZalo` từ `reply/route.ts` ra `lib/channel-send.ts` (dùng chung manual reply + auto-reply)
- **SQL cần chạy**: `supabase/migration_ai_config.sql` — thêm cột `channel_threads.ai_enabled` + seed các hàng `ai_*` mặc định (AI tắt sẵn cho an toàn)

### Fix: Sai URL webhook Zalo (không nhận được tin)
- UI Cấu hình kênh hiển thị `/api/webhooks/zalo` nhưng route thật là `/api/channels/zalo/webhook` → Zalo gửi tin vào 404 → không tin nào về
- **Fix IntegrationsPage.tsx**: sửa `WebhookRow` Zalo về đúng `${origin}/api/channels/zalo/webhook`. Người dùng phải cập nhật lại URL trong Zalo Developers → Webhook

### Fix QUAN TRỌNG: Zalo webhook upsert sai constraint → tin không vào inbox
- **Triệu chứng**: tin về OA nhưng KHÔNG vào inbox; webhook trả 200 `{error:0}` nhưng không lưu DB
- **Nguyên nhân**: `migration_facebook_connections.sql` đã DROP `UNIQUE(channel, platform_id)` cũ và thêm `UNIQUE(channel, page_id, platform_id)`. Webhook Zalo vẫn `onConflict: 'channel,platform_id'` (constraint đã bị xoá) → upsert lỗi 42P10 → `thread=null` → `return` → tin không lưu
- **Fix `zalo/webhook/route.ts`**: upsert dùng `{ channel:'zalo', page_id:'', platform_id }` + `onConflict:'channel,page_id,platform_id'` (Zalo không có Page nên page_id=''). Thêm log `upErr` để lộ lỗi tương lai
- Threads Zalo cũ đã có `page_id=''` (do migration set DEFAULT) nên upsert mới khớp đúng thread cũ

### AI chốt đơn → tạo card Trello (auto + thủ công)
- **Mục tiêu**: AI tư vấn đặt bánh, khi chốt đủ thông tin → tạo card đơn trên Trello (tái dùng env `TRELLO_API_KEY/TOKEN/LIST_ID`)
- **lib/trello.ts** (mới): `createTrelloCard(name,desc)`, `buildOrderCard(order)`, `orderSignature(order)` (chống trùng), interface `OrderInfo`
- **Provider-agnostic, KHÔNG dùng function-calling** (mỗi provider mỗi khác). 2 cơ chế:
  - **Auto**: system prompt yêu cầu AI thêm khối ẩn `[[ORDER]]{json}[[/ORDER]]` ở cuối tin CHỈ KHI khách chốt đủ. `parseOrderMarker()` tách khối này khỏi câu trả lời (khách KHÔNG thấy), parse JSON → `maybeCreateOrderCard` trong `ai-reply.ts` (chống trùng theo `signature` trong 24h). Piggyback trên lượt trả lời sẵn có → KHÔNG tốn thêm call AI
  - **Thủ công**: nút "🧾 Tạo đơn" ở header thread → `/api/channels/ai-order` (gọi `extractOrder` → JSON) → modal form sửa được → `/api/channels/order-card` tạo card + ghi `channel_orders`
- **ai-suggest** cũng strip `[[ORDER]]` khỏi nháp
- **SQL cần chạy**: `supabase/migration_channel_orders.sql` (bảng `channel_orders` log đơn + chống trùng)
- **Refactor ai.ts**: thêm `callProvider()` dispatch dùng chung cho `generateReply` + `extractOrder`
- **Cấu hình Trello trên UI + 2 list riêng**: `getTrelloConfig()` đọc `trello_api_key`/`trello_token`/`trello_order_list_id`/`trello_birthday_list_id` từ `integration_config` (fallback env cũ `TRELLO_*`). `createTrelloCard(name, desc, 'order'|'birthday')` chọn list theo loại. `birthday-card/route.ts` refactor dùng `createTrelloCard(..., 'birthday')`. Không cần SQL mới (key tự tạo khi lưu)
- **Chọn board/list bằng dropdown** (nhiều board): `fetchTrelloBoards()` gọi `members/me/boards?lists=open&list_fields=name` → board kèm list. Route `POST /api/trello/meta` (admin) trả boards. UI IntegrationsPage: nhập key/token → "🔄 Tải board & list" → mỗi mục (đơn hàng/sinh nhật) có dropdown board + dropdown list. Lưu thêm `trello_*_board_id` (chỉ để UI nhớ board chọn; backend chỉ dùng `*_list_id`). Auto-tải board khi mở trang nếu đã có key/token

### Fix: ChannelsPage "Đang tải..." treo ở lần đầu vào (phải F5)
- **Nguyên nhân**: `loadThreads`/`loadMessages` đọc qua supabase-js client → dính **auth-lock** (treo khi token đang refresh / nhiều tab) → spinner kẹt mãi, F5 mới hết
- **Fix**: thêm `sbSelect()` + `getAccessToken()` trong `lib/supabase.ts` — SELECT trực tiếp qua PostgREST bằng fetch + token localStorage (có AbortController timeout 12s), KHÔNG dính auth-lock. ChannelsPage `loadThreads`/`loadMessages`/polling dùng `sbSelect`. Realtime/update/markRead vẫn dùng `sb` (chạy sau khi trang interactive nên lock đã ổn)

### Giao diện Quản lý Kho & Mang WinForms lên Web
- **Bố cục Master - Detail chuẩn Quản lý Kho**:
  - **Nửa trên (Master Grid)**: Danh sách chứng từ kho (Số chứng từ, Ngày lập, Loại nhập/xuất, Trạng thái duyệt, Đối tác/NCC/Khách, Diễn giải, Tổng tiền, Người lập, Ảnh đính kèm). Hỗ trợ row selection highlight và double click.
  - **Nửa dưới (Detail Panel)**: Các tab chi tiết chứng từ đang chọn: `Chi tiết hàng hóa`, `Phân bổ lô hàng (FIFO)`, `Chứng từ gốc / Ảnh đính kèm`, `Thông tin phê duyệt`.
  - **Thanh công cụ Toolbar phía trên**: `Thêm chứng từ` (dropdown Nhập/Xuất), `Sửa`, `Xóa`, `Duyệt / Từ chối xuất kho`, `In chứng từ` (Mẫu 01-VT / 02-VT theo TT 99/2025/TT-BTC), `Xuất Excel`, `Nạp lại`.
  - **Bộ lọc thông minh**: Chọn kỳ nhanh (Hôm nay, Tuần này, Tháng này, Quý này, Năm nay, Tùy chọn: Từ ngày... Đến ngày...), Lọc loại (Tất cả / Nhập / Xuất), Lọc trạng thái (Đã duyệt / Chờ duyệt / Từ chối), Ô tìm kiếm live search.
  - **Thanh tổng kết chân trang (Footer Summary Bar)**: Cố định ở đáy màn hình (Tổng số chứng từ, Tổng nhập, Tổng xuất, Tổng tiền kỳ hiển thị).
- **Modal Lập Chứng Từ Kho (Voucher Dialog)**:
  - Form chứng từ Quản lý kho: Khối thông tin đối tượng & chứng từ, Lưới kê chi tiết dòng hàng (DataGrid autocomplete), Preview FIFO phân bổ lô tự động, Đọc số tiền bằng chữ tiếng Việt (`toVietnameseWords`), Lưu & Thêm mới, In ấn biểu mẫu.
- **Phân hệ Quản lý Thu Chi Tiền Mặt (`CashVouchersPage`)**:
  - Quản lý Phiếu Thu (PT-...) và Phiếu Chi (PC-...) theo chuẩn Thông tư 132/2018/TT-BTC.
  - Master Grid danh sách phiếu + Detail Grid định khoản kép (TK Nợ, TK Có, Số tiền) + In phiếu thu chi + Thanh tồn quỹ tiền mặt.
- **Phân hệ Khai báo Tồn Đầu Kỳ (`StockOpeningPage`)**:
  - Khai báo tồn đầu kỳ (đồng bộ `StockOpeningAdj`), Tải file Excel mẫu, Nhập từ Excel, Lưu thay đổi.
- **Phân hệ Danh mục Nhà Cung Cấp (`SuppliersPage`)**:
  - Quản lý danh sách NCC (Mã, Tên, SĐT, Địa chỉ, Ghi chú) liên kết vào đối tác khi nhập kho.
- **Cấu trúc Menu Sidebar Quản lý Kho**:
  - `Quản lý Nhập Xuất`: Chứng từ kho (Master-Detail), Tồn đầu kỳ, Tổng hợp NXT
  - `Quản lý Thu Chi`: Phiếu thu / chi tiền mặt
  - `Sản xuất & Định mức`: Công thức bánh, Tính nhanh định mức mẻ
  - `Danh mục & Cài đặt`: Danh mục Sản phẩm & NVL, Nhà cung cấp, Thông tin công ty, Tài khoản, Phân quyền, Nhật ký.

### Phân hệ Chat đa kênh & CRM (bản MSSQL — thay thế code Supabase cũ đã mất)
- **Module mới** `chat` (màu teal) trong Header/Nav: `chat-inbox`, `chat-orders`, `chat-customers`, `chat-settings`. Quyền: `Menu_ChatInbox`, `Menu_ChatOrders`, `Menu_ChatSettings` (staff mặc định được Inbox + Đơn). Staff/ketoan/thukho thấy nút chuyển sang module chat nếu có quyền (`availableModules` trong AppContext). User đang đăng nhập phải đăng nhập lại để nhận quyền mới.
- **Migration**: `node scripts/migrate_chat_schema.js` → bảng `ChatSettings`, `ChatAccounts`, `ChatContacts`, `ChatThreads`, `ChatMessages`, `ChatOrders` + cột `Customers.Tags`, `Customers.Source`. Thời gian chat lưu UTC (SYSUTCDATETIME / JS Date).
- **Server** `src/lib/chat/`: `store.ts` (upsert contact/thread, `saveMessage` chống trùng theo `(ThreadId, PlatformMsgId)`), `facebook.ts` (OAuth → Page token vĩnh viễn, tự đăng ký webhook app + page, sync Conversations API), `zaloOA.ts` (OAuth v4 PKCE, tự refresh token, webhook ký `X-ZEvent-Signature`, sync follower + listrecentchat/conversation), `zaloPersonal.ts` (thư viện KHÔNG chính thức `zca-js`: QR login, listener WebSocket, sync bạn bè + `requestOldMessages`; chỉ hội thoại 1-1), `orders.ts` + `trello.ts` (đơn → thẻ Trello, lỗi Trello không mất đơn, có nút tạo lại), `loyalty.ts` (quy tắc điểm giống POS), `customers.ts` (phân loại động: vip/loyal/new/at_risk/lead).
- **Realtime**: SSE `GET /api/chat/stream` + bus `globalThis` (PM2 phải chạy **1 instance**). Sự kiện chỉ chứa ID, client tự tải lại. Header `X-Accel-Buffering: no` cho Nginx.
- **Zalo cá nhân khởi động lại**: `src/instrumentation.ts` → `lib/chat/boot.ts` khôi phục phiên từ cookie đã lưu (`experimental.instrumentationHook`, `zca-js` trong `serverComponentsExternalPackages`). Tắt bằng env `CHAT_DISABLE_ZALO_PERSONAL=1`.
- **Điểm**: tích khi đơn chat chuyển `done` (+ tổng chi tiêu + nâng hạng), trừ điểm đổi ngay lúc tạo đơn, hoàn điểm khi huỷ, thu hồi nếu đơn `done` bị huỷ.
- **Env tuỳ chọn**: `PUBLIC_BASE_URL` (dựng callback/webhook URL khi proxy không gửi `x-forwarded-host`), `CHAT_STATE_SECRET` (ký state OAuth; không có thì tự sinh lưu DB).

### Chat: gửi ảnh & tệp đính kèm
- **Lưu tệp**: `src/lib/chat/files.ts` lưu trên đĩa server tại env `CHAT_UPLOAD_DIR` hoặc mặc định `../chumchum-uploads/chat` (NGOÀI thư mục app vì deploy xoá sạch `/var/www/chumchum-web`). Tên tệp = thời gian + 128 bit ngẫu nhiên. Tối đa 25 MB/tệp, 10 tệp/lần. Chặn exe/bat/sh/js/html/svg...
- **Phục vụ**: `GET /api/chat/files/[id]?name=` CÔNG KHAI (Facebook/Zalo phải tải được), có `nosniff` + CSP sandbox.
- **Gửi**: `POST /api/chat/threads/[id]/send` nhận multipart (`text` + `files`). `sendFilesToThread` gửi mỗi tệp 1 tin, lời nhắn gửi sau cùng.
  - Facebook: upload multipart thẳng lên Send API (`filedata`), cùng logic thử HUMAN_AGENT ngoài 24h.
  - Zalo OA: JPG/PNG ≤1MB và GIF ≤5MB upload lên Zalo, ảnh lớn hơn gửi bằng URL công khai; PDF/DOC/DOCX ≤5MB gửi dạng tệp; loại khác gửi tin văn bản kèm link tải.
  - Zalo cá nhân: `zca-js` `sendMessage({ msg: "", attachments: [{ data, filename, metadata }] })`; kích thước ảnh đọc bằng `imageSize()` tự viết.
- **UI** ChatInboxPage: nút 🖼 (ảnh/video) + 📎 (tệp), dán ảnh Ctrl+V, kéo thả vào khung chat, xem trước + bỏ từng tệp; đổi hội thoại sẽ bỏ tệp đang chờ. Hiển thị video/audio inline.
- **Nginx**: `deploy_vps.sh` thêm `client_max_body_size 30m` (mặc định Nginx chỉ 1MB). VPS đang chạy phải sửa tay config Nginx hoặc chạy lại script.

### Phân hệ Kế toán: nhóm menu "Báo cáo" (mẫu báo cáo tồn kho kiểu MISA)
- **Nav kế toán** tách 2 nhóm mới: `Báo cáo Kho` (NXT chi tiết `reports` + 4 báo cáo mới) và `Báo cáo Tài chính` (`cash-report` chuyển vào đây)
- **API** `GET /api/reports/inventory?type=group|expiry|aging|minstock` → `src/services/inventoryReportService.ts`
  - `group` (`report-stock-group`): tái dùng `getInventorySummary` → gom theo Danh mục / ĐVT / NCC, tổng tiền + tỷ trọng; số lượng nhóm chỉ cộng khi cùng ĐVT
  - `expiry` (`report-stock-expiry`): lô `Batches` còn tồn, số ngày còn hạn, trạng thái hết hạn / sắp hết (ngưỡng `nearDays`) / còn hạn / chưa có HSD, sắp xếp FEFO
  - `aging` (`report-stock-aging`): tuổi lô tính từ `InvoiceDate` đến hôm nay, 5 khoảng 0–30/31–60/61–90/91–180/>180 ngày (bucket khai báo ở cả service lẫn component — sửa thì sửa cả 2)
  - `minstock` (`report-min-stock`): `Products.StockQty` so với `MinStock`, cần bổ sung + dự toán tiền theo `CostPrice`
- Component: `src/components/reports/*`. Quyền: cả 4 trang dùng `Menu_SummaryReport`. Trang `report-*` thuộc module accounting (giữ warehouse nếu đang ở module kho)
- Không có bảng quy đổi đơn vị tính → báo cáo "theo ĐVT" chỉ là gom nhóm theo ĐVT, chưa quy đổi

### Đối chiếu tồn kho + bỏ số giả trên Tổng quan Tài chính
- **Cột `Products.StockQty` trong DB là cột cũ, KHÔNG dùng**: không còn code nào ghi (POS đã tách khỏi kho). Mọi màn hình đọc tồn qua `getAllProducts` → field `StockQty` trả về là `RealtimeStock` tính = tồn đầu kỳ gần nhất + nhập − xuất (khớp NXT). Chưa khai báo tồn đầu = coi là 0. Báo cáo mới không SELECT cột `StockQty` trực tiếp
- **Báo cáo mới** `report-stock-reconcile` (`/api/reports/inventory?type=reconcile`, `getStockReconciliation`): so 3 nguồn — lô FIFO (Σ RemainingQty×Price, = số trên Tổng quan), phiếu NXT, danh mục SP. Nhãn: `price_outlier` (đơn giá lô lệch ≥3× giá vốn → nghi nhập giá bao/thùng), `orphan_batch` (tên lô không có trong Products), `negative`, `qty_mismatch` (lô ≠ phiếu), `product_stale` (tồn hiển thị ở Danh mục SP qua `getAllProducts` ≠ NXT; hiện = 0 dòng)
- `getMinStockReport` + `lowStockCount` của dashboard đổi sang tồn theo phiếu NXT
- `AccountingDashboardPage`: bỏ fallback giả (`|| 26620000`, `|| 18450000`, `|| 3`, `|| 12`) → `?? 0`; thẻ Tổng giá trị kho có link "Chi tiết theo nhóm" + "Đối chiếu", thẻ Cảnh báo link sang Tồn dưới định mức

### Chặn hàng ngoài danh mục + gán lại dòng "lạc"
- **Nguyên nhân lô lạc**: nhập Excel tồn đầu kỳ không chặn tên không khớp → `StockOpeningAdj` có `ProductId=NULL` → `rebuildAllFifoBatches` tạo lô TONDAU không gắn SP (33 dòng tháng 10/2026, đa số là biến thể tên của SP có sẵn)
- **Chặn**: `findUnknownProducts` / `unknownProductsError` (`productService.ts`) gọi đầu `saveOpeningStocks`, `saveInvoice`, `updateInvoice` — TRƯỚC mọi lệnh ghi. Modal import Excel đánh dấu dòng không khớp là lỗi + gợi ý tên gần nhất
- `src/lib/productMatch.ts`: `normalizeProductName` (bỏ dấu, ký tự đặc biệt) + `suggestProducts` (tỷ lệ từ trùng). CHỈ để gợi ý — điểm cao vẫn có thể sai (vd "Bột mochi" ~ "Bột cacao"), không tự gộp
- **Gán lại**: `POST /api/reports/inventory/remap` `{ fromName, toProductId, conflictMode? }` (role admin/manager/ketoan qua `x-user-role`) → `productRemapService.remapOrphanProduct`: từ chối nếu `fromName` là SP đang dùng; kiểm tra khoá sổ; nếu SP đích đã có tồn đầu kỳ cùng tháng mà chưa chọn `conflictMode` → 409 + danh sách trùng; cập nhật `StockOpeningAdj` + `InvoiceDetails` trong 1 transaction rồi `rebuildAllFifoBatches`. `conflictMode`: `sum` (cộng, giữ đơn giá dòng đúng) / `keep_target` / `use_orphan`
- UI: nút "🔗 Gán lại sản phẩm" ở dòng `orphan_batch` trong Đối chiếu tồn kho → `RemapProductModal`

### Tách POS khỏi kho nguyên liệu
- Kho = kho NGUYÊN LIỆU. POS bán hàng KHÔNG được ghi vào `Products` / `Invoices` / `InvoiceDetails` / `Batches` / `BatchDeductions`
- `pos/orders/[id]/pay`: bỏ toàn bộ bước tự sinh phiếu xuất `XKBH-<mã đơn>` theo BOM + trừ FIFO + trừ `StockQty` (lúc tách chưa có phiếu XKBH nào trong DB → không cần dọn dữ liệu). Response bỏ `exportInvoiceId`/`deductedMaterialsCount`
- `pos/payments/webhook`: bỏ `UPDATE Products SET StockQty = StockQty - Quantity WHERE Id = PosOrderDetails.ProductId` — vốn là bug (ProductId của món POS ≠ Id nguyên liệu)
- Định mức BOM của món (`PosMenuItemRecipes`) vẫn giữ, CHỈ ĐỌC giá vốn NVL để tính giá vốn món. Xuất NVL cho sản xuất lập phiếu xuất ở phân hệ Kho
- Cột `PosOrders.ExportInvoiceId` không còn được ghi (để nguyên cột cho dữ liệu cũ)

### Fix QUAN TRỌNG: lô FIFO bị trừ 2 lần ("Lô lệch phiếu")
- **Triệu chứng**: tồn theo lô < tồn NXT ở ~257 mặt hàng. 344/1132 dòng phiếu xuất bị trừ lô GẤP ĐÔI (vd XK xuất 75kg, BatchDeductions ghi 75+75)
- **Nguyên nhân**: `rebuildAllFifoBatches` cũ chạy hàng nghìn query tuần tự (vài phút), KHÔNG khoá, được gọi từ 8 chỗ (lưu/sửa/xoá/duyệt phiếu, tồn đầu kỳ, nút Tính lại) + `saveInvoice` còn cộng/trừ lô lẻ → 2 lần chạy chồng nhau trừ lô 2 lần
- **Fix `fifoBatchService.ts`** (viết lại): đọc nguồn → mô phỏng FIFO trong bộ nhớ → ghi gộp (MERGE…OUTPUT để map Id lô) trong 1 transaction có `sp_getapplock('fifo_rebuild')` + hàng đợi trong process (gộp yêu cầu trùng thành 1 lần chạy). Chạy < 1 giây
- **Điểm chốt tồn đầu kỳ**: kỳ khai báo gần nhất ≤ hôm nay → chỉ tạo lô TONDAU kỳ đó, bỏ phiếu nhập/xuất trước kỳ đó (khớp `summaryReportService`). Trước đây TONDAU mọi kỳ + mọi phiếu đều thành lô
- `saveInvoice` không còn `addBatchesFromInvoice`/`deductBatchesFifo` (đã xoá 2 hàm + `restoreBatchDeductions`) → gọi `rebuildAllFifoBatches()`
- `GET /api/batches/rebuild` = xem trước (rollback, không ghi): số lô, phân bổ, giá trị, số dòng đổi đơn giá, dòng xuất thiếu lô, `mismatchAfter` so với NXT. `POST` = chạy thật
- Rebuild cập nhật lại `InvoiceDetails.Price/Subtotal` của dòng xuất theo giá FIFO (hành vi cũ) — chỉ ghi dòng thay đổi

### Tồn kho + lô FIFO gom theo mã sản phẩm (ProductId), KHÔNG theo tên
- **Lý do**: tồn đầu kỳ khai trùng nhiều tên cho 1 hàng (vd Kraftkorn: 3 dòng 10/2026 với 3 tên, 2 dòng `ProductId=NULL`) → khớp theo tên sinh lô "lạc", đối chiếu báo lệch dù không có phiếu
- **Quy tắc**: tên chỉ dùng ở điểm nhập liệu để tìm ra `ProductId`. Mọi phép tính tồn/lô gom theo `ProductId`; dòng `StockOpeningAdj`/`InvoiceDetails` có `ProductId IS NULL` KHÔNG được tính cho đến khi gán lại sản phẩm
- Đã đổi: `fifoBatchService` (computeFifoPlan, getAllBatches, getFifoPriceForProduct), `summaryReportService` (NXT + thẻ kho), `productService.getAllProducts`, `stockOpeningService` (đọc/MERGE/xoá theo Id; hằng `PRODUCT_ID_BY_NAME`), `inventoryReportService` (nhóm, lô, aging, đối chiếu, định mức), `batches/rebuild` GET, `productRemapService` (chỉ đụng dòng `ProductId IS NULL`)
- `TongHopRow.ProductId?` mới. Lô FIFO lấy `ProductName` = tên hiện tại trong danh mục
- Đối chiếu tồn kho: dòng "Hàng ngoài danh mục" lấy thẳng từ dòng nguồn chưa gắn mã (`OrphanQty`/`OrphanValue`), không còn từ lô

### Chat: ngắt Zalo cá nhân kèm tuỳ chọn xoá lịch sử + danh bạ
- ChatSettingsPage: bấm "Ngắt" ở tài khoản Zalo cá nhân → hộp thoại có checkbox "Xoá luôn lịch sử tin nhắn và danh bạ" (các kênh khác vẫn `confirm()` + giữ lịch sử)
- `DELETE /api/chat/accounts/[id]?purge=1` (chỉ `zalo_personal`, kênh khác trả 400) → `purgeAccountData` (`lib/chat/store.ts`): 1 transaction xoá `ChatThreads` (tin nhắn xoá theo CASCADE) + `ChatContacts` của tài khoản. `ChatOrders` GIỮ lại, chỉ set `ThreadId`/`ContactId` = NULL. Tệp đính kèm trên đĩa không bị xoá

### Danh mục SP: ghi đúng người thao tác + cột Người tạo / Người sửa
- **Bug**: `ProductsPage` gọi `/api/products` (POST/PATCH/DELETE) KHÔNG gửi header `x-user` → `getCurrentUser` fallback `'system'` → `CreatedBy`/`UpdatedBy`/AuditLog đều là `system`, không truy được ai sửa (vd giá vốn VL0086 bị nhập theo dây 90.000 thay vì 1.800/cái)
- **Fix**: `userHeaders` (`x-user` = Username || FullName) gửi kèm mọi request ghi
- **Audit chi tiết**: `saveProduct` (update) đọc dòng cũ trước khi UPDATE, `describeChanges` nối vào Detail dạng `| Giá vốn: 1800 → 90000; ĐVT: kg → cai`
- **UI**: bảng thêm 2 cột "Người tạo" / "Người sửa" (tên + thời điểm, `system` hiện mờ nghiêng). Dữ liệu cũ phần lớn trống hoặc `system`

### Fix: lọc kỳ lệch 1 ngày do múi giờ (phiếu ngày cuối tháng "mất" khỏi Công nợ)
- **Triệu chứng**: phiếu nhập ngày 31/10 không hiện trong Sổ công nợ NCC khi chọn "Tháng trước"
- **Nguyên nhân**: `new Date(y, m, 1).toISOString().split('T')[0]` đổi giờ VN (UTC+7) sang UTC → lùi 1 ngày. "Tháng trước" thành 30/09–30/10, "Tháng này" thành 31/10–29/11
- **Fix**: dùng `toLocalDateStr()` (`@/lib/utils`) ở DebtsPage, AccountingDashboardPage, CashReportPage, PosRevenueReportPage, StockCardModal và ngày mặc định của InvoiceVoucherModal/CashVoucherModal
- **Quy tắc**: KHÔNG dùng `toISOString()` để lấy ngày ở client — dùng `toLocalDateStr` / `todayStr`

### Sổ công nợ NCC: chỉ tính công nợ phát sinh từ nhập hàng + gọn giao diện
- `debtService.ts`: bỏ phiếu XUẤT kho (`Type='out'`) khỏi dư đầu kỳ, phát sinh giảm và sổ chi tiết. Công nợ = tồn đầu khai báo + phiếu NHẬP đã duyệt − phiếu chi + phiếu thu (NCC hoàn tiền)
- Dư đầu kỳ ở sổ chi tiết dùng cùng công thức tiền dòng với bảng tổng hợp (`Subtotal`, fallback `Amount*Price`) → 2 bảng khớp nhau
- `DebtsPage.tsx`: bỏ emoji, dùng icon SVG đơn sắc (`Icon`, stroke `currentColor`, không thêm thư viện); nút chính màu `#c8773a`, còn lại nút viền xám; gộp SĐT/địa chỉ dưới tên NCC; nút "Trả tiền" chỉ hiện khi còn nợ; bỏ thanh footer trùng số liệu với KPI
- Bảng NCC thêm cột "Nhập gần nhất" / "Trả gần nhất" (`LastImportDate`/`LastPaymentDate`, tính đến `ToDate` của kỳ lọc, có trong file Excel); bảng sắp xếp theo "Nhập gần nhất" giảm dần (server `ORDER BY LastImportDate DESC` + client sort), NCC chưa nhập xuống cuối; mọi ngày trên màn hình hiển thị dd/mm/yyyy qua `fmtDate`

### Phiếu thu/chi + Sổ quỹ tiền mặt: gọn giao diện + fix lọc kỳ múi giờ
- `CashVouchersPage`: lọc kỳ còn dùng `toISOString()` → "Tháng trước" thành 30/09–30/10, mất phiếu ngày 31/10. Đổi sang `toLocalDateStr`. Route `api/cash-report` (ngày mặc định) cũng đổi
- Cả `CashVouchersPage` và `CashReportPage` theo kiểu `DebtsPage`: bỏ emoji/gradient, icon SVG đơn sắc, nút chính `#c8773a`, KPI dạng ô liền, ngày hiển thị dd/mm/yyyy qua `fmtDate`, bỏ thanh footer trùng KPI (thay bằng dòng cộng `tfoot` trong bảng)
- Danh sách phiếu tách cột Thu / Chi riêng thay vì badge "Phiếu thu/Phiếu chi"; người nộp/nhận hiện dòng phụ dưới đối tượng
- `InvoicesPage` (Hóa đơn mua hàng / Chứng từ kho) cũng theo kiểu này: 2 nút cam "Phiếu nhập"/"Phiếu xuất" thay dropdown hover; nút duyệt/từ chối/bỏ duyệt là nút viền (chỉ hiện khi `canApprove`); ô KPI "Chờ kế toán duyệt" bấm được để lọc `pending` (thay nút ⏳); trạng thái duyệt của phiếu đang chọn hiện ở header khung chi tiết (bỏ banner màu); tab chi tiết dạng gạch chân; bỏ footer
- `ProductsPage` (Kho hàng & Giá vốn) cũng theo kiểu này: 4 ô KPI (Số mặt hàng, Giá trị tồn, Dưới định mức, Hết hàng/âm — 2 ô cuối bấm để lọc, đồng bộ với dropdown "tình trạng tồn" `stockFilter`); danh mục hiện dòng phụ dưới tên hàng (bỏ cột Danh mục); "Báo Zalo" là công tắc nhỏ; nút Sửa/Xoá dạng icon, double-click dòng để sửa; modal thêm/sửa bỏ emoji + khung xanh
- `SummaryPage` (Nhập - Xuất - Tồn) + `StockCardModal` (Thẻ kho) cũng theo kiểu này: bỏ banner phân hệ + emoji; trạng thái khoá sổ là nhãn nhỏ trên toolbar (nút Khoá/Mở khoá chỉ hiện với admin/manager/ketoan); 4 ô KPI tiền đầu/nhập/xuất/cuối kỳ; tiêu đề nhóm cột trung tính (bỏ nền màu từng nhóm); số lượng âm tô đỏ (`QtyCell`); dòng cộng `tfoot` thay footer; danh sách năm tự sinh từ 2024 đến năm sau năm hiện tại

### Giao diện chung phân hệ Kho + Kế toán (`src/components/shared/ui.tsx`)
- **Quy ước cho mọi trang/hộp thoại mới của 2 phân hệ**: KHÔNG emoji, KHÔNG gradient, KHÔNG màu nhấn xanh dương/tím/chàm. Dùng file chung `@/components/shared/ui`:
  - Class: `pageCls`, `toolbarCls`, `inputCls`, `fieldCls`, `labelCls`, `btnPrimary` (cam `#c8773a`, chỉ 1–2 nút chính/trang), `btnSecondary`/`btnDanger` (viền xám), `btnIcon`, `rowIconBtn`/`rowIconBtnDanger`, `theadCls`/`thCls`, `selectedRowCls` (nền kem + vạch cam trái)
  - Component: `Icon` (SVG đơn sắc, thêm icon mới vào `ICON_PATHS`), `KpiGrid` + `Kpi` (truyền `onClick`/`active` để ô KPI thành nút lọc), `Badge` (tone neutral/green/red/amber/blue), `Spinner`, `SearchInput`, `Divider`, `Modal`; `fmtMoney`, `fmtQty`
  - Bố cục: toolbar (nút trái, bộ lọc phải) → hàng KPI → bảng full-bleed có `tfoot` dòng cộng; không thanh footer trùng KPI
  - Xanh lá / đỏ chỉ dùng khi mang nghĩa (thu/chi, đã duyệt/từ chối, tồn âm, hết hạn)
- Đã áp dụng: 5 báo cáo kho (`reports/*`, `RemapProductModal`), `BatchesPage`, `StockOpeningPage` + 2 modal, `InvoiceVoucherModal`, `CashVoucherModal`, `CashOpeningModal`, `DebtOpeningModal`, 4 modal in, `RecipesPage`, `RecipeCalcPage`, `SuppliersPage`, `CompanyInfoPage`, `ZaloNotificationPage`, `AccountingDashboardPage`, `UsersPage`, `RolePermissionsPage`, `AuditLogPage` (các trang làm trước đó — Công nợ, Phiếu thu/chi, Sổ quỹ, Chứng từ kho, Kho hàng, NXT — còn khai báo class/Icon cục bộ, cùng kiểu)
- `AccountingDashboardPage`: biểu đồ "Tiền thu theo ngày" bỏ số giả (trước điền ~13–28 triệu cho ngày thiếu dữ liệu, 14,5 triệu cho ngày thu = 0, trục Y ghi cứng 28M…12M) → vẽ đúng `dailyData.thu`, trục Y từ 0 tính theo số thật
- `ZaloNotificationPage` gọi `addToast` không tồn tại trong AppContext (lỗi runtime, build không bắt vì `ignoreBuildErrors`) → đổi sang `toast`. `PosPaymentSettingsPage`, `PosMenuPage`, `PosMenuImportModal` gọi `toast({type, message})` / `addToast` → React render object → trắng trang "Application error" (vd sau khi import Menu từ Excel) — ĐÃ sửa về `toast(message, type)`. KHÔNG truyền object vào `toast`
- **Menu trái + Header** (dùng chung cả 4 phân hệ): `icon` của mục menu là `IconName` (không còn emoji); 1 trang = 1 icon ở mọi phân hệ (bảng `BY_ID` trong lần đổi này: invoices→receipt, products→box, vouchers→cash...). Logo phân hệ nền cam `#c8773a` + icon SVG; nút chuyển phân hệ và Đăng xuất ở Header cũng dùng `Icon`. Thêm trang mới vào menu thì chọn icon có sẵn trong `ICON_PATHS` hoặc bổ sung path mới
- **Phân hệ Bán hàng (POS) cũng theo giao diện chung** (30/11/2026): mọi trang + hộp thoại trong `src/components/pos/` đã bỏ emoji / gradient / màu xanh-tím-chàm, icon lấy từ `Icon` (thêm `qr`, `monitor`, `maximize`, `bag`, `cake`, `layers`, `scan`, `move`, `phone`, `note`, `gift`, `percent`)
  - Trang quản trị (Khách hàng & tích điểm, Menu bán + nhập Excel, Cài đặt tầng & bàn, Cấu hình ngân hàng QR + màn hình phụ, Mẫu hóa đơn, Báo cáo doanh thu) dùng `shared/ui` như Kho/Kế toán: toolbar → `KpiGrid` (ô KPI bấm để lọc: Sinh nhật tháng, Đã có/Chưa có định mức) → bảng full-bleed; hộp thoại dùng `Modal`
  - Màn thao tác tại quầy (Sơ đồ bàn, khung bán hàng `PosOrderDrawer`, thanh toán tiền mặt / QR, in bill, quét mã camera) dùng `posUi` (`tBtn*`, `tChip`, `tInput`, `tIconBtn` — vùng chạm ≥ 44px), nền trắng, nút chính cam. Nút Tiền mặt / Chuyển khoản đều là nút cam chính
  - Báo cáo doanh thu: bộ lọc gộp lên toolbar (chọn kỳ bằng dropdown), biểu đồ cột màu cam đơn sắc, bỏ dòng địa chỉ/hotline ghi cứng ở tiêu đề khi in
  - Logo trên bill in (khi bật "In logo") là icon cửa hàng SVG thay emoji bánh mì
  - Màn hình phụ khách nhìn (`app/customer-display`) giữ nguyên thiết kế riêng (nền ảnh thương hiệu)

### Thông báo Zalo tồn kho: nhiều giờ gửi trong ngày + làm lại giao diện
- **Trước đây giờ gửi trên UI không có tác dụng**: crontab VPS gọi cố định 08:00, cột `SendTime` chỉ được lưu
- **DB**: thêm cột `ZaloNotificationConfigs.SendTimes` (NVARCHAR, "08:00,14:00,20:00") + `LastScheduledSlot` ("YYYY-MM-DD HH:mm"). Tự tạo khi service chạy lần đầu (`ensureScheduleColumns`, không cần script). `SendTime` vẫn ghi = giờ đầu tiên cho tương thích
- **Gửi theo lịch** `runScheduledZaloAlert` (`zaloAlertService.ts`): lấy mốc gần nhất đã tới theo **giờ VN** (`vnNow`, server có thể chạy UTC), trễ ≤ 30 phút mới gửi; "giành" mốc bằng `UPDATE ... WHERE LastScheduledSlot < @Slot` → nhiều nguồn gọi cùng lúc chỉ gửi 1 lần. Tối đa 12 giờ/ngày (`MAX_SEND_TIMES`, khai báo cả ở page)
- **Nguồn gọi**: (1) bộ hẹn giờ trong server `src/lib/zaloAlertScheduler.ts` (mỗi phút, khởi động từ `instrumentation.ts`, chỉ production; env `ZALO_ALERT_SCHEDULER=0` tắt, `=1` bật cả khi dev); (2) crontab dự phòng `*/5 * * * *` (`deploy_vps.sh` bước 6, `scripts/cron_zalo_low_stock.js` gửi `isManual:false`). `GET /api/alerts/zalo/send?cron=1` cũng đi qua lịch. "Gửi ngay" trên UI vẫn gửi luôn (không qua lịch)
- VPS đang chạy: crontab cũ `0 8 * * *` vẫn an toàn (đi qua lịch, chỉ gửi nếu 08:00 có trong danh sách); chạy lại `deploy_vps.sh` để đổi sang 5 phút/lần
- **Sửa lỗi có sẵn**: page gọi `/api/alerts/zalo/test` và `/api/alerts/zalo/detect-chat-id` (không tồn tại) → dùng `POST /api/alerts/zalo/send` với `isTest`/`action:'get_chat_id'`; đọc đúng `count`/`message` của API gửi; `logAudit` thiếu tham số `userName` (cột nhật ký bị lệch); thời gian trong tin nhắn dùng giờ VN
- UI: KPI (gửi tự động + công tắc + lần tới, mặt hàng sẽ báo, kênh, lần gửi gần nhất), tab "Sản phẩm theo dõi" / "Lịch gửi & kênh gửi"; lịch gửi dạng chip giờ + thêm giờ + gợi ý; nhãn "Có thay đổi chưa lưu"; công tắc sản phẩm vẫn lưu ngay vào `Products.IsAlertEnabled`
- **Fix: bật "Báo Zalo" xong F5 lại tắt** — trang đọc trạng thái từ `ZaloNotificationConfigs.SelectedProductIds` (JSON cũ, chỉ ghi khi bấm Lưu) trong khi công tắc ghi `Products.IsAlertEnabled`; server còn lấy giao 2 nguồn. Giờ **`Products.IsAlertEnabled` là nguồn DUY NHẤT** (dùng chung công tắc ở Kho hàng & Giá vốn và trang Thông báo Zalo). Cột `SelectedProductIds`/`AlertScope` không còn đọc/ghi từ UI, bỏ ô "Phạm vi gửi"
- **Chỉ bật/tắt "Báo Zalo" ở trang Thông báo Zalo tồn kho**: đã bỏ công tắc + cột Excel "Báo Zalo" ở Kho hàng & Giá vốn; `saveProduct` (update) KHÔNG ghi `IsAlertEnabled` nữa (thêm mới vẫn mặc định bật) — chỉ `PATCH /api/products` (`toggleProductAlert`/`bulkUpdateProductAlerts`) đổi cờ này
- **Không có mặt hàng cần báo → KHÔNG gửi tin** (`triggerZaloLowStockAlert` trả `success, count:0`, chỉ ghi `LastStatus`). Áp cho cả gửi theo lịch lẫn "Gửi ngay"

### Chat: nhiều tài khoản Zalo cá nhân + hiển thị tài khoản gửi/nhận
- Backend vốn quản lý phiên theo `accountId` (`state().live` Map) → mỗi lần quét QR bằng 1 số Zalo khác = thêm 1 `ChatAccounts`. Quét lại số đã có → cập nhật phiên, phiên QR trả `existing: true` + `accountName`
- ChatSettingsPage: thẻ Zalo cá nhân liệt kê các số đã kết nối (trạng thái chạy/mất kết nối), nút "+ Thêm tài khoản Zalo khác"
- API: `GET /api/chat/threads` trả thêm `AccountAvatar` + `unreadByAccount`; `GET /api/chat/contacts` nhận `accountId`; `getThreadContext` trả `AccountAvatar`
- ChatInboxPage: khi có > 1 tài khoản → dropdown lọc theo tài khoản (kèm số chưa đọc), nhãn tài khoản (avatar + tên) trên từng hội thoại, dòng "Gửi từ: <tài khoản>" trên ô soạn, tin gửi đi ghi "<nhân viên | Gửi từ app gốc> · <tài khoản>"

### Responsive (điện thoại)
- `AppContext` thêm `navOpen`/`setNavOpen`. `Nav` < md là ngăn kéo trượt trái (nền mờ, tự đóng khi chọn trang); `Header` có nút menu, ẩn subtitle/IP, nút chuyển phân hệ chỉ còn icon dưới lg
- `page.tsx` dùng `h-[100dvh]` (thanh địa chỉ mobile). `layout.tsx` có `viewport` (viewport-fit cover, theme-color cam)
- ChatInboxPage: header hội thoại chỉ icon trên mobile, hồ sơ khách mở dạng ngăn trượt phải (< lg), ô nhập `text-base` trên mobile (tránh iOS tự zoom), padding safe-area đáy. Bảng Đơn chat / Khách hàng cuộn ngang

### Thông báo đẩy (Web Push) + PWA
- `web-push` (server). Khoá VAPID: env `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` (tuỳ chọn, `VAPID_SUBJECT`), không có thì tự sinh 1 lần lưu `ChatSettings` (`vapid_*`, không nằm trong ALLOWED_KEYS nên không lộ ra API settings). ĐỪNG xoá 2 key này: mọi thiết bị đã đăng ký sẽ mất thông báo (client tự đăng ký lại khi bật lại)
- Bảng `ChatPushSubscriptions` (Endpoint unique, UserName, Mode `all|mine`) — tự tạo khi dùng lần đầu, cũng có trong `migrate_chat_schema.js`
- `lib/chat/push.ts`: `startPushListener()` nghe bus chat (gọi ở `boot.ts`, chạy cả khi `CHAT_DISABLE_ZALO_PERSONAL=1`) → tin ĐẾN realtime → gửi mọi thiết bị (mode `mine` = chỉ hội thoại mình phụ trách hoặc chưa ai nhận). Tiêu đề "Khách → Tài khoản", tag theo thread (thông báo mới thay cũ), xoá thiết bị 404/410
- `/sw.js` + `/pwa-icon/[size]` + `app/manifest.ts` là route handler (KHÔNG có thư mục `public/`, deploy standalone không chép). Icon PNG tự vẽ bằng `lib/pngIcon.ts` vì `next/og` lỗi "Invalid URL" khi build trên Windows
- Service worker: Chrome/Edge đang mở app + đang nhìn → không hiện thông báo hệ thống mà `postMessage` cho `PushBridge` (toast nếu không ở Hộp thư). Safari/Firefox luôn hiện (bắt buộc, nếu không bị thu quyền). Bấm thông báo → focus tab + mở đúng hội thoại (`OPEN_THREAD_KEY` + sự kiện `OPEN_THREAD_EVENT`), hoặc mở `/?tab=chat-inbox&thread=ID`
- UI: nút 🔔 trong Hộp thư (`PushSettingsPopover`) — bật/tắt theo thiết bị, chọn chế độ, gửi thử; hướng dẫn iPhone "Thêm vào MH chính" (iOS 16.4+ chỉ nhận push khi mở từ biểu tượng). Inbox đặt số chưa đọc lên biểu tượng app (`setAppBadge`)
- Yêu cầu HTTPS (tên miền); truy cập qua `http://IP` sẽ không bật được
- "Gửi thông báo thử" lỗi → hiện mã lỗi THẬT của máy chủ push (`describePushError` trong `push.ts`): 404/410 = đăng ký hết hạn (đã xoá, bật lại), 403/BadJwtToken = khoá VAPID/`VAPID_SUBJECT` bị từ chối (Apple đòi `mailto:` email thật hoặc `https://` tên miền). Lỗi gửi ghi log `[chat-push] send failed`. Quyền bị chặn trên iPhone: hướng dẫn Cài đặt → Thông báo → app
- **Fix iPhone không nhận thông báo**: Apple trả `400 BadWebPushTopic` vì server gửi header `Topic` (`chat-thread-…`) → đã bỏ `topic` khỏi `webpush.sendNotification`. KHÔNG thêm lại

### App điện thoại Flutter (`mobile/`) + đăng nhập bằng token
- **Mã nguồn app** ở `mobile/` (chưa có `android/` `ios/` — sinh bằng `flutter create .`, xem `mobile/README.md`). MVP: đăng nhập, hộp thư (lọc kênh/tài khoản/chưa đọc/của tôi/xong), hội thoại (chữ, ảnh, chụp ảnh, tải tin cũ, nhận xử lý, xong), realtime SSE khi app mở, thông báo FCM. Chưa có: hồ sơ khách, tạo đơn, danh bạ
- Code Dart viết khi máy chưa cài Flutter: đã kiểm cú pháp bằng `dart format`, CHƯA chạy `flutter analyze` / build — việc đầu tiên khi dựng project
- **Token** (`src/lib/authToken.ts`): JWT HS256 bằng Web Crypto (chạy cả Edge lẫn Node), access 1 giờ. Env bắt buộc `AUTH_JWT_SECRET` (≥ 32 ký tự) — middleware Edge không đọc DB nên KHÔNG tự sinh vào DB
- `src/services/mobileAuthService.ts`: refresh token 60 ngày, lưu băm SHA-256 trong `AuthRefreshTokens` (tự tạo), xoay vòng mỗi lần refresh. Chỉ cấp cho tài khoản có quyền Chat (`canUseChat`, cùng điều kiện với web)
- Route: `POST /api/auth/token` | `/refresh` | `/logout`
- **`src/middleware.ts`**: xem mục "Bảo mật" bên dưới (áp cho toàn bộ `/api/*`)
- **FCM** (`src/lib/chat/fcm.ts`): HTTP v1, tự ký JWT RS256 bằng service account (không dùng firebase-admin). Env `FCM_SERVICE_ACCOUNT_FILE` hoặc `FCM_SERVICE_ACCOUNT_JSON`. Thiết bị lưu chung bảng `ChatPushSubscriptions`: `Endpoint = 'fcm:<token>'`, cột mới `Platform` (web|android|ios, tự thêm). Chỉ xoá thiết bị khi FCM trả 404/`UNREGISTERED` (KHÔNG xoá khi `INVALID_ARGUMENT` — có thể do payload)
- `POST/GET/DELETE /api/chat/push/device` — đăng ký / xem / gỡ thiết bị app, `{action:'test'}` gửi thử

### Bảo mật: phiên đăng nhập web bằng cookie, chặn API chưa đăng nhập, băm mật khẩu
- **Trước đây**: server không có phiên — trình duyệt lưu user trong localStorage rồi TỰ KHAI `x-user` / `x-user-role`; ai gọi thẳng API cũng giả được admin. `/api/users`, `/api/permissions` không kiểm tra quyền
- **Middleware** (`src/middleware.ts`, matcher `/api/:path*`): lấy token từ `Authorization: Bearer` (app) hoặc cookie httpOnly `cc_session` (web) → GHI ĐÈ `x-user`/`x-user-role`/`x-user-id`. Không token → 401 `unauthenticated`, token sai → 401 `token_invalid`. Route công khai (bị xoá header danh tính): `/api/auth/login|token|refresh|logout`, webhook FB/Zalo OA/POS/Zalo bot, OAuth callback FB/Zalo OA, `/api/chat/files/*`, `GET /api/alerts/zalo/send?cron=1`. **Thêm route công khai mới (webhook...) phải khai báo ở đây**, nếu không sẽ bị 401
- **Phiên web** (`lib/webSession.ts`): `/api/auth/login` đặt cookie (JWT 12 giờ, SameSite=Lax, Secure khi https). `GET /api/auth/session` đọc lại user từ DB → cấp cookie mới + quyền mới nhất (AppContext gọi khi mở trang, mỗi 30 phút và khi quay lại tab sau ≥ 5 phút; 401 → về màn đăng nhập). `/api/auth/logout` xoá cookie. Người đang đăng nhập trước bản này phải đăng nhập lại
- `getCurrentUser` (`serverUtils`): request đã xác thực thì luôn lấy tên từ token, bỏ qua `body.currentUser`. Tên = `FullName || Username` (giống chat)
- **Phân quyền phía server** (`lib/serverAuth.ts` → `requirePermission(req, featureKey, action)`, đọc `RolePermissions`, admin luôn qua): `/api/users` (Menu_Users view/create/edit/delete; chỉ admin tạo/sửa/xoá/nâng lên admin; không tự xoá mình), `/api/permissions` POST (Menu_RolePermissions edit). Các API nghiệp vụ khác MỚI có xác thực đăng nhập, CHƯA kiểm tra theo ma trận quyền (vẫn chỉ ẩn ở UI)
- **Chặn dò mật khẩu** (`lib/loginRateLimit.ts`): sai 8 lần/15 phút theo IP+tên hoặc 30 lần/IP → 429. Áp cho `/api/auth/login` và `/api/auth/token`
- **Băm mật khẩu** PBKDF2-SHA256 120.000 vòng, định dạng `pbkdf2_sha256$vòng$salt$hash` (`src/lib/password.ts`). Mật khẩu mới/đổi luôn lưu dạng băm; mật khẩu cũ dạng thô vẫn đăng nhập được và tự băm lại khi đăng nhập đúng. `scripts/hash_existing_passwords.js --apply` băm nốt tài khoản chưa đăng nhập lại. Mật khẩu mới ≥ 6 ký tự, tạo tài khoản bắt buộc có mật khẩu (bỏ mặc định '123456')
- **Triển khai**: thêm `AUTH_JWT_SECRET` vào `.env.local` TRƯỚC khi deploy — THIẾU thì không ai đăng nhập web được (503)
- **Bỏ mật khẩu SQL ghi cứng**: `src/lib/db.ts` + 14 script chỉ đọc `MSSQL_*` từ env (db.ts báo lỗi rõ nếu thiếu). Chạy script: `node --env-file=.env.local scripts/<tên>.js`. Mật khẩu cũ vẫn nằm trong lịch sử git → phải ĐỔI mật khẩu SQL Server (cập nhật `.env.local` + `connection.json` từng máy WinForms)
- Cron `scripts/cron_zalo_low_stock.js` đổi sang `GET /api/alerts/zalo/send?cron=1`

### WinForms ĐÃ NGỪNG DÙNG (từ 11/2026)
- Chỉ dùng bản web (+ app Flutter). Thư mục `winforms/` giữ lại để tham khảo, KHÔNG phát triển / không cần giữ tương thích nữa (đặt tên bảng/cột, định dạng mật khẩu... không phải lo WinForms)
- Bản WinForms cuối có `PasswordHasher.cs` cùng định dạng băm với web — nếu ai còn chạy bản WinForms CŨ (so mật khẩu thô) sẽ không đăng nhập được sau khi mật khẩu bị băm

### Xuất Excel dạng báo cáo: Kho hàng & Giá vốn + NXT chi tiết
- Helper chung `src/lib/excelReport.ts`: `buildReportSheet` (tiêu đề, dòng thông tin công ty/kỳ/bộ lọc, hàng nhóm cột có gộp ô, định dạng số `#,##0`, dòng cộng, dòng "Ngày lập - Người lập"), `fetchCompanyLines`, `writeWorkbook`. Thư viện `xlsx` community KHÔNG hỗ trợ in đậm/màu — chỉ gộp ô, độ rộng cột, định dạng số
- `ProductsPage`: nút "Xuất Excel" xuất TOÀN BỘ danh sách theo bộ lọc (mọi trang): mã, tên, danh mục, ĐVT, tồn, tối thiểu, tình trạng, giá vốn, giá trị tồn, giá bán, NCC, mã vạch, báo Zalo, người tạo/sửa, ghi chú
- `SummaryPage` (NXT): file 3 sheet — "Tổng hợp NXT" (nhóm cột Tồn đầu/Nhập/Xuất/Tồn cuối), "Sổ chi tiết" (mỗi mặt hàng: tồn đầu → từng dòng phiếu kèm tồn luỹ kế → cộng phát sinh → tồn cuối), "Phát sinh" (danh sách phẳng để lọc/pivot). Theo ô tìm kiếm hiện tại
- API mới `GET /api/summary/movements?year&month` → `getPeriodMovements` (cùng điều kiện NXT: phiếu đã duyệt, có ProductId, SP đang dùng)
- Dòng cộng chỉ cộng SỐ LƯỢNG khi mọi dòng cùng ĐVT; tiền luôn cộng

### App Flutter: build & ký bản cài đặt (Android)
- Flutter SDK ở `D:\flutter` (3.47.2). Đã `flutter create`, `flutterfire configure` (project Firebase `chumchum-app`, `android/app/google-services.json`)
- Build bản cài: `cd mobile; D:\flutter\bin\flutter build apk --release` → copy sang `mobile/dist/` (gitignore). Tăng `version:` trong `pubspec.yaml` (vd `1.0.1+2`) mỗi lần phát hành để cài đè được
- **Khoá ký release**: `D:\source_code\chumchum-keys\chumchum-upload.jks` (NGOÀI repo, mật khẩu trong `README-KEYSTORE.txt` cùng thư mục), trỏ tới qua `mobile/android/key.properties` (gitignore). MẤT khoá = không cập nhật đè được app đã cài → phải sao lưu
- `android/gradle.properties`: `kotlin.incremental=false` — Windows, project ổ D: + pub cache ổ C: làm Kotlin lỗi "Could not close incremental caches"
- Khoá service account FCM trên VPS: `/var/www/chumchum-secrets/firebase-service-account.json` (chmod 600, root)

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.

### Chat: đơn hàng theo mẫu tiệm (Tên / Sđt / Ngày giờ nhận / Địa chỉ / Sản phẩm / Nội dung / Phí ship / Tổng bill / Phụ kiện)
- `src/lib/chat/orderText.ts` (thuần, chạy cả client): `buildOrderLines` (mô tả thẻ Trello), `buildOrderMessage` (lời chào "🎂 Chum Chum gửi bạn thông tin đơn hàng…" + mẫu — tin xác nhận gửi khách), `DEFAULT_ACCESSORIES`. Tiền dạng ngắn `350k`, giờ nhận dạng `20/11 9h30` (giờ VN). Sửa mẫu thì sửa ở file này
- Cột mới `ChatOrders.CakeMessage` (Nội dung chữ trên bánh) + `ChatOrders.Accessories` (phụ kiện, mỗi dòng 1 món) — `orders.ts` tự thêm khi tạo đơn (`ensureOrderColumns`), cũng có trong `migrate_chat_schema.js`
- ChatOrderModal: thêm ô Nội dung, Phụ kiện tặng kèm (mặc định mẫu, nút "Không tặng"), ô xem trước nội dung đơn; "Ghi chú" giờ là ghi chú nội bộ (chỉ lên Trello). Thẻ Trello: các mục theo mẫu → `---` → mã đơn, hình thức, kênh, ghi chú, NV tạo

### Vai trò mới: Nhân viên trực page (`trucpage`) tách khỏi Nhân viên bán hàng (`staff`)
- `src/lib/constants.ts`: `APP_ROLES` (danh sách vai trò chọn được), `isPosOnlyRole` (staff/banhang), `isChatOnlyRole` (trucpage), `roleLabel`. Thêm vai trò mới thì sửa ở đây + `defaults` trong `permissionService.ts`
- `trucpage`: chỉ phân hệ Chat (trang mặc định `chat-inbox`), mặc định được Hộp thư + Đơn chat (xem/thêm/sửa), không có POS/Kho/Kế toán. Đăng nhập app Flutter được (có quyền Chat)
- `staff`: mặc định KHÔNG còn quyền Chat với hệ thống mới. Dòng `RolePermissions` của staff đã có sẵn trong DB KHÔNG bị đổi → muốn tách hẳn thì vào Ma trận phân quyền → staff → bỏ tích 2 dòng Chat
- Bảng `Users` có CHECK (Role IN ...) cũ → `userService.ensureRoleConstraint()` tự tạo lại ràng buộc (`CK_Users_Role`) lần đầu lưu tài khoản; `saveUser` từ chối vai trò lạ

### Công việc sản xuất (app "Chum Chum Bếp") — Giai đoạn 1 backend
- Kế hoạch đầy đủ 4 giai đoạn (kho thành phẩm, web khách giữ bánh, app Flutter riêng `mobile_tasks/`): `docs/production-app-plan.md`
- Bảng `ProductionTasks` (tự tạo khi dùng, `ensureTaskSchema`): kind `order` (bánh đặt, 1 việc/1 đơn chat — unique index `ChatOrderId`) | `retail` (bánh lẻ, tạo tay). Trạng thái todo → doing → done | cancelled
- `src/lib/production/tasks.ts`. `updateChatOrderStatus` tự gọi `ensureTaskForOrder` khi đơn → confirmed/making, `cancelTaskForOrder` khi huỷ (lỗi không chặn đổi trạng thái đơn). Nhận việc (`start`) → đơn confirmed chuyển making
- Hoàn thành BẮT BUỘC ≥ 1 ảnh (`POST /api/production/tasks/:id/complete`, multipart `photos`). Bánh đặt: ảnh + lời nhắn tự gửi vào hội thoại của khách qua `sendStoredFilesToThread` (mới, `lib/chat/send.ts`) + comment link ảnh lên thẻ Trello. Gửi lỗi → việc vẫn done, lỗi ở `NotifyError`, `PATCH {action:'resend'}` gửi lại. Cập nhật "giành" bằng `WHERE Status IN ('todo','doing')` → không gửi khách 2 lần
- **Đơn sỉ + mức ưu tiên**: kind `wholesale` (tạo tay qua `createManualTask`, bắt buộc tên khách + ≥1 món + giờ trả; cột `PartnerName/PartnerPhone/PartnerAddress`; hoàn thành bắt buộc ảnh nhưng KHÔNG gửi khách). Cột `Priority` TINYINT 0 thấp · 1 bình thường · 2 cao · 3 gấp — danh sách sắp `Priority DESC` rồi `DueAt`; món có `unit` (hộp/lốc...). `PATCH {action:'update'|'cancel'}` cần quyền `create` (quản lý), thợ chỉ start/complete/resend. Nâng lên Gấp → báo lại bếp (`notifyTask(...,'urgent')`)
- **Trạng thái theo bảng Trello "GATO HÀNG ĐẶT"**: thêm `received` (Cửa hàng đã nhận) + `delivered` (Đã giao khách), cột `ReceivedBy/At`, `DeliveredBy/At`, `Fulfillment` (pickup|delivery cho việc tạo tay; bánh đặt lấy `ChatOrders.DeliveryMethod`). `PATCH {action:'receive'|'deliver'}` chỉ cần quyền XEM (quầy/trực page), `undo` (lùi 1 bước) cần quyền create. Bánh lẻ không có bước giao. `deliverTask` → đơn chat "done" (tích điểm); ngược lại đơn chat chuyển "done" trên web → `deliverTaskForOrder`. `listTasks({status:'board'})` = việc chưa giao + đã giao 7 ngày
- **Lên bánh đặt trong app** (`kind:'order'` ở POST `/api/production/tasks`): `createOrderTask` gọi `createChatOrder` (mã DHO, thẻ Trello, không gửi tin khách) → `updateChatOrderStatus('confirmed')` → việc tự sinh → đặt ưu tiên / người làm
- App: màn chính là bảng 7 cột (Hôm sau · Tại CH hôm nay · Đi ship hôm nay · Đang làm · Đã xong · CH đã nhận · Đã giao), thẻ "Đã xong"/"CH đã nhận" có nút nhanh
- Vai trò mới `thobanh` (Thợ bánh), quyền `Menu_ProductionTasks` (thobanh: xem + sửa; staff/trucpage: xem). Web chưa có trang cho thobanh
- Đăng nhập app: `/api/auth/token` + `/refresh` nhận `app: 'tasks'` → kiểm tra `canUseProduction` thay vì quyền Chat. Không gửi `app` = app Chat (như cũ)
- **App Flutter `mobile_tasks/`** (package `com.chumchumbakery.chumchum_bep`, tên "Chum Chum Bếp"): đăng nhập `app:'tasks'`, danh sách việc (Cần làm / Đã xong), chi tiết, nhận việc, chụp ảnh hoàn thành (image_picker thu nhỏ 1600px), gửi lại ảnh cho khách, quản lý giao việc bánh lẻ. Ký release bằng keystore chung với app Chat.
- **Thông báo app Bếp**: app Firebase riêng trong project `chumchum-app` (cùng service account FCM). Thiết bị lưu bảng RIÊNG `ProductionPushDevices` (`src/lib/production/push.ts`, route `/api/production/push/device`) → không lẫn thông báo chat. `notifyTask` gửi khi có việc mới (bánh đặt tự sinh, giao việc bánh lẻ, việc mở lại) và khi đổi người được giao; việc có `AssignedTo` chỉ báo thiết bị của người đó, chưa giao thì báo tất cả trừ người tạo Xem `mobile_tasks/README.md`

### Thay Trello bằng bảng Công việc bếp (web + app 1.4.0)
- **Trello mặc định TẮT**: `isTrelloEnabled()` (`lib/chat/trello.ts`) đọc `ChatSettings.trello_enabled` ('1' = bật, mặc định tắt). Tắt thì `createChatOrder` không tạo thẻ, `addTrelloComment` bỏ qua. Bật lại ở Cài đặt kênh chat (checkbox "Vẫn tạo thẻ Trello"). Đơn Chat chỉ hiện nút "Tạo lại thẻ" khi có `TrelloError`
- **Đơn chat lên bảng ngay khi tạo** (thay thẻ Trello): `createChatOrder` gọi `ensureTaskForOrder` (trước đây chỉ khi đơn → confirmed/making). Nhận việc đơn 'new' cũng chuyển đơn sang 'making'
- **Bình luận + nhật ký**: bảng `ProductionTaskComments` (Kind `comment`|`event`, Photos JSON). `logTaskEvent` ghi ở mọi bước (tạo, nhận, xong kèm ảnh, nhận hàng, giao, hoàn tác, đổi hạn/ưu tiên/người làm, checklist, ảnh mẫu) — không ném lỗi. API `GET/POST/DELETE /api/production/tasks/:id/comments` (quyền XEM là bình luận được; xoá: của mình, quản lý xoá mọi bình luận). `notifyComment` (push.ts) báo người làm, người tạo, người đã làm/xong và người từng bình luận
- **Checklist**: cột `ProductionTasks.Checklist` JSON `[{id,text,done,doneBy,doneAt}]`, tối đa 50 mục. `PATCH {action:'checklist', op:'add'|'toggle'|'rename'|'remove'}` (quyền sửa). `updateChecklist` so khớp `UpdatedAt` dạng CHUỖI (`CONVERT(VARCHAR(33),…,126)` — Date của JS mất độ chính xác DATETIME2) và thử lại 3 lần
- **Ảnh mẫu**: cột `ProductionTasks.RefPhotos` JSON. `POST /api/production/tasks/:id/ref-photos` (multipart `photos`, quyền xem) / `DELETE ?photoId=` (quyền create). Đọc multipart chung: `lib/production/upload.ts` → `readPhotoForm`
- `GET /api/production/workers`: người nhận việc được = vai trò có quyền SỬA `Menu_ProductionTasks` (admin luôn có), tên = FullName || Username
- **Web**: trang `chat-tasks` "Công việc bếp" (module chat, quyền `Menu_ProductionTasks`; `thobanh` chỉ thấy trang này) — `src/components/production/`: `ProductionBoardPage` (7 cột, kéo thả HTML5: → Đang làm = nhận việc, → Đã xong = mở `CompleteTaskModal` bắt buộc ảnh, → CH đã nhận / Đã giao, kéo lùi = hoàn tác (quản lý); 3 cột chưa làm tự xếp theo hạn, không thả vào), `TaskDrawer` (thông tin + sửa hạn/ưu tiên/người làm, ảnh mẫu kéo thả, checklist, ảnh hoàn thành + gửi lại, bình luận dán ảnh Ctrl+V, nhật ký), `CreateTaskModal` (bánh đặt / đơn sỉ / bánh lẻ + ảnh mẫu), `taskTypes.ts` (`columnOf` giống app). Tự tải lại mỗi 30 giây
- **App 1.4.0**: `lib/ui/task_extras.dart` (`RefPhotosSection`, `ChecklistSection` vuốt trái để xoá, `CommentsSection` kèm ảnh, `pickPhotos`, `photoForm`); thẻ việc hiện số checklist/bình luận/ảnh mẫu; màn Lên việc chọn người làm từ `/api/production/workers` + đính ảnh mẫu

### Phân hệ Quản trị + Quy trình sản xuất + Kho thành phẩm (app Bếp 1.5.0)
- **Phân hệ mới `admin`** (Header: "Quản trị", icon `settings`): nhóm "Hệ thống & Phân quyền" (Người dùng, Phân quyền, Thông báo Zalo, Nhật ký) chuyển từ phân hệ Kế toán sang + trang mới `admin-workflows` "Quy trình sản xuất". Hiện cho admin/manager và ai có quyền xem `Menu_Users` / `Menu_RolePermissions` / `Menu_Workflows` (`availableModules`). `ADMIN_PAGES` trong AppContext; `zalo-notification` thuộc admin nếu đang ở admin, ngược lại kho
- **Quy trình** (`src/lib/production/workflows.ts`, bảng `ProductionWorkflows` tự tạo + seed 1 quy trình mặc định / loại): 4 loại việc `order` (Bánh đặt) · `retail` (Bánh lẻ) · `wholesale` (Đơn sỉ) · `ready` (Bánh bán sẵn — MỚI). Mỗi bước: `phase` (doing/done/received/delivered = cột Status cũ, không được giảm), `actor` (kitchen = quyền SỬA, store = quyền XEM, manager = quyền THÊM trên `Menu_ProductionTasks` — `lib/production/actorRights.ts`), `requirePhoto`+`minPhotos`, `requireChecklist`, `notifyCustomer` (gửi ảnh vào hội thoại chat), `stock` none/in/out, `optional` (bỏ qua được; bước có tính kho / bước cuối không optional), `hint`. Tối đa 1 bước +kho, 1 bước −kho, −kho sau +kho
- **Bắt buộc gắn quy trình khi tạo**: `POST /api/production/tasks` + `/api/chat/orders` nhận `workflowId` (kiểm đúng loại + đang dùng; không gửi = mặc định của loại → app cũ / đơn tự sinh). `ChatOrders.WorkflowId` (tự thêm cột). Form web (CreateTaskModal, ChatOrderModal) và app bắt buộc chọn, chọn sẵn mặc định
- **Việc lưu bản chụp bước**: cột mới `ProductionTasks.WorkflowId/WorkflowName/Steps/StepIndex/StepLog`. Sửa quy trình chỉ áp cho việc tạo SAU. Quy trình đã có việc dùng → xoá = ngừng dùng. Việc cũ (Steps NULL): dùng `DEFAULT_STEPS` của loại, suy `StepIndex` từ Status, và nếu đã qua bước có kho thì bỏ tính kho cả việc (tránh tồn âm)
- **Engine** (`tasks.ts`): `advanceTask` (bước kế / `stepKey`) → `moveToStep` "giành" bằng `Status + ISNULL(StepIndex)` → ghi kho → gửi ảnh khách → xong bước CUỐI thì đơn chat "Hoàn thành". `undoTaskStep` lùi theo `StepLog` + xoá phát sinh kho. `start/complete/receive/deliver` cũ = bước kế có phase đó (app 1.4 vẫn chạy). `deliverTaskForOrder` (đơn chat Hoàn thành trên web) chạy hộ tới bước cuối, ghi kho các bước ở giữa, không đòi ảnh
- API mới: `POST /api/production/tasks/:id/advance` (multipart `photos` + `stepKey` + `note`, hoặc JSON), PATCH `{action:'advance', stepKey}`; `GET/POST /api/production/workflows`, `PUT/DELETE /api/production/workflows/:id` (quyền `Menu_Workflows`; GET cho cả ai xem Công việc/Đơn chat); `GET /api/production/tasks` trả thêm `rights`
- **Kho thành phẩm** (`src/lib/production/finishedGoods.ts`, bảng `FgMovements`): TÁCH HẲN kho nguyên liệu. Mặt hàng = `PosMenuItems`; tồn = SUM(Qty) (không bảng tồn riêng). Bước có kho ghi 1 dòng/(việc, bước, món) — unique index → không cộng 2 lần. Món không khớp Menu bán (khớp tên bỏ dấu, chính xác) → KHÔNG tính kho, ghi cảnh báo nhật ký việc. Kiểm kê (`adjust` = chênh lệch) / Huỷ hàng (`waste`, bắt buộc lý do). Trang `fg-stock` (kho + chat), quyền `Menu_FinishedGoods`. API `/api/finished-goods`, `/movements`, `/adjust`. POS bán tại quầy trừ kho thành phẩm (xem mục "POS bán tại quầy trừ kho thành phẩm")
- **Web bảng việc**: thẻ có thanh tiến độ bước + nút bước kế; kéo sang cột = bước kế có phase đó (bước cần ảnh/checklist/kho mở `StepModal`), kéo lùi đúng 1 bước = hoàn tác (quản lý). `TaskDrawer` có mục "Quy trình" (các bước, ai làm, ảnh, kho). Đã xoá `CompleteTaskModal`
- **App Bếp 1.5.0**: `step_screen.dart` (thay `complete_screen.dart`) + `runWorkflowStep` dùng chung; thẻ có `StepProgress` + nút bước kế; chi tiết có mục Quy trình dạng các bước dọc, nút đáy = bước kế; lên việc có loại Bánh bán sẵn + chọn quy trình. `Session.rights` lấy từ danh sách việc

### Chat: phân quyền tài khoản chat theo từng người dùng
- Cột `Users.ChatAccountIds` (NVARCHAR(MAX), tự thêm bởi `ensureChatAccessColumn`): `NULL` = mọi tài khoản (mặc định, giữ hành vi cũ), `[1,3]` = chỉ các `ChatAccounts.Id` này, `[]` = không tài khoản nào. Admin luôn thấy tất cả
- `src/lib/chat/access.ts`: `getChatAccess(req)`, `accessSql(access, col)`, `denyThread`/`denyContact`/`denyAccount` (trả 403), `getChatAccessByUserName` (cho push)
- Đã chặn ở server (web + app Flutter dùng chung): danh sách hội thoại + số chưa đọc, xem/PATCH/gửi tin hội thoại, danh bạ + mở hội thoại/gắn khách, tạo đơn có `threadId`, `GET /api/chat/accounts` (`?all=1` cho ai xem được Menu_Users), đồng bộ/ngắt tài khoản, thông báo đẩy (chỉ gửi người được quyền tài khoản; người không còn trong `Users` không nhận)
- CHƯA lọc: Đơn chat, Khách hàng (dùng chung cả tiệm), sự kiện SSE (chỉ chứa ID, client tải lại qua API đã lọc)
- UI: Quản trị → Người dùng → sửa tài khoản → mục "Tài khoản chat được truy cập" + cột "Tài khoản chat" trong bảng. Tài khoản kết nối mới chỉ tự hiện với người để "Tất cả"
- Thêm route chat mới đọc theo hội thoại/tài khoản → nhớ gọi `denyThread`/`accessSql`

### Hóa đơn điện tử bán hàng (MISA meInvoice)
- Tài liệu API đã tải về: `docs/misa/meinvoice-api.md`, `meinvoice-error-codes.md`, `esign-api.md` (cổng developer.misa.vn là SPA — JSON lấy qua `https://developer.misa.vn/backend/api/products/docs/<MEINVOICE|ESIGN>`)
- **Env bắt buộc** (`.env.local`, cả VPS): `MEINVOICE_CLIENT_ID`, `MEINVOICE_CLIENT_SECRET` (ứng dụng "Bán hàng Chum Chum" trên developer.misa.vn), `MEINVOICE_TAXCODE`, `MEINVOICE_USERNAME`, `MEINVOICE_PASSWORD` (tài khoản meInvoice). Tuỳ chọn `MEINVOICE_BASE_URL`, `EINVOICE_WORKER=0` (tắt bộ quét nền). MST `0101243150-733` = sandbox MISA (không gửi thuế, hóa đơn đánh dấu `IsSandbox`)
- `src/lib/einvoice/build.ts` (thuần): giá bán ĐÃ gồm thuế → tách thuế theo THÀNH TIỀN từng dòng (`round(F/(1+r))`), giảm giá cả đơn chia theo tỷ lệ (`allocate`), chênh dương → dòng "Phụ thu", món 0đ → ItemType 2 (khuyến mại). Tổng hóa đơn luôn đúng bằng số khách trả. Đã thử trên sandbox: không giảm, giảm dòng + giảm đơn, đơn giá lẻ, hóa đơn thay thế
- `meinvoice.ts`: token 14 ngày giữ trong process (401 → lấy lại), `publishInvoices` (`POST /invoice/publishing`), `previewInvoice` (`/unpublishview` nhận object hóa đơn trực tiếp, KHÔNG bọc InvoiceData), `viewLink`, `getStatus`, `getTemplates`, `getCertificates`
- `store.ts`: bảng `EInvoices` + `EInvoiceSettings` (key/value) + cột `PosOrders.EInvoiceBuyer` — tự tạo (`ensureEInvoiceSchema`). Nguồn `pos` | `chat` | `manual`; mỗi đơn 1 hóa đơn GỐC (unique index `UX_EInvoices_SourceOriginal`), đổi người mua = hóa đơn THAY THẾ (`ReplacesId`, `ReferenceType=1`, `AdjustReplaceReasonCode` 14 nếu HĐ gốc là máy tính tiền — ký tự 5 ký hiệu = 'M' — ngược lại 13). Gốc → `replaced` khi bản thay thế phát hành xong
- Phát hành TUẦN TỰ qua hàng đợi trong process (`runPublish`, MISA bắt buộc tuần tự theo ký hiệu). "Giành" bản ghi bằng `UPDATE … WHERE Status IN ('pending','error')`. RefID giữ nguyên khi phát hành lại (MISA chống trùng). Thử lại `InvoiceDuplicated`/`InvoiceNumberNotCotinuous`/mạng/429. Bộ quét 3 phút (`startEInvoiceWorker`, từ `instrumentation.ts`): pending kẹt > 2', lỗi tạm thời (tối đa 5 lần), `publishing` > 10' → `error/Stuck`
- **POS tự xuất hóa đơn bán lẻ khi thanh toán** (`autoIssueForPosOrder`, store.ts — gọi `void` trong `pos/orders/[id]/pay` + `pos/payments/webhook`, lỗi MISA không ảnh hưởng thanh toán; cần Cấu hình bật `enabled` + `autoPos`). Đơn có MST công ty (thu ngân "Hóa đơn công ty: + Nhập MST" trước khi thanh toán → `PUT /api/einvoices/pos-buyer` → `requestCompanyInvoice`, bỏ MST → `clearCompanyRequest`) KHÔNG tự xuất → chờ duyệt, xem mục "Duyệt tay hóa đơn điện tử đơn POS"
- API: `GET/POST /api/einvoices` (danh sách; lập từ `pos`/`chat` — dòng hàng lấy từ đơn phía server — hoặc `manual`), `GET/POST /api/einvoices/[id]` (`view` link PDF có hạn, `status`, `retry`, `replace`), `GET /api/einvoices/source?type&id`, `GET/PUT/POST /api/einvoices/settings` (`POST {action:'test'}` = kiểm tra kết nối + tải ký hiệu)
- Quyền `Menu_EInvoices`: xem = danh sách/PDF, thêm = lập/phát hành lại/thay thế, sửa = cấu hình. Mặc định staff/trucpage xem+thêm, ketoan xem+thêm+sửa
- UI `src/components/einvoices/`: trang `einvoices` "Hóa đơn điện tử" (Kế toán → Kế toán Bán hàng, và POS → Vận hành Ca & Báo cáo), `IssueEInvoiceModal` (nút "Hóa đơn điện tử" ở dòng mở rộng Đơn chat), `ReplaceInvoiceModal`, `ManualInvoiceModal` (đơn sỉ), `EInvoiceSettingsModal` (ký hiệu, kiểu ký 5 = máy tính tiền không ký / 2 = ký từ xa MISA eSign, thuế suất mặc định 8%)
- Tiệm dùng **hóa đơn máy tính tiền** (ký hiệu dạng `1C26M…`, SignType 5) — sandbox chỉ có mẫu `1K26T…` nên thử bằng SignType 2
- **Khách tự xuất hóa đơn công ty bằng QR trên bill** (`src/lib/einvoice/customerRequest.ts`): phiếu in sau thanh toán (`PosPrintReceiptModal`, đơn đã `paid` + đã bật HĐĐT) gọi `GET /api/einvoices/request-link?orderId=` → link `/hoa-don/<orderId>.<HMAC 22 ký tự>` (khoá dẫn xuất từ `AUTH_JWT_SECRET`) + QR SVG sinh tại server bằng thư viện `qrcode` (KHÔNG dùng api.qrserver.com — link là "chìa khoá" xuất hóa đơn). Origin lấy `PUBLIC_BASE_URL` nếu có, không thì header host → nên đặt `PUBLIC_BASE_URL` để QR không ra địa chỉ IP
- Hạn **3 giờ** tính từ `PosOrders.PaidAt` (so bằng `GETDATE()` trong SQL, `REQUEST_WINDOW_MINUTES`). Mỗi đơn chỉ xuất cho công ty 1 lần qua QR (hóa đơn hiện hành đã có MST → trạng thái `done`; đổi lại phải nhờ tiệm ở trang Hóa đơn điện tử). Hóa đơn bán lẻ đã phát hành → `replaceInvoice` (người lập "Khách tự xuất (QR)"); chưa có / lỗi → `issueInvoice` với thông tin công ty; đang phát hành → báo thử lại sau 1 phút
- Trang khách `src/app/hoa-don/[token]/page.tsx` (+ `layout.tsx`, noindex): nhập MST → tự tra tên + địa chỉ (`GET /api/hoa-don/lookup?mst=` → `api.vietqr.io/v2/business/<mst>`, dữ liệu Cục Thuế, cache 24h) → **SĐT + email bắt buộc** → `POST /api/hoa-don/<token>`. Thông tin công ty nhớ localStorage máy khách. Email: MISA tự gửi hóa đơn khi phát hành (`IsSendEmail` + `ReceiverEmail`; sandbox MISA KHÔNG gửi)
- API công khai `/api/hoa-don/*` khai báo `PUBLIC_PREFIX` trong `middleware.ts`; giới hạn tần suất bằng `shopRateOk` (xem 60/10', gửi 8/30', tra MST 30/10' theo IP)
- `PosOrderDrawer`: giữ `paidOrder` cho phiếu in sau thanh toán (trước đây phiếu lấy giỏ đã bị xoá → bill trống, không có Id để làm QR)

### Cửa hàng online cho khách (`/shop`) — tồn theo kho thành phẩm, trừ kho theo quy trình
- **Trang khách** (công khai, không đăng nhập): `/shop` (`components/shop/ShopApp.tsx`: danh mục → giỏ → thông tin nhận hàng → xác nhận) và `/shop/don-hang?code=&phone=` (`TrackOrder.tsx`, tra cứu bằng mã đơn + SĐT). Phong cách tối giản: nền `#fbf8f3`, chữ `#1a0f07`, nhấn `#c8773a`, tiêu đề Playfair Display (`app/shop/layout.tsx`, biến `--font-shop-serif`). Giỏ + thông tin khách lưu localStorage; thanh toán khi nhận hàng
- **Mặt hàng** = món Menu bán (`PosMenuItems`, đang bán, giá > 0, `ShopHidden = 0`). Ảnh/mô tả/ẩn-hiện sửa ở Quản trị → **Cửa hàng online** (`admin-shop`, `ShopAdminPage`, quyền `Menu_OnlineShop`); tên/giá/danh mục sửa ở Menu bán. Ảnh lưu qua `saveUpload` (thư mục tệp chat, URL công khai `/api/chat/files/...`)
- **Số lượng đặt được** (`lib/shop/catalog.ts`) = tồn kho thành phẩm (SUM `FgMovements`) − **đang giữ**. Đang giữ = món của việc bếp chưa huỷ mà bước "giảm kho" CHƯA làm và hàng đã có trong kho (quy trình không có bước tăng kho, hoặc bước tăng kho đã làm). Bánh đặt làm mới chỉ giữ sau khi bếp làm xong → không chiếm hàng trong tủ
- **Đặt hàng** `POST /api/shop/orders` (`lib/shop/orders.ts` → `placeWebOrder`): giá + tồn kiểm tra lại phía server, chạy tuần tự trong process (khoá `globalThis.__shopOrderLock`, PM2 1 instance) → không bán quá số còn; thiếu hàng trả 409 + `shortages`. Tạo đơn chat `Channel='web'`, `CreatedBy='Website'` (gắn `Customers` theo SĐT nếu có) → `ensureTaskForOrder` sinh việc bếp theo quy trình của cửa hàng. Kho thành phẩm bị trừ khi nhân viên làm bước `stock: 'out'` (engine `moveToStep`/`applyTaskStock` sẵn có); huỷ đơn → huỷ việc → hết giữ hàng
- **Quy trình đơn web**: `ShopSettings.workflowId` (loại Bánh đặt). Chưa chọn → tự tạo 1 lần "Đơn web (lấy hàng có sẵn)": Xác nhận đơn → Đã soạn hàng (**trừ kho**) → Đã giao khách, đều do cửa hàng làm, không đặt làm mặc định
- **Cấu hình** bảng `ShopSettings` (key/value, tự tạo) + cột `PosMenuItems.ShopHidden` (tự thêm): bật/tắt nhận đơn (mặc định TẮT), tên, giới thiệu, thông báo, SĐT, địa chỉ, giờ nhận hàng, thời gian chuẩn bị tối thiểu, đặt trước tối đa N ngày, cho giao hàng + phí ship cố định (0 = báo sau), tối đa mỗi món/đơn
- **API công khai** `/api/shop/*` (khai báo `PUBLIC_PREFIX` trong `middleware.ts`): `catalog`, `orders` (6 đơn / 30 phút / IP + ô ẩn `website` chống bot), `orders/track` (40 lần / 10 phút / IP) — `lib/shop/rateLimit.ts`. API quản trị `/api/shop-admin` (GET/PUT cấu hình), `/api/shop-admin/items` (PATCH ẩn/mô tả/gỡ ảnh, POST multipart ảnh)
- Đơn chat hiện nhãn "Web" ở danh sách Đơn chat. `AppContext` chỉ ghi `?tab=` lên URL khi ở `/` (không chèn vào `/shop`)
- **Tên miền riêng `shop.chumchumbakery.com`** (cùng app, cổng 3005): `middleware.ts` (matcher mọi đường dẫn trừ `_next/static|_next/image`) nhận host `shop.*` hoặc đúng env `SHOP_HOST` → `/` viết lại thành `/shop`, `/don-hang` → `/shop/don-hang`, `/shop/...` chuyển 308 về đường dẫn gọn; chỉ cho qua `/api/shop/*`, `/api/chat/files/*` (ảnh SP), `/pwa-icon/*` — mọi trang/API nội bộ (đăng nhập, /api/users...) trả **404**. Tên miền chính: `/shop` chuyển 308 sang `https://SHOP_HOST` (chỉ khi production; dev vẫn mở `localhost:3000/shop`, hoặc thử tên miền shop qua `http://shop.localhost:3000`). Link trong trang khách dùng `useShopBase()` (`''` trên tên miền shop, `/shop` trên tên miền chính). Cookie phiên nhân viên không gắn Domain → không gửi sang shop
- **Triển khai tên miền shop**: env `SHOP_HOST=shop.chumchumbakery.com` trong `.env.local` (được chép thành `.env.production` khi deploy); DNS bản ghi A `shop` → IP VPS; `deploy_vps.sh` bước 4b tạo Nginx `shop.chumchumbakery.com` + Certbot (DNS chưa trỏ thì chỉ có HTTP, chạy lại script sau khi DNS có hiệu lực)
- Chưa có: thanh toán online, khách tự huỷ đơn, thông báo cho khách khi đổi trạng thái

### Cửa hàng online: bỏ iPOS — nhập menu 1 lần + tự quản lý danh mục
- Tiệm NGỪNG dùng iPOS. Menu bán (`PosMenuItems`) là dữ liệu gốc; KHÔNG có tính năng đồng bộ iPOS (đã bỏ)
- **Nhập 1 lần** `scripts/import_ipos_menu.js` (chạy TRÊN VPS vì ảnh lưu vào ổ đĩa server; bản standalone KHÔNG có `node_modules/mssql` → cài 1 lần `cd /opt/chumchum-tools && npm i mssql@12` rồi chạy kèm `NODE_PATH=/opt/chumchum-tools/node_modules`): `cd /var/www/chumchum-web && node --env-file=.env.production scripts/import_ipos_menu.js` (xem trước) → thêm `--apply`. Lấy từ API công khai `weborder.ipos.vn/api/v1/menu?pos_parent=BANHCHUMCHUM&pos_id=30925`, ghép theo MÃ (`store_item_id` = `Code`): danh mục = nhóm iPOS, thứ tự nhóm → `ShopSettings.categoryOrder`, ảnh tải về `CHAT_UPLOAD_DIR`/`../chumchum-uploads/chat` (URL `/api/chat/files/<id>`), món ACTIVE trong nhóm bật → hiện web, còn lại `ShopHidden=1`, thêm món thiếu có giá > 0. Không đổi tên/giá. Tuỳ chọn `--replace-images`, `--pos-inactive` (tắt ở POS món iPOS đã tắt)
- **Quản lý danh mục trên web**: Quản trị → Cửa hàng online → tab "Danh mục" (`ShopCategoriesTab`): sắp thứ tự, đổi tên (= `UPDATE PosMenuItems SET Category` cho mọi món, trùng tên = gộp), thêm danh mục mới, bỏ danh mục trống. API `PUT /api/shop-admin/categories {order}`, `POST {action:'rename', from, to}`. Đổi danh mục từng món: select dưới tên món ở tab Sản phẩm (`PATCH /api/shop-admin/items {category}`)
- `getCategoryOrder`/`saveCategoryOrder` ở `lib/shop/settings.ts`; `getShopItems` xếp danh mục theo thứ tự này (chưa có trong danh sách → cuối)

### App Bếp 1.6.0: quản lý sửa việc / đơn + chọn sản phẩm từ Menu bán
- **Sửa thông tin** `PATCH /api/production/tasks/:id {action:'edit', ...}` (quyền `create` trên `Menu_ProductionTasks` = quản lý) → `editTask` (`tasks.ts`): khách, SĐT, địa chỉ, hình thức nhận, giờ nhận/hạn, sản phẩm, quy trình, ưu tiên, người làm, ghi chú; bánh đặt thêm chữ trên bánh, phụ kiện, phí ship, cọc, giá từng bánh
- Bánh đặt sửa THẲNG vào đơn chat qua `updateChatOrderInfo` (`lib/chat/orders.ts`, tính lại Tạm tính/Tổng, giữ giảm giá + điểm, đơn Hoàn thành/Đã huỷ không sửa được) rồi dựng lại Title/Detail/Items/DueAt của việc (`orderTaskDetail`/`orderTaskItems`, dùng chung với `ensureTaskForOrder`)
- Ràng buộc: đổi quy trình chỉ khi CHƯA làm bước nào (`StepIndex = -1`); đã làm bước có tính kho thành phẩm → không đổi sản phẩm/số lượng (bánh đặt vẫn sửa giá)
- **Lịch sử**: mỗi lần sửa ghi nhật ký việc (`logTaskEvent`, dạng "trường: cũ → mới") + AuditLog + Trello comment (nếu có thẻ); cột mới `ProductionTasks.EditedBy/EditedAt` = người sửa THÔNG TIN lần cuối (khác `UpdatedBy` đổi cả khi làm bước). `updateTask` (web) cũng ghi `EditedBy`. Việc mở đổi sản phẩm/hạn/quy trình → thông báo `notifyTask(...,'changed')`
- `GET /api/production/tasks/:id` trả thêm `Order` (Items có giá, CakeMessage, Accessories, ShippingFee, Deposit, Total, Note) cho việc bánh đặt
- **Chọn sản phẩm**: `GET /api/production/menu-items` (quyền xem Công việc) — món đang bán của `PosMenuItems`. App: `lib/ui/product_picker.dart` (tìm bỏ dấu, lọc danh mục, cache 5 phút); dòng món chọn từ menu gửi `menuItemId` (gõ lại tên khác → bỏ liên kết). `createOrderTask` giữ `menuItemId` khi tạo đơn
- App: `CreateTaskScreen(task: t)` = màn Sửa (nút bút chì ở chi tiết việc, chỉ quản lý); chi tiết việc hiện "Tạo bởi" / "Sửa lần cuối"
- **Bánh lẻ / bánh bán sẵn (app 1.6.1)**: form chỉ còn giờ hoàn thành (chỉ chọn GIỜ, giờ đã qua → ngày mai; bỏ gợi ý Hôm nay/Mai), món + số lượng. Bỏ ưu tiên, tên việc, người làm, ghi chú, ảnh mẫu; quy trình chỉ hiện khi loại đó có > 1 quy trình. Tên việc luôn sinh theo danh sách món
- Server `requireMenuItems` (`tasks.ts`, áp cho create + edit của `retail`/`ready`): mọi món phải là món ĐANG BÁN trong `PosMenuItems` (theo `menuItemId` hoặc khớp đúng tên bỏ dấu), tên + ĐVT ghi theo menu; bắt buộc giờ hoàn thành khi tạo. Form web (CreateTaskModal) gõ tên ngoài menu sẽ bị server từ chối
- App tải menu: `/api/production/menu-items`, server cũ chưa có route (404/403) → dự phòng `/api/pos/menu?onlyActive=true`

### App Bếp 1.7.0: tab cấu hình được + nhóm nhân sự (Quản trị → "App Bếp: tab & nhóm", trang `admin-kitchen-app`, quyền `Menu_Workflows`)
- **Tab trên điện thoại** (`src/lib/production/board.ts`, bảng key/value `ProductionSettings` key `board`, tự tạo): mỗi tab = tên + icon (`BOARD_ICONS`, app map sang IconData ở `boardIcons` trong `tasks_screen.dart` — thêm icon thì sửa CẢ 2) + bộ lọc trạng thái / hạn (any|today|later, giờ VN) / hình thức nhận / loại việc + ẩn. Việc vào tab ĐẦU TIÊN khớp; không khớp → `_other` ("Khác", app tự thêm). Chưa cấu hình = `DEFAULT_BOARD` (7 tab cũ). Tối đa 15 tab, có tab mở sẵn (`initialTab`)
- `GET /api/production/tasks?status=board` trả thêm `board` {tabs, initialTab} + mỗi việc `BoardTab` (server tính, `assignBoardTabs`). App cũ ≤ 1.6 bỏ qua → vẫn 7 tab cứng. API cấu hình: `GET/PUT/DELETE /api/production/board` (DELETE = về mặc định)
- Bảng Công việc bếp trên WEB vẫn 7 cột cố định (kéo thả theo phase) — cấu hình tab chỉ áp cho app
- **Chế độ "Mỗi tab là 1 tổ"** (`BoardConfig.mode = 'group'`, chọn ở trang quản trị): tab = các nhóm đang dùng (xếp theo tên, id `g<GroupId>`) + tab "Chưa giao tổ" (`g0`, tắt được bằng `unassignedTab`). Việc thuộc tổ = `AssignedGroupId`, hoặc `AssignedTo` là thành viên (ở nhiều tổ → tổ đầu theo tên). Chỉ hiện việc có trạng thái trong `groupStatuses` (mặc định chưa làm/đang làm/đã xong). Tab mở sẵn = tổ của người đang xem (`assignGroupTabs`)
- **Thứ tự việc trong tab** (`compareBoardTasks` ở `board.ts` + bản Dart cùng tên ở `tasks_screen.dart` — sửa cả 2): chưa xong trước; bánh đặt lên trước, ưu tiên cao → thấp rồi giờ cần; việc khác theo giờ cần sớm nhất (chưa hẹn xuống cuối); đã giao: mới nhất trước. App hiện tiêu đề nhóm khi tab có ≥ 2 nhóm (bánh đặt / việc khác / đã xong / đã giao)
- **Nhóm nhân sự** (`src/lib/production/groups.ts`): bảng `ProductionGroups` + `ProductionGroupMembers(GroupId, UserId, IsLeader)` + cột `ProductionTasks.AssignedGroupId` (tự tạo, `ensureTaskSchema` gọi `ensureGroupSchema`). Thành viên = tài khoản `Users`, tên = FullName || Username. Xoá nhóm đã có việc = ngừng dùng. API `GET /api/production/groups` (`?manage=1` cho trang quản trị: kèm nhóm ngừng dùng + danh sách tài khoản + quyền), `POST`, `PUT/DELETE /api/production/groups/:id`; `GET /api/production/workers` trả thêm `groups`
- Trang quản trị có "Thêm nhân sự mới" → gọi `POST /api/users` (cần quyền Thêm ở Người dùng) rồi thêm luôn vào nhóm đang sửa
- **Giao việc theo nhóm**: `assignedGroupId` ở POST tạo việc, PATCH `update`/`edit` (0/null = bỏ nhóm). "Của tôi" (`mine=1`) = giao cho tôi | chưa giao ai | giao nhóm có tôi mà chưa có người cụ thể. `notifyTask` việc giao nhóm (chưa có người) → thiết bị các thành viên. Ghi nhật ký việc + AuditLog. App: ô "Giao cho nhóm" ở Lên việc/Sửa việc (mọi loại, kể cả bánh lẻ/bán sẵn), thẻ + chi tiết hiện nhóm; web: chọn nhóm ở khung chi tiết việc (TaskDrawer), thẻ hiện nhóm. Form tạo việc trên web (CreateTaskModal) CHƯA có ô nhóm

### App Bếp 1.8.0: mỗi việc 1 món + bước quy trình gắn tổ + bánh bán sẵn bán TỪNG CHIẾC trên web
- **Mỗi việc = 1 món** (bánh lẻ / bánh bán sẵn): `createManualTasks` (`tasks.ts`, dùng ở `POST /api/production/tasks`) kiểm tra hết các món rồi tạo 1 việc / món; response `task` (việc đầu, cho app cũ) + `tasks`. Sửa việc loại này chỉ cho 1 món. Bánh đặt / đơn sỉ vẫn 1 việc / đơn
- **Bước gắn tổ**: `WorkflowStep.groupId` (chọn ở Quản trị → Quy trình sản xuất, cột "Tổ phụ trách"). Task có `StepGroupId` = tổ của bước ĐANG CHỜ làm (hết bước → tổ bước cuối). Chế độ tab theo tổ: `assignGroupTabs` ưu tiên `StepGroupId` → tổ được giao → tổ của người được giao → việc chỉ hiện ở tab tổ đó. Xong bước mà bước kế thuộc tổ khác → `notifyStepGroup` (push.ts) báo thành viên tổ đó; `notifyTask` việc mới chưa giao ai → báo tổ của bước đầu. Tab mở sẵn = tổ mình làm trưởng, rồi tổ đầu tiên. Sửa quy trình chỉ áp cho việc tạo SAU (bản chụp bước)
- **Chụp từng chiếc** `WorkflowStep.photoPerUnit` (`isUnitPhotoStep`): `undefined` ở quy trình Bánh bán sẵn = tự bật ở bước bắt buộc ảnh đầu tiên; `false` = tắt hẳn. `mapTask` đặt `requirePhoto`, `minPhotos = số bánh` (`unitCount`), `unitPhotos` cho bước đó → web StepModal + app tự đòi đủ ảnh (tối đa `MAX_STEP_PHOTOS` = 40, `readPhotoForm` cũng 40). App chụp liên tục từng chiếc
- **Bảng `FgUnits`** (`src/lib/production/fgUnits.ts`, tự tạo): 1 ảnh = 1 chiếc (MenuItemId, PhotoUrl, Status available → reserved (ChatOrderId) → sold | removed). Tạo trong `moveToStep` khi xong bước chụp từng chiếc; hoàn tác bước / huỷ việc → `removeUnitsOfTask` (chỉ chiếc chưa có khách đặt)
- **Web khách**: `getShopItems`/`publicCatalog` trả `units` (chiếc đang bày, cũ nhất trước, tối đa = "còn bán được" của món) — món có chiếc thì `available` = số chiếc và khách CHỌN CHIẾC theo ảnh (`ShopApp`: lưới ảnh trong khung chi tiết, giỏ riêng `cc_shop_units`, gửi `{id, unitId}`). `placeWebOrder`: chiếc phải còn hiện, món có chiếc không đặt theo số lượng; sau tạo đơn `reserveUnits` (lỗi → huỷ đơn, 409) + ảnh các chiếc thành ảnh mẫu (`RefPhotos`) của việc để nhân viên lấy đúng chiếc. `updateChatOrderStatus`: huỷ → chiếc bày lại, hoàn thành → sold
- **Quản trị → Cửa hàng online → tab "Bánh bày từng chiếc"** (`ShopUnitsTab`, API `GET/PATCH /api/shop-admin/units`): "Bán tại quầy" = sold + ghi `FgMovements` −1 (`adjust`, RefType `unit`); thùng rác = gỡ khỏi web, không đụng kho. Thanh toán POS tự trừ kho + đánh dấu bán các chiếc CŨ NHẤT → nút "Bán tại quầy" chỉ dùng khi bán KHÔNG qua POS

### POS: ca bán hàng + báo cáo chốt ca (làm lại)
- **Đơn thuộc ca ĐANG MỞ lúc THANH TOÁN**: `pos/orders/[id]/pay` + `pos/payments/webhook` ghi `PosOrders.ShiftId = ca đang mở` (không có ca mở → NULL, trang Chốt ca cảnh báo "đơn thanh toán ngoài ca"). `ShiftId` lúc tạo đơn chỉ còn là giá trị tạm. Cập nhật thanh toán "giành" bằng `WHERE PaymentStatus='unpaid' AND OrderStatus<>'cancelled'` → webhook QR + nút thanh toán chạy cùng lúc không tích điểm / ghi 2 lần
- Bỏ cộng dồn `PosShifts.TotalCashSales/QR/Other` mỗi lần thanh toán — doanh thu ca luôn tính lại từ `PosOrders` (`src/lib/pos/shifts.ts` → `computeShiftStats`), lưu vào `PosShifts` lúc chốt
- **Không huỷ được đơn đã thanh toán** (`DELETE /api/pos/orders/[id]` trả 400; các UPDATE huỷ khác đều thêm `PaymentStatus <> 'paid'`). Khung đơn POS tự gọi API huỷ khi giỏ trống → trước đây có thể huỷ nhầm đơn đã thu tiền. Chưa có chức năng hoàn tiền
- **Thu/chi tiền két trong ca**: bảng `PosShiftCashMovements` (tự tạo, `ensureShiftSchema`); `TotalPaidIn/TotalPaidOut` = tổng của bảng. Tiền mặt phải có = đầu ca + DT tiền mặt + nộp vào − chi ra. Chỉ xoá được khi ca còn mở
- **Chốt ca**: server tự cộng bảng kê mệnh giá (`ClosingDenominations` JSON, giữ `DENOMINATIONS` khớp giữa `lib/pos/shifts.ts` và `PosShiftsPage`), lưu `ClosedBy`; còn đơn chưa thanh toán → 409 `pendingOrders` cho tới khi gửi `confirmPending`. UPDATE `WHERE Status='open'` (2 máy chốt cùng lúc chỉ 1 máy thành công). Unique index lọc `UX_PosShifts_Open` → chỉ 1 ca mở. Mã ca sinh trong SQL (MAX số thứ tự + 1)
- **Báo cáo chốt ca** `GET /api/pos/reports/shift/[id]` → `buildShiftReport`: ca đã chốt lấy tiền theo số đã lưu, ca đang mở tính trực tiếp; số đơn, đơn huỷ, giảm giá, DT tiền mặt/QR/khác, thu/chi két, bảng kê, món (loại dòng món đã huỷ). Phiếu K80 in qua cửa sổ riêng (không `window.print()` cả trang)
- API `GET /api/pos/shifts` (`?history=1&from&to` = ca đã chốt) cần quyền Xem `Menu_POSShifts`; `POST` (open/close/cash_in/cash_out/delete_movement) cần quyền Thêm. Thu ngân lấy từ phiên đăng nhập, không lấy từ body
- UI `PosShiftsPage` theo `shared/ui`: tab Ca hiện tại / Lịch sử ca (xem + in lại báo cáo mọi ca), tiền đầu ca gợi ý theo tiền thực tế ca trước, chốt ca bắt buộc ghi chú khi két lệch + xác nhận khi chưa đếm tiền

### Kho thành phẩm: hạn dùng (date) + cảnh báo hết hạn + huỷ hàng
- **Hạn dùng theo món**: cột `PosMenuItems.ShelfLifeDays` (NULL = theo mặc định, tự thêm). Mặc định chung + số ngày cảnh báo trước ở `ProductionSettings` key `fg_expiry` (`{defaultDays: 3, warnDays: 1}`). Đặt riêng từng món hoặc cả nhóm trong hộp "Cài đặt hạn dùng" (trang Kho thành phẩm)
- **Quy ước**: hạn N ngày = bán được trong NGÀY LÀM + (N − 1) ngày sau (giờ VN); ngày kế tiếp = hết hạn. "Sắp hết hạn" khi còn ≤ warnDays ngày
- **Lô** (`src/lib/production/fgExpiry.ts` → `computeFgExpiry`): không có bảng lô — mỗi dòng dương của `FgMovements` là 1 lô (ngày làm = CreatedAt), mọi dòng âm trừ lô CŨ NHẤT trước (FIFO). Kiểm kê thừa = lô mới ngày kiểm kê
- **Huỷ hàng hết hạn** `POST /api/finished-goods/expiry {action:'waste_expired', menuItemIds?}` → 1 dòng `waste` (`RefType='expired'`) = đúng số đã hết hạn / món (FIFO trừ đúng lô hết hạn) + gỡ các chiếc `FgUnits` đang bày đã hết hạn. Chạy tuần tự trong process (bấm 2 lần không huỷ 2 lần)
- **Web shop** (`lib/shop/catalog.ts`): số bán được trừ thêm hàng hết hạn, chiếc bày đã hết hạn không hiện
- API `GET /api/finished-goods/expiry` (quyền xem `Menu_FinishedGoods`), `PUT` cài đặt chung / `{menuItemId|category, shelfLifeDays}` + `POST` huỷ (quyền sửa). `GET /api/finished-goods/movements?kind=waste` = sổ huỷ hàng
- UI `FinishedGoodsPage`: tab Tồn kho (cột Hạn dùng, KPI Hết hạn / Sắp hết hạn bấm để lọc, banner + nút "Huỷ tất cả hàng hết hạn"), tab Hạn dùng (từng lô: ngày làm, dùng đến, tình trạng), tab Huỷ hàng (sổ huỷ theo kỳ, giá vốn / giá bán, phần do hết hạn, món huỷ nhiều nhất; "Ghi huỷ hàng" có chọn món + lý do nhanh)
- Chưa có: thông báo đẩy app Bếp khi có hàng hết hạn

### Zalo báo hạn dùng bánh mỗi sáng + POS bán tại quầy trừ kho thành phẩm
- **Zalo mỗi sáng** (`src/lib/production/fgExpiryAlert.ts`): dùng chung KÊNH gửi của Thông báo Zalo tồn kho (`ZaloNotificationConfigs`, `sendRawZaloMessage`); công tắc + giờ riêng trong `ProductionSettings.fg_expiry` (`zaloEnabled` mặc định BẬT, `zaloTime` mặc định 07:00). Công tắc "gửi tự động" của cảnh báo tồn kho KHÔNG ảnh hưởng tin hạn dùng
- Tin: ❌ đã hết hạn (cần huỷ, kèm ngày làm) · ⚠️ hết hạn cuối hôm nay · ⏳ sắp hết hạn (≤ warnDays) + giá vốn + link `/?tab=fg-stock` (`PUBLIC_BASE_URL`, mặc định kho.chumchumbakery.com). Không có gì → không gửi. Chia tin ≤ 1800 ký tự
- Lịch: `zaloAlertScheduler` (mỗi phút, chỉ production) + crontab dự phòng `/api/alerts/zalo/send?cron=1` đều gọi `runScheduledFgExpiryAlert`; trễ ≤ 30'; "giành" mốc ngày ở key `fg_expiry_zalo_last` → 1 lần/ngày. Trạng thái lần gửi gần nhất: key `fg_expiry_zalo_status`
- UI: hộp Cài đặt hạn dùng (Kho thành phẩm) → bật/tắt, giờ gửi, "Gửi thử ngay" (`POST /api/finished-goods/expiry {action:'send_zalo'}`, gửi cả khi không có gì)
- **POS trừ kho thành phẩm** (`src/lib/pos/fgSale.ts` → `deductFgForPosOrder`, gọi trong `pos/orders/[id]/pay` + `pos/payments/webhook` sau khi đơn 'paid', lỗi không ảnh hưởng thanh toán): 1 dòng `FgMovements` Kind `pos_sale` / (đơn, món), unique index `UX_FgMovements_Pos` (RefType 'pos') → không trừ 2 lần. Không đụng kho nguyên liệu
- CHỈ trừ món ĐANG THEO DÕI TỒN = đã từng có dòng nhập dương trong `FgMovements` (bếp nhập / kiểm kê). Đồ uống / món chưa từng nhập kho → bỏ qua. Muốn bắt đầu theo dõi 1 món: kiểm kê món đó
- Món có chiếc bày trên web (`FgUnits` available) → các chiếc CŨ NHẤT chuyển 'sold' đúng số bán. Đơn POS đã thanh toán không huỷ được nên không có hoàn kho

### POS: đối soát chuyển khoản khi chốt ca + sửa đơn đã thanh toán + chiết khấu % từng món + nút cảm ứng
- **Đối soát chuyển khoản** (`lib/pos/shifts.ts`): chốt ca nhập "thực nhận theo app / sao kê ngân hàng" → `PosShifts.ClosingTransferActual` + `TransferDifference` (= thực nhận − DT chuyển khoản theo phần mềm; NULL = "chưa đối soát", tick để chốt khi chưa xem được ngân hàng). Bắt buộc ghi chú khi lệch tiền mặt HOẶC chuyển khoản. Đơn CK "xác nhận tay" = `TransactionRef` rỗng / `MANUAL_TRANSFER_REF` ('Thu ngân xác nhận thủ công', do PosQrPaymentModal ghi) / bắt đầu "Sửa đơn" — đếm riêng (`ManualQROrders`) vì không có giao dịch ngân hàng đối chiếu. Báo cáo ca có `orders` (đơn đã thanh toán của ca, `getShiftOrders`)
- **Sửa đơn đã thanh toán** (`lib/pos/paidEdit.ts`, `GET/POST /api/pos/orders/[id]/edit`, UI `EditPaidOrderModal` mở từ tab "Đơn đã thanh toán" của Chốt ca hoặc từ Báo cáo ca): đổi hình thức thanh toán / tiền khách đưa, đổi-thêm-bớt món (chọn từ Menu bán — món cũ giữ đơn giá cũ, món mới lấy giá menu, KHÔNG nhập tay giá), CK % từng món; bắt buộc lý do. Ghi `PosOrderEdits` (trước/sau JSON + tóm tắt) + AuditLog, `PosOrders.EditCount/LastEditedBy/LastEditedAt`. Ghi trong 1 transaction, "giành" bằng `WHERE PaymentStatus='paid'`
  - Quyền: CHỈ Quản lý / Kế toán / Thủ kho (+ admin) theo VAI TRÒ (`canReviewSales`, `SALES_REVIEW_ROLES` ở `lib/constants.ts`), không theo ma trận quyền. Sửa đơn của ca ĐÃ CHỐT → `refreshClosedShiftTotals` tính lại doanh thu + chênh lệch két / CK đã lưu của ca đó
  - Đơn đã có hóa đơn điện tử (pending/publishing/published) → chỉ đổi hình thức thanh toán, không đổi món / số tiền (lập HĐ thay thế)
  - Sau khi lưu: chỉnh điểm + tổng chi tiêu khách theo chênh lệch (`CustomerPointsLog`), làm lại phát sinh kho thành phẩm của đơn (`reverseFgForPosOrder` + `deductFgForPosOrder(..., {skipUnits:true})` — chiếc bày đã gỡ không khôi phục). Giảm giá cả đơn (điểm / kiểu cũ) giữ nguyên
- **Chiết khấu % từng món** (`lib/pos/orderLines.ts` — THUẦN, client + server): `Discount` (tiền) = round(SL × giá × % / 100), lưu thêm `PosOrderDetails.DiscountPercent` (tự thêm, `lib/pos/orderSchema.ts`). `PosOrders.Subtotal` = Σ thành tiền dòng SAU chiết khấu. Bỏ ô "Chiết khấu / Giảm giá" cả đơn ở khung bán hàng (đơn cũ có giảm giá cả đơn → hiện dòng "Giảm giá đơn (cũ)" + nút Bỏ). Nút "CK %" ngay trên dòng món → chọn nhanh 5/10/15/20/30/50/100% hoặc nhập số. Bill in hiện CK từng món. Lưu đơn bàn KHÔNG ghi tiếp vào đơn đã thanh toán (bàn trỏ nhầm đơn cũ → tạo đơn mới)
- **Cảm ứng** (`components/pos/posUi.ts`: `tBtn*`, `tIconBtn`, `tInput`, `tChip` — vùng chạm ≥ 44px, chữ ≥ 14px): áp cho PosOrderDrawer (nút −/+/✕ 40px, thanh toán 56px, danh mục/ô tìm 44px, giỏ rộng 26rem), PosCashPaymentModal (mệnh giá nhanh lưới 3 cột 48px), PosQrPaymentModal, PosTablesPage (nút toolbar, lọc tầng, ô bàn), PosShiftsPage (viết lại: toolbar, tab Đơn đã thanh toán / Món bán / Thu-chi két, bảng kê tiền có nút −/+), EditPaidOrderModal. Trang POS mới dùng `posUi` thay vì `shared/ui` (h-8 quá nhỏ cho cảm ứng)

### Duyệt tay hóa đơn điện tử đơn POS — CHỈ hóa đơn công ty (trang "Duyệt đơn bán & HĐĐT")
- **29/11/2026 đổi lại**: hóa đơn máy tính tiền BÁN LẺ phát hành NGAY khi thanh toán (như ban đầu, quy định MTT lập cho từng lần bán). Chỉ hóa đơn CÔNG TY theo yêu cầu khách mới treo chờ duyệt. (Bản 28/11 bắt duyệt tay MỌI đơn POS đã bỏ)
- **Treo chờ duyệt** (`NEEDS_APPROVAL` = `awaiting` · `awaiting_replace` · `error`): đơn thu ngân nhập MST trước khi thanh toán (chưa có HĐ → duyệt = phát hành HĐ công ty), đơn khách quét QR xin HĐ công ty sau khi đã có HĐ bán lẻ (`awaiting_replace` → duyệt = lập HĐ THAY THẾ), đơn phát hành lỗi / chưa phát hành (vd tắt tự xuất). Đơn bán lẻ đã tự xuất = `published`, không cần làm gì
- **Ai duyệt / sửa đơn**: CHỈ Quản lý, Kế toán, Thủ kho (+ admin) — `canReviewSales(role)` (`lib/constants.ts`), kiểm tra theo vai trò ở server (`/api/einvoices/review`, `/api/pos/orders/[id]/edit`) và client (`canAccess('sales-review')`)
- **Trang** `sales-review` (`components/einvoices/SalesReviewPage.tsx`): ở phân hệ Kế toán (nhóm Kế toán Bán hàng) và Kho (nhóm Bán hàng tại quầy). Lọc theo ngày thanh toán; ô KPI Chờ duyệt / Cần xem kỹ / Đã xuất / Không xuất; chọn nhiều đơn → "Duyệt & phát hành"; nút Sửa (EditPaidOrderModal, chỉ khi đơn chưa có hóa đơn — đơn đã có HĐ bán lẻ chỉ đổi được hình thức thanh toán), "Không xuất" (bắt buộc lý do)
- **Lõi** `lib/einvoice/review.ts`: trạng thái SUY RA từ đơn + hóa đơn hiện hành (không bảng riêng): `awaiting` · `awaiting_replace` (HĐ đã phát hành nhưng đơn có MST khác) · `publishing` · `published` · `error` (duyệt = phát hành lại với dữ liệu đơn mới nhất, giữ RefID) · `skipped`. `approveOrders` tuần tự (≤ 100 đơn / lần), đọc dữ liệu đơn LÚC DUYỆT (`loadPosSource`)
- Cột `PosOrders.EInvoiceRequestedAt/RequestedBy` (khách / thu ngân yêu cầu HĐ công ty), `EInvoiceSkipReason/SkipBy/SkipAt` — tự thêm (`ensureReviewSchema`)
- **Khách quét QR trên bill** (`customerRequest.submitRequest`): KHÔNG phát hành ngay — `requestCompanyInvoice` lưu thông tin công ty + đánh dấu yêu cầu; trang khách báo "Đã nhận yêu cầu, tiệm kiểm tra và gửi email (thường trong ngày)", trạng thái link = `processing`
- API Hóa đơn điện tử: lập hóa đơn `source:'pos'` và retry / replace hóa đơn `SourceType='pos'` chỉ cho nhóm duyệt
- Nên duyệt hóa đơn công ty trong ngày bán; "Không xuất" chỉ cho đơn không phải giao dịch bán thật

### POS: màn hình phụ (khách nhìn) theo trạng thái + fix popup đóng nhầm ngăn kéo bàn
- **Fix**: bấm X ở popup "Thêm nhanh khách hàng" (và mọi popup con trong ngăn kéo bàn: thanh toán, in bill, đổi bàn, camera...) đóng luôn ngăn kéo — click nổi bọt lên lớp nền `onClick={handleCloseDrawer}`. Lớp nền `PosOrderDrawer` giờ chỉ đóng khi `e.target === e.currentTarget`
- **Màn hình phụ** (`app/customer-display/page.tsx`, đồng bộ `lib/customerDisplaySync.ts` qua BroadcastChannel + localStorage): payload có `mode` = `idle` (không mở bàn → HÌNH NỀN) · `order` (bàn đang mở → hóa đơn + tổng, KHÔNG QR) · `cash` (cần trả / khách đưa / tiền thừa, `broadcastCashPayment` gọi theo từng lần thu ngân đổi số tiền) · `qr` (chỉ khi mở popup Quét VietQR) · `paid` (cảm ơn + khách đưa/tiền thừa nếu tiền mặt, giữ 8 giây — trong lúc giữ bỏ qua tín hiệu nền / đơn trống, đơn mới có món thì hiện ngay)
- `PosOrderDrawer`: đang mở → gửi `order` (kể cả chưa có món) trừ khi popup tiền mặt / QR đang mở (để popup tự gửi); đóng ngăn kéo → `broadcastClearCustomerDisplay`. `PosTablesPage` chỉ trả đơn cho màn phụ khi đang mở bàn. Đã bỏ việc màn phụ tự poll `/api/pos/tables` lấy bàn đang có khách (làm hiện hóa đơn khi không mở bàn)
- `PosCashPaymentModal`: mở cho đơn mới thì đặt lại "khách đưa" = số cần trả (trước giữ số của lần mở đầu)
- **Hình nền + lời chào**: bảng key/value `PosDisplaySettings` (`lib/pos/displaySettings.ts`, tự tạo), `GET/PUT/POST(multipart photo) /api/pos/display-settings` (GET cần đăng nhập, ghi cần quyền Sửa `Menu_POSPaymentSettings`). Ảnh lưu qua `saveUpload` (URL `/api/chat/files/<id>`). UI `components/pos/CustomerDisplaySettings.tsx` trong POS → Cấu hình Ngân hàng QR (khung Màn hình phụ). Chưa có ảnh → nền mặc định tông nâu/cam của tiệm
- **Tra MST trong form hóa đơn công ty của nhân viên** (`BuyerFields`, `components/einvoices/common.tsx` — dùng ở POS "Hóa đơn công ty", đơn chat, lập tay, xuất thay thế): nhập MST rồi Enter hoặc bấm "Tìm" → `GET /api/einvoices/lookup-mst?mst=` (cần đăng nhập, không giới hạn tần suất theo IP như API công khai `/api/hoa-don/lookup` vì cả quầy chung 1 IP) → tự điền Tên đơn vị + Địa chỉ (vẫn sửa được). Enter trong ô MST `preventDefault` (không gửi form / đóng hộp thoại)

### App điện thoại gộp "Chum Chum" 2.0.0 (Dashboard: Chat · Giao việc · Bán hàng)
- **1 app duy nhất** = project `mobile_tasks/` (giữ package `com.chumchumbakery.chumchum_bep`, Firebase app + keystore cũ → app Bếp cập nhật đè). Tên hiển thị "Chum Chum". `mobile/` (app Chat) NGỪNG phát hành, chỉ để tham khảo — sửa Chat ở `mobile_tasks/lib/features/chat/`
- **Đăng nhập** `app: 'hub'` (`/api/auth/token` + `/refresh`): `mobileModules()` (`mobileAuthService.ts`) = `chat` (canUseChat) · `tasks` (canUseProduction) · `sales` (`canUseSales` = Xem `Menu_POSShifts`); cần ≥ 1. Trả `modules` ở top-level + trong `user` (app lưu cùng phiên, cập nhật mỗi lần refresh). `'chat'`/`'tasks'` giữ nguyên cho app cũ. **Deploy server trước khi phát hành app** (server cũ hiểu `hub` = app Chat)
- **`GET /api/mobile/dashboard`**: 1 lần gọi cho mọi ô, chỉ phần của phân hệ được dùng, 1 phần lỗi trả `{error}` riêng. chat: unread/open/mine/unassigned (lọc theo `accessSql` tài khoản chat); tasks: todo/doing/done/overdue/dueToday/mine (+ `upcoming` ≤ 6 việc quá hạn / tới hạn 24h / Gấp); sales: ca đang mở + doanh thu trực tiếp (`computeShiftStats`)
- App: `lib/ui/hub_shell.dart` (bật push + SSE chat khi có Chat; 1 phân hệ → vào thẳng), `dashboard_screen.dart` (tự tải lại 60s, khi quay lại app, khi có tin chat / thông báo việc), `settings_screen.dart` chung. `Session.chat` (`ChatServices`: realtime, accountCount, openThreadId) — code chat dùng `ChatScope.of(context)`. `Session.taskPushTick` báo màn Công việc tải lại
- **Push** (`lib/push.dart`): cùng 1 mã FCM đăng ký ở cả `/api/production/push/device` và `/api/chat/push/device` theo phân hệ; đăng xuất gỡ cả 2. Data `taskId` → chi tiết việc, `threadId` → hội thoại. FCM gửi được tới app Bếp vì cùng project Firebase `chumchum-app`
- **Bán hàng** (`lib/features/sales/`, CHỈ XEM): ca đang mở (doanh thu TM/CK, két, đơn chưa thanh toán, thu/chi), lịch sử ca theo khoảng ngày, báo cáo chốt ca (đối soát, bảng kê, món, đơn). Mở/chốt ca, duyệt HĐĐT, sửa đơn vẫn ở web/POS
- **Bán hàng bước 2 (app 2.1.0)**: module `sales_review` (= `canReviewSales(role)`: QL / KT / thủ kho + admin, theo VAI TRÒ) — ô Bán hàng hiện khi có `sales` HOẶC `sales_review`; tab xem ca chỉ khi có `sales`, tab "Duyệt HĐĐT" chỉ khi có `sales_review`. Dashboard `sales.awaiting` = `countAwaiting(7)`
  - Tab Duyệt HĐĐT (`features/sales/review_tab.dart`, API `/api/einvoices/review` sẵn có): lọc Chờ duyệt / Cần xem kỹ / Đã xuất / Không xuất / Tất cả theo khoảng ngày thanh toán (mặc định 7 ngày), chọn nhiều → Duyệt & phát hành (≤ 100/lần). Cảnh báo "cần xem kỹ" (`reviewWarnings`, `highDiscountPercent = 30`) giống `SalesReviewPage` — sửa thì sửa cả 2
  - Chi tiết đơn `order_screen.dart` (`GET /api/pos/orders/:id/edit`, mở từ tab duyệt hoặc báo cáo ca): món, thanh toán, người mua, hóa đơn, lịch sử sửa; nút Duyệt / Phát hành lại / Không xuất (bắt buộc lý do) / Bỏ "Không xuất" / Sửa đơn
  - Sửa đơn `edit_order_screen.dart` (`POST /api/pos/orders/:id/edit`, giống `EditPaidOrderModal`): đổi hình thức thanh toán + tiền khách đưa, thêm/bớt/đổi SL món (chọn từ Menu bán qua `pickMenuItem`), CK % từng món, bắt buộc lý do. Đơn đã có HĐĐT → khoá món. Dòng cũ CK theo tiền được quy ra % gần đúng khi gửi (như web)


### App 2.2.0: quyền dashboard theo người dùng + cuộc gọi chat + chưa đọc + tổ / sắp xếp / Giao hàng
- **Ô Dashboard theo người dùng**: cột `Users.MobileModules` (tự thêm, `ensureMobileTilesColumn` ở `mobileAuthService.ts`): NULL = theo quyền vai trò, `["chat","tasks","sales"]` = chỉ hiện các ô này. CHỈ ẩn bớt, không cấp thêm quyền (`userMobileModules` = quyền vai trò ∩ ô bật). `sales` tắt → ẩn cả xem ca lẫn duyệt HĐĐT. Áp ở đăng nhập app + `/api/mobile/dashboard` (app cập nhật `modules` từ dashboard, không cần đăng nhập lại). UI: Quản trị → Người dùng → sửa → "Ô trên Dashboard app điện thoại". KHÔNG chặn API — chỉ ẩn ô trên app
- **Cuộc gọi**: `MsgType` thêm `'call'`. Zalo cá nhân: `chat.recommended` có action `recommened.misscall|calltime` (Zalo viết sai chính tả) → `zaloCallText` ("Cuộc gọi nhỡ", "Cuộc gọi thoại · 2 phút"); Zalo OA: sự kiện có chữ `call`. Tin cuộc gọi vẫn lưu + tăng chưa đọc nhưng KHÔNG gửi thông báo đẩy (`push.ts`) và web không phát tiếng. Web + app hiện dạng dòng nhỏ giữa khung chat (đỏ nếu nhỡ). Sự kiện bus `message` có thêm `msgType`
- **Đánh dấu chưa đọc**: `PATCH /api/chat/threads/:id {unread:true}` (UnreadCount = max(1, hiện tại)). Web: nút "Chưa đọc" ở header hội thoại (đóng hội thoại để không tự đọc lại). App: menu ⋮ trong hội thoại (quay về hộp thư) + nhấn giữ hội thoại ở hộp thư (đã đọc / chưa đọc)
- **Sắp xếp việc**: chưa xong trước → GIỜ CẦN LẤY sớm nhất (chưa hẹn xuống cuối) → ưu tiên cao → Id. Bỏ "bánh đặt lên trước". Sửa ở `compareBoardTasks` (board.ts) + Dart cùng tên + `ORDER BY` của `listTasks`
- **Tab theo tổ**: việc chưa làm / đang làm có `AssignedGroupId` (chọn khi lên việc) → tab tổ đó, thắng tổ của bước quy trình; sau đó theo tổ bước. Form lên việc web (CreateTaskModal) đã có ô "Giao cho tổ"
- **Tab "Giao hàng"**: hàng ship (`DeliveryMethod='delivery'`) ở trạng thái done/received. Chế độ tab trạng thái: tab `shipping` trong `DEFAULT_BOARD` (cấu hình đã lưu thì admin tự thêm tab: trạng thái Đã xong + CH đã nhận, hình thức Đi ship). Chế độ tổ: `BoardConfig.shipTab` (mặc định bật, id `ship_out`), đứng trước mọi luật tổ
- **Bước "chỉ đơn ship"** `WorkflowStep.onlyDelivery`: đơn lấy tại CH → `mapTask` đánh dấu `notApplicable` (tính lại mỗi lần đọc, KHÔNG lưu vào bản chụp), `nextSteps` bỏ qua, IsFinished / bước cuối / tổ bước tính trên bước còn áp dụng. Không tính kho, không được là bước cuối. Bước mặc định `shippingStep()` (key `shipping`, "Giao hàng", phase received, quầy, bắt buộc ảnh, gửi khách) đặt trước "Đã giao" ở Bánh đặt + Đơn sỉ
- **Bánh lẻ không chụp ảnh** (DEFAULT_STEPS retail)
- **Di chuyển 1 lần** `migrateWorkflowsOnce` (cờ `ProductionSettings.migr_ship_retail`, chạy từ `ensureWorkflowSchema`, `ensureTaskSchema` gọi nó): thêm bước Giao hàng vào quy trình + việc đang chạy Bánh đặt / Đơn sỉ (việc chỉ khi chưa tới bước Đã giao), bỏ ảnh quy trình + việc đang chạy Bánh lẻ. Admin sửa lại sau không bị ghi đè
- **Gửi ảnh cho khách theo SĐT** (`src/lib/chat/sendToCustomer.ts` → `sendPhotosToCustomer`): bước `notifyCustomer` áp cho Bánh đặt + Đơn sỉ. Thứ tự: hội thoại của đơn → liên hệ Zalo đã có SĐT (OA trước, rồi cá nhân; khớp `ChatContacts.Phone` hoặc `Customers.Phone`) → Zalo cá nhân `findUser(phone)` (`findZaloPersonalUserByPhone`) tạo liên hệ + hội thoại. Tin lưu vào Hộp thư → khách trả lời hiện trong Chat. Zalo OA KHÔNG nhắn được số chưa quan tâm OA (cần ZNS — chưa tích hợp). Lỗi → `NotifyError`, "Gửi lại" dùng lời nhắn theo bước (giao hàng / đơn sỉ / bánh đặt)

### Cửa hàng online: khu "Bánh gato" chia tab theo giá + lọc "Chỉ hiện còn hàng"
- Trang khách (`ShopApp`) chia 2 khu: **Bánh gato** (đầu trang) và **Bánh bán sẵn** (các danh mục còn lại, chip danh mục). Thanh lọc dính trên cùng: chuyển khu, tìm kiếm (cả 2 khu), checkbox **"Chỉ hiện còn hàng"** (mặc định TICK; bỏ tick = hiện cả món hết hàng)
- Khu gato = món thuộc danh mục `ShopSettings.cakeCategory` (mặc định `'Gato'`, chọn ở Quản trị → Cửa hàng online → Cài đặt nhận đơn; để trống = tắt khu gato). Gom theo GIÁ: tab "Tất cả" + "Bánh 220k", "Bánh 250k"... (mọi món cùng giá chung 1 tab, vd Gato 220 / 220 BLTM / 220 kem phomai). Mỗi tab hiện ảnh TỪNG CHIẾC (`FgUnits`) → khách bấm Chọn / mở ảnh lớn (`UnitSheet`); món cùng giá chưa có ảnh từng chiếc mà có tồn → thẻ đặt theo số lượng
- **Hiện trên web** = `ShopItem.onWeb` (`catalog.ts`): đang bán + giá > 0 + (không ẩn HOẶC đang có chiếc bày chụp ảnh). → Gato đang `ShopHidden` vẫn tự hiện khi bếp chụp từng chiếc (quy trình "Bánh bán sẵn (bày tủ)": chụp ở "Bánh đã xong", lên web sau "Đã bày quầy" vì chiếc chỉ hiện trong giới hạn tồn). `placeWebOrder` kiểm tra cùng điều kiện `onWeb`
- Lúc làm (30/11/2026) `FgMovements` trên production còn TRỐNG → mọi món tồn 0 → với lọc mặc định trang khách trống cho tới khi bếp nhập kho (làm việc bánh bán sẵn) hoặc kiểm kê ở Kho thành phẩm

### App điện thoại: tên "ChumChumBakery" + icon logo tiệm (2.2.1)
- Tên khi cài: `android:label` (AndroidManifest), `CFBundleDisplayName` (iOS Info.plist), `title` MaterialApp = `ChumChumBakery`
- Icon: logo gốc → `mobile_tasks/assets/icon/app_icon.png` (1024 vuông) + `app_icon_foreground.png` (adaptive Android, logo 72%, nền `#351500`). Sinh icon bằng `flutter_launcher_icons` (dev_dependency, cấu hình trong `pubspec.yaml`): `D:\flutter\bin\dart.bat run flutter_launcher_icons`

### POS: trang "Đơn đặt hàng web" + quy trình đơn web mới + tồn thành phẩm dùng chung POS ↔ web (01/12/2026)
- **Tồn chung**: POS và web cùng đọc kho thành phẩm. `GET /api/pos/fg-available` (cần đăng nhập) = `getShopItems()` → còn bán = tồn − đang giữ cho đơn đặt (web / đơn chat chưa trừ kho) − hết hạn, CHỈ món đang theo dõi tồn (đã từng nhập dương, cùng điều kiện `fgSale.ts`). `PosOrderDrawer` hiện "Còn N / Hết" trên ô món (tải khi mở bàn + mỗi 60s) và `window.confirm` khi thêm vượt số còn bán (vẫn cho bán nếu xác nhận). Web đã tự trừ phần POS bán (FgMovements `pos_sale`)
- **Quy trình đơn web** (`webWorkflowSteps` ở `lib/shop/settings.ts`, tên `WEB_WORKFLOW_NAME` = "Đơn web (cất tủ → viết chữ → giao)", loại Bánh đặt): Lấy bánh cất tủ cho khách (phase doing, **trừ kho**) → Viết chữ & đóng hộp (done) → Đi ship (`shippingStep()` đổi tên, `onlyDelivery` — đơn lấy tại CH tự bỏ qua; ảnh gửi Zalo khách) → Đã giao khách. Mọi bước actor `store` (quyền Xem Công việc) + `groupId` = **Tổ bán hàng** (`ensureSalesGroupId`: nhóm có tên chứa "bán hàng", chưa có thì tự tạo "Tổ bán hàng" — thêm thành viên ở Quản trị → App Bếp: tab & nhóm). Đơn ship sau "Viết chữ & đóng hộp" (status done + delivery) tự vào tab "Giao hàng" (cả chế độ tab trạng thái lẫn theo tổ)
- `ensureWebWorkflowId`: chưa cấu hình HOẶC đang dùng quy trình cũ "Đơn web (lấy hàng có sẵn)" → tạo quy trình mới, gắn vào `ShopSettings.workflowId`, ngừng dùng bản cũ (việc đang chạy giữ bản chụp bước cũ). Admin chọn quy trình khác thì giữ nguyên
- **Chữ trên bánh**: checkout web có ô "Chữ viết trên bánh" → `placeWebOrder` ghi `ChatOrders.CakeMessage` (≤ 200 ký tự); tra cứu đơn trả `cakeMessage`
- **Trang `pos-web-orders`** "Đơn đặt hàng web" (POS → Bán hàng & Quầy Thu ngân, `components/pos/PosWebOrdersPage.tsx`, quyền `Menu_ProductionTasks` xem): 2 tab Lấy tại cửa hàng / Đi ship; Đang xử lý (nhóm theo bước đang chờ) / Đã giao / Đã huỷ (lọc ngày); thẻ đơn có món, chữ trên bánh, ảnh chiếc khách chọn, tiến độ bước, nút bước kế (StepModal khi cần ảnh / tính kho), Huỷ đơn (chỉ khi chưa làm bước nào, QL hoặc quyền sửa Đơn chat); bấm thẻ mở `TaskDrawer`. Tự tải lại 30s, toast khi có đơn web mới
- `listTasks` thêm lọc `channel` (ChatOrders.Channel), `fulfillment`, status `active` (todo/doing/done/received); `GET /api/production/tasks?channel=web&fulfillment=&status=active`

### Bánh bán sẵn: bàn giao một phần ở bước "chụp từng chiếc" (app 2.2.2)
- **Vấn đề**: việc 10 gato 220k mà mới xong 7 → bước chụp từng chiếc bắt đủ 10 ảnh, không bàn giao trước được
- `advanceTask` nhận `partial` (form field `partial=1` ở `POST /api/production/tasks/:id/advance`): bước `photoPerUnit` có 1 ≤ ảnh < số bánh → `splitTaskUnits` (`tasks.ts`): việc hiện tại giữ N chiếc đã chụp (Items + Title), phần còn lại thành VIỆC MỚI cùng quy trình, cùng bước đang chờ (copy StepLog, checklist, ảnh mẫu, người/tổ, hạn, ưu tiên) → rồi mới qua bước (kho thành phẩm + FgUnits tính theo số đã chụp). Nhật ký 2 việc + AuditLog + báo việc mới cho bếp. Response thêm `split {id, code, units}`
- Chặn: bánh đặt theo đơn (`ChatOrderId`/kind order) và việc đã ghi kho ở bước trước. Chạy tuần tự trong process (`withSplitLock`). Không gửi `partial` = bắt buộc đủ ảnh như cũ (app ≤ 2.2.1 vẫn bắt đủ)
- UI: web `StepModal` + app `step_screen.dart` — ảnh < số bánh thì nút thành "Bàn giao trước N/M", hỏi xác nhận. App: bấm huỷ ở camera để dừng chụp liên tục

### Phiếu chi bán hàng lập trên app (thay thu/chi két trên web) — app 2.3.0
- **Bỏ thu/chi két trên web**: PosShiftsPage không còn nút "Nộp tiền vào két" / "Chi tiền từ két" / xoá dòng; `POST /api/pos/shifts` action `cash_in|cash_out|delete_movement` trả 410. Dòng `PosShiftCashMovements` cũ vẫn tính + hiển thị
- **Phiếu chi bán hàng (PCBH-YYMMDD-NN)**, bảng `PosExpenseVouchers` (tạo trong `ensureShiftSchema`), lõi `src/lib/pos/expenseVouchers.ts`. CHỈ lập trên app: `POST /api/pos/expense-vouchers` bắt buộc token Bearer + multipart `amount`, `content`, `payee?`, `note?`, `goodsPhotos[]` (ảnh hàng hóa, ≥1) + `receiptPhotos[]` (ảnh giấy biên nhận, ≥1), tối đa 10 ảnh/loại; quyền Thêm `Menu_POSShifts`; phải có ca mở (gắn `ShiftId` ca đang mở)
- **Tính vào chi két ngay khi lập** (tiền đã rời két): `computeShiftStats.PaidOut` + `getMovements` (Source `expense`, Code, Status) gồm mọi phiếu trừ `cancelled`. Kế toán từ chối vẫn tính chi trong ca (lệch xử lý với người lập). Người lập huỷ được phiếu chờ duyệt khi ca còn mở (`action:'cancel'`, đã trả tiền lại két)
- **Kế toán duyệt** trang `expense-review` "Duyệt phiếu chi bán hàng" (Kế toán → Kế toán Tiền mặt & Công nợ, `components/vouchers/ExpenseApprovalPage.tsx`): quyền theo VAI TRÒ `canApproveExpense` (admin/manager/ketoan/accountant, `lib/constants.ts`). Duyệt → `saveVoucher` sinh phiếu chi `PC-xxxx` trong Thu chi tiền mặt (ngày = ngày lập, `CashVoucherId`); lỗi (kỳ khoá sổ) → trả phiếu về chờ duyệt. Từ chối bắt buộc lý do. "Bỏ duyệt" xoá PC đã sinh → về chờ duyệt. Giành phiếu bằng `UPDATE … WHERE Status='pending'`
- API `GET /api/pos/expense-vouchers?status&from&to&shiftId&mine` (Xem `Menu_POSShifts` hoặc vai trò duyệt), `GET/POST /api/pos/expense-vouchers/:id` (`approve|reject|unapprove|cancel`). `GET /api/pos/shifts` trả thêm `canCreateExpense`
- App (`mobile_tasks/lib/features/sales/expense_screen.dart`): tab Ca hiện tại có nút "Lập phiếu chi" (CreateExpenseScreen: số tiền, nội dung, nơi mua, 2 khu chụp ảnh), danh sách "Chi két / phiếu chi" kèm trạng thái duyệt → ExpenseDetailScreen (ảnh, kết quả duyệt, huỷ phiếu)

### Hủy hàng thành phẩm bằng công việc (loại việc `waste`) — app 2.4.0
- **Loại việc mới `waste` "Hủy hàng"** (`TASK_KINDS` server `workflows.ts` + web `taskTypes.ts` + app `taskKindLabels`). Quy trình mặc định "Hủy hàng (hết hạn / hỏng)": Gom hàng & chụp ảnh (doing, quầy, bắt buộc ảnh) → Đã hủy hàng (done, quầy, **giảm kho**). Quy trình Hủy hàng không được có bước tăng kho và phải có 1 bước giảm kho (`saveWorkflow`). `ensureWasteSetup` (`lib/production/wasteTasks.ts`) gắn 1 lần các bước của quy trình Hủy hàng cho **Tổ bán hàng** (`ensureSalesGroupId`, export từ `lib/shop/settings.ts`; cờ `ProductionSettings.migr_waste_group`)
- Cột `ProductionTasks.WasteType` (`expired` | `damaged`, tự thêm). `createWasteTask` (`tasks.ts`): 1 việc / lần, nhiều món, chỉ món trong Menu bán (hết hạn: chấp nhận cả món đã ngừng bán), hàng hỏng BẮT BUỘC lý do (`detail`), mặc định giao Tổ bán hàng, ưu tiên Cao, hạn = ngay
- **Bước giảm kho của việc Hủy hàng** → `applyTaskStock` ghi `FgMovements` Kind **`waste`** (RefType 'task', Note "Hết hạn sử dụng / Hàng hỏng — lý do") thay vì `task_out` → vào sổ hủy hàng; `removeUnitsForWaste` (`fgUnits.ts`) gỡ khỏi web đúng số chiếc đang bày CŨ NHẤT của món. Hoàn tác bước xoá dòng sổ hủy (chiếc đã gỡ không khôi phục)
- **Tự tạo mỗi tối** (`runScheduledWasteScan`, mặc định 21:00 giờ VN, trễ ≤ 120'): `ExpirySettings.wasteAutoEnabled/wasteAutoTime` (key `fg_expiry`, mặc định bật 21:00). Quét lô `DaysLeft <= 0` (đã hết hạn + hôm nay là ngày bán cuối) → 1 việc `expired` "Hủy hàng hết hạn dd/mm · N món" (chi tiết từng lô), người tạo `Hệ thống (hết hạn)`. Trừ phần đã nằm trong việc Hủy hàng đang mở (`getPendingWasteByItem` = việc chưa huỷ, chưa có dòng `waste` của việc) → không tạo trùng. Không có gì → không tạo. Giành mốc ngày key `fg_waste_auto_last`, trạng thái `fg_waste_auto_status`. Gọi từ `zaloAlertScheduler` (mỗi phút, chỉ production) + crontab `/api/alerts/zalo/send?cron=1`
- `POST /api/finished-goods/expiry {action:'create_waste_task'}` = quét & tạo ngay (nút trong hộp Cài đặt hạn dùng, kèm công tắc + giờ). GET trả thêm `wasteStatus`
- **Web shop / POS còn bán**: việc Hủy hàng tách khỏi "đang giữ" (`getReservedByItem` bỏ Kind 'waste'); số bán được trừ `max(hết hạn, chờ hủy)`; chiếc bày bỏ trước phần chờ hủy chưa hết hạn
- **Lịch sử trên web**: Kho thành phẩm → tab Huỷ hàng → nút "Việc huỷ hàng (ảnh)" (`WasteTasksView`, API `GET /api/finished-goods/waste-tasks?from&to&status`, `listWasteTasks`): mã việc, hàng, lý do (Hết hạn / Hỏng), giá vốn, ảnh các bước, chờ huỷ / đã huỷ (người + lúc trừ kho); KPI Chờ huỷ / Đã huỷ / Do hết hạn / Do hỏng bấm để lọc. "Sổ huỷ theo món" hiện thêm mã việc
- **Tạo tay**: `POST /api/production/tasks {kind:'waste', items, detail}` chỉ cần quyền XEM `Menu_ProductionTasks` (nhân viên quầy). App: quản lý có chip "Hủy hàng" trong Lên việc; người không có quyền lên việc thấy nút nổi "Hủy hàng hỏng" (`CreateTaskScreen(wasteOnly: true)`: món từ menu + SL + lý do, chip lý do nhanh). Lọc "Hủy hàng" ở danh sách việc. Web: loại Hủy hàng trong CreateTaskModal (ô Ghi chú = Lý do hủy *)

### Zalo nhắn khách luôn từ tài khoản "Chum Chum" + hóa đơn công ty gửi bản NHÁP qua Zalo trước khi duyệt (01/12/2026)
- **Tài khoản nhắn khách** (`src/lib/chat/sendToCustomer.ts` → `getCustomerZaloAccount` / `resolveCustomerThread`): `ChatSettings.customer_zalo_account_id` (chọn ở Cài đặt kênh chat → "Tài khoản Zalo nhắn khách"); để trống = tài khoản Zalo đang kết nối tên "Chum Chum" (so khớp bỏ dấu, ưu tiên Zalo cá nhân). Hội thoại của đơn chỉ được dùng nếu là chính tài khoản đó hoặc KHÔNG phải Zalo (Facebook); đơn đến từ số Zalo khác của tiệm → tìm lại khách theo SĐT (SĐT việc → SĐT liên hệ → SĐT khách hàng) trên tài khoản Chum Chum (liên hệ sẵn có, rồi `findUser`). Không tìm được → lỗi "cần gửi thủ công", KHÔNG gửi từ số khác. Chưa có tài khoản Chum Chum nào kết nối → cách cũ (OA rồi các số cá nhân)
- Lời nhắn cho khách viết lại ngắn, bỏ emoji: `customerPhotoMessage` (`tasks.ts`), `ORDER_GREETING` (`orderText.ts`)
- **Hóa đơn nháp** (`src/lib/einvoice/draft.ts` → `sendDraftForPosOrder`): `buildDraftPdf` (store.ts) dựng đúng dữ liệu sẽ phát hành (kể cả hóa đơn THAY THẾ khi HĐ bán lẻ đã phát hành) → MISA `unpublishview` (link sống 5 phút → tải PDF ngay) → `saveUpload` → `sendPhotosToCustomer({phone})` từ tài khoản Chum Chum kèm lời nhắn. Kết quả lưu `PosOrders.EInvoiceDraftFile/At/To/Error` (cột tự thêm trong `ensureReviewSchema`, `requestCompanyInvoice` xoá nháp cũ). Không bao giờ ném lỗi — yêu cầu vẫn được ghi nhận
- Gọi khi: khách gửi form QR (`submitRequest`, chờ gửi xong để trang khách báo "đã gửi nháp qua Zalo"); đơn POS có MST được thanh toán (`autoIssueForPosOrder`, không phụ thuộc `autoPos`, cần SĐT); nút "Gửi nháp / Gửi lại nháp" ở trang Duyệt đơn bán & HĐĐT (`POST /api/einvoices/review {action:'send_draft', orderId}` — lập lại theo dữ liệu đơn mới nhất, vd sau khi sửa đơn)
- Trang duyệt hiện "Đã gửi nháp Zalo hh:mm · Xem" (PDF) hoặc lỗi gửi. Kế toán vẫn bấm **Duyệt** để phát hành thật (MISA gửi email). App điện thoại (tab Duyệt HĐĐT) chưa hiện trạng thái nháp

### App 2.5.0: Tài khoản của tôi (hồ sơ, ảnh đại diện, đổi mật khẩu) + tên/ảnh/chức vụ ở góc app
- **Cột mới `Users`** (tự thêm, `ensureProfileColumns` ở `src/services/profileService.ts`): `Phone`, `Email`, `Birthday` (DATE), `Address`, `AvatarUrl`, `Position` (chức vụ)
- Người dùng TỰ sửa: SĐT, email, ngày sinh, địa chỉ, ảnh đại diện, mật khẩu. KHÔNG tự sửa họ tên (dùng khớp người được giao việc / phụ trách chat), vai trò, chức vụ — quản trị sửa ở Quản trị → Người dùng (ô "Chức vụ" mới; trống = hiện tên vai trò)
- API (cần đăng nhập, theo `x-user-id`): `GET/PUT /api/me/profile`, `POST /api/me/avatar` (multipart `photo`, ảnh ≤ 5 MB, lưu qua `saveUpload` → `/api/chat/files/<id>`) / `DELETE`, `POST /api/me/password {currentPassword, newPassword, refreshToken?}` — sai mật khẩu hiện tại tính bộ đếm chặn dò (`loginRateLimit`, khoá `me#<userId>`); đổi xong `revokeOtherRefreshTokens` thu hồi phiên app khác (giữ phiên gửi kèm). Ghi AuditLog
- Token app (`issueTokens`) + `/api/mobile/dashboard` (`me`) trả `AvatarUrl`, `Position`, `RoleLabel` → app cập nhật góc màn hình không cần đăng nhập lại (`Session.updateMe`)
- App: `lib/ui/account_screen.dart` (AccountScreen, ChangePasswordScreen), `user_avatar.dart`. Dashboard: AppBar = ảnh + lời chào + tên + chức vụ (bấm → Tài khoản), mục "Tài khoản" cuối trang; Cài đặt: dòng tài khoản mở AccountScreen. `roleLabelOf` (session.dart) phải khớp `ROLE_LABELS`
- **Deploy server trước khi phát hành app** (server cũ trả 404 → app báo "Server chưa hỗ trợ")

### Cửa hàng online: bánh đặt theo mẫu + tài khoản khách bằng SĐT (01/12/2026)
- **Trang khách** `/dat-banh` (`components/shop/CakeOrderApp.tsx`): chip danh mục → mẫu → size (giá) → vị → SL → ngày (input date, từ hôm nay + số ngày đặt trước của mẫu đến `cakeMaxDays`) + giờ (30', trong giờ mở cửa, ≥ 1h nữa) → người nhận, hình thức nhận, chữ trên bánh, yêu cầu thêm + ≤ 3 ảnh tham khảo (≤ 8 MB). Link mở sẵn: `?mau=<id>`, `?dm=<id>`. `/tai-khoan` (`AccountApp.tsx`): đăng nhập / đăng ký, lịch sử mua hàng (tiến độ bước), sửa thông tin, đổi mật khẩu. Header chung `ShopTopBar` + `AuthPanel` + `useShopAccount` ở `shopAccount.tsx`; ShopApp có thêm link "Đặt bánh theo mẫu" + Tài khoản. Tên miền shop: `SHOP_PAGES` trong middleware thêm `/dat-banh`, `/tai-khoan`
- **Mẫu bánh** (`src/lib/shop/cakes.ts`, bảng `ShopCakeCategories` + `ShopCakeDesigns` tự tạo; lần tạo bảng đầu seed 4 danh mục: sinh nhật / trẻ em / cưới / sự kiện). TÁCH khỏi Menu bán + kho thành phẩm (bánh làm mới theo đơn). Mẫu: mã, tên, danh mục, mô tả, ≤ 12 ảnh (ảnh đầu = bìa), size `[{id,label,note,price}]` (id ổn định), vị (để trống = không hỏi), đặt trước tối thiểu (NULL = `cakeLeadDays`), cho ghi chữ, nổi bật (lên đầu), ẩn/hiện. Danh mục ẩn → mẫu của nó không hiện; xoá danh mục còn mẫu bị từ chối
- **Đặt bánh** `POST /api/shop/cakes/order` (multipart `data` JSON + `photos`) BẮT BUỘC đăng nhập (401 `login_required`) → `placeCakeOrder`: giá theo size phía server → `createChatOrder` (Channel 'web', `customerId` = khách CRM của tài khoản, quy trình `ShopSettings.cakeWorkflowId`, null = mặc định Bánh đặt) → `ChatOrders.ShopAccountId` → ảnh mẫu (≤ 4) + ảnh khách gửi thành `RefPhotos` của việc bếp. Chi tiết mẫu/size/vị/tài khoản ghi vào Note đơn
- **Tài khoản khách** (`src/lib/shop/customerAuth.ts`, bảng `ShopAccounts` tự tạo, unique Phone, mật khẩu PBKDF2 như nhân viên): đăng ký gắn / tạo `Customers` theo SĐT (Source 'web', chỉ điền trường trống của khách cũ) → đơn web tích điểm. Phiên = cookie httpOnly `cc_shop_session` (90 ngày) ký HMAC bằng khoá DẪN XUẤT từ `AUTH_JWT_SECRET`, định dạng khác JWT nhân viên → không dùng thay token nhân viên được. `SessionVersion` tăng khi đổi / đặt lại mật khẩu, khoá tài khoản → phiên cũ hết hiệu lực. Chặn dò mật khẩu bằng `loginRateLimit` (khoá `shop#<sđt>`), đăng ký 5 lần/giờ/IP + ô ẩn chống bot
- **Xác minh SĐT bằng OTP qua Zalo** (`src/lib/shop/otp.ts`, bảng `ShopOtpCodes` tự tạo): mã 6 số gửi từ tài khoản Zalo nhắn khách của tiệm (`resolveCustomerThread` — mặc định "Chum Chum"; Zalo cá nhân tìm khách theo số bằng `findUser`, tin vào mục "người lạ"; Zalo OA chỉ nhắn được người đã quan tâm). Lưu HMAC của mã (khoá dẫn xuất `AUTH_JWT_SECRET`), sống 5 phút, sai tối đa 5 lần, mỗi SĐT 60 giây/lần + 5 lần/giờ, 10 lần/giờ/IP. Tin lưu vào Hộp thư dạng CHE mã (`sendTextToThread(..., { storeAs })`) → nhân viên đọc Hộp thư không thấy mã (nhưng ai cầm điện thoại/Zalo "Chum Chum" vẫn thấy tin gốc)
  - Mục đích: `register` (BẮT BUỘC khi đăng ký — mã kiểm tra sau cùng, form lỗi không tiêu mã), `reset` (khách tự "Quên mật khẩu?" → đặt mật khẩu mới, đăng xuất máy khác), `verify` (tài khoản cũ chưa xác minh). Cột `ShopAccounts.PhoneVerifiedAt`, `publicAccount.verified`
  - POST `/api/shop/account` thêm `send_otp {purpose, phone}`, `reset {phone, otp, newPassword}`, `verify {otp}`; `register` cần `otp`. Đặt bánh theo mẫu khi chưa xác minh → 403 `verify_required` (UI hiện `VerifyPhonePanel`)
  - **SĐT đã xác minh → lịch sử đầy đủ**: đơn `ShopAccountId` + đơn chat/web của khách CRM đã gắn (`ChatOrders.CustomerId`) + hóa đơn mua tại quầy (`listAccountStoreOrders`, `PosOrders.CustomerId`, đã thanh toán) — mục "Mua tại cửa hàng" ở `/tai-khoan`. Chưa xác minh → chỉ đơn đặt khi đăng nhập
  - Không gửi được mã (số không dùng Zalo / chặn tìm theo số / tài khoản Zalo tiệm mất kết nối) → khách được báo gọi tiệm; quản trị vẫn đặt lại mật khẩu ở tab Khách hàng online. Đơn bánh có sẵn (`/api/shop/orders`) vẫn không bắt buộc đăng nhập, nhưng đang đăng nhập thì gắn vào tài khoản
- API: công khai `GET/POST/PUT /api/shop/account` (POST action register|login|logout|password, GET `?orders=1`), `GET /api/shop/cakes`; quản trị (quyền `Menu_OnlineShop`) `GET/POST /api/shop-admin/cakes` (save/delete/reorder_categories, save/toggle/delete_design), `POST /api/shop-admin/cakes/photo`, `GET/POST /api/shop-admin/customers` (reset_password, set_active)
- **Quản trị → Cửa hàng online**: tab "Bánh đặt theo mẫu" (`ShopCakesTab`: cột danh mục sắp xếp lên/xuống + sửa/xoá, lưới mẫu, hộp sửa mẫu với bảng size & giá), tab "Khách hàng online" (`ShopCustomersTab`: tài khoản, số đơn, đã mua, lịch sử đơn, đặt lại mật khẩu, khoá), Cài đặt nhận đơn thêm mục "Bánh đặt theo mẫu" (`cakeEnabled`, `cakeLeadDays` mặc định 2, `cakeMaxDays` mặc định 60, `cakeWorkflowId`). Đặt bánh theo mẫu cần cả `enabled` lẫn `cakeEnabled`

### Build app iOS bằng GitHub Actions (không có máy Mac)
- Workflow `.github/workflows/ios.yml` (macos-latest, Xcode latest-stable, Flutter 3.47.2): nạp chứng chỉ Apple Distribution + provisioning profile từ Secrets → `ios/ci/configure_signing.rb` đặt Manual signing CHỈ cho target Runner (không override qua dòng lệnh vì làm hỏng Pods) → `flutter build ipa` (build number = `github.run_number`) → artifact + `xcrun altool` lên TestFlight. Chạy tay ở tab Actions hoặc đẩy tag `ios-v*`
- Hướng dẫn tạo chứng chỉ bằng openssl trên Windows + danh sách secrets: `mobile_tasks/IOS_BUILD.md`
- Đã thêm `ios/Podfile` (platform 15.0), include Pods trong `Flutter/Debug|Release.xcconfig`, `Runner/Runner.entitlements` (aps-environment production), Info.plist `UIBackgroundModes: remote-notification` + `ITSAppUsesNonExemptEncryption=false`
- Firebase iOS CHƯA cấu hình (`firebase_options.dart` ném lỗi với iOS, `push.dart` bỏ qua) → iOS chưa có thông báo đẩy cho tới khi thêm app iOS trên Firebase + APNs key
