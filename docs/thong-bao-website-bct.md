# Thông báo website thương mại điện tử bán hàng — shop.chumchumbakery.com

> Tổng hợp ngày 15/12/2026 từ các trang tư vấn pháp lý (chưa đối chiếu nguyên văn văn bản gốc).
> Đọc lại Luật Thương mại điện tử 122/2025/QH15 + Nghị định 248/2026/NĐ-CP và kiểm tra trên cổng nộp hồ sơ trước khi nộp.

## 1. Có phải thông báo không?

| Website | Có chức năng đặt hàng? | Thủ tục |
|---|---|---|
| `shop.chumchumbakery.com` (đặt bánh, giỏ hàng, thanh toán QR) | Có | **Phải thông báo** trước khi vận hành |
| `chumchumbakery.com` (giới thiệu công ty, chỉ dẫn link sang shop) | Không | Không bắt buộc. Có thể khai kèm trong cùng hồ sơ nếu cổng cho khai nhiều tên miền |

Đây là website bán hàng của chính doanh nghiệp (không cho người khác bán) → thủ tục **thông báo**, không phải **đăng ký sàn**.

## 2. Cơ quan, nơi nộp, thời hạn (theo quy định từ 01/07/2026)

- Cơ quan xác nhận: **UBND cấp tỉnh** nơi đặt trụ sở chính (trước 01/07/2026 là Bộ Công Thương). Vẫn quen gọi là "thông báo Bộ Công Thương", danh sách công bố trên `online.gov.vn`.
- Nộp trực tuyến: **Cổng Dịch vụ công quốc gia** (dichvucong.gov.vn), đăng nhập bằng tài khoản định danh điện tử của tổ chức (VNeID mức 2 của doanh nghiệp) hoặc chữ ký số. Các nguồn còn nhắc `online.gov.vn` / `dichvucong.moit.gov.vn` — mở Cổng DVC quốc gia, tìm "Thông báo nền tảng thương mại điện tử kinh doanh trực tiếp" để biết chính xác.
- Thời hạn xác nhận: **03 ngày làm việc** từ khi hồ sơ đầy đủ. Không có lệ phí.
- Nếu bị yêu cầu bổ sung: trả lời trong **60 ngày**, quá hạn hồ sơ tự chấm dứt.

## 3. Hồ sơ

1. Tờ khai **Mẫu số 01 Phụ lục II** Nghị định 248/2026 (khai trực tiếp trên cổng). Chuẩn bị sẵn:
   - Tên doanh nghiệp, mã số doanh nghiệp, ngày cấp, nơi cấp, địa chỉ trụ sở, người đại diện, điện thoại, email
   - Tên miền: `shop.chumchumbakery.com`
   - Loại hàng hóa: bánh ngọt, bánh kem, bánh mì, đồ uống (thực phẩm chế biến sẵn)
   - Người chịu trách nhiệm quản lý website: họ tên, chức vụ, số định danh, điện thoại, email
2. Bản chụp **Giấy chứng nhận đủ điều kiện an toàn thực phẩm** của cơ sở sản xuất bánh (bán thực phẩm là ngành kinh doanh có điều kiện). Nếu thuộc diện chỉ cam kết thì bản cam kết.

## 4. Chuẩn bị website (đã làm trong code)

Trước khi nộp, website phải chạy thật trên tên miền và có đủ:

- [x] Chân trang mọi trang shop + trang giới thiệu: tên DN, mã số DN, ngày cấp, nơi cấp, người đại diện, địa chỉ, điện thoại, email (`components/shop/LegalFooter.tsx`)
- [x] Các trang chính sách tại `shop.chumchumbakery.com/chinh-sach/...` (`lib/site/policies.ts`):
  - Điều kiện giao dịch chung (thông tin người bán, quy trình đặt hàng, xác lập hợp đồng, quyền và nghĩa vụ)
  - Chính sách thanh toán, giao hàng, đổi trả & hoàn tiền
  - Chính sách bảo mật thông tin khách hàng
  - Cơ chế giải quyết khiếu nại, tranh chấp
