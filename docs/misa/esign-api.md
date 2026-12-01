# MISA ESIGN Open API (V1.0.0)

> Trích tự động từ developer.misa.vn (API /backend/api/products/docs/ESIGN) ngày 25/11/2026.

## Overview

Tổng quan về MISA eSign RemoteSigning
MISA eSign RemoteSigning là dịch vụ chữ ký số từ xa do MISA phát triển, cho phép đối tác tích hợp quy trình ký số vào hệ thống của mình thông qua API.
Khái niệm
 | Thuật ngữ
 | Diễn giải

 | MISA-CA
 | Nhà cung cấp dịch vụ chữ ký số công cộng

 | Ứng dụng tích hợp (ERP)
 | Ứng dụng muốn tích hợp giải pháp ký số điện tử của MISA-CA

 | MISA eSign App
 | Mobile app (AppStore / CH Play) dành cho người dùng cuối xác thực yêu cầu ký

 | MISA eSign RemoteSigning
 | Server xử lý nghiệp vụ ký số điện tử

 | Access token
 | Mã kết nối sau khi thực hiện luồng đăng nhập

 | CTS
 | Chứng thư số

 | CKS
 | Chữ ký số

Luồng xử lý:
- Xác thực: Đăng nhập → Xác thực 2 lớp (nếu cần) → Lấy token
- Tra cứu chứng thư: Lấy danh sách CTS → Chọn CTS (keyStatus = ACTIVE)
- Ký tài liệu: Hash tài liệu → Ký hash → Kiểm tra trạng thái → Gắn chữ ký vào tài liệu
Base URL: https//developer.misa.vn/apis
Một số lưu ý cần chú ý:
- Quý khách cần có tài nguyên, tài khoản eSign để sử dụng cho quá trình tích hợp
- Token có hạn trả về qua thông tin data.expiresIn (đơn vị tính bằng giây)
Webhook nhận trạng thái ký số:
Đối tác xây dựng cổng nhận webhook theo cấu trúc sau và gửi về MISA để đăng ký sử dụng webhook.
 | Thông tin
 | Diễn giải

 | URL
 | URL mà KH đăng ký nhận thông tin từ MISA

 | Method
 | Post

 | Body
 | {
    "messageId": "message_id",
    "clientId": "client_id", //Clientid
    "extraData": {},
    "status": "status", //trạng thái ký (PENDING, SUCCESS, FAILED)
    "errorCode": "error_code",//Mã lỗi
    "transactionId": "transaction_id", //Id giao dịch xử lí ký
    "signatures": //Dữ liệu chữ ký (chỉ trả về khi thành công)
    [
         {
             "documentId": "document_id",
             "signature": "signature",
         }
    ]
 "CertAlias": "Id CertAlias", //Id CertAlias
    "UserId": "ID user" //ID của user

}

 | Response
 | {
    "errorCode": "status_sign",
    "devMsg": "error_code",
    "userMsg": "error_description"
}

Lưu ý
- Danh sách dữ liệu chữ ký signature sẽ trả về theo đúng thứ tự mà danh sách file ký truyền lên tại API ký hash.
- Chỉ trả về dữ liệu chữ ký signatures khi tất cả tài liệu được ký thành công.
- Ứng dụng tích hợp sẽ sử dụng dữ liệu chữ ký này và gắn vào file để trả về cho người dùng cuối
- Ứng dụng tích hợp trả mã HttpStatusCode = 200 khi nhận được thông tin thành công. Trả các mã 400,500 nếu xử lí thất bại, phía MISA sẽ gửi lại message

## What's New?

What&#39;s New
- Phát hành lần đầu phiên bản V1.0.0
- Hỗ trợ luồng xác thực 2 lớp (OTP qua email/app)
- Hỗ trợ ký số tài liệu XML, PDF, Excel, Word
- Tích hợp chứng thư số công cộng MISA-CA

## Changelog

Changelog

VersionNgàyThay đổi

 | V1.0.0 | 27/10/2025 | Phát hành lần đầu tài liệu API eSign RemoteSigning

## Authentication

