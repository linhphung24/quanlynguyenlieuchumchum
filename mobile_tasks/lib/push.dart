import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import 'api.dart';
import 'features/attendance/presence.dart';
import 'firebase_options.dart';

/// Thông báo mở tới đâu: 1 việc bếp (`taskId`), 1 hội thoại chat (`threadId`)
/// hoặc 1 tab Nhân sự (`hr` = attendance | requests | approvals | payslip).
class PushTarget {
  const PushTarget({this.taskId, this.threadId, this.hr});
  final int? taskId;
  final int? threadId;
  final String? hr;

  static PushTarget? of(RemoteMessage m) {
    final task = int.tryParse('${m.data['taskId'] ?? ''}');
    final thread = int.tryParse('${m.data['threadId'] ?? ''}');
    final hr = m.data['hr'] == null ? null : '${m.data['hr']}';
    if (task == null && thread == null && hr == null) return null;
    return PushTarget(taskId: task, threadId: thread, hr: hr);
  }
}

/// Thông báo đẩy qua FCM (project Firebase `chumchum-app`, app Android `com.chumchumbakery.chumchum_bep`).
/// - App ở nền / đã đóng: hệ điều hành tự hiện thông báo (server gửi kèm `notification`).
/// - App đang mở: gọi [onForeground] để hiện banner trong app.
/// - Bấm thông báo → [onOpen].
/// Cùng 1 mã FCM đăng ký ở 2 nơi theo phân hệ được dùng:
///   Công việc → `/api/production/push/device` · Chat → `/api/chat/push/device` (có chế độ all | mine)
///   · Nhân sự (chấm công) → `/api/hr/push/device`.
class PushService {
  PushService(this.api);
  final ApiClient api;

  bool available = false;
  bool serverConfigured = true;

  /// Bản web: trình duyệt chưa được hỏi quyền thông báo → phải bấm nút "Bật thông báo"
  /// (iPhone chỉ cho xin quyền khi người dùng bấm).
  bool webNeedsPermission = false;

  /// Bản web: trình duyệt không hỗ trợ thông báo (iPhone mở bằng Safari, chưa "Thêm vào MH chính").
  bool webUnsupported = false;

  void Function(PushTarget target)? _onOpen;
  void Function(String title, String body, PushTarget? target)? _onForeground;
  String? token;

  /// Chế độ thông báo tin nhắn chat: all = mọi hội thoại, mine = chỉ hội thoại tôi phụ trách / chưa ai nhận.
  String chatMode = 'all';

  bool _chat = false;
  bool _tasks = false;
  bool _hr = false;
  final _subs = <StreamSubscription<dynamic>>[];

