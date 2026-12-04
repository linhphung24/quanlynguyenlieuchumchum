import 'package:flutter/material.dart';

import '../features/attendance/hr_common.dart';
import '../features/attendance/hr_home_screen.dart';
import '../features/chat/ui/inbox_screen.dart';
import '../features/chat/ui/thread_screen.dart';
import '../features/sales/sales_screen.dart';
import '../push.dart';
import '../session.dart';
import 'dashboard_screen.dart';
import 'task_detail_screen.dart';
import 'tasks_screen.dart';

/// Sau đăng nhập: bật thông báo đẩy + realtime chat (khi có phân hệ Chat, chỉ lúc app mở),
/// rồi hiện Dashboard. Tài khoản chỉ có 1 phân hệ → vào thẳng phân hệ đó.
class HubShell extends StatefulWidget {
  const HubShell({super.key});

  @override
  State<HubShell> createState() => _HubShellState();
}

class _HubShellState extends State<HubShell> with WidgetsBindingObserver {
  late final Session _s;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _s = AppScope.of(context);
    WidgetsBinding.instance.addObserver(this);
    if (_s.has(AppModule.chat)) _s.chat.realtime.start();
    _s.push.start(
      chat: _s.has(AppModule.chat),
      tasks: _s.has(AppModule.tasks),
      hr: _s.has(AppModule.attendance),
      onOpen: _open,
      onForeground: _onForeground,
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _s.chat.realtime.stop();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!_s.has(AppModule.chat)) return;
    // Ở nền thì hệ điều hành cắt kết nối; mở lại thì nối lại (sự kiện `ready` làm các màn tự tải lại)
    if (state == AppLifecycleState.resumed) {
      _s.chat.realtime.start();
    } else if (state == AppLifecycleState.paused) {
      _s.chat.realtime.stop();
    }
  }

  void _open(PushTarget t) {
    final nav = _s.navigatorKey.currentState;
    if (nav == null) return;
    if (t.taskId != null) {
      _s.taskPushTick.value++;
      nav.push(MaterialPageRoute<void>(builder: (_) => TaskDetailScreen(taskId: t.taskId!)));
    } else if (t.threadId != null) {
      nav.popUntil((r) => r.isFirst);
      nav.push(MaterialPageRoute<void>(builder: (_) => ThreadScreen(threadId: t.threadId!)));
    } else if (t.hr != null && _s.has(AppModule.attendance)) {
      nav.popUntil((r) => r.isFirst);
      final ctx = nav.context;
      if (ctx.mounted) openHrTarget(ctx, t.hr);
    }
  }

  void _onForeground(String title, String body, PushTarget? t) {
    if (t?.taskId != null) _s.taskPushTick.value++;
    // Đang mở đúng hội thoại đó → không hiện banner
    if (t?.threadId != null && t!.threadId == _s.chat.openThreadId) return;
    _s.messengerKey.currentState
      ?..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 6),
          content: Text(body.isEmpty ? title : '$title\n$body', maxLines: 3, overflow: TextOverflow.ellipsis),
          action: t == null ? null : SnackBarAction(label: 'Xem', onPressed: () => _open(t)),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final m = _s.tiles;
    if (m.length == 1) {
      return switch (m.first) {
        AppModule.chat => const InboxScreen(),
        AppModule.sales => const SalesScreen(),
        // Chỉ có chấm công: vào thẳng trang chủ Nhân sự
        AppModule.attendance => const HrHomeScreen(),
        _ => const TasksScreen(),
      };
    }
    return const DashboardScreen();
  }
}