Xác thực
Hệ thống eSign RemoteSigning sử dụng cơ chế xác thực 2 bước qua API Gateway:
Bước 1: Client ID + Client Secret
Mọi request đến API đều cần truyền ClientID và ClientSecret trong header (được MISA cấp khi đăng ký tích hợp). Gateway kiểm tra thông tin này trước khi forward sang backend.
Bước 2: Access Token (AuthorizationRM)
Sau khi đăng nhập thành công, nhận được remoteSigningAccessToken. Token này dùng cho các API nghiệp vụ (certificates, signing) qua header AuthorizationRM: Bearer {token}.
Luồng đăng nhập
- Gọi API POST /esign/v1/auth/login với userName + password
- Nếu response có mã lỗi 122 → cần xác thực 2 lớp: gọi POST /esign/v1/auth/2fa với mã OTP
- Nếu hết hạn/ nhập sai OTP → gọi POST /esign/v1/auth/resend-otp để gửi lại
- Khi token hết hạn (HTTP 401) → gọi POST /esign/v1/auth/refresh để làm mới
- Nếu refresh lỗi → gọi lại API đăng nhập
Lưu ý
- Token_eSign = Bearer {remoteSigningAccessToken} (có khoảng trắng)
- Refresh token dùng để lấy token mới khi hết hạn

## Luồng sử dụng (Use cases)


## Xác thực

### POST /esign/v1/auth/login-api — Lấy token

API đăng nhập bằng tên đăng nhập và mật khẩu. Trả về remoteSigningAccessToken và refreshToken dùng để truy cập các API nghiệp vụ.
Headers bắt buộc:
- ClientID — ID được cấp bởi MISA khi đăng ký tích hợp
- ClientSecret — Secret key được cấp cùng ClientID
Luồng xác thực: Login → Two-factor → Certificate → Signing

**Body:**

- `userName` (string, bắt buộc): Tên đăng nhập (email/SĐT) — vd: Tên đăng nhập (email/SĐT)
- `password` (string, bắt buộc): Mật khẩu — vd: Mật khẩu

**Response:**

- `status` (StatusObject): Trạng thái kết quả
  - `type` (string): Kiểu response: success / fail — vd: success
  - `code` (int): Status code của request — vd: 200
  - `message` (string): Thông báo — vd: success
  - `error` (bool): Đánh dấu có lỗi — vd: false
  - `errorCode` (int): Mã lỗi
  - `devMsg` (string): Thông tin lỗi cho developer
  - `userMsg` (string): Thông tin lỗi cho người dùng
- `data` (TokenData): Dữ liệu token
  - `accessToken` (string): Access token của hệ thống MISAID — vd: eyJhbGciOiJIUzI1NiIs...
  - `remoteSigningAccessToken` (string): Access token dùng cho các API eSign (Bearer) — vd: eyJhbGciOiJSUzI1NiIs...
  - `tokenType` (string): Kiểu token: Bearer — vd: Bearer
  - `expiresIn` (int): Thời hạn token (giây) — vd: 2592000
  - `refreshToken` (string): Refresh token dùng để làm mới — vd: eyJhbGciOiJSUzI1NiIs...
  - `user` (UserObject): Thông tin người dùng
    - `id` (string): ID người dùng — vd: 32b29fc3-dd84-499f-bd8e-23efb7a3c524
    - `email` (string): Email người dùng — vd: idico_test@yopmail.com
    - `phoneNumber` (string): Số điện thoại — vd: 0987654321
    - `firstName` (string): Họ
    - `lastName` (string): Tên
    - `username` (string): Tên đăng nhập
  - `default` (DefaultOTPObject): Cấu hình OTP mặc định
    - `email` (bool): Gửi OTP qua email — vd: false
    - `phoneNumber` (bool): Gửi OTP qua SMS — vd: false
    - `appAuthenticator` (bool): Xác thực qua app MISA eSign — vd: true
  - `verifyUser` (VerifyUserObject): Trạng thái xác thực người dùng

**Header:**

- `ClientID` (string, bắt buộc): Được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Được cấp bởi MISA khi đăng ký tích hợp — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7

**Ví dụ body:**

```json
{
    "userName": "esignsandbox@yopmail.com",
    "password": "12345678@Abc"
}
```

**Ví dụ:**

Ví dụ request:
Headers:
{
    x-clientId: ae60ffcb-817e-474c-a4a3-212ca13a7984
    x-clientKey: e4f9a275-38c9-4475-9cb6-5436d6aae3e7
}

Body:
{
    "userName": "nttrung.misa@gmail.com",
    "password": "12345678@Abc"
}
Response
Trường hợp thành công: Dữ liệu hợp lệ, đúng thông tin tài khoản.
{
    "status": {
        "type": "response_type",
        "code": 200,
        "message": "message",
        "error": response_error,
        "errorCode": error_status_code
    },
    "data": {
        "accessToken": "access_token",
        "remoteSigningAccessToken": "eSign_access_token",
        "tokenType": "Bearer",
        "expiresIn": 2592000,
        "refreshToken": "refresh_token",
        "user": {
            "id": "user_id",
            "email": "user_email",
            "phoneNumber": "user_phone_number",
            "firstName": "user_first_name",
            "lastName": "user_last_name",
            "username": "user_username"
        } ,
        "default": {
            "email": false,
            "phoneNumber": false,
            "appAuthenticator": true
        }
    }
}

