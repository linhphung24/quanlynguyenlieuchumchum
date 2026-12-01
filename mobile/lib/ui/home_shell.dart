import 'package:flutter/material.dart';

import '../app_services.dart';
import 'inbox_screen.dart';
import 'thread_screen.dart';

/// Sau đăng nhập: bật realtime (chỉ khi app mở) + thông báo đẩy, rồi hiện Hộp thư.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> with WidgetsBindingObserver {
  late final AppServices _s;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _s = AppScope.of(context);
    WidgetsBinding.instance.addObserver(this);
    _s.realtime.start();
    _s.session.beforeLogout = _s.push.stop;
    _s.push.start(onOpenThread: _openThread, onForeground: _onForegroundPush);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _s.realtime.stop();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Ở nền thì hệ điều hành cắt kết nối; mở lại thì nối lại (sự kiện `ready` làm các màn tự tải lại)
    if (state == AppLifecycleState.resumed) {
      _s.realtime.start();
    } else if (state == AppLifecycleState.paused) {
      _s.realtime.stop();
    }
  }

  void _openThread(int threadId) {
    final nav = _s.navigatorKey.currentState;
    if (nav == null) return;
    nav.popUntil((r) => r.isFirst);
    nav.push(MaterialPageRoute<void>(builder: (_) => ThreadScreen(threadId: threadId)));
  }

  void _onForegroundPush(String title, String body, int? threadId) {
    if (threadId != null && threadId == _s.openThreadId) return;
    _s.messengerKey.currentState?.showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        content: Text('$title\n$body', maxLines: 3, overflow: TextOverflow.ellipsis),
        action: threadId == null ? null : SnackBarAction(label: 'Xem', onPressed: () => _openThread(threadId)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => const InboxScreen();
}
