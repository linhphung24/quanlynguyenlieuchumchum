// Lớp tương thích app điện thoại ↔ bản web (PWA cho iPhone chưa có app trên App Store).
// Bản điện thoại dùng `dart:io`; bản web không có `dart:io` → đọc tệp ảnh thành bytes trước khi gửi.
export 'platform_io.dart' if (dart.library.js_interop) 'platform_web.dart';