### POST /esign/v1/auth/refreshtoken — Làm mới access token

API làm mới access token khi token hiện tại hết hạn (HTTP 401). Sử dụng refreshToken nhận được từ API đăng nhập.
Headers bắt buộc:
- ClientID — Client ID được cấp
- ClientSecret — Client Secret
Body:
- refreshToken — Refresh token lấy từ API login

**Body:**

- `refreshToken` (string, bắt buộc): Refresh token lấy từ API đăng nhập — vd: eyJhbGciOiJSUzI1NiItpZCI6...

**Response:**

- `remoteSigningAccessToken` (string): Access token mới của eSign — vd: eyJhbGciOiJSUzI1NiIs...
- `accessToken` (string): Access token của hệ thống MISAID — vd: eyJhbGciOiJIUzI1NiIs...
- `refreshToken` (string): Refresh token mới — vd: eyJhbGciOiJSUzI1NiIs...
- `expiresIn` (int): Thời hạn token (giây) — vd: 2592000

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7

**Ví dụ body:**

```json
{
    "refreshToken": "eyJhbGciOiJSUzI1NiItpZCI6..."
}
```

### POST /esign/v1/auth/two-factor-auth — Xác thực 2 lớp (OTP)

API xác thực 2 lớp bằng mã OTP gửi qua email/SĐT. Yêu cầu ClientID và ClientKey trong header. Sau khi xác thực thành công, nhận được token truy cập hệ thống.
Headers bắt buộc:
- ClientID — Client ID
- ClientSecret — Client Secret
Body:
- userName — Email đăng nhập
- code — Mã OTP nhận được qua email/SĐT hoặc ứng dụng
- otpType — Loại OTP: 0 nhận từ SDT/Email; 1 nhận từ ứng dụng
- remember — Ghi nhớ đăng nhập trên thiết bị

**Body:**

- `userName` (string, bắt buộc): Tên đăng nhập (email/SĐT) — vd: esign_test_2025_04@yopmail.com
- `code` (string, bắt buộc): Mã OTP nhận qua email/SĐT/Ứng dụng — vd: 995453
- `otpType` (int, bắt buộc): Loại OTP: 0 nhận từ SDT/Email; 1 nhận từ ứng dụng — vd: 0
- `remember` (bool): Ghi nhớ đăng nhập — vd: true

**Response:**

- `status` (Object)
  - `type` (string): Kiểu response: success / fail — vd: success
  - `code` (int): Status code của request — vd: 200
  - `message` (string): Thông báo
  - `error` (bool): Đánh dấu có lỗi — vd: false
  - `errorCode` (int): Mã lỗi
  - `devMsg` (string): Thông tin lỗi cho developer
  - `userMsg` (string): Thông tin lỗi cho người dùng
- `data` (Object)
  - `accessToken` (string): Access token của hệ thống MISAID — vd: eyJhbGciOiJIUzI1NiIs...
  - `remoteSigningAccessToken` (string): Access token dùng cho các API eSign (Bearer) — vd: eyJhbGciOiJIUzI1NiIs...
  - `tokenType` (string): Kiểu token: Bearer
  - `expiresIn` (int): Thời hạn token (giây) — vd: 2592000
  - `refreshToken` (string): Refresh token dùng để làm mới — vd: eyJhbGciOiJIUzI1NiIs...
  - `user` (Object): Thông tin người dùng
    - `id` (string): ID người dùng
    - `email` (string): Email người dùng
    - `phoneNumber` (string): Số điện thoại
    - `firstName` (string): Họ
    - `lastName` (string): Tên
    - `username` (string): Tên đăng nhập
- `default` (Object): Cấu hình OTP mặc định
  - `email` (bool): Gửi OTP qua email — vd: false
  - `phoneNumber` (bool): Gửi OTP qua SMS — vd: false
  - `appAuthenticator` (bool): Xác thực qua app MISA eSign — vd: true

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7

**Ví dụ body:**

```json
{
    "userName": "esign_test_2025_04@yopmail.com",
    "code": "995453",
    "otpType": 0,
    "remember": true
}
```

### POST /esign/v1/auth/resend-otp-auth — Gửi lại mã OTP

