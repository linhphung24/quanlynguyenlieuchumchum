# Cửa hàng online: giao diện "Kệ bánh" + đặt trước món đang hết

Ngày 01/01/2027. Trạng thái: chờ duyệt. Bản vẽ: [máy tính](2027-01-01-cua-hang-online/may-tinh.png), [điện thoại](2027-01-01-cua-hang-online/dien-thoai.png).

Gồm 2 phần làm và đưa lên riêng được: **Phần A** giao diện, **Phần B** đặt trước.

## Vì sao

- Khách vào cửa hàng phải thấy bánh và đặt được ngay, không phải gọi hay nhắn hỏi trước.
- Trang hiện tại mở đầu bằng chữ, giao diện không giống logo của tiệm.
- Ngày 01/01/2027 đã bật nhận đơn nhưng cả 240 món đều báo hết hàng, nên không món nào đặt được.

## Người dùng đã chốt

- Ưu tiên chọn bánh và đặt hàng hơn liên hệ.
- Liên hệ dẫn sang Facebook, không gọi điện:
  - Bánh sinh nhật: https://www.facebook.com/tiembanhchumchum
  - Ăn vặt, trà, chè: https://www.facebook.com/LeLaTraBanh
- Hướng 1 "Kệ bánh".

Các mục còn lại là đề xuất của người thiết kế.

## Không làm

- Không đổi cách tính tiền, thanh toán QR, trừ kho, hóa đơn, tài khoản khách.
- Không đổi trang giới thiệu `chumchumbakery.com` (vẫn còn nút gọi điện, làm sau nếu cần).
- Không bỏ số điện thoại ở chân trang pháp lý và các trang chính sách: hồ sơ Bộ Công Thương cần.
- Không gộp trang đặt bánh theo mẫu vào trang chính.

## Các cách đã cân nhắc

**Giao diện**
1. (Chọn) Kệ bánh: ảnh lớn trên kệ, thẻ giá gắn dưới kệ. Trang dài hơn.
2. Phiếu đặt: danh sách gọn, phiếu luôn hiện. Đặt nhanh nhưng ảnh nhỏ.

**Món đang hết**
1. (Đề xuất) Cho đặt trước theo danh mục được bật, bếp làm theo đơn, nhận từ hôm sau.
2. Chỉ bán hàng có trong kho. Không phải sửa gì, nhưng tủ hết hoặc chưa khai báo tồn thì trang không bán được.
3. Coi như lúc nào cũng còn. Sẽ nhận đơn cho hôm nay mà không có bánh.

---

## Phần A: Giao diện

### Màu, chữ

| Tên | Mã | Dùng cho |
|---|---|---|
| Nâu | `#351500` | Đầu trang, mép kệ, chữ, nút tăng giảm số lượng |
| Vàng kem | `#e9cf9f` | Tiêu đề trên nền nâu, mép kệ trên nền nâu |
| Vàng thẻ giá | `#f4e3bd` | Thẻ giá |
| Xanh lá | `#6cc04a` | CHỈ nút dẫn tới đặt hàng, chữ trên nút màu nâu |
| Xanh đậm | `#2f6b22` | Chữ "Còn N" |
| Nâu nhạt | `#765743` | Chữ phụ |

- Nền trang trắng. Màu lấy từ logo, thay nền kem và màu cam ở các trang khách.
- Phông Asap (giấy phép OFL, đủ dấu tiếng Việt), lưu trong `src/app/fonts/`. Tiêu đề và giá dùng bản hẹp, nét 800, gần với chữ trên logo. Thay Playfair Display trong `/shop`; trang giới thiệu vẫn dùng Playfair.
- Không in hoa cả dòng, không bo tròn dạng viên thuốc, không bóng đổ. Vùng chạm từ 44px.
- Điểm nhấn duy nhất: mép kệ chạy liền dưới ảnh, thẻ giá gắn vào mép.

### Trang chính, từ trên xuống

1. **Đầu trang nâu**: logo · Bánh có sẵn · Bánh sinh nhật · Tra cứu đơn · Tài khoản · Giỏ hàng (xanh, kèm số món). Điện thoại: logo, nút menu mở 4 mục, giỏ hàng.
2. **Mở đầu**: tiêu đề + 1 dòng thời gian nhận + 3 món (điện thoại 2 món), thêm vào giỏ được ngay.
   - Có hàng nhận trong hôm nay: "Chọn bánh cho hôm nay". Không có: "Đặt bánh cho ngày mai" (Phần B).
   - Món: theo `heroItem` + `featured` trong `lib/site/content.ts`, chỉ lấy món đặt được và có ảnh; thiếu thì lấy món khác theo thứ tự danh mục, mỗi danh mục 1 món.
   - Thông báo của tiệm (`notice`) và link đơn gần đây nằm ngay dưới.
