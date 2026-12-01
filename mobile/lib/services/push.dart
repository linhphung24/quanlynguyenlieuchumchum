import 'dart:async';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import '../api/api_client.dart';

/// Thông báo đẩy qua Firebase Cloud Messaging.
/// Khi app ở nền / đã đóng: hệ điều hành tự hiện thông báo (server gửi kèm `notification`).
/// Khi app đang mở: không có thông báo hệ thống → gọi [onForeground] để hiện banner trong app.
/// Bấm thông báo → [onOpenThread] với threadId.
/// Thiếu cấu hình Firebase (google-services.json / GoogleService-Info.plist) → app vẫn chạy, chỉ không có thông báo.
class PushService {
  PushService(this.api);
  final ApiClient api;

  bool available = false;
  String? token;
  String mode = 'all'; // all | mine
  bool serverConfigured = true;

  final _subs = <StreamSubscription<dynamic>>[];

  Future<void> start({
    required void Function(int threadId) onOpenThread,
    required void Function(String title, String body, int? threadId) onForeground,
  }) async {
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp();
    } catch (e) {
      debugPrint('[push] Firebase chưa cấu hình: $e');
      return;
    }
    final fm = FirebaseMessaging.instance;
    final perm = await fm.requestPermission(alert: true, badge: true, sound: true);
    if (perm.authorizationStatus == AuthorizationStatus.denied) return;
    available = true;

    try {
      token = await fm.getToken();
    } catch (e) {
      debugPrint('[push] getToken lỗi: $e');
    }
    if (token != null) await _loadMode();
    await register();

    _subs.add(
      fm.onTokenRefresh.listen((t) {
        token = t;
        register();
      }),
    );
    _subs.add(
      FirebaseMessaging.onMessage.listen((m) {
        onForeground(m.notification?.title ?? 'Tin nhắn mới', m.notification?.body ?? '', _threadId(m));
      }),
    );
    _subs.add(
      FirebaseMessaging.onMessageOpenedApp.listen((m) {
        final id = _threadId(m);
        if (id != null) onOpenThread(id);
      }),
    );
    final initial = await fm.getInitialMessage();
    final initialId = initial == null ? null : _threadId(initial);
    if (initialId != null) onOpenThread(initialId);
  }

  int? _threadId(RemoteMessage m) => int.tryParse('${m.data['threadId'] ?? ''}');

  Future<void> _loadMode() async {
    try {
      final d = await api.get('/api/chat/push/device', query: {'token': token});
      serverConfigured = d['fcmConfigured'] == true;
      final sub = d['subscription'];
      if (sub is Map && sub['Mode'] != null) mode = '${sub['Mode']}';
    } catch (_) {}
  }

  /// Đăng ký / cập nhật thiết bị trên server (gọi lại khi đổi chế độ).
  Future<void> register() async {
    if (token == null) return;
    try {
      final d = await api.post(
        '/api/chat/push/device',
        data: {
          'token': token,
          'platform': Platform.isIOS ? 'ios' : 'android',
          'mode': mode,
          'deviceName': deviceName(),
        },
      );
      serverConfigured = d['fcmConfigured'] == true;
    } catch (e) {
      debugPrint('[push] đăng ký thiết bị lỗi: $e');
    }
  }

  Future<void> setMode(String m) async {
    mode = m;
    await register();
  }

  Future<void> sendTest() async {
    if (token == null) throw ApiException('Thiết bị chưa bật thông báo');
    await api.post('/api/chat/push/device', data: {'action': 'test', 'token': token});
  }

  /// Gọi khi đăng xuất: gỡ thiết bị khỏi server để người khác dùng máy không nhận tin của mình.
  Future<void> stop() async {
    for (final s in _subs) {
      await s.cancel();
    }
    _subs.clear();
    if (token != null) {
      try {
        await api.delete('/api/chat/push/device', data: {'token': token});
      } catch (_) {}
      try {
        await FirebaseMessaging.instance.deleteToken();
      } catch (_) {}
    }
    token = null;
  }
}