API gửi lại mã OTP khi người dùng nhập sai hoặc hết hạn. Hỗ trợ chọn ngôn ngữ thông báo.
Headers bắt buộc:
- ClientID — Client ID được cấp
- ClientSecret — Client Secret

**Body:**

- `userName` (string, bắt buộc): Tên đăng nhập (email/SĐT) — vd: esign_test_2025_04@yopmail.com
- `language` (string): Ngôn ngữ thông báo: en-US — vd: en-US

**Response:**

- `status` (StatusObject): Trạng thái response
  - `type` (string): Kiểu response: success / fail — vd: success
  - `code` (int): Status code của request — vd: 200
  - `message` (string): Thông báo
  - `error` (bool): Đánh dấu có lỗi
  - `errorCode` (int): Mã lỗi
- `data` (Object): Dữ liệu trả về
  - `user` (Object): Thông tin người dùng
    - `username` (string): Tên đăng nhập

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7

**Ví dụ body:**

```json
{
    "userName": "esign_test_2025_04@yopmail.com",
    "language": "en-US"
}
```

## Chứng thư số

### GET /esign/v1/certificates/by-userId — Lấy danh sách chứng thư số

API lấy danh sách tất cả chứng thư số (certificate) của người dùng đã đăng nhập. Trả về danh sách các chứng thư số kèm thông tin chi tiết.
Headers bắt buộc:
- ClientID — Client ID
- ClientSecret — Client Secret
- AuthorizationRM — Bearer token lấy từ trường remoteSigningAccessToken trong response của API login hoặc 2FA (format: Bearer {token})

**Response:**

- `userId` (string): Id người dùng
- `keyAlias` (string): Id chữ ký số
- `appName` (string): Tên ứng dụng
- `keyStatus` (string): Mã trạng thái (ACTIVE, INACTIVE)
- `certificate` (string): Raw data của chứng thư (dạng base64)
- `certiticateChain` (List): Gồm 3 thông tin chứng thư ký, intermediate cert của MISA CA, cert root do NEAC cấp

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7
- `AuthorizationRM` (string, bắt buộc): Bearer token lấy từ trường remoteSigningAccessToken trong response của API login hoặc 2FA. Format: Bearer {token} — vd: Bearer eyJhbGciOiJIUzI1NiIs...

### GET /esign/v1/certificates/by-certId — Lấy thông tin chi tiết chứng thư số

API lấy thông tin chi tiết của một chứng thư số theo certAlias.
Headers bắt buộc:
- ClientID — Client ID
- ClientSecret — Client Secret
- AuthorizationRM — Bearer token lấy từ trường remoteSigningAccessToken trong response API login hoặc 2FA
Query params:
certAlias — Mã định danh của chứng thư số (UUID) - là giá trị của trường keyAlias trong respone trả về của API lấy danh sách chứng thư số

**Query:**

- `certAlias` (string, bắt buộc): Mã định danh chứng thư số (UUID) — vd: c7cca2a6-2f95-45be-8c33-e6a79137ac52

**Response:**

- `userId` (string): Id người dùng
- `keyAlias` (string): Id chữ ký số
- `appName` (string): Tên ứng dụng
- `keyStatus` (string): Mã trạng thái (ACTIVE, INACTIVE)
- `certificate` (string): Raw data của chứng thư (dạng base64)
- `certiticateChain` (List): Gồm 3 thông tin chứng thư ký, intermediate cert của MISA CA, cert root do NEAC cấp

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7
- `AuthorizationRM` (string, bắt buộc): Bearer token lấy từ trường remoteSigningAccessToken trong response của API login hoặc 2FA. Format: Bearer {token} — vd: Bearer eyJhbGciOiJSUzI1NiIs...

## Ký số

### POST /esign/v1/documents/hash — Băm tài liệu XML/PDF

API băm tài liệu (hash) chuẩn bị cho quy trình ký số. Hỗ trợ tài liệu Pdf, Docs, Excel,XML. Trả về dữ liệu đã băm (hash) dùng cho bước ký.
Headers bắt buộc:
- ClientID — Client ID được cấp bởi MISA
- ClientSecret — Client Secret được cấp cùng ClientID
Body: Chứa thông tin chứng thư số (Certificate, CertificateChain - được lấy từ đầu API lấy thông tin chứng thư số), danh sách tài liệu cần băm (pdfDocs,xmlDocs,excelDocs,wordDocs) với cấu hình vị trí ký (SignatureInfo).
Chú ý : FileToSign là dữ liệu ở dạng string byte64 chuyển đổi từ file (Content của file đã được base64)

**Body:**