3. **Thanh danh mục** dính trên cùng khi cuộn, kèm ô tìm bánh (bỏ dấu). Bấm danh mục thì cuộn tới kệ đó.
4. **Kệ bánh gato** (chỉ hiện khi đang có chiếc bày): mỗi ảnh là 1 chiếc thật, nút "Chọn chiếc này", chia theo mức giá như hiện tại.
5. **Mỗi danh mục 1 kệ**, theo thứ tự danh mục đã sắp ở Quản trị: 4 cột (máy tính), 3 (máy tính bảng), 2 (điện thoại). Quá 8 món thì có nút "Xem cả N món". Món chưa có ảnh nằm trong danh sách gọn dưới kệ.
6. **Bánh sinh nhật** (nền nâu, hình bánh cắt miếng như logo), đặt sau kệ thứ nhất:
   - Đang có mẫu: nút chính "Chọn mẫu và đặt", nút phụ "Nhắn page Chum Chum".
   - Chưa có mẫu: chỉ có nút "Nhắn page Chum Chum".
7. **Cần hỏi trước khi đặt?**: 2 ô, mỗi ô 1 page.
8. **Chân trang pháp lý**: giữ nguyên nội dung.

Điện thoại có thanh dưới cùng "N món, tổng tiền, Xem giỏ và đặt" khi giỏ có hàng.

Chỉ hiện món đặt được. Bỏ ô "Chỉ hiện còn hàng" và nút "Xem toàn bộ menu". Không món nào đặt được thì báo rõ và đưa 2 page để hỏi.

### Giỏ hàng, đặt hàng, đặt xong

- Giữ đúng 3 bước, các trường và cách kiểm tra hiện tại; đổi giao diện theo bộ màu mới.
- Ô nhập có nhãn hiện sẵn, không chỉ chữ mờ trong ô. Lỗi hiện cạnh ô bị sai.
- "Chữ viết trên bánh" chỉ hiện khi giỏ có bánh gato.
- "Cần đổi đơn? Gọi…" thành nhắn page. Lỗi máy chủ có câu "gọi tiệm" cũng đổi thành "nhắn page".

### Page nào hiện ở đâu

- Bánh sinh nhật, đặt bánh theo mẫu, giỏ có gato: page Chum Chum.
- Trà, chè, ăn vặt và các món còn lại: page Lê La Trà Bánh.
- Lưu ở Quản trị → Cửa hàng online → Cài đặt nhận đơn: dùng lại `cakeContactUrl`, thêm `snackContactUrl`. Mặc định là 2 link trên. Mở trong tab mới.

### Các trang khách khác

`/dat-banh`, `/tai-khoan`, `/don-hang`, `/chinh-sach/*`: dùng chung đầu trang mới, phông, màu, nút. Không đổi bố cục và các bước.

### Tổ chức mã

`ShopApp.tsx` (1.414 dòng) tách thành: `ShopApp` (dữ liệu, giỏ), `ShopHeader` (thay cả `ShopTopBar`), `Shelf` (kệ, thẻ giá, danh sách gọn), `ProductSheet`, `CartDrawer` (giỏ, đặt hàng, đặt xong), `ContactPages`. Class màu, nút, ô nhập dùng chung ở `shopCommon.tsx`. Ảnh gọi bản thu nhỏ `?w=480` / `?w=960`.

---

## Phần B: Đặt trước món đang hết

### Quy tắc

