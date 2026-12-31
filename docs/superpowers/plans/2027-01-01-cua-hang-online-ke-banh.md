# Cửa hàng online "Kệ bánh" + đặt trước: kế hoạch làm

> Làm tuần tự trong 1 phiên (executing-plans). Không commit cho tới khi chủ tiệm bảo.

**Goal:** Trang khách mở ra là thấy bánh và đặt được ngay; món đang hết vẫn nhận đặt trước theo danh mục được bật.

**Architecture:** Quy tắc đặt trước và chia kệ là hàm thuần, trình duyệt và máy chủ dùng chung; máy chủ kiểm tra lại toàn bộ khi nhận đơn. Giao diện tách `ShopApp.tsx` thành 6 tệp, màu / nút / ô nhập dùng chung ở `shopCommon.tsx`.

**Spec:** [thiết kế](../specs/2027-01-01-cua-hang-online-ke-banh-design.md)

## Ràng buộc chung

- Không thêm thư viện. Phông `localFont`, tệp ở `src/app/fonts/`. SQL dùng tham số. Lưu cài đặt có `logAudit`.
- Tiền hiển thị qua `vnd` / `fmtVnd`. Ngày giờ theo giờ VN, không phụ thuộc múi giờ máy.
- Xanh `#6cc04a` chỉ cho nút dẫn tới đặt hàng. Vùng chạm ≥ 44px. Không viên thuốc, không bóng đổ, không in hoa cả dòng.
- Không đụng các tệp công nợ / thu chi / chứng từ kho đang sửa dở.

## Dễ sai nhất

1. Hết hàng giữa lúc khách điền form: phải giữ thông tin đã điền, báo đúng món, cho đổi sang đặt trước.
2. Khách để trang mở qua 18:00 hoặc qua nửa đêm: giờ sớm nhất tính lại, giờ đã chọn mà quá hạn thì bỏ chọn.
3. Danh mục đổi tên ở Quản trị: danh mục được đặt trước đổi theo.
4. Giỏ cũ trong máy khách có món nay đã ẩn: bỏ khỏi giỏ, không chặn đặt hàng.
5. Đặt trước không được tạo dòng kho nào (nếu không POS sẽ chặn bán món đó).

## Việc 1: Quy tắc đặt trước và chia kệ

**Tệp:** tạo `src/lib/shop/preorder.ts`, `src/lib/shop/shelves.ts`, `tests/shop-preorder.test.mjs`, `tests/shop-shelves.test.mjs`.

```ts
// preorder.ts
interface PreorderRules { enabled: boolean; cutoff: string; from: string; to: string; maxDays: number }
preorderEarliest(now: number, r): number            // ms UTC
preorderTimeError(at: number, now: number, r): string | null
preorderSlots(now: number, r): { day: number; slots: number[] }[]   // mốc 30', chỉ ngày còn giờ
stockSlots(now, { openTime, closeTime, leadMinutes, maxDays }): cùng kiểu
canPreorder(item: { category: string; unitCount: number }, categories: string[], enabled: boolean): boolean
planOrder({ lines: { id, name, qty, available, preorder }[], unitCount, dayDiff, stockMaxDays })
  → { kind: 'stock' } | { kind: 'preorder' } | { kind: 'short', ids } | { kind: 'split', reason: 'units' | 'category', ids }
preorderLabel(now, r): string                       // "Đặt trước, mai lấy" | "Đặt trước, lấy từ 03/01"
// shelves.ts
isOrderable(i), pickHero(items, preferredIds, n), splitShelf(items): { photo, plain }, groupShelves(items, cakeCategory)
```

- [ ] Kiểm thử: 17:59 → 10:00 hôm sau; 18:00 → 10:00 ngày kia; 00:30; 23:30 ngày 31/01 → 02/02; máy chủ chạy UTC; quá 7 ngày; đang tắt; vượt số còn; danh mục không chọn; lẫn gato; ngày xa hơn `maxDays`.
- [ ] Kiểm thử chọn món mở đầu và chia món có ảnh / chưa có ảnh.

## Việc 2: Máy chủ

**Tệp:** `lib/shop/settings.ts` (7 cài đặt + `snackContactUrl`, `ensurePreorderWorkflowId`, `renamePreorderCategory`), `lib/shop/catalog.ts` (`publicCatalog` trả `preorder`), `lib/shop/orders.ts`, `api/shop/catalog`, `api/shop/orders`, `api/shop/cakes`, `api/shop-admin/categories`, `lib/shop/cakes.ts` (câu "gọi tiệm"), `lib/site/{legal,policies}.ts`, `lib/shop/consent.ts`.

- [ ] `placeWebOrder`: gọi `planOrder` trong khoá đơn; đặt trước → quy trình "Đặt trước trên web", tổ `preorderGroupId`, `ShopKind='preorder'`, trả `preorder: true`; thiếu hàng cho hôm nay → 409 `shortages`; lẫn chiếc gato / danh mục khác → 409 `split`.
- [ ] Quy trình "Đặt trước trên web": mọi bước `stock: 'none'`, kiểm thử chốt điều này.
- [ ] Chính sách chỉ nói về đặt trước khi đang bật; kiểm thử cả hai trạng thái.

## Việc 3: Giao diện

**Tệp:** `app/fonts/asap-*.woff2`, `app/shop/layout.tsx`, `components/shop/{shopCommon,ShopHeader,Shelf,ProductSheet,CartDrawer,ContactPages,ShopApp}.tsx`.

- [ ] Trang chính, giỏ, đặt hàng, đặt xong theo thiết kế; `?mon=<id>` vẫn mở được món.

## Việc 4: Các trang khách khác

**Tệp:** `CakeOrderApp`, `AccountApp`, `TrackOrder`, `shopAccount`, `LegalFooter`, `ConsentBox`, `app/shop/chinh-sach/*`. Đổi đầu trang, phông, màu, nút, câu liên hệ; giữ bố cục và các bước.

## Việc 5: Quản trị và POS

**Tệp:** `ShopAdminPage.tsx` (khung Đặt trước, 2 link page), `api/shop-admin/route.ts`, `PosWebOrdersPage.tsx`, `taskTypes.ts`.

## Việc 6: Kiểm tra

- [ ] `npm run test:unit`, `npm run typecheck`, `npm run build`.
- [ ] Thử tay với `ChumChumDB_Test` ở 360 / 390 / 768 / 1280px: đơn có sẵn, đặt trước, gato theo ảnh, giao tận nơi, chuyển khoản, hết hàng giữa chừng, bàn phím.
- [ ] Cập nhật `CLAUDE.md`, `graphify update .`.