- `Certificate` (string, bắt buộc): Chứng thư số (chuỗi Base64) — vd: MIIE1zCCA7+gAwIBAgIQVAEMJDundtkf4ziftQwqzz...
- `CertificateChain` (string[], bắt buộc): Chuỗi chứng thư (mảng Base64) — vd: ["MIIDsDCCApig...", "MIID6TCCAtGg..."]
- `pdfDocs` (List<HashFile>): Danh sách tài liệu PDF cần băm - Xem HashFile
- `XmlDocs` (List<HashFile>): Danh sách tài liệu XML cần băm - Xem HashFile
- `wordDocs` (List<HashFile>): Danh sách tài liệu Word cần băm - Xem HashFile
- `excelDocs` (List<HashFile>): Danh sách tài liệu Excel cần băm - Xem HashFile

**Response:**

- `pdfDocs` (List<Doc_Attackment>): Thông tin ký số của loại văn bản PDF - xem mục Doc_Attackment
- `XmlDocs` (List<Doc_Attackment>): Thông tin ký số của loại văn bản XML - xem mục Doc_Attackment
- `ExcelDocs` (List<Doc_Attackment>): Thông tin ký số của loại văn bản Excel - xem mục Doc_Attackment
- `WordDocs` (List<Doc_Attackment>): Thông tin ký số của loại văn bản Word - xem mục Doc_Attackment

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7

**Ví dụ body:**

```json
{
  "certificate": "MIIFDDCCA/SgAwIBAgIQVAEMGbLEmBOmj..",
  "certificateChain": ["MIIFDDCCA/SgAwIBAgIQVAE.."],
  "pdfDocs": [
    {
      "documentId": "25e34a4d-2b96-4501-a17e-415299fb1fc6",
      "FileToSign":"JVBERi0xLjQNCiWhs8XXDQoxIDAgb2JqDQo8...",
      "signatureInfo": {
        "textColor": 0,
        "renderingMode": 0,
        "positionX": 50,
        "positionY": 100,
        "width": 150,
        "height": 50,
        "fontSize": 8,
        "signatureImage": "iVBORw0KGgoAAAANSUhEUi42jDiQAAAABJRU5ErkJggg==",
        "fontData": "",
        "signatureDescription": {
          "signedBy": "Nguyễn Trường Giang",
          "showSignedDate": true,
          "location": "Hà Nội",
          "reason": "Ký tài liệu",
          "contact": "0369735088"
        },
        "page": 1,
        "signatureName": "sign1"
      }
    }
  ]
}
```

**HashFile:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | DocumentId
 | String
 | x
 | ID của tài liệu ký

 | FileToSign
 | String
 | x
 | Content của file đã được base64 - Riêng  với XML thì là content của file XML

 | SignatureInfo
 | SignatureInfo
 | x
 | Thông tin chữ số trên file - Xem mô tả SignatureInfo

**SignatureInfo:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | TextColor
 | Integer
 |

 | Mã màu của văn bản

 | PositionX
 | Integer
 |

 | Tọa độ X

 | PositionY
 | Integer
 |

 | Tọa độ Y

 | Width
 | Integer
 |

 | Độ rộng

 | Height
 | Integer
 |

 | Độ cao

 | FontSize
 | Integer
 |

 | Kích thước văn bản

 | FontData
 | String
 |

 | Fontfamy của văn bản, dạng base64 font file

 | SignatureImage
 | String
 |

 | Ảnh chữ ký của tài khoản, dạng base64 (sẽ được resize fit theo khung ký, người dùng tự tạo ảnh này)

 | Page
 | Integer
 |

 | Trang hiển thị chữ ký

 | SignatureName
 | String
 | x
 | Tên người ký

 | HashAlgorithm
 | String
 | x
 | Thuật toán băm file: SHA256

 | LogoImage
 | String
 | x
 | Ảnh logo, dang base64

 | SignatureDescription
 | SignatureDescription
 | x
 | Diễn giải ký số - Xem mô tả SignatureDescription

 | RenderingMode
 | Integer
 | x
 | Chế độ hiển thị (logo và ảnh ký) khi hash
0: Chỉ hiện thị diễn giải
1: Hiển thị cả diễn giải và ảnh
2: Chỉ hiển thị ảnh

 | SignaturePosInfos
 | List<SignaturePosInfos>
 |

 | Danh sách chữ ký hiển thị ở trang khác - Xem mô tả SignaturePosInfos

