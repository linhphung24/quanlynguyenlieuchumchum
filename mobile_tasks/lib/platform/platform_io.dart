import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';
import 'package:image_picker/image_picker.dart';

/// Tên máy gửi lên server khi đăng nhập / đăng ký thông báo.
String deviceName() => '${Platform.operatingSystem} ${Platform.operatingSystemVersion}'.trim();

/// Bản web cần đọc ảnh thành bytes trước khi dựng form gửi; điện thoại đọc thẳng từ tệp → không làm gì.
Future<void> preloadFiles(Iterable<XFile> files) async {}

/// 1 tệp trong form multipart. Bản web: gọi [preloadFiles] trước.
MultipartFile xfilePart(XFile f, {String? filename}) =>
    MultipartFile.fromFileSync(f.path, filename: filename ?? f.name);

/// Ảnh xem trước của tệp vừa chọn / vừa chụp.
Widget xfileImage(XFile f, {double? width, double? height, BoxFit? fit}) =>
    Image.file(File(f.path), width: width, height: height, fit: fit);