- [x] Giá hiển thị rõ ràng, ghi đã gồm thuế GTGT; phí ship báo trước
- [x] Chỗ gắn logo "Đã thông báo" — chỉ hiện khi đã điền link xác nhận

Việc của tiệm:

- [ ] **Kế toán → Thông tin công ty**: tên, địa chỉ trụ sở, MST, điện thoại khớp đúng Giấy chứng nhận đăng ký DN
- [ ] **Quản trị → Cửa hàng online → Cài đặt nhận đơn → Thông tin pháp lý**: ngày cấp, nơi cấp, người đại diện, email
- [ ] Đọc lại 8 trang chính sách, sửa các cam kết trong `src/lib/site/policies.ts` cho đúng thực tế: báo lỗi trong **24 giờ**, hoàn tiền trong **7 ngày làm việc**, phản hồi khiếu nại **24 giờ**, giải quyết **7 ngày làm việc**, chính sách huỷ bánh theo mẫu
- [ ] Bật shop (Cài đặt → Nhận đơn), deploy, kiểm tra trang chạy được trên `https://shop.chumchumbakery.com`

## 5. Các bước nộp

1. Hoàn thiện mục 4, deploy.
2. Đăng nhập Cổng DVC quốc gia bằng tài khoản doanh nghiệp → tìm thủ tục thông báo nền tảng TMĐT kinh doanh trực tiếp.
3. Khai Mẫu 01, đính kèm giấy chứng nhận ATTP → nộp.
4. Theo dõi email và tài khoản trong 3 ngày làm việc; bổ sung nếu bị yêu cầu.
5. Được xác nhận → lấy link trang xác nhận (và ảnh logo nếu hệ thống cấp ảnh riêng) → dán vào **Thông tin pháp lý → Link xác nhận**. Logo tự hiện ở chân trang.

### Hồ sơ đã soạn sẵn (`docs/ho-so-bct/`)

- `noi-dung-dien-form.txt`: nội dung dán vào từng ô văn bản trên online.gov.vn.
- `bct-config.json`: thông tin pháp nhân để xuất 8 PDF. Chạy SAU khi deploy (PDF lấy từ trang thật):
  `node .claude/skills/bct-compliance/scripts/export-pdfs.cjs --config docs/ho-so-bct/bct-config.json --base https://shop.chumchumbakery.com --out docs/ho-so-bct/pdf --city "Hà Nội" --channel msedge`
- Ký, đóng dấu PDF trước khi tải lên; kèm Giấy chứng nhận ĐKDN, giấy tờ tên miền, Giấy chứng nhận ATTP.

## 6. Sau khi được xác nhận

- Đổi tên miền, người quản lý website, thông tin đăng ký DN hoặc nội dung điều kiện giao dịch → khai **sửa đổi trong 20 ngày làm việc**.
- Ngừng bán online / đổi MST → khai chấm dứt.
- Không gắn logo trước khi được xác nhận (bị xử phạt theo NĐ 98/2020, sửa đổi bởi NĐ 24/2025).
- Không thông báo mà vẫn bán: bị xử phạt hành chính, có thể buộc gỡ chức năng đặt hàng (một nguồn nêu mức 20–40 triệu đồng với tổ chức — chưa xác minh từ văn bản gốc).

## Nguồn tham khảo

- https://ltvlaw.com/tin-tuc/thong-bao-website-bo-cong-thuong
- https://siglaw.com.vn/thu-tuc-thong-bao-website-thuong-mai-dien-tu.html
- https://vietthai.group/thong-bao-website-voi-bo-cong-thuong/
- https://dichvucong.moit.gov.vn/TTHCOnlineDetail.aspx?DocId=115 (trang thủ tục cũ của Bộ Công Thương)