**SignatureDescription:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | SignedBy
 | String
 | x
 | Ký bởi

 | ShowSignedDate
 | Boolean
 |

 | Hiển thị ngày ký

 | Location
 | String
 | x
 | Vị trí, nơi ký, VD: Hà Nội

 | Reason
 | String
 | x
 | Lý do/diễn giải việc ký

 | Contact
 | String
 | x
 | Liên hệ ký

 | DisplayText
 | String
 |

 | Thông tin ký tự custom, xuống dòng bằng ký tự ‘\n’

**SignaturePosInfos:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | positionX
 | Integer
 | x
 | Tọa độ X

 | positionY
 | Integer
 | x
 | Tọa độ Y

 | width
 | Integer
 | x
 | Độ rộng

 | height
 | Integer
 | x
 | Độ cao

 | page
 | Integer
 | x
 | Trang hiển thị chữ ký

**Doc_Attackment:**

| Tên trường
 | Kiểu dữ liệu
 | Mô tả

 | signature
 | String
 | Lấy từ API Status (signatures.signature)

 | documentId
 | String
 | Lấy từ API hash file (documentId)

 | documentBytes
 | String
 | Lấy từ API hash file (documentBytes)

 | digest
 | String
 | Lấy từ API hash file (digest)

 | mainDom
 | String
 | Lấy từ API hash file (documentId) (bắt buộc với Excel và Word)

 | signatureName
 | String
 | Lấy từ API hash file (SignatureName)

 | sh
 | String
 | Lấy từ API hash file (sh)

 | signatureId
 | String
 | Lấy từ API hash file (signatureId) (trừ pdf)

 | documentHash
 | String
 | Lấy từ API hash file (documentHash)

### POST /esign/v1/signing/hash — Ký dữ liệu đã băm

API ký dữ liệu đã băm (hash).
Chú ý : Sau khi gọi API ký dữ liệu người dùng cần đăng nhập ứng dụng mobile MISA Esign app để xác nhận ký hoặc từ chối , 1 phiên ký có hiệu lực trong vòng 120s.
Tài khoản đăng nhập app tương ứng với tài khoản sử dụng ở API /auth/login-api
Headers bắt buộc:
- ClientID — Client ID
- ClientSecret — Client Secret
- AuthorizationRM — Bearer token lấy từ trường remoteSigningAccessToken trong response API login hoặc 2FA
Body:
- DataToBeDisplayed — Nội dung hiển thị khi ký
- UserId — ID người dùng (UUID)
- CertAlias — Mã chứng thư số (UUID)
- Documents — Danh sách tài liệu cần ký (mỗi document gồm DocumentId, FileToSign là hash, DocumentName)
Chú ý : FileToSign là giá trị được lấy từ thẻ digest trong respone của đầu API /esign/v1/documents/hash

**Body:**

- `DataToBeDisplayed` (string): Nội dung hiển thị khi ký — vd: Test ký tài liệu
- `UserId` (string, bắt buộc): ID người dùng (UUID) — vd: 32b29fc3-dd84-499f-bd8e-23efb7a3c524
- `CertAlias` (string, bắt buộc): Mã chứng thư số (UUID) — vd: c7cca2a6-2f95-45be-8c33-e6a79137ac52
- `Documents` (List<Document>, bắt buộc): Danh sách tài liệu cần ký - Xem mô tả Document — vd: [{"DocumentId":"0e05612b-...","FileToSign":"MDEw...","DocumentName":"File011.xml"}]

**Response:**

- `transactionId` (string): id của lượt ký

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7
- `AuthorizationRM` (string, bắt buộc): Bearer token lấy từ trường remoteSigningAccessToken trong response của API login hoặc 2FA. Format: Bearer {token} — vd: Bearer eyJhbGciOiJSUzI1NiIs...

**Ví dụ body:**

```json
{
    "DataToBeDisplayed": "Test ký tài liệu",
    "UserId": "32b29fc3-dd84-499f-bd8e-23efb7a3c524",
    "CertAlias": "c7cca2a6-2f95-45be-8c33-e6a79137ac52",
    "Documents": [
        {
            "DocumentId": "0e05612b-6adc-4e0c-8be6-8d094d98d490",
            "FileToSign": "MDEwDQYJYIZIAWUDBAIBBQAEIMjata285yJs1EAJtbCyspnXzf6sfBYGaKdXyo9TAr1q",
            "DocumentName": "File011.xml"
        }
    ]
}
```

**Mô tả đối tượng Document:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | DocumentId
 | String
 | x
 | Id tài liệu - lấy từ bước hash file
Tối đa 36 ký tự

 | FileToSign
 | String
 | x
 | Content của file đã được hash, là digest ở API Hash file

 | DocumentName
 | String
 | x
 | Tên văn bản
