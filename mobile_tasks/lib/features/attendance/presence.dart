import 'dart:math';
import 'dart:ui';

import 'package:dio/dio.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:geolocator/geolocator.dart';
import 'package:network_info_plus/network_info_plus.dart';

import '../../firebase_options.dart';

/// Kiểm tra CÒN Ở CỬA HÀNG lúc hết ca (điều kiện để server tự chấm ra — `src/lib/hr/autoPunchOut.ts`).
/// Server gửi thông báo NGẦM `{type: presence, token, url}` → app (kể cả đang ở nền / đã tắt) đọc Wi-Fi + GPS
/// rồi gửi `POST {url}/api/hr/attendance/presence` kèm token (không cần phiên đăng nhập).
/// Android ở nền chỉ đọc được Wi-Fi / GPS khi app có quyền vị trí "Luôn cho phép".

const _storage = FlutterSecureStorage();

/// Mã ngẫu nhiên riêng của máy (cài lại app → mã mới) — quản lý xác minh theo mã này.
Future<String> hrDeviceId() async {
  var id = await _storage.read(key: 'hr_device_id');
  if (id == null || id.isEmpty) {
    final r = Random.secure();
    id = List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
    await _storage.write(key: 'hr_device_id', value: id);
  }
  return id;
}

bool isPresenceMessage(RemoteMessage m) => m.data['type'] == 'presence';

/// Xử lý thông báo ngầm khi app ở nền / đã tắt (đăng ký ở main.dart).
@pragma('vm:entry-point')
Future<void> firebaseBackgroundHandler(RemoteMessage m) async {
  if (!isPresenceMessage(m)) return;
  DartPluginRegistrant.ensureInitialized();
  if (Firebase.apps.isEmpty) await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
  await reportPresence(m.data);
}

/// Đọc Wi-Fi + vị trí (không hỏi quyền — đang ở nền) và gửi về server. Không ném lỗi.
Future<void> reportPresence(Map<String, dynamic> data) async {
  final url = '${data['url'] ?? ''}';
  final token = '${data['token'] ?? ''}';
  if (kIsWeb || !url.startsWith('http') || token.isEmpty) return;
  try {
    final body = <String, dynamic>{'token': token, 'deviceId': await hrDeviceId()};
    final perm = await Geolocator.checkPermission();
    final locOn = await Geolocator.isLocationServiceEnabled();
    final errors = <String>[
      if (!locOn) 'Điện thoại tắt định vị',
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) 'App chưa có quyền vị trí',
      if (perm == LocationPermission.whileInUse) 'Quyền vị trí chỉ khi dùng app (cần "Luôn cho phép")',
    ];

    // Wi-Fi (Android cần quyền vị trí; iPhone không đọc được)
    try {
      final info = NetworkInfo();
      final ssid = (await info.getWifiName())?.replaceAll('"', '');
      final bssid = (await info.getWifiBSSID())?.toLowerCase();
      if (ssid != null && ssid.isNotEmpty && ssid != '<unknown ssid>') body['wifiSsid'] = ssid;
      if (bssid != null && bssid.isNotEmpty && bssid != '02:00:00:00:00:00') body['wifiBssid'] = bssid;
    } catch (_) {}

    // GPS
    if (locOn && (perm == LocationPermission.always || perm == LocationPermission.whileInUse)) {
      Position? p;
      try {
        p = await Geolocator.getCurrentPosition(
          locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 12)),
        );
      } catch (_) {
        final last = await Geolocator.getLastKnownPosition();
        if (last != null && DateTime.now().difference(last.timestamp).inMinutes < 10) p = last;
      }
      if (p != null) {
        body['lat'] = p.latitude;
        body['lng'] = p.longitude;
        body['accuracy'] = p.accuracy;
        body['mocked'] = p.isMocked;
      }
    }
    if (body['wifiSsid'] == null && body['wifiBssid'] == null && body['lat'] == null) {
      body['error'] = errors.isEmpty ? 'Không đọc được Wi-Fi / vị trí' : errors.join('; ');
    }
    await Dio(
      BaseOptions(
        baseUrl: url,
        connectTimeout: const Duration(seconds: 10),
        receiveTimeout: const Duration(seconds: 10),
      ),
    ).post<dynamic>('/api/hr/attendance/presence', data: body);
  } catch (e) {
    debugPrint('[presence] lỗi gửi: $e');
  }
}
