import 'package:flutter/material.dart';

import 'services/push.dart';
import 'services/realtime.dart';
import 'services/session.dart';

/// Các dịch vụ dùng chung, truyền xuống cây widget qua [AppScope].
class AppServices {
  AppServices(this.session) : realtime = ChatRealtime(session.api), push = PushService(session.api);

  final Session session;
  final ChatRealtime realtime;
  final PushService push;

  /// Số tài khoản kênh (Page / OA / số Zalo). > 1 thì hiện nhãn tài khoản trên hội thoại và tin nhắn.
  int accountCount = 0;

  /// Hội thoại đang mở — không hiện banner tin mới cho chính hội thoại này.
  int? openThreadId;

  final navigatorKey = GlobalKey<NavigatorState>();
  final messengerKey = GlobalKey<ScaffoldMessengerState>();
}

class AppScope extends InheritedWidget {
  const AppScope({super.key, required this.services, required super.child});
  final AppServices services;

  static AppServices of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.services;

  @override
  bool updateShouldNotify(AppScope oldWidget) => services != oldWidget.services;
}