Tối đa 100 ký tự

### GET /esign/v1/signing/status/{transaction_id} — Lấy trạng thái ký

API lấy thông tin trạng thái của yêu cầu ký dựa trên ID kết quả trả về từ API signing/hash.
Headers bắt buộc:
- ClientID — Client ID
- ClientSecret — Client Secret
- AuthorizationRM — Bearer token lấy từ trường remoteSigningAccessToken trong response API login hoặc 2FA
Path params:
- transaction_id — ID của yêu cầu ký (UUID) - được lấy từ thẻ transactionId trong respone trả về của đầu API signing/hash

**Response:**

- `status` (string): - Trạng thái ký (PENDING, SUCCESS, FAILED). - Trong trường hợp ký bó, ký lô. Trạng thái SUCCESS sẽ được trả về khi tất cả các file đã được ký thành công.
- `errorCode` (string): Mã lỗi
- `errorDescription` (string): Mô tả chi tiết lỗi
- `signatures` (List): Danh sách thông tin ký số
  - `documentId` (string): Id của file ký
  - `signature` (string): Dữ liệu chữ ký trên tài liệu

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7
- `AuthorizationRM` (string, bắt buộc): Bearer token lấy từ trường remoteSigningAccessToken trong response của API login hoặc 2FA. Format: Bearer {token} — vd: Bearer eyJhbGciOiJSUzI1NiIs...

### POST /esign/v1/documents/attachment — Gắn chữ ký số vào tài liệu

API gắn chữ ký số (signature) đã ký vào tài liệu. Tài liệu sau khi gắn chữ ký sẽ có đầy đủ thông tin chữ ký số.
Headers bắt buộc:
- ClientID — Client ID được cấp bởi MISA
- ClientSecret — Client Secret được cấp cùng ClientID
Body:
- XmlDocs,pdfDocs,wordDocs,excelDocs — Danh sách tài liệu kèm chữ ký (signature, documentId, documentBytes,documentHash, signatureName, digest, sh), (Bắt buộc truyền 1 trong các loại tài liệu)
- certificate — Thông tin chứng thư số
- CertificateChain — Thông tin chứng thư số
Chú ý : Các thông tin bên trong XmlDocs,pdfDocs,wordDocs,excelDocs được lấy từ Respone trả về từ đầu API documents/hash (băm file)

**Body:**

- `certificate` (string, bắt buộc): Chứng thư số (chuỗi Base64) — vd: MIIE1zCCA7+gAwIBAgIQVAEMJDundtkf4ziftQwqzz...
- `CertificateChain` (string[], bắt buộc): Chuỗi chứng thư — vd: ["MIIDsDCCApig..."]
- `XmlDocs` (List<Attachment>): Danh sách tài liệu XML đã ký - Xem mô tả Attachment
- `pdfDocs` (List<Attachment>): Danh sách tài liệu PDF đã ký - Xem mô tả Attachment
- `wordDocs` (List<Attachment>): Danh sách tài liệu Word đã ký- Xem mô tả Attachment
- `excelDocs` (List<Attachment>): Danh sách tài liệu Excel đã ký - Xem mô tả Attachment

**Response:**

- `pdfDocs` (List<Attachmented>): Thông tin ký số tài liệu PDF - xem mục Attachmented
- `xmlDocs` (List<Attachmented>): Thông tin ký số tài liệu XML- xem mục Attachmented
- `wordDocs` (List<Attachmented>): Thông tin ký số tài liệu Word - xem mục Attachmented
- `excelDocs` (List<Attachmented>): Thông tin ký số tài liệu Excel - xem mục Attachmented

**Header:**

- `ClientID` (string, bắt buộc): Client ID được cấp bởi MISA khi đăng ký tích hợp — vd: ae60ffcb-817e-474c-a4a3-212ca13a7984
- `ClientSecret` (string, bắt buộc): Client Secret được cấp cùng ClientID — vd: e4f9a275-38c9-4475-9cb6-5436d6aae3e7

**Ví dụ body:**

```json
{
    "pdfDocs": [
        {
            "signature": "ag+7VuWdYBorExzJIwc2Zbgb...",
            "documentId": "0e05612b-6adc-4e0c-8be6-8d094d98d490",
            "documentBytes": "MDEwDQYJYIZIAWUDBAIBBQAE....",
			"documentHash": "NY6DepFxJqiciQ7o+clZ8EJ9BYTQPPC1r8c74i8vGH4=",
			"sh": "MUswGAYJKoZIhvcNAQkDMQsGCSqGSIb3DQEHATAvBgkqhkiG9w0BCQQxIgQgNY6DepFxJqiciQ7o+clZ8EJ9BYTQPPC1r8c74i8vGH4=",
            "signatureName": "sign1",
            "digest": "MDEwDQYJYIZIAWUDBAIBBQAEIMjata285yJs1EAJtbCyspnXzf6sfBYGaKdXyo9TAr1q"
        }
    ],
    "certificate": "MIIE1zCCA7+gAwIBAgI...",
    "CertificateChain": ["MIIDsDCCApig..."]
}
```