  Future<void> start({
    required bool chat,
    required bool tasks,
    bool hr = false,
    required void Function(PushTarget target) onOpen,
    required void Function(String title, String body, PushTarget? target) onForeground,
  }) async {
    _chat = chat;
    _tasks = tasks;
    _hr = hr;
    if (!chat && !tasks && !hr) return; // chỉ có phân hệ Bán hàng → chưa có thông báo
    _onOpen = onOpen;
    _onForeground = onForeground;
    if (kIsWeb) _openFromUrl(onOpen);
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
    } catch (e) {
      debugPrint('[push] Firebase chưa cấu hình: $e');
      return;
    }
    final fm = FirebaseMessaging.instance;
    if (kIsWeb) {
      // Web: KHÔNG tự hỏi quyền (iPhone từ chối khi không do người dùng bấm) — chỉ dùng tiếp nếu đã cho phép
      AuthorizationStatus st;
      try {
        if (!await fm.isSupported()) {
          webUnsupported = true;
          return;
        }
        st = (await fm.getNotificationSettings()).authorizationStatus;
      } catch (e) {
        debugPrint('[push] trình duyệt không hỗ trợ thông báo: $e');
        webUnsupported = true;
        return;
      }
      if (st == AuthorizationStatus.denied) return;
      if (st != AuthorizationStatus.authorized) {
        webNeedsPermission = true;
        return;
      }
    } else {
      final perm = await fm.requestPermission(alert: true, badge: true, sound: true);
      if (perm.authorizationStatus == AuthorizationStatus.denied) return;
    }
    await _setup(fm);
  }

  /// Bản web: gọi TRỰC TIẾP từ thao tác bấm của người dùng (requestPermission phải chạy trước mọi await).
  Future<void> enableWeb() async {
    final perm = await FirebaseMessaging.instance.requestPermission(alert: true, badge: true, sound: true);
    if (perm.authorizationStatus != AuthorizationStatus.authorized) {
      throw ApiException(
        'Chưa được cho phép thông báo. Vào Cài đặt của iPhone, chọn Thông báo, chọn ChumChumBakery để bật.',
      );
    }
    webNeedsPermission = false;
    await _setup(FirebaseMessaging.instance);
    if (token == null) throw ApiException('Không lấy được mã thông báo của trình duyệt');
  }

  /// Bản web: bấm thông báo → mở /app/?taskId=… | threadId=… | hr=… (server đặt link trong `webpush.fcm_options`).
  void _openFromUrl(void Function(PushTarget target) onOpen) {
    final q = Uri.base.queryParameters;
    final task = int.tryParse(q['taskId'] ?? '');
    final thread = int.tryParse(q['threadId'] ?? '');
    final hr = (q['hr'] ?? '').isEmpty ? null : q['hr'];
    if (task == null && thread == null && hr == null) return;
    // Đợi khung app dựng xong rồi mới mở
    Future<void>.delayed(
      const Duration(milliseconds: 600),
      () => onOpen(PushTarget(taskId: task, threadId: thread, hr: hr)),
    );
  }

  Future<void> _setup(FirebaseMessaging fm) async {
    // Đã chạy rồi (vd đăng nhập lại sau khi hết phiên): chỉ đăng ký lại thiết bị với server / tài khoản hiện tại
    if (available) {
      if (token != null && _chat) await _loadChatMode();
      await register();
      return;
    }
    available = true;
    // Đọc callback lúc có sự kiện (không giữ callback của màn hình cũ đã bị huỷ)
    void onOpen(PushTarget t) => _onOpen?.call(t);
    void onForeground(String title, String body, PushTarget? t) => _onForeground?.call(title, body, t);

    try {
      // iOS: FCM cần APNs token trước, gọi getToken sớm sẽ lỗi 'apns-token-not-set' → chờ tối đa ~10 giây.
      if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS) {
        for (var i = 0; i < 20 && await fm.getAPNSToken() == null; i++) {
          await Future.delayed(const Duration(milliseconds: 500));
        }
      }
      token = await fm.getToken();
    } catch (e) {
      debugPrint('[push] getToken lỗi: $e');
    }
    if (token != null && _chat) await _loadChatMode();
    await register();

    _subs.add(
      fm.onTokenRefresh.listen((t) {
        token = t;
        register();
      }),
    );
    _subs.add(
      FirebaseMessaging.onMessage.listen((m) {
        // Kiểm tra Wi-Fi lúc hết ca: làm ngầm, không hiện banner
        if (isPresenceMessage(m)) {
          reportPresence(m.data);
          return;
        }
        onForeground(m.notification?.title ?? 'Thông báo mới', m.notification?.body ?? '', PushTarget.of(m));
      }),
    );
    _subs.add(
      FirebaseMessaging.onMessageOpenedApp.listen((m) {
        final t = PushTarget.of(m);
        if (t != null) onOpen(t);
      }),
    );
    if (kIsWeb) return; // web: mở từ link (xem _openFromUrl)
    final initial = await fm.getInitialMessage();
    final t = initial == null ? null : PushTarget.of(initial);
    if (t != null) onOpen(t);
  }

  Future<void> _loadChatMode() async {
    try {
      final d = await api.get('/api/chat/push/device', query: {'token': token});
      final sub = d['subscription'];
      if (sub is Map && sub['Mode'] != null) chatMode = '${sub['Mode']}';
    } catch (_) {}
  }

  /// Đăng ký / cập nhật thiết bị trên server (gọi lại khi đổi chế độ chat).
  Future<void> register() async {
    if (token == null) return;
    // 'pwa' = bản web (FCM qua trình duyệt) — khác 'web' của bảng ChatPushSubscriptions (Web Push VAPID của trang web)
    final platform = kIsWeb ? 'pwa' : (defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android');
    var configured = true;
    if (_tasks) {
      try {
        final d = await api.post(
          '/api/production/push/device',
          data: {'token': token, 'platform': platform, 'deviceName': deviceName()},
        );
        configured = configured && d['fcmConfigured'] == true;
      } catch (e) {
        debugPrint('[push] đăng ký thiết bị (công việc) lỗi: $e');
      }
    }
    if (_chat) {
      try {
        final d = await api.post(
          '/api/chat/push/device',
          data: {'token': token, 'platform': platform, 'mode': chatMode, 'deviceName': deviceName()},
        );
        configured = configured && d['fcmConfigured'] == true;
      } catch (e) {
        debugPrint('[push] đăng ký thiết bị (chat) lỗi: $e');
      }
    }
    if (_hr) {
      try {
        final d = await api.post(
          '/api/hr/push/device',
          data: {'token': token, 'platform': platform, 'deviceName': deviceName()},
        );
        configured = configured && d['fcmConfigured'] == true;
      } catch (e) {
        debugPrint('[push] đăng ký thiết bị (nhân sự) lỗi: $e');
      }
    }
    serverConfigured = configured;
  }

  Future<void> setChatMode(String m) async {
    chatMode = m;
    await register();
  }

  /// Gửi thử qua kênh của phân hệ Công việc (nếu có), không thì qua Chat.
  Future<void> sendTest() async {
    if (token == null) throw ApiException('Thiết bị chưa bật thông báo');
    if (!_tasks && !_chat) throw ApiException('Gửi thử chỉ có ở phân hệ Công việc / Chat');
    final path = _tasks ? '/api/production/push/device' : '/api/chat/push/device';
    await api.post(path, data: {'action': 'test', 'token': token});
  }

  /// Phiên hết hạn (không gọi được server): tắt nhận sự kiện trên máy để lần đăng nhập sau đăng ký lại từ đầu.
  Future<void> detach() async {
    for (final s in _subs) {
      await s.cancel();
    }
    _subs.clear();
    available = false;
    webNeedsPermission = false;
  }

  /// Gọi khi đăng xuất: gỡ thiết bị khỏi server để người sau dùng máy không nhận thông báo của mình.
  Future<void> stop() async {
    for (final s in _subs) {
      await s.cancel();
    }
    _subs.clear();
    if (token != null) {
      for (final path in ['/api/production/push/device', '/api/chat/push/device', '/api/hr/push/device']) {
        try {
          await api.delete(path, data: {'token': token});
        } catch (_) {}
      }
      try {
        await FirebaseMessaging.instance.deleteToken();
      } catch (_) {}
    }
    token = null;
    available = false;
    webNeedsPermission = false;
  }
}
