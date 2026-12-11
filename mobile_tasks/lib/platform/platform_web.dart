import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:image_picker/image_picker.dart';

String deviceName() {
  final os = switch (defaultTargetPlatform) {
    TargetPlatform.iOS => 'iOS',
    TargetPlatform.android => 'Android',
    TargetPlatform.macOS => 'macOS',
    TargetPlatform.windows => 'Windows',
    _ => defaultTargetPlatform.name,
  };
  return 'Web $os';
}

// Ảnh trên web là blob URL (`XFile.path`) — đọc bytes 1 lần, giữ lại để dựng lại form khi gửi lại (đổi token).
final _bytes = <String, Uint8List>{};

Future<void> preloadFiles(Iterable<XFile> files) async {
  for (final f in files) {
    if (!_bytes.containsKey(f.path)) _bytes[f.path] = await f.readAsBytes();
  }
  // Không giữ quá nhiều ảnh cũ trong bộ nhớ
  while (_bytes.length > 80) {
    _bytes.remove(_bytes.keys.first);
  }
}

MultipartFile xfilePart(XFile f, {String? filename}) {
  final b = _bytes[f.path];
  if (b == null) throw StateError('Ảnh chưa được đọc (thiếu preloadFiles)');
  final name = filename ?? (f.name.isEmpty ? 'anh.jpg' : f.name);
  return MultipartFile.fromBytes(b, filename: name);
}

Widget xfileImage(XFile f, {double? width, double? height, BoxFit? fit}) =>
    Image.network(f.path, width: width, height: height, fit: fit);