**Mô tả đối tượng Attachment:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | PdfDocs
 | List<Doc_Attackment>
 |

 | Thông tin ký số của loại văn bản PDF

 | XmlDocs
 | List<Doc_Attackment>
 |

 | Thông tin ký số của loại văn bản XML

 | ExcelDocs
 | ListDoc_Attackment>
 |

 | Thông tin ký số của loại văn bản Excel

 | WordDocs
 | List<Doc_Attackment>
 |

 | Thông tin ký số của loại văn bản Word

**Mô tả đối tượng Doc_Attackment:**

| Tên trường
 | Kiểu dữ liệu
 | Bắt buộc
 | Mô tả

 | signature
 | String
 | x
 | Lấy từ API Status (signatures.signature)

 | documentId
 | String
 | x
 | Lấy từ API hash file (documentId)

 | documentBytes
 | String
 | x
 | Lấy từ API hash file (documentBytes)

 | digest
 | String
 | x
 | Lấy từ API hash file (digest)

 | mainDom
 | String
 | x
 | Lấy từ API hash file (documentId) (bắt buộc với Excel và Word)

 | signatureName
 | String
 | x
 | Lấy từ API hash file (SignatureName)

 | sh
 | String
 | x
 | Lấy từ API hash file (sh)

 | signatureId
 | String
 | x
 | Lấy từ API hash file (signatureId) (trừ pdf)

 | documentHash
 | String
 | x
 | Lấy từ API hash file (documentHash)

**Attachmented:**

| Tên trường
 | Kiểu dữ liệu
 | Mô tả

 |  documentId
 | String
 | ID của tài liệu ký đã được ký

 |  document
 | String
 | File đã được gắn CKS (dạng base64 string)

## Các mã lỗi thường gặp

### GET /Error — Mô tả các mã lỗi hay gặp

Lưu ý: Phần này chỉ mô tả các mã lỗi, không phải là api.

**Mã lỗi thường gặp:**

| Mã lỗi
 | Mô tả
 | Phương án xử lý

 | Liên quan đến trạng thái của Request
 |

 |

 | 200 ok
 | Cho biết request đã thành công. Chú ý: Với phương thức GET đồng nghĩa với việc dữ liệu trả về đã nằm trong response -> Client không phải handle gì thêm và có thể sử dụng luôn dữ liệu trả về.
 |

 | 201 created
 | Tạo dữ liệu thành công. Sử dụng cho phương thức POST.
 |

 | 400 bad request
 | Server không hiểu cú pháp của request. Chú ý: Trong cả các trường hợp validate thông tin input lỗi cũng trả về lỗi này.
 |

 | 401 unauthorized
 | Hệ thống chưa được ủy quyền.
 |

 | 403 forbidden
 | Server từ chối yêu cầu (ngay cả khi Client đã được ủy quyền)
 |

 | 404 not found
 | Server không tìm thấy bất kì tài nguyên nào liên quan tới request URL này.
 |

 | 500 internal server error
 | Có lỗi xảy ra phía máy chủ.
 |

 | Liên quan đến API hệ thống MISA Wesign
 |

 |

 | Auth:001
 | Thông tin xác thực không hợp lệ.
 | Liên hệ kỹ thuật MISA

 | Auth:002
 | Token không hợp lệ.
 | Kiểm tra thông tin tài khoản (liên hệ kinh doanh MISA)

 | Auth:003
 | Refresh token không hợp lệ.
 | Kiểm tra thông tin tài khoản (liên hệ kinh doanh MISA)

 | Auth:004
 | Thiếu thông tin xác thực.
 | Liên hệ kỹ thuật MISA

 | Business:001
 | License hết hạn.
 | Mua thêm tài nguyên - Liên hệ KD MISA

 | Business:002
 | Hết số lượng tài liệu.
 | Mua thêm tài nguyên - Liên hệ KD MISA

 | Business:003
 | Tài liệu không tồn tại. License SMS không có hoặc đã hết, cần bổ sung email cho người tham gia (mã này trả về qua callback)
 |