- Mặc định TẮT. Bật và chọn **danh mục được đặt trước** ở Cài đặt nhận đơn. Nhờ chọn theo danh mục mà bánh trung thu, nhân bánh không bị đặt lúc trái mùa.
- Món đặt trước được = đang hiện trên web + thuộc danh mục đã chọn + không phải bánh gato chọn theo ảnh.
- Đơn là **đơn đặt trước** khi có món vượt số còn trong tủ, hoặc ngày nhận xa hơn số ngày cho hàng có sẵn (`maxDays`).
- Đơn đặt trước: mọi món trong đơn đều phải thuộc danh mục được đặt trước, bếp làm mới cả đơn cho ngày nhận, không lấy và không giữ bánh trong tủ.
- Giờ nhận sớm nhất: đặt trước **18:00** thì từ **10:00 hôm sau**, đặt từ 18:00 thì từ 10:00 ngày kia. Đặt xa nhất **7 ngày**. Ba số này sửa được ở Cài đặt.
- Tối đa mỗi món mỗi đơn vẫn theo `maxQtyPerItem`.
- Máy chủ tự xác định và kiểm tra lại toàn bộ, không tin dữ liệu từ trình duyệt.

### Khách thấy gì

- Thẻ giá ghi "Đặt trước, mai lấy" (hoặc ngày sớm nhất) thay cho "Còn N".
- Giỏ có món đặt trước: báo "Cả đơn nhận từ <ngày>. Muốn lấy món có sẵn hôm nay, hãy đặt đơn riêng." Bước chọn giờ chỉ hiện ngày hợp lệ.
- Chiếc gato chọn theo ảnh không đi chung đơn đặt trước: báo đặt thành 2 đơn.
- Đặt xong: "Tiệm sẽ làm bánh cho ngày bạn chọn", không nói "đã giữ bánh".

### Bếp và cửa hàng

- Đơn vào bảng Công việc như đơn web khác, `ChatOrders.ShopKind = 'preorder'`, nhãn "Đặt trước" ở POS → Đơn đặt hàng, nằm trong nhóm "Chờ hoàn thành" khi bếp chưa xong.
- Quy trình mới, tự tạo 1 lần, tên "Đặt trước trên web": Nhận việc (bếp, bỏ qua được) → Đã làm xong (bếp) → Đóng hộp (cửa hàng) → Đi ship (chỉ đơn ship) → Đã giao khách (kiểm tra tiền).
- Quy trình này KHÔNG tăng giảm kho thành phẩm. Lý do: tăng kho làm món bắt đầu bị theo dõi tồn, sau đó POS sẽ chặn bán món đó khi tồn bằng 0 (vd trà sữa).
- Chọn được tổ nhận việc ở Cài đặt; để trống thì chưa giao tổ nào.

### Chính sách phải sửa theo

`lib/site/policies.ts` đang ghi "website không nhận đơn vượt số lượng còn lại". Khi bật đặt trước, câu này và phần giao hàng, điều kiện giao dịch phải nói về đơn đặt trước (chỉ hiện khi đang bật); đổi `POLICY_UPDATED`. Nếu hồ sơ Bộ Công Thương **đã được xác nhận**, phải khai sửa đổi trong 20 ngày làm việc. Nếu đang nộp lại thì nên bật trước khi nộp.

### Cài đặt mới (`ShopSettings`)

`preorderEnabled`, `preorderCategories` (JSON tên danh mục, đổi tên danh mục thì đổi theo), `preorderCutoff`, `preorderFrom`, `preorderMaxDays`, `preorderGroupId`, `preorderWorkflowId`.

---

## Kiểm thử

- Quy tắc đặt trước là hàm thuần ở `lib/shop/preorder.ts`, dùng chung trình duyệt và máy chủ, có `tests/shop-preorder.test.mjs`: ranh giới 17:59 / 18:00, qua nửa đêm, giờ VN khi máy chủ chạy UTC, cuối tháng, vượt số còn, danh mục không được chọn, lẫn chiếc gato, quá 7 ngày, đang tắt.
- Chọn món mở đầu, chia món có ảnh và chưa có ảnh: hàm thuần, có kiểm thử.
- Thử tay với CSDL thử nghiệm ở 360, 390, 768, 1280px: thêm giỏ, đặt đơn có sẵn, đặt trước, gato theo ảnh, giao tận nơi, chuyển khoản, hết hàng giữa chừng, đi hết trang bằng bàn phím.
- `npm run build` đạt trước khi báo xong.

## Việc của tiệm

- Khai báo số bánh đang có ở Kho thành phẩm → Khai báo tồn đầu.
- Ẩn hàng nội bộ khỏi web: 25 món "MM …" trong danh mục Bánh Mì, danh mục Nhân trung thu, nước tro tàu, nước đường. Nếu không ẩn, 25 món "MM …" sẽ được đặt trước khi bật danh mục Bánh Mì.
- Thêm mẫu bánh sinh nhật ở tab Bánh đặt theo mẫu.
